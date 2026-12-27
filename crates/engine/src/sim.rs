//! A series of trials. Each one opens packs until the goal is met.

use crate::catchup::CatchUpOpener;
use crate::choice::Choice;
use crate::collection::Collection;
use crate::drops::Averages;
use crate::market::Market;
use crate::opening::Opener;
use crate::rng::{Rng, splitmix64};
use crate::types::{Batch, Card, EngineError, PackContent, PackKind, Request, Rules, invalid};

/// Runs `trials` independent trials. Trial `i` depends only on `seed + i`, so one
/// series can be split: 50 trials from `seed` and 50 from `seed + 50` are the
/// same as 100 from `seed`.
///
/// A trial opens all gifts, then buys packs one by one, each time the kind that
/// brings the most, until the goal is met.
pub fn run(req: &Request, trials: u32, seed: u64) -> Result<Batch, EngineError> {
    check(req, trials)?;
    let mut openers = Vec::new();
    for (i, kind) in req.packs.iter().enumerate() {
        openers.push(
            PackOpener::new(kind, &req.cards).map_err(|error| match error {
                EngineError::InvalidRequest(reason) => {
                    EngineError::InvalidRequest(format!("pack kind {i}: {reason}"))
                }
                other => other,
            })?,
        );
    }
    let start = Collection::new(
        &req.cards,
        &req.rules,
        &req.goal,
        req.dust,
        req.starting_dust,
    );
    let averages: Vec<Averages> = openers.iter().map(PackOpener::averages).collect();
    let mut choice = Choice::new(Market::new(req, &averages), &start);
    let missing_copies = choice.out_of_reach(&start);
    if missing_copies > 0 {
        return Err(EngineError::Unreachable { missing_copies });
    }

    let mut batch = Batch {
        packs: Vec::new(),
        by_kind: vec![0; req.packs.len()],
        costs: Vec::new(),
    };
    for trial in 0..trials {
        let mut rng = Rng::new(splitmix64(seed.wrapping_add(u64::from(trial))));
        let mut c = start.clone();
        openers.iter_mut().for_each(PackOpener::reset);
        choice.reset();

        for (i, kind) in req.packs.iter().enumerate() {
            for _ in 0..kind.gift.unwrap_or(0) {
                openers[i].open(&mut c, &req.rules, &mut rng);
                batch.by_kind[i] += 1;
            }
        }
        let mut bought = 0;
        while !c.is_done() {
            choice.update(&mut c);
            // A gift or a reroll can take the goal out of reach after all.
            let Some(kind) = choice.next(&c) else {
                let missing_copies = choice.out_of_reach(&c);
                return Err(EngineError::Unreachable { missing_copies });
            };
            openers[kind].open(&mut c, &req.rules, &mut rng);
            batch.by_kind[kind] += 1;
            bought += 1;
        }
        batch.packs.push(bought);
    }
    Ok(batch)
}

/// Finds mistakes that `PackOpener::new` does not see.
fn check(req: &Request, trials: u32) -> Result<(), EngineError> {
    if trials == 0 {
        return invalid("there must be at least one trial".to_string());
    }
    let percent = req.goal.percent;
    if !(1..=100).contains(&percent) {
        return invalid(format!("percent must be from 1 to 100, got {percent}"));
    }
    if !req.cards.iter().any(|card| card.in_goal) {
        return invalid("the goal has no cards".to_string());
    }
    if req.packs.iter().all(|kind| kind.gift.is_some()) {
        return invalid("there is no pack to buy".to_string());
    }
    Ok(())
}

/// Opens packs of one kind.
pub(crate) enum PackOpener {
    Fixed(Box<Opener>),
    CatchUp(CatchUpOpener),
}

impl PackOpener {
    pub(crate) fn new(kind: &PackKind, cards: &[Card]) -> Result<PackOpener, EngineError> {
        Ok(match &kind.content {
            PackContent::Fixed(pack) => {
                PackOpener::Fixed(Box::new(Opener::new(pack, cards, kind.opened_before)?))
            }
            PackContent::CatchUp(pack) => {
                PackOpener::CatchUp(CatchUpOpener::new(pack, cards, kind.opened_before)?)
            }
        })
    }

    pub(crate) fn averages(&self) -> Averages {
        match self {
            PackOpener::Fixed(opener) => opener.averages(),
            PackOpener::CatchUp(opener) => opener.averages(),
        }
    }

    pub(crate) fn reset(&mut self) {
        match self {
            PackOpener::Fixed(opener) => opener.reset(),
            PackOpener::CatchUp(opener) => opener.reset(),
        }
    }

    pub(crate) fn open(&mut self, c: &mut Collection, rules: &Rules, rng: &mut Rng) {
        match self {
            PackOpener::Fixed(opener) => {
                opener.open(c, rules, rng);
            }
            PackOpener::CatchUp(opener) => {
                opener.open(c, rules, rng);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_utils::{
        RULES, assert_close, buy, card, cards, drop, gift, normal_pack, pack_of, protected,
        random_request, request,
    };
    use crate::types::{CatchUpPack, Drop, DustMode, FixedPack, Protection, Quality, Rarity};
    use Quality::{Golden, Normal, Signature};
    use Rarity::{Common, Epic, Legendary, Rare};

    /// A pack of common cards only, all of the filler quality.
    fn commons_only(cards: &[Card], filler: Quality) -> FixedPack {
        pack_of(cards, vec![], filler, 0.0)
    }

    /// A normal pack for each of the sets, given by their cards of each rarity.
    fn sets(counts: &[[usize; 4]]) -> (Vec<Card>, Vec<PackKind>) {
        let (mut all, mut packs) = (Vec::new(), Vec::new());
        for &counts in counts {
            let set = cards(counts);
            let first = all.len() as u32;
            let mut pack = normal_pack(&set);
            pack.cards.iter_mut().for_each(|card| *card += first);
            all.extend(set);
            packs.push(buy(pack));
        }
        (all, packs)
    }

    fn mean(packs: &[u32]) -> f64 {
        packs.iter().map(|&n| f64::from(n)).sum::<f64>() / packs.len() as f64
    }

    fn mean_packs(req: &Request, trials: u32) -> f64 {
        mean(&run(req, trials, 1).unwrap().packs)
    }

    /// No trial may succeed by luck.
    fn assert_unreachable(req: &Request, missing_copies: u32) {
        for seed in 0..20 {
            let result = run(req, 1, seed);
            assert_eq!(result, Err(EngineError::Unreachable { missing_copies }));
        }
    }

    #[test]
    fn exact_full_protection() {
        let cards = cards([49, 0, 0, 0]);
        let packs = vec![buy(commons_only(&cards, Normal))];
        let batch = run(&request(&cards, packs, DustMode::Off), 1_000, 1).unwrap();
        assert_eq!(batch.packs, vec![20; 1_000]);
        assert_eq!(batch.by_kind, [20_000]);
        assert!(batch.costs.is_empty());
    }

    #[test]
    fn exact_coupon_collector() {
        const CARDS: i32 = 10;
        let mut cards = cards([CARDS as usize, 0, 0, 0]);
        cards.iter_mut().for_each(|card| card.locked = 1);
        let req = Request {
            rules: Rules {
                playset_cap_in_pack: false,
                ..protected(Protection::None)
            },
            ..request(
                &cards,
                vec![buy(commons_only(&cards, Normal))],
                DustMode::Off,
            )
        };

        // The chance that some card is missing after `packs` packs, by the
        // chances that so many given cards are all missing.
        let unfinished = |packs: i32| -> f64 {
            let mut choices = 1.0;
            let mut chance = 0.0;
            for absent in 1..=CARDS {
                choices *= f64::from(CARDS + 1 - absent) / f64::from(absent);
                let all_absent = (f64::from(CARDS - absent) / f64::from(CARDS)).powi(5 * packs);
                chance += if absent % 2 == 1 { 1.0 } else { -1.0 } * choices * all_absent;
            }
            chance
        };
        let expected: f64 = (0..200).map(unfinished).sum();
        assert_close(mean_packs(&req, 100_000), expected, expected * 0.01);
    }

    #[test]
    fn same_seed_same_result() {
        let (cards, packs) = sets(&[[9, 7, 5, 4], [6, 5, 4, 3]]);
        let req = request(&cards, packs, DustMode::Extras);
        let batch = run(&req, 200, 42).unwrap();
        assert_eq!(run(&req, 200, 42).unwrap(), batch);
        assert_ne!(run(&req, 200, 4200).unwrap(), batch);
        assert!(batch.packs.iter().any(|&n| n != batch.packs[0]));
    }

    #[test]
    fn a_series_can_be_split() {
        let (cards, mut packs) = sets(&[[9, 7, 5, 4], [6, 5, 4, 3]]);
        packs[0].gift = Some(5);
        packs.push(PackKind {
            gift: None,
            ..packs[0].clone()
        });
        let req = Request {
            rules: Rules {
                reroll: true,
                ..RULES
            },
            ..request(&cards, packs, DustMode::ExtrasAndPremium)
        };
        // The last seed goes over the largest number.
        for seed in [0, 42, u64::MAX - 60] {
            let whole = run(&req, 100, seed).unwrap();
            let [first, second] =
                [seed, seed.wrapping_add(50)].map(|seed| run(&req, 50, seed).unwrap());
            assert_eq!(whole.packs, [first.packs, second.packs].concat());
            let both = first.by_kind.iter().zip(&second.by_kind);
            assert_eq!(whole.by_kind, both.map(|(a, b)| a + b).collect::<Vec<_>>());
        }
    }

    #[test]
    fn dust_never_makes_it_longer() {
        let (cards, packs) = sets(&[[20, 15, 10, 8], [12, 9, 7, 6]]);
        let [off, extras] = [DustMode::Off, DustMode::Extras]
            .map(|dust| mean_packs(&request(&cards, packs.clone(), dust), 1_000));
        assert!(extras <= off, "{extras} {off}");
    }

    #[test]
    fn harder_goal_needs_more() {
        let (cards, packs) = sets(&[[20, 15, 10, 8], [12, 9, 7, 6]]);
        for dust in DustMode::ALL {
            let means = [50, 90, 100].map(|percent| {
                let mut req = request(&cards, packs.clone(), dust);
                req.goal.percent = percent;
                mean_packs(&req, 300)
            });
            assert!(means.is_sorted(), "{dust:?}: {means:?}");
        }
    }

    /// Mean number of packs when the kinds simply take turns.
    fn round_robin(req: &Request, trials: u64) -> f64 {
        let new_opener = |kind| PackOpener::new(kind, &req.cards).unwrap();
        let mut openers: Vec<PackOpener> = req.packs.iter().map(new_opener).collect();
        let start = Collection::new(&req.cards, &req.rules, &req.goal, req.dust, 0);
        let mut packs = Vec::new();
        for seed in 0..trials {
            openers.iter_mut().for_each(PackOpener::reset);
            let (mut c, mut rng) = (start.clone(), Rng::new(seed));
            let mut opened = 0;
            while !c.is_done() {
                let kind = opened % openers.len();
                openers[kind].open(&mut c, &req.rules, &mut rng);
                opened += 1;
            }
            packs.push(opened as u32);
        }
        mean(&packs)
    }

    #[test]
    fn greedy_beats_round_robin() {
        let (cards, packs) = sets(&[[10, 7, 5, 4], [49, 36, 27, 23], [20, 15, 10, 8]]);
        for dust in [DustMode::Off, DustMode::Extras, DustMode::ExtrasAndPremium] {
            let req = request(&cards, packs.clone(), dust);
            let (greedy, in_turns) = (mean_packs(&req, 200), round_robin(&req, 200));
            assert!(greedy < in_turns * 0.98, "{dust:?}: {greedy} {in_turns}");
        }
    }

    #[test]
    fn greedy_uses_golden_upgrades() {
        // In a golden goal a normal copy is worth what it saves on the upgrade.
        // Otherwise the dust of a finished set would look better than new cards.
        let (cards, packs) = sets(&[[10, 7, 5, 4], [49, 36, 27, 23], [20, 15, 10, 8]]);
        let mut req = request(&cards, packs, DustMode::Extras);
        req.goal.quality = Golden;
        req.rules.golden_upgrade = true;
        let (greedy, in_turns) = (mean_packs(&req, 200), round_robin(&req, 200));
        assert!(greedy < in_turns * 0.98, "{greedy} {in_turns}");
    }

    #[test]
    fn equal_kinds_are_bought_in_order() {
        // Every new card of a set is worth the same until the set is complete.
        let cards = cards([30, 0, 0, 0]);
        let set = |first: u32| FixedPack {
            cards: (first..first + 10).collect(),
            ..commons_only(&cards, Normal)
        };
        let packs = [0, 10, 20].map(|first| buy(set(first))).to_vec();
        for (percent, by_kind) in [(33, [4, 0, 0]), (66, [4, 4, 0]), (100, [4, 4, 4])] {
            let mut req = request(&cards, packs.clone(), DustMode::Off);
            req.goal.percent = percent;
            assert_eq!(run(&req, 1, 1).unwrap().by_kind, by_kind);
        }
    }

    #[test]
    fn gifts_open_first_and_are_not_counted() {
        let cards = cards([49, 0, 0, 0]);
        let pack = commons_only(&cards, Normal);
        // 20 packs are enough. All gifts are opened, needed or not.
        for (gifts, bought) in [([4, 6], 10), ([0, 19], 1), ([20, 0], 0), ([25, 5], 0)] {
            let packs = vec![
                gift(gifts[0], pack.clone()),
                buy(pack.clone()),
                gift(gifts[1], pack.clone()),
            ];
            let batch = run(&request(&cards, packs, DustMode::Off), 7, 1).unwrap();
            assert_eq!(batch.packs, [bought; 7]);
            let opened = [gifts[0], bought, gifts[1]].map(|n| u64::from(n) * 7);
            assert_eq!(batch.by_kind, opened);
        }
    }

    #[test]
    fn unreachable_goal_is_an_error() {
        // The last card is in no pack.
        for in_goal in [true, false] {
            let mut cards = cards([10, 0, 0, 0]);
            cards[..9]
                .iter_mut()
                .for_each(|card| card.in_goal = in_goal);
            let packs = vec![buy(commons_only(&cards[..9], Normal))];
            assert_unreachable(&request(&cards, packs.clone(), DustMode::Off), 2);
            for dust in [DustMode::Extras, DustMode::ExtrasAndPremium] {
                let req = request(&cards, packs.clone(), dust);
                // 18 copies come first, then 80 dust from 16 more.
                let batch = run(&req, 20, 1).unwrap();
                assert!(batch.packs.iter().all(|&n| n == 7), "{:?}", batch.packs);

                cards[9].craftable = false;
                assert_unreachable(&request(&cards, packs.clone(), dust), 2);
                cards[9].craftable = true;
            }
        }
    }

    #[test]
    fn a_goal_must_be_reachable_without_gifts() {
        // The gift surely has what is missing, but it is no pack on sale.
        let cards = cards([10, 0, 0, 0]);
        let [first, second] = [0, 5].map(|first| FixedPack {
            cards: (first..first + 5).collect(),
            ..commons_only(&cards, Normal)
        });
        let mut req = request(&cards, vec![buy(first), gift(9, second)], DustMode::Off);
        assert_unreachable(&req, 10);
        req.packs[1].gift = None;
        assert_eq!(run(&req, 3, 1).unwrap().packs, [4; 3]);
    }

    #[test]
    fn signature_goal_ignores_dust() {
        // Card 5 has a signature version, but no pack has the card.
        let mut cards = cards([4, 0, 0, 2]);
        cards[..5].iter_mut().for_each(|card| card.in_goal = false);
        let drops = vec![drop(Legendary, Signature, 0.5, 4)];
        let packs = vec![buy(pack_of(&cards[..5], drops, Normal, 0.0))];
        for dust in DustMode::ALL {
            let mut req = request(&cards, packs.clone(), dust);
            req.goal.quality = Signature;
            req.starting_dust = 1_000_000;
            assert_unreachable(&req, 1);
        }
    }

    #[test]
    fn goal_already_met() {
        let mut cards = cards([10, 0, 0, 0]);
        let packs = vec![buy(commons_only(&cards, Normal))];
        let mut crafted = request(&cards, packs.clone(), DustMode::Off);
        crafted.starting_dust = 800;
        cards.iter_mut().for_each(|card| card.owned = [1, 1, 0]);
        for req in [request(&cards, packs, DustMode::Extras), crafted] {
            let batch = run(&req, 9, 1).unwrap();
            assert_eq!((batch.packs, batch.by_kind), (vec![0; 9], vec![0]));
        }
    }

    #[test]
    fn one_percent_of_three_copies_needs_one() {
        // A common and a legendary card in no pack, so the error tells how many
        // copies are needed.
        let mut cards = cards([6, 0, 0, 1]);
        cards[..5].iter_mut().for_each(|card| card.in_goal = false);
        let packs = vec![buy(commons_only(&cards[..5], Normal))];
        for (percent, copies) in [(1, 1), (33, 1), (34, 2), (100, 3)] {
            let mut req = request(&cards, packs.clone(), DustMode::Off);
            req.goal.percent = percent;
            assert_unreachable(&req, copies);
        }

        // Now all packs give five copies of that common card.
        let cards = [card(Common, [0; 3]), card(Legendary, [0; 3])];
        let mut req = request(
            &cards,
            vec![buy(commons_only(&cards[..1], Normal))],
            DustMode::Off,
        );
        req.goal.percent = 1;
        assert_eq!(run(&req, 3, 1).unwrap().packs, [1; 3]);
    }

    #[test]
    fn rejects_bad_requests() {
        let cards = cards([5, 0, 0, 0]);
        let good = request(
            &cards,
            vec![
                gift(1, commons_only(&cards, Normal)),
                buy(commons_only(&cards, Normal)),
            ],
            DustMode::Off,
        );
        assert!(run(&good, 1, 1).is_ok());

        fn change_pack(req: &mut Request, change: fn(&mut FixedPack)) {
            match &mut req.packs[1].content {
                PackContent::Fixed(pack) => change(pack),
                PackContent::CatchUp(_) => unreachable!(),
            }
        }
        type Change = fn(&mut Request);
        let rejected: [(Change, &str); 8] = [
            (|req| req.goal.percent = 0, "percent"),
            (|req| req.goal.percent = 101, "percent"),
            (
                |req| req.cards.iter_mut().for_each(|card| card.in_goal = false),
                "goal",
            ),
            (|req| req.cards.clear(), "goal"),
            (|req| req.packs.clear(), "buy"),
            (|req| req.packs.truncate(1), "buy"),
            (
                |req| change_pack(req, |pack| pack.cards.push(5)),
                "pack kind 1: the pack lists card 5 of 5",
            ),
            (
                |req| change_pack(req, |pack| pack.rare_share = 2.0),
                "pack kind 1: rare_share",
            ),
        ];
        let check = |req: &Request, trials, reason: &str| match run(req, trials, 1) {
            Err(EngineError::InvalidRequest(message)) => {
                assert!(message.contains(reason), "{message}");
            }
            other => panic!("{reason}: {other:?}"),
        };
        for (change, reason) in rejected {
            let mut req = good.clone();
            change(&mut req);
            check(&req, 1, reason);
        }
        check(&good, 0, "trial");
    }

    #[test]
    fn many_kinds_are_fine() {
        let (cards, packs) = sets(&[[2, 1, 1, 1]; 130]);
        let batch = run(&request(&cards, packs, DustMode::Extras), 3, 1).unwrap();
        assert!(batch.by_kind.iter().all(|&n| n > 0), "{:?}", batch.by_kind);
        let bought: u64 = batch.packs.iter().map(|&n| u64::from(n)).sum();
        assert_eq!(batch.by_kind.iter().sum::<u64>(), bought);
    }

    /// Official odds for packs of three sets.
    fn catch_up(cards: &[Card]) -> PackKind {
        let numbers: Vec<u32> = (0..cards.len() as u32).collect();
        let slots = numbers.chunks(cards.len() / 3).map(<[u32]>::to_vec);
        PackKind {
            content: PackContent::CatchUp(CatchUpPack {
                slots: slots.collect(),
                drops: vec![
                    Drop {
                        first_within: Some(50),
                        ..drop(Legendary, Normal, 0.012309, 163)
                    },
                    drop(Epic, Normal, 0.0448, 45),
                ],
                cap: 17.0,
                base: 25.0,
                slope: 32.0,
                rare_share: 0.24,
            }),
            gift: None,
            opened_before: 0,
        }
    }

    #[test]
    fn catch_up_packs_are_bought_while_they_are_large() {
        let (cards, mut packs) = sets(&[[49, 36, 27, 23]; 3]);
        packs.push(catch_up(&cards));
        let mut req = request(&cards, packs, DustMode::Extras);
        // A pack gives 50 cards while there is a quarter of the collection.
        req.goal.percent = 20;
        let batch = run(&req, 50, 1).unwrap();
        assert_eq!(batch.by_kind[..3], [0; 3]);
        req.goal.percent = 100;
        let batch = run(&req, 50, 1).unwrap();
        assert!(batch.by_kind.iter().all(|&n| n > 0), "{:?}", batch.by_kind);
        // The last kind alone also reaches the goal.
        req.packs.drain(..3);
        assert!(mean_packs(&req, 50) > mean(&batch.packs));
    }

    #[test]
    fn packs_opened_before_use_up_the_first_limit() {
        // The goal is one legendary card out of ten.
        let mut cards = cards([49, 36, 27, 10]);
        cards[..112]
            .iter_mut()
            .for_each(|card| card.in_goal = false);
        let mut req = request(&cards, vec![buy(normal_pack(&cards))], DustMode::Off);
        req.goal.percent = 1;
        let most = |req: &Request| run(req, 5_000, 1).unwrap().packs.into_iter().max();
        assert_eq!(most(&req), Some(10));
        req.packs[0].opened_before = 1;
        assert!(most(&req) > Some(30));
    }

    #[test]
    fn copies_that_are_dusted_at_once_never_stay() {
        // Packs without normal cards, and a mode that dusts all others.
        let mut cards = cards([6, 0, 0, 2]);
        cards[0].craftable = false;
        cards[6].craftable = false;
        let drops = vec![drop(Legendary, Signature, 0.5, 4)];
        let packs = vec![buy(pack_of(&cards, drops, Golden, 0.0))];
        let mut req = request(&cards, packs, DustMode::ExtrasAndPremium);
        assert_unreachable(&req, 3);
        // One of the three copies less is still too much.
        req.goal.percent = 90;
        assert_unreachable(&req, 2);
        req.goal.percent = 75;
        assert!(run(&req, 20, 1).is_ok());

        // The signature copy stays if it gives no dust.
        req.goal.percent = 100;
        req.rules.signature_dust = false;
        assert_unreachable(&req, 2);
        req.cards[0].craftable = true;
        assert!(run(&req, 20, 1).is_ok());
        req.dust = DustMode::Extras;
        req.cards[0].craftable = false;
        assert!(run(&req, 20, 1).is_ok());
    }

    #[test]
    fn a_golden_goal_needs_golden_drops() {
        let mut cards = cards([6, 4, 3, 2]);
        cards.iter_mut().for_each(|card| card.craftable = false);
        let golden = |rarity| drop(rarity, Golden, 0.5, 4);
        // 12, 8, 6 and 2 copies by rarity.
        for (drops, filler, missing) in [
            (vec![drop(Epic, Normal, 0.5, 4)], Normal, 28),
            (vec![golden(Epic)], Normal, 22),
            (vec![golden(Epic)], Golden, 2),
            (vec![golden(Common), golden(Legendary)], Normal, 14),
        ] {
            for dust in DustMode::ALL {
                let packs = vec![buy(pack_of(&cards, drops.clone(), filler, 0.2))];
                let mut req = request(&cards, packs, dust);
                req.goal.quality = Golden;
                assert_unreachable(&req, missing);
            }
        }
        // Golden cards follow when no signature card is left.
        let drops = vec![golden(Epic), drop(Legendary, Signature, 0.5, 4)];
        let mut req = request(
            &cards,
            vec![buy(pack_of(&cards, drops, Golden, 0.2))],
            DustMode::Off,
        );
        req.goal.quality = Golden;
        assert!(run(&req, 20, 1).is_ok());
    }

    #[test]
    fn a_signature_copy_drops_only_once() {
        // A common card with a signature version needs two copies.
        let mut cards = cards([6, 0, 0, 2]);
        cards[0].has_signature = true;
        cards[1..6].iter_mut().for_each(|card| card.in_goal = false);
        let drops = vec![
            drop(Common, Signature, 0.5, 4),
            drop(Legendary, Signature, 0.5, 4),
        ];
        let mut req = request(
            &cards,
            vec![buy(pack_of(&cards, drops, Normal, 0.0))],
            DustMode::Extras,
        );
        req.goal.quality = Signature;
        assert_unreachable(&req, 1);
        req.goal.percent = 75;
        assert!(run(&req, 20, 1).is_ok());
        // It was collected before, so it does not drop again.
        req.cards[7].owned = [0, 0, 1];
        assert!(run(&req, 20, 1).is_ok());
        req.goal.percent = 100;
        req.cards[0].owned = [0, 0, 1];
        assert_unreachable(&req, 1);
    }

    #[test]
    fn starting_dust_crafts_without_a_dust_mode() {
        // Cards 5 and 6 are in no pack: 80 and 1600 dust.
        let mut cards = cards([6, 0, 0, 1]);
        let packs = vec![buy(commons_only(&cards[..5], Normal))];
        for (starting_dust, missing) in [(39, 3), (40, 2), (79, 2), (1_679, 1)] {
            let mut req = request(&cards, packs.clone(), DustMode::Off);
            req.starting_dust = starting_dust;
            assert_unreachable(&req, missing);
        }
        let mut req = request(&cards, packs.clone(), DustMode::Off);
        req.starting_dust = 1_680;
        assert_eq!(run(&req, 3, 1).unwrap().packs, [2; 3]);
        // The packs cannot replace a card that cannot be crafted.
        cards[5].craftable = false;
        let mut req = request(&cards, packs, DustMode::Off);
        req.starting_dust = 1_680;
        assert_unreachable(&req, 2);
    }

    #[test]
    fn dust_is_worth_nothing_while_it_cannot_finish_the_goal() {
        // The first kind gives 25 dust in each pack. Only the second one has
        // the card that cannot be crafted, among 100 others.
        let mut cards = cards([105, 0, 0, 0]);
        for card in &mut cards[..104] {
            card.in_goal = false;
        }
        cards[..5]
            .iter_mut()
            .for_each(|card| card.owned = [2, 0, 0]);
        cards[104].craftable = false;
        let mut second = commons_only(&cards, Normal);
        second.cards.drain(..5);
        let packs = vec![buy(commons_only(&cards[..5], Normal)), buy(second)];
        let batch = run(&request(&cards, packs, DustMode::Extras), 50, 1).unwrap();
        assert_eq!(batch.by_kind[0], 0);
        assert!(batch.packs.iter().all(|&n| n <= 40));
    }

    #[test]
    fn a_card_that_waits_for_others_is_reachable() {
        // Card 5 has all copies that protection allows, but they were dusted. It
        // comes after all copies of the others, and only from the second kind.
        let mut cards = cards([10, 0, 0, 0]);
        cards.iter_mut().for_each(|card| card.in_goal = false);
        cards[5] = Card {
            craftable: false,
            ..card(Common, [0, 2, 0])
        };
        let mut second = commons_only(&cards, Normal);
        second.cards.drain(..5);
        let packs = vec![buy(commons_only(&cards[..5], Normal)), buy(second)];
        let req = request(&cards, packs, DustMode::ExtrasAndPremium);
        let batch = run(&req, 50, 1).unwrap();
        assert_eq!(batch.by_kind[0], 0);
        assert!(batch.packs.iter().all(|&n| n == 2), "{:?}", batch.packs);
    }

    #[test]
    fn a_guaranteed_rare_may_never_come() {
        // Six rows that each give a card in at least every second pack always
        // leave one in the next, so the pack never needs the guarantee.
        let mut cards = cards([2, 2, 2, 2]);
        for card in &mut cards {
            card.in_goal = card.rarity == Rare;
            card.has_signature = true;
        }
        let kinds = [Legendary, Epic].into_iter().flat_map(|rarity| {
            let row = move |quality| drop(rarity, quality, 0.67, 2);
            Quality::ALL.map(row)
        });
        let drops: Vec<Drop> = kinds.collect();
        for (rare_share, is_reachable) in [(0.0, false), (0.5, true)] {
            let packs = vec![buy(pack_of(&cards, drops.clone(), Normal, rare_share))];
            let req = request(&cards, packs, DustMode::Off);
            if is_reachable {
                assert!(run(&req, 20, 1).is_ok());
            } else {
                assert_unreachable(&req, 4);
            }
        }
    }

    /// A golden goal of the first legendary card, which cannot be crafted, with
    /// the protection of 2017. Normal and golden legendary cards drop.
    fn golden_legendary(owned: [u8; 3], dust: DustMode) -> Request {
        let mut cards = cards([5, 0, 0, 3]);
        cards.iter_mut().for_each(|card| card.in_goal = false);
        cards[5] = Card {
            craftable: false,
            ..card(Legendary, owned)
        };
        let drops = vec![
            drop(Legendary, Golden, 0.4, 5),
            drop(Legendary, Normal, 0.4, 5),
        ];
        let packs = vec![buy(pack_of(&cards, drops, Normal, 0.0))];
        let mut req = request(&cards, packs, dust);
        req.goal.quality = Golden;
        req.rules.protection = Protection::Legendary;
        req
    }

    #[test]
    fn a_card_may_wait_forever_for_others_that_are_dusted() {
        let bought_only = |req: &mut Request, quality| match &mut req.packs[0].content {
            PackContent::Fixed(pack) => pack.drops.retain(|row| row.quality == quality),
            PackContent::CatchUp(_) => unreachable!(),
        };
        // The normal copy stays, so the card drops again only when the player
        // owns all three. The other two are dusted each time.
        assert_unreachable(&golden_legendary([1, 0, 0], DustMode::OutsideGoal), 1);
        // The normal copy may come before the golden one.
        assert_unreachable(&golden_legendary([0; 3], DustMode::OutsideGoal), 1);
        // Here it cannot, unless the card is already there.
        let mut req = golden_legendary([0; 3], DustMode::OutsideGoal);
        bought_only(&mut req, Golden);
        assert!(run(&req, 50, 1).is_ok());
        req.cards[5].owned = [1, 0, 0];
        assert_unreachable(&req, 1);

        for dust in [DustMode::Off, DustMode::Extras, DustMode::ExtrasAndPremium] {
            let mut req = golden_legendary([1, 0, 0], dust);
            assert!(run(&req, 50, 1).is_ok(), "{dust:?}");
            // Only the normal copies of the other cards stay in this mode.
            bought_only(&mut req, Golden);
            if dust == DustMode::ExtrasAndPremium {
                assert_unreachable(&req, 1);
            } else {
                assert!(run(&req, 50, 1).is_ok(), "{dust:?}");
            }
        }
        // The others only have to be there, wherever they come from.
        let mut req = golden_legendary([1, 0, 0], DustMode::ExtrasAndPremium);
        bought_only(&mut req, Golden);
        for card in &mut req.cards[6..] {
            card.owned = [1, 0, 0];
        }
        assert!(run(&req, 50, 1).is_ok());
        // Common cards are dusted too, but only legendary ones matter.
        let mut req = golden_legendary([1, 0, 0], DustMode::OutsideGoal);
        for card in &mut req.cards[6..] {
            card.in_goal = true;
        }
        assert!(run(&req, 50, 1).is_ok());
        // Beside a locked copy every other one is extra.
        let mut req = golden_legendary([1, 0, 0], DustMode::Extras);
        req.cards[6].locked = 1;
        assert_unreachable(&req, 1);
        // Full protection counts dusted cards.
        let mut req = golden_legendary([1, 0, 0], DustMode::OutsideGoal);
        req.rules.protection = Protection::All;
        assert!(run(&req, 50, 1).is_ok());
    }

    #[test]
    fn a_gift_can_make_the_goal_unreachable() {
        // As in the test above, but the normal copy comes from a gift.
        let mut req = golden_legendary([0; 3], DustMode::OutsideGoal);
        let PackContent::Fixed(pack) = &mut req.packs[0].content else {
            unreachable!()
        };
        pack.drops.retain(|row| row.quality == Golden);
        let only_normal = FixedPack {
            cards: vec![0, 1, 5],
            drops: vec![drop(Legendary, Normal, 0.99, 2)],
            ..pack.clone()
        };
        req.packs.push(gift(2, only_normal));
        assert_unreachable(&req, 1);
    }

    #[test]
    fn every_trial_ends() {
        let mut rng = Rng::new(1);
        let (mut finished, mut unreachable) = (0, 0);
        for round in 0..2_000 {
            let req = random_request(&mut rng);
            match run(&req, 3, round) {
                Ok(_) => finished += 1,
                Err(EngineError::Unreachable { missing_copies }) => {
                    assert!(missing_copies > 0);
                    unreachable += 1;
                    assert_never_finishes(&req, missing_copies);
                }
                Err(error) => panic!("{error:?}: {req:?}"),
            }
        }
        assert!(finished > 500 && unreachable > 500);
    }

    /// Opens a lot of packs of all kinds in turn.
    fn assert_never_finishes(req: &Request, missing_copies: u32) {
        // A card that may drop only before another one, and a reroll into a card
        // that never comes from a pack, are possible but not certain.
        if req.rules.protection == Protection::Legendary || req.rules.reroll {
            return;
        }
        let bought = req.packs.iter().filter(|kind| kind.gift.is_none());
        let new_opener = |kind| PackOpener::new(kind, &req.cards).unwrap();
        let mut openers: Vec<PackOpener> = bought.map(new_opener).collect();
        let Request {
            cards,
            rules,
            goal,
            dust,
            ..
        } = req;
        let mut c = Collection::new(cards, rules, goal, *dust, req.starting_dust);
        let mut rng = Rng::new(1);
        for _ in 0..300 {
            for opener in &mut openers {
                opener.open(&mut c, rules, &mut rng);
                assert!(!c.is_done(), "{req:?}");
            }
        }
        if *dust == DustMode::Off && req.starting_dust == 0 {
            assert_eq!(c.missing_copies(), missing_copies, "{req:?}");
        }
    }
}
