//! A series of trials. Each one opens packs until the goal is met.

use crate::catchup::CatchUpOpener;
use crate::choice::Choice;
use crate::collection::Collection;
use crate::cost::{Pricing, check_prices};
use crate::drops::Averages;
use crate::market::Market;
use crate::opening::Opener;
use crate::rng::{Rng, splitmix64};
use crate::types::{
    Batch, Card, EngineError, PackContent, PackKind, Quality, Request, Rules, invalid,
};

/// A goal that needs more cards than this from bought packs is out of reach. This
/// ends a trial that waits for something with next to no chance, such as a rare card
/// with a `rare_share` of 1e-12. The hardest real goal, all golden cards of all sets
/// without dust, takes about a million cards with full protection, and up to about
/// 2.9 million with the other two modes.
pub(crate) const MOST_CARDS: usize = 20_000_000;

/// More gift packs of one kind than this are a mistake in the request.
const MOST_GIFTS: u32 = 100_000;

/// A longer series is a mistake in the request. It would also run out of memory.
pub(crate) const MOST_TRIALS: u32 = 1_000_000;

/// Runs `trials` independent trials. Trial `i` depends only on `seed + i`, so one
/// series can be split: 50 trials from `seed` and 50 from `seed + 50` are the
/// same as 100 from `seed`.
///
/// A trial opens all gifts, kind by kind, then buys packs one by one, each time the
/// kind for sale that brings the most, until the goal is met.
pub fn run(req: &Request, trials: u32, seed: u64) -> Result<Batch, EngineError> {
    run_with_limit(req, trials, seed, MOST_CARDS)
}

/// `run` where a trial buys no more packs after `most_cards`.
fn run_with_limit(
    req: &Request,
    trials: u32,
    seed: u64,
    most_cards: usize,
) -> Result<Batch, EngineError> {
    if trials == 0 {
        return invalid("there must be at least one trial".to_string());
    }
    if trials > MOST_TRIALS {
        return invalid(format!("more than {MOST_TRIALS} trials"));
    }
    let (mut openers, start, mut choice) = prepare(req)?;

    let mut batch = Batch {
        packs: Vec::new(),
        by_kind: vec![0; req.packs.len()],
        costs: vec![Vec::new(); req.prices.len()],
    };
    let mut pricing = Pricing::new(&req.prices);
    let mut bought_by_kind = vec![0; req.packs.len()];
    for i in 0..trials {
        let seed = seed.wrapping_add(u64::from(i));
        let mut c = start.clone();
        let parts = (&mut openers[..], &mut choice);
        run_trial(
            req,
            parts,
            &mut c,
            seed,
            most_cards,
            &mut bought_by_kind,
            &mut (),
        )?;
        for ((opened, kind), bought) in batch
            .by_kind
            .iter_mut()
            .zip(&req.packs)
            .zip(&bought_by_kind)
        {
            *opened += u64::from(kind.gift) + u64::from(*bought);
        }
        batch.packs.push(bought_by_kind.iter().sum());
        for (currency, costs) in batch.costs.iter_mut().enumerate() {
            costs.push(pricing.cost(currency, &bought_by_kind));
        }
    }
    Ok(batch)
}

/// Sees every pack of a trial. `()` sees nothing and costs nothing.
pub(crate) trait Observer {
    /// `c` already has the cards of the pack.
    fn opened(&mut self, cards: &[(u32, Quality)], c: &Collection);
}

impl Observer for () {
    fn opened(&mut self, _: &[(u32, Quality)], _: &Collection) {}
}

/// One trial. `c` is the collection of its start and then of its end, before the
/// player crafts what is missing. `bought_by_kind` gets the bought packs.
pub(crate) fn run_trial(
    req: &Request,
    (openers, choice): (&mut [PackOpener], &mut Choice),
    c: &mut Collection,
    seed: u64,
    most_cards: usize,
    bought_by_kind: &mut [u32],
    observer: &mut impl Observer,
) -> Result<(), EngineError> {
    let mut rng = Rng::new(splitmix64(seed));
    openers.iter_mut().for_each(PackOpener::reset);
    choice.reset();
    bought_by_kind.fill(0);

    for (opener, kind) in openers.iter_mut().zip(&req.packs) {
        for _ in 0..kind.gift {
            opener.open(c, &req.rules, &mut rng, observer);
        }
    }
    let mut cards = 0;
    while !c.is_done() {
        if cards >= most_cards {
            let missing_copies = c.missing_after_dust();
            return Err(EngineError::Unreachable { missing_copies });
        }
        choice.update(c);
        // A gift or a reroll can take the goal out of reach after all.
        let Some(kind) = choice.next(c) else {
            let missing_copies = choice.out_of_reach(c);
            return Err(EngineError::Unreachable { missing_copies });
        };
        cards += openers[kind].open(c, &req.rules, &mut rng, observer);
        bought_by_kind[kind] += 1;
    }
    Ok(())
}

/// Checks the request and returns what every trial starts with. An error if the
/// packs on sale may never reach the goal.
pub(crate) fn prepare(
    req: &Request,
) -> Result<(Vec<PackOpener>, Collection, Choice<'_>), EngineError> {
    let (openers, start, choice) = prepare_any(req)?;
    let missing_copies = choice.out_of_reach(&start);
    if missing_copies > 0 {
        return Err(EngineError::Unreachable { missing_copies });
    }
    Ok((openers, start, choice))
}

/// `prepare` for a goal that may be out of reach.
pub(crate) fn prepare_any(
    req: &Request,
) -> Result<(Vec<PackOpener>, Collection, Choice<'_>), EngineError> {
    check(req)?;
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
    let choice = Choice::new(Market::new(req, &averages), &start);
    Ok((openers, start, choice))
}

/// Finds mistakes that `PackOpener::new` does not see.
fn check(req: &Request) -> Result<(), EngineError> {
    let percent = req.goal.percent;
    if !(1..=100).contains(&percent) {
        return invalid(format!("percent must be from 1 to 100, got {percent}"));
    }
    if req.cards.iter().all(|card| card.wanted == 0) {
        return invalid("the goal has no cards".to_string());
    }
    let is_too_much = |card: &Card| card.wanted > card.rarity.max_copies();
    if let Some(i) = req.cards.iter().position(is_too_much) {
        return invalid(format!(
            "card {i}: the goal wants more copies than a playset"
        ));
    }
    if !req.packs.iter().any(|kind| kind.for_sale) {
        return invalid("there is no pack to buy".to_string());
    }
    for (i, kind) in req.packs.iter().enumerate() {
        if kind.gift == 0 && !kind.for_sale {
            return invalid(format!("pack kind {i}: neither free packs nor for sale"));
        }
        if kind.gift > MOST_GIFTS {
            return invalid(format!("pack kind {i}: more than {MOST_GIFTS} gift packs"));
        }
    }
    // Every pack has a card, so no trial buys more packs than `MOST_CARDS`.
    check_prices(&req.prices, req.packs.len(), MOST_CARDS)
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
                let mut opener = Opener::new(pack, cards, kind.opened_before)?;
                opener.start_from(&kind.waited)?;
                PackOpener::Fixed(Box::new(opener))
            }
            PackContent::CatchUp(pack) => {
                let mut opener = CatchUpOpener::new(pack, cards, kind.opened_before)?;
                opener.start_from(&kind.waited)?;
                PackOpener::CatchUp(opener)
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

    /// Replaces the pity timers that nobody has counted, see `DropRow::guess_start`.
    pub(crate) fn guess_start(&mut self, rng: &mut Rng) {
        match self {
            PackOpener::Fixed(opener) => opener.guess_start(rng),
            PackOpener::CatchUp(opener) => opener.guess_start(rng),
        }
    }

    /// Adds the cards of a pack to the collection and returns their number.
    // Without it the trials with a journal, which open packs too, make `run` 2% slower.
    #[inline(always)]
    pub(crate) fn open(
        &mut self,
        c: &mut Collection,
        rules: &Rules,
        rng: &mut Rng,
        observer: &mut impl Observer,
    ) -> usize {
        match self {
            PackOpener::Fixed(opener) => {
                let cards = opener.open(c, rules, rng);
                observer.opened(&cards, c);
                cards.len()
            }
            PackOpener::CatchUp(opener) => {
                let cards = opener.open(c, rules, rng);
                observer.opened(&cards, c);
                cards.len()
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pity::PityCurve;
    use crate::test_utils::{
        PROTECTIONS, assert_close, buy, card, cards, drop, gift, normal_pack, pack_of, protected,
        random_request, request,
    };
    use crate::types::{
        Bundle, CatchUpPack, Drop, DustMode, FixedPack, PriceList, Protection, Quality, Rarity,
    };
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

    /// One bundle for each kind, as packs and price.
    fn price_list(offers: &[(u32, u64)]) -> PriceList {
        let list = |&(packs, price)| Some(vec![Bundle { packs, price }]);
        PriceList {
            bundles: offers.iter().map(list).collect(),
        }
    }

    #[test]
    fn a_trial_costs_what_its_bought_packs_cost() {
        // Each set of ten cards needs four packs, and two of the second set are
        // gifts.
        let cards = cards([20, 0, 0, 0]);
        let set = |first: u32| FixedPack {
            cards: (first..first + 10).collect(),
            ..commons_only(&cards, Normal)
        };
        let packs = vec![buy(set(0)), gift(2, set(10)), buy(set(10))];
        let mut req = request(&cards, packs, DustMode::Off);
        req.prices = vec![
            price_list(&[(1, 100), (1, 7), (3, 1_000)]),
            price_list(&[(5, 1), (1, 1), (1, 2)]),
        ];
        // A pack with no price matters only if it is bought.
        req.prices[1].bundles[2] = None;
        req.prices[0].bundles[1] = None;
        let batch = run(&req, 3, 1).unwrap();
        assert_eq!(batch.by_kind, [12, 6, 6]);
        assert_eq!(batch.packs, [6; 3]);
        assert_eq!(batch.costs, [vec![Some(1_400); 3], vec![None; 3]]);
    }

    #[test]
    fn rejects_bad_prices() {
        let cards = cards([5, 0, 0, 0]);
        let pack = commons_only(&cards, Normal);
        let mut good = request(
            &cards,
            vec![gift(1, pack.clone()), buy(pack)],
            DustMode::Off,
        );
        let most = u64::MAX / MOST_CARDS as u64;
        good.prices = vec![price_list(&[(1, 1), (1, most)])];
        assert_eq!(run(&good, 1, 1).unwrap().costs, [[Some(most)]]);

        type Change = fn(&mut PriceList);
        let rejected: [(Change, &str); 5] = [
            (|list| list.bundles.truncate(1), "1 kinds, not 2"),
            (|list| list.bundles.push(None), "3 kinds, not 2"),
            (|list| list.bundles[1] = Some(vec![]), "no bundle"),
            (
                |list| list.bundles[1].as_mut().unwrap()[0].packs = 0,
                "no packs",
            ),
            (
                |list| list.bundles[1].as_mut().unwrap()[0].price += 1,
                "price",
            ),
        ];
        for (change, reason) in rejected {
            let mut req = good.clone();
            req.prices.push(req.prices[0].clone());
            change(&mut req.prices[1]);
            assert_rejected(&req, reason);
            assert_rejected(&req, "price list 1");
        }
    }

    #[test]
    fn rejects_too_many_gifts() {
        let cards = cards([5, 0, 0, 0]);
        let pack = commons_only(&cards, Normal);
        let packs = vec![gift(MOST_GIFTS, pack.clone()), buy(pack)];
        let mut req = request(&cards, packs, DustMode::Off);
        assert!(run(&req, 1, 1).is_ok());
        for for_sale in [false, true] {
            req.packs[0].for_sale = for_sale;
            req.packs[0].gift = MOST_GIFTS + 1;
            assert_rejected(&req, "more than 100000 gift packs");
        }
    }

    #[test]
    fn rejects_packs_that_nobody_can_open() {
        let cards = cards([5, 0, 0, 0]);
        let pack = commons_only(&cards, Normal);
        let mut req = request(&cards, vec![buy(pack.clone()), buy(pack)], DustMode::Off);
        req.packs[1].for_sale = false;
        assert_rejected(&req, "pack kind 1: neither free packs nor for sale");
        req.packs[1].gift = 1;
        assert!(run(&req, 1, 1).is_ok());
        req.packs[0] = req.packs[1].clone();
        assert_rejected(&req, "no pack to buy");
    }

    #[test]
    fn a_series_can_be_split() {
        let (cards, mut packs) = sets(&[[9, 7, 5, 4], [6, 5, 4, 3]]);
        packs[0].gift = 5;
        packs.push(gift(2, normal_pack(&cards)));
        let mut with_dust = request(&cards, packs, DustMode::ExtrasAndPremium);
        with_dust.rules.reroll = true;
        // Here the packs only give normal copies for upgrades.
        let packs = [0..25, 25..43].map(|numbers| {
            let rows = [Legendary, Epic].map(|rarity| drop(rarity, Normal, 0.4, 5));
            buy(FixedPack {
                cards: numbers.collect(),
                ..pack_of(&cards, rows.to_vec(), Normal, 0.2)
            })
        });
        let copies = |card: &Card| u64::from(card.rarity.max_copies());
        let price = |card: &Card| copies(card) * [360, 700, 1200, 1600][card.rarity as usize];
        let with_upgrades = upgrades(&cards, packs.to_vec(), cards.iter().map(price).sum());

        let mut with_upgrades = with_upgrades;
        for req in [&mut with_dust, &mut with_upgrades] {
            let kinds = req.packs.len();
            // The second currency has no price for the first kind.
            let mut unknown = price_list(&vec![(1, 100); kinds]);
            unknown.bundles[0] = None;
            req.prices = vec![price_list(&vec![(7, 999); kinds]), unknown];
        }
        // The last seed goes over the largest number.
        for seed in [0, 42, u64::MAX - 60] {
            for req in [&with_dust, &with_upgrades] {
                let whole = run(req, 100, seed).unwrap();
                let [first, second] =
                    [seed, seed.wrapping_add(50)].map(|seed| run(req, 50, seed).unwrap());
                assert_eq!(whole.packs, [first.packs, second.packs].concat());
                for (currency, costs) in whole.costs.iter().enumerate() {
                    let halves = [&first.costs[currency], &second.costs[currency]];
                    assert_eq!(*costs, halves.map(Vec::as_slice).concat());
                }
                assert_eq!(whole.costs.len(), 2);
                let both = first.by_kind.iter().zip(&second.by_kind);
                assert_eq!(whole.by_kind, both.map(|(a, b)| a + b).collect::<Vec<_>>());
            }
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
                openers[kind].open(&mut c, &req.rules, &mut rng, &mut ());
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
        for (gifts, bought) in [([4, 6], 10), ([1, 18], 1), ([19, 1], 0), ([25, 5], 0)] {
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
    fn free_and_bought_packs_of_one_kind() {
        // 20 packs are enough, and only the bought ones cost something.
        let cards = cards([49, 0, 0, 0]);
        for (free, bought) in [(0, 20), (1, 19), (19, 1), (20, 0), (25, 0)] {
            let mut kind = buy(commons_only(&cards, Normal));
            kind.gift = free;
            let mut req = request(&cards, vec![kind], DustMode::Off);
            req.prices = vec![price_list(&[(1, 100)])];
            let batch = run(&req, 7, 1).unwrap();
            assert_eq!(batch.packs, [bought; 7]);
            assert_eq!(batch.by_kind, [u64::from(free + bought) * 7]);
            assert_eq!(batch.costs, [[Some(u64::from(bought) * 100); 7]]);
        }
    }

    #[test]
    fn bought_packs_go_on_where_the_free_ones_stopped() {
        // The goal is ten new legendary cards. The first one comes within ten packs,
        // once, and each next one within 40.
        let cards = {
            let mut cards = cards([5, 0, 0, 10]);
            cards[..5].iter_mut().for_each(|card| card.wanted = 0);
            cards
        };
        let row = Drop {
            first_within: Some(10),
            ..drop(Legendary, Normal, 0.05, 40)
        };
        let pack = pack_of(&cards, vec![row], Normal, 0.0);
        let bought = |packs: Vec<PackKind>| {
            let batch = run(&request(&cards, packs, DustMode::Off), 20_000, 1).unwrap();
            batch.packs
        };

        // With the same random numbers ten free packs save ten packs in each trial,
        // so there are as many legendary cards as in one series of packs.
        let series = bought(vec![buy(pack.clone())]);
        let mut both = buy(pack.clone());
        both.gift = 10;
        assert!(series.iter().all(|&n| n > 10));
        let after_gifts: Vec<u32> = series.iter().map(|&n| n - 10).collect();
        assert_eq!(bought(vec![both]), after_gifts);

        // That is the mean of one pity timer: the first card and nine times 20 packs.
        let curve = PityCurve::fit(0.05, 40).unwrap();
        let (mut first, mut still_waits) = (0.0, 1.0);
        for n in 1..=10 {
            first += still_waits;
            still_waits *= 1.0 - curve.chance(n);
        }
        assert_close(mean(&series), first + 9.0 * 20.0, 0.5);

        // Two kinds of their own count the first limit twice.
        let apart = bought(vec![gift(10, pack.clone()), buy(pack)]);
        assert!(mean(&apart) < mean(&after_gifts) - 5.0, "{}", mean(&apart));
    }

    #[test]
    fn unreachable_goal_is_an_error() {
        // The last card is in no pack.
        for in_goal in [true, false] {
            let mut cards = cards([10, 0, 0, 0]);
            cards[..9]
                .iter_mut()
                .for_each(|card| card.wanted = u8::from(in_goal) * 2);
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
        // On sale it gives the missing copies, and the free packs of it open first.
        req.packs[1].for_sale = true;
        assert_eq!(run(&req, 3, 1).unwrap().packs, [2; 3]);
        req.packs[1].gift = 0;
        assert_eq!(run(&req, 3, 1).unwrap().packs, [4; 3]);
    }

    #[test]
    fn signature_goal_ignores_dust() {
        // Card 5 has a signature version, but no pack has the card.
        let mut cards = cards([4, 0, 0, 2]);
        cards[..5].iter_mut().for_each(|card| card.wanted = 0);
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
        cards[..5].iter_mut().for_each(|card| card.wanted = 0);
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
                |req| req.cards.iter_mut().for_each(|card| card.wanted = 0),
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
        check(&good, MOST_TRIALS + 1, "trials");
        // What -1 from JavaScript turns into.
        check(&good, u32::MAX, "trials");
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
            gift: 0,
            for_sale: true,
            opened_before: 0,
            waited: vec![],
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
        cards[..112].iter_mut().for_each(|card| card.wanted = 0);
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
    fn golden_goal_uses_every_golden_drop() {
        // Every second card is not in the goal.
        let packs = |counts, pack: fn(&[Card]) -> FixedPack, others_drop_golden| {
            let mut cards = cards(counts);
            for card in cards.iter_mut().step_by(2) {
                card.wanted = 0;
                card.pack_qualities[Golden as usize] = others_drop_golden;
            }
            let mut req = request(&cards, vec![buy(pack(&cards))], DustMode::Off);
            req.goal.quality = Golden;
            run(&req, 200, 1).unwrap().packs
        };
        let golden_commons = |cards: &[Card]| commons_only(cards, Golden);
        // The goal needs 20 copies.
        assert_eq!(packs([20, 0, 0, 0], golden_commons, false), [4; 200]);
        assert!(mean(&packs([20, 0, 0, 0], golden_commons, true)) > 6.0);

        let [goal_only, all] =
            [false, true].map(|golden| mean(&packs([20, 14, 10, 8], normal_pack, golden)));
        assert!(goal_only < all * 0.8, "{goal_only} {all}");
    }

    #[test]
    fn a_card_without_golden_copies_never_meets_a_golden_goal() {
        let mut cards = cards([6, 0, 0, 0]);
        cards[2].pack_qualities[Golden as usize] = false;
        let packs = vec![buy(commons_only(&cards, Golden))];
        for (dust, craftable) in [
            (DustMode::Off, true),
            (DustMode::Extras, false),
            (DustMode::Extras, true),
        ] {
            let mut req = request(&cards, packs.clone(), dust);
            req.goal.quality = Golden;
            req.cards[2].craftable = craftable;
            if dust == DustMode::Extras && craftable {
                assert!(run(&req, 20, 1).is_ok());
            } else {
                assert_unreachable(&req, 2);
            }
        }
    }

    #[test]
    fn signature_only_card_is_reachable() {
        let mut cards = cards([5, 0, 0, 3]);
        cards[..5].iter_mut().for_each(|card| card.wanted = 0);
        cards[5].pack_qualities = [false, false, true];
        let rows = Quality::ALL.map(|quality| drop(Legendary, quality, 0.4, 5));
        let with_rows = |rows: &[Drop], goal| {
            let packs = vec![buy(pack_of(&cards, rows.to_vec(), Normal, 0.0))];
            let mut req = request(&cards, packs, DustMode::Off);
            req.goal.quality = goal;
            req
        };
        for protection in PROTECTIONS {
            for goal in [Signature, Normal] {
                let mut req = with_rows(&rows, goal);
                req.rules.protection = protection;
                assert!(run(&req, 50, 1).is_ok(), "{goal:?} {protection:?}");
            }
        }
        // Without its row no copy comes, and a golden goal does not count it.
        assert_unreachable(&with_rows(&rows[..2], Normal), 1);
        assert_unreachable(&with_rows(&rows, Golden), 1);
    }

    #[test]
    fn a_signature_copy_drops_only_once() {
        // A common card with a signature version needs two copies.
        let mut cards = cards([6, 0, 0, 2]);
        cards[0].pack_qualities = [true; 3];
        cards[1..6].iter_mut().for_each(|card| card.wanted = 0);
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

    /// A golden goal of all cards, with upgrades and without a dust mode.
    fn upgrades(cards: &[Card], packs: Vec<PackKind>, starting_dust: u64) -> Request {
        let mut req = request(cards, packs, DustMode::Off);
        req.goal.quality = Golden;
        req.rules.golden_upgrade = true;
        req.starting_dust = starting_dust;
        req
    }

    #[test]
    fn starting_dust_upgrades_copies_that_are_still_to_come() {
        // An upgrade costs 360 dust, a golden copy without one 400.
        let mut cards = cards([10, 0, 0, 0]);
        let packs = vec![buy(commons_only(&cards, Normal))];
        let mut req = upgrades(&cards, packs.clone(), 20 * 360);
        assert_eq!(run(&req, 3, 1).unwrap().packs, [4; 3]);
        // With more dust some copies need no upgrade: 15 normal ones are enough.
        req.starting_dust = 15 * 360 + 5 * 400;
        assert_eq!(run(&req, 3, 1).unwrap().packs, [3; 3]);
        req.starting_dust = 20 * 400;
        assert_eq!(run(&req, 3, 1).unwrap().packs, [0; 3]);
        for (starting_dust, missing) in [(20 * 360 - 1, 1), (19 * 360 - 1, 2), (0, 20)] {
            req.starting_dust = starting_dust;
            assert_unreachable(&req, missing);
        }
        req.starting_dust = 20 * 360;
        req.rules.golden_upgrade = false;
        assert_unreachable(&req, 2);
        cards[0].craftable = false;
        assert_unreachable(&upgrades(&cards, packs, 20 * 360), 2);
    }

    #[test]
    fn only_cards_with_normal_copies_can_be_upgraded() {
        // The first pack gives golden common cards. It lists the epic ones, but has
        // no row for them. An upgrade costs 1200 dust, a golden copy 1600.
        let cards = cards([5, 0, 2, 0]);
        let first = buy(commons_only(&cards, Golden));
        let mut req = upgrades(&cards, vec![first], 4 * 1200);
        assert_unreachable(&req, 1);
        req.starting_dust = 4 * 1600;
        assert_eq!(run(&req, 3, 1).unwrap().packs, [2; 3]);
        // The second one gives normal epic cards.
        let drops = vec![drop(Epic, Normal, 0.9, 2)];
        req.packs.push(buy(pack_of(&cards, drops, Normal, 0.0)));
        req.starting_dust = 4 * 1200;
        let by_kind = run(&req, 1, 1).unwrap().by_kind;
        assert!(by_kind[0] == 2 && by_kind[1] >= 4, "{by_kind:?}");
        req.starting_dust = 4 * 1200 - 1;
        assert_unreachable(&req, 1);
    }

    #[test]
    fn a_card_without_normal_copies_costs_the_full_price() {
        // The pack gives nine cards for upgrades. The first one is only golden.
        let mut cards = cards([10, 0, 0, 0]);
        cards[0].pack_qualities[Normal as usize] = false;
        let packs = vec![buy(commons_only(&cards, Normal))];
        let mut req = upgrades(&cards, packs, 18 * 360 + 2 * 400);
        assert_eq!(run(&req, 3, 1).unwrap().packs, [4; 3]);
        req.starting_dust -= 1;
        assert_unreachable(&req, 1);
    }

    #[test]
    fn catch_up_packs_give_the_copies_for_upgrades() {
        let (cards, _) = sets(&[[49, 36, 27, 23]; 3]);
        let mut req = upgrades(&cards, vec![catch_up(&cards)], 0);
        // The dust for all upgrades, and almost enough to do without them.
        let mut last = u32::MAX;
        for starting_dust in [561_840, 600_000, 770_399, 770_400] {
            req.starting_dust = starting_dust;
            let batch = run(&req, 1, 1).unwrap();
            assert!(batch.packs[0] < last, "{starting_dust}: {:?}", batch.packs);
            last = batch.packs[0];
        }
        assert_eq!(last, 0);
        req.starting_dust = 561_839;
        assert_unreachable(&req, 1);
    }

    #[test]
    fn the_cheapest_upgrades_come_first() {
        // The goal needs 20 of 32 copies: those of cards 0 to 9. The five common
        // cards after them cannot be crafted, and the legendary ones cost more.
        let mut cards = cards([15, 0, 0, 2]);
        cards[10..15]
            .iter_mut()
            .for_each(|card| card.craftable = false);
        let commons = |first: u32| FixedPack {
            cards: (first..first + 5).collect(),
            ..commons_only(&cards, Normal)
        };
        let mut second = FixedPack {
            drops: vec![drop(Legendary, Normal, 0.1, 40)],
            ..commons(0)
        };
        second.cards.extend([15, 16]);
        let packs = [commons(10), second, commons(5)].map(buy).to_vec();
        let mut req = upgrades(&cards, packs, 20 * 360);
        req.goal.percent = 62;
        for seed in 0..50 {
            let by_kind = run(&req, 1, seed).unwrap().by_kind;
            assert!(
                by_kind[0] == 0 && by_kind[1] <= 3 && by_kind[2] == 2,
                "{by_kind:?}"
            );
        }
    }

    #[test]
    fn dust_is_worth_nothing_while_it_cannot_finish_the_goal() {
        // The first kind gives 25 dust in each pack. Only the second one has
        // the card that cannot be crafted, among 100 others.
        let mut cards = cards([105, 0, 0, 0]);
        for card in &mut cards[..104] {
            card.wanted = 0;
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
        cards.iter_mut().for_each(|card| card.wanted = 0);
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

    /// Only the first rare card is in the goal, and it cannot be crafted.
    fn needs_a_rare(counts: [usize; 4]) -> Vec<Card> {
        let mut cards = cards(counts);
        cards.iter_mut().for_each(|card| card.wanted = 0);
        cards[counts[0]] = Card {
            craftable: false,
            ..card(Rare, [0; 3])
        };
        cards
    }

    fn assert_rejected(req: &Request, reason: &str) {
        match run(req, 1, 1) {
            Err(EngineError::InvalidRequest(message)) => {
                assert!(message.contains(reason), "{message}");
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn a_catch_up_pack_must_be_able_to_give_a_rare() {
        // An epic card in every fifth is always the better one that a pack of five
        // needs.
        let one_card = ([4, 4, 4, 0], 1, [1.0, 1.0, 0.0]);
        let official = ([12, 12, 12, 0], 3, [17.0, 25.0, 32.0]);
        for (counts, slots, [cap, base, slope]) in [one_card, official] {
            let cards = needs_a_rare(counts);
            let slot = |first: usize| (first..cards.len()).step_by(slots).map(|n| n as u32);
            let with = |average, max_gap, rare_share| {
                let pack = CatchUpPack {
                    slots: (0..slots).map(|first| slot(first).collect()).collect(),
                    drops: vec![drop(Epic, Normal, average, max_gap)],
                    cap,
                    base,
                    slope,
                    rare_share,
                };
                let kind = PackKind {
                    content: PackContent::CatchUp(pack),
                    ..buy(commons_only(&cards, Normal))
                };
                request(&cards, vec![kind], DustMode::Off)
            };
            assert_rejected(&with(0.4, 5, 0.0), "rare_share");
            assert!(run(&with(0.2, 10, 0.0), 20, 1).is_ok());
            assert!(run(&with(0.4, 5, 0.1), 20, 1).is_ok());
        }
    }

    #[test]
    fn rows_must_leave_a_place_for_each_other() {
        // Two rows fill every card of a Catch-Up pack, ten rows a normal pack.
        let mut cards = needs_a_rare([4, 4, 4, 4]);
        cards
            .iter_mut()
            .for_each(|card| card.pack_qualities = [true; 3]);
        let mut catch_up = catch_up(&cards[..15]);
        let PackContent::CatchUp(pack) = &mut catch_up.content else {
            unreachable!()
        };
        pack.slots = vec![(0..16).collect()];
        pack.drops = [Legendary, Epic, Rare]
            .map(|rarity| drop(rarity, Normal, 0.67, 2))
            .to_vec();
        pack.rare_share = 0.0;
        assert_rejected(&request(&cards, vec![catch_up], DustMode::Off), "places");

        let rows = [Legendary, Epic, Common, Rare]
            .into_iter()
            .flat_map(|rarity| {
                let row = move |quality| drop(rarity, quality, 0.67, 2);
                Quality::ALL.map(row)
            });
        // The last one is the normal rare card.
        let drops = rows.take(10).collect();
        let pack = buy(pack_of(&cards, drops, Golden, 0.0));
        assert_rejected(&request(&cards, vec![pack], DustMode::Off), "places");
    }

    #[test]
    fn a_guaranteed_rare_may_never_come() {
        // Six rows that each give a card in at least every second pack always
        // leave one in the next, so the pack never needs the guarantee.
        let mut cards = cards([2, 2, 2, 2]);
        for card in &mut cards {
            card.wanted = u8::from(card.rarity == Rare) * 2;
            card.pack_qualities = [true; 3];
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
        cards.iter_mut().for_each(|card| card.wanted = 0);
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
            card.wanted = card.rarity.max_copies();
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
    fn a_card_waits_only_for_those_that_drop_in_the_same_quality() {
        let with_others = |dust, others: [[bool; 3]; 2]| {
            let mut req = golden_legendary([1, 0, 0], dust);
            for (card, pack_qualities) in req.cards[6..].iter_mut().zip(others) {
                card.pack_qualities = pack_qualities;
            }
            req
        };
        let (normal, golden, both) = ([true, false, true], [false, true, true], [true; 3]);
        // The other two are always dusted, or only their golden copies are.
        for (dust, others, is_reachable) in [
            (DustMode::OutsideGoal, [normal, normal], true),
            (DustMode::OutsideGoal, [normal, both], false),
            (DustMode::OutsideGoal, [golden, normal], false),
            (DustMode::ExtrasAndPremium, [normal, both], true),
            (DustMode::ExtrasAndPremium, [both, golden], false),
        ] {
            let req = with_others(dust, others);
            if is_reachable {
                assert!(run(&req, 50, 1).is_ok(), "{dust:?} {others:?}");
            } else {
                assert_unreachable(&req, 1);
            }
        }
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
        // Normal copies of the first card would allow upgrades, but they are extra
        // and dusted at once. It is no use to wait for them.
        req.rules.golden_upgrade = true;
        req.cards[0] = Card {
            locked: 2,
            ..card(Common, [0; 3])
        };
        assert_unreachable(&req, 1);
    }

    /// The check before the first trial must see it.
    fn assert_unreachable_at_once(req: &Request) {
        let expected = Some(EngineError::Unreachable { missing_copies: 1 });
        assert_eq!(prepare(req).err(), expected, "{req:?}");
    }

    /// Golden packs with common cards outside the goal and with five legendary ones.
    /// The last of these comes only as a normal copy, so it needs a reroll of an
    /// extra one. The player owns a normal copy of the first `owned`.
    fn needs_a_reroll(owned: usize) -> Request {
        let mut cards = cards([5, 0, 0, 5]);
        cards[..5].iter_mut().for_each(|card| card.wanted = 0);
        cards[5..5 + owned]
            .iter_mut()
            .for_each(|card| card.owned = [1, 0, 0]);
        cards[9].pack_qualities = [true, false, false];
        let packs = vec![buy(legendary_row(&cards, Golden))];
        let mut req = request(&cards, packs, DustMode::Off);
        req.rules.reroll = true;
        req
    }

    /// A pack with all of the cards. Legendary ones are frequent.
    fn legendary_row(cards: &[Card], quality: Quality) -> FixedPack {
        let filler = quality.min(Golden);
        pack_of(cards, vec![drop(Legendary, quality, 0.5, 4)], filler, 0.0)
    }

    #[test]
    fn a_reroll_gives_a_card_that_no_pack_gives() {
        for protection in PROTECTIONS {
            for goal in [Normal, Golden] {
                let mut req = needs_a_reroll(4);
                req.rules.protection = protection;
                req.goal.quality = goal;
                // A golden goal upgrades the normal copy. This takes 1600 dust.
                req.rules.golden_upgrade = true;
                req.starting_dust = if goal == Golden { 1_600 } else { 0 };
                req.cards[..9]
                    .iter_mut()
                    .for_each(|card| card.craftable = false);
                assert!(run(&req, 200, 1).is_ok(), "{protection:?} {goal:?}");

                let without = |change: fn(&mut Request)| {
                    let mut req = req.clone();
                    change(&mut req);
                    assert_unreachable_at_once(&req);
                };
                without(|req| req.rules.reroll = false);
                without(|req| req.cards.iter_mut().for_each(|card| card.owned = [0; 3]));
                // A copy of a card from another pack does not help.
                without(|req| {
                    req.cards.iter_mut().for_each(|card| card.owned = [0; 3]);
                    req.cards.push(Card {
                        wanted: 0,
                        ..card(Legendary, [1, 0, 0])
                    });
                });
                if goal == Golden {
                    // A collected signature copy makes the card complete.
                    without(|req| req.cards[9].owned = [0, 0, 1]);
                }
            }
        }
    }

    #[test]
    fn a_reroll_needs_a_better_copy_that_stays() {
        // The last two modes dust golden copies at once, and signature copies too if
        // the rules allow it.
        for (dust, quality, signature_dust, is_reachable) in [
            (DustMode::Extras, Golden, true, true),
            (DustMode::ExtrasAndPremium, Golden, true, false),
            (DustMode::ExtrasAndPremium, Signature, true, false),
            (DustMode::ExtrasAndPremium, Signature, false, true),
            (DustMode::OutsideGoal, Golden, true, false),
        ] {
            let mut req = needs_a_reroll(4);
            req.packs = vec![buy(legendary_row(&req.cards, quality))];
            req.dust = dust;
            req.rules.signature_dust = signature_dust;
            req.cards.iter_mut().for_each(|card| card.craftable = false);
            if is_reachable {
                assert!(run(&req, 50, 1).is_ok(), "{dust:?} {quality:?}");
            } else {
                assert_unreachable_at_once(&req);
            }
        }

        // The locked copy of one card is enough, so the player never owns another
        // one. With the protection of 2017 all golden copies are of this card.
        let mut req = needs_a_reroll(3);
        req.dust = DustMode::Extras;
        req.cards[8].locked = 1;
        req.cards.iter_mut().for_each(|card| card.craftable = false);
        assert!(run(&req, 50, 1).is_ok());
        req.rules.protection = Protection::Legendary;
        assert_unreachable_at_once(&req);
    }

    #[test]
    fn a_trial_gives_up_when_no_reroll_is_left() {
        // Two cards need a reroll, but there is only one normal copy for them.
        let mut req = needs_a_reroll(1);
        req.cards[8].pack_qualities[Golden as usize] = false;
        for protection in PROTECTIONS {
            req.rules.protection = protection;
            assert!(prepare(&req).is_ok());
            assert_unreachable(&req, 1);
        }
        // Another one is enough.
        req.cards[6].owned = [1, 0, 0];
        for protection in PROTECTIONS {
            req.rules.protection = protection;
            assert!(run(&req, 200, 1).is_ok(), "{protection:?}");
        }
    }

    #[test]
    fn another_pack_gives_the_copy_for_a_reroll() {
        // The player starts from zero. The second pack gives normal copies of two
        // legendary cards, but not of the last one.
        let mut req = needs_a_reroll(0);
        req.packs.push(buy(legendary_row(&req.cards[..7], Normal)));
        for only_the_last in [false, true] {
            if only_the_last {
                req.cards[..9].iter_mut().for_each(|card| card.wanted = 0);
            }
            for protection in PROTECTIONS {
                req.rules.protection = protection;
                for seed in 0..50 {
                    let by_kind = run(&req, 1, seed).unwrap().by_kind;
                    assert!(by_kind.iter().all(|&n| n > 0), "{by_kind:?}");
                }
            }
        }
        // Nobody buys it for a copy that the player has.
        let mut with_copy = req.clone();
        with_copy.cards[6].owned = [1, 0, 0];
        assert_eq!(run(&with_copy, 50, 1).unwrap().by_kind[1], 0);
        // Locked copies of the two are enough, so new normal ones are dusted.
        req.dust = DustMode::Extras;
        req.cards[9].craftable = false;
        req.cards[5].locked = 1;
        assert!(run(&req, 50, 1).is_ok());
        req.cards[6].locked = 1;
        assert_unreachable_at_once(&req);
    }

    #[test]
    fn one_reroll_can_lead_to_another() {
        // Only the second pack turns over the copy that the player has. It becomes
        // card 8, and the first pack turns this one into card 9.
        let mut req = needs_a_reroll(1);
        req.cards[..9].iter_mut().for_each(|card| card.wanted = 0);
        req.cards[8].pack_qualities[Signature as usize] = false;
        let with_legendary = |numbers: [u32; 2], quality| {
            let mut pack = legendary_row(&req.cards, quality);
            pack.cards.truncate(5);
            pack.cards.extend(numbers);
            buy(pack)
        };
        req.packs = vec![
            with_legendary([8, 9], Golden),
            with_legendary([5, 8], Signature),
        ];
        for protection in PROTECTIONS {
            req.rules.protection = protection;
            for seed in 0..50 {
                let by_kind = run(&req, 1, seed).unwrap().by_kind;
                assert!(by_kind.iter().all(|&n| n > 0), "{by_kind:?}");
            }
        }
        // The locked copy of card 8 is enough, so the normal one is dusted.
        req.dust = DustMode::Extras;
        req.cards[9].craftable = false;
        assert!(run(&req, 50, 1).is_ok());
        req.cards[8].locked = 1;
        assert_unreachable_at_once(&req);
    }

    #[test]
    fn rerolls_finish_a_set_with_golden_packs() {
        // The player owns every second card, but not the two without a golden copy.
        let mut cards = cards([49, 36, 27, 23]);
        for card in cards.iter_mut().step_by(2) {
            card.owned = [card.rarity.max_copies(), 0, 0];
        }
        for number in [113, 133] {
            cards[number].pack_qualities[Golden as usize] = false;
        }
        let drops = vec![
            drop(Legendary, Golden, 0.056, 40),
            drop(Epic, Golden, 0.224, 10),
        ];
        let packs = vec![buy(pack_of(&cards, drops, Golden, 0.0986))];
        let mut req = request(&cards, packs, DustMode::Off);
        req.rules.reroll = true;
        let [packs, by_hand] = [mean_packs(&req, 300), round_robin(&req, 300)];
        assert_close(packs, by_hand, by_hand * 0.1);
    }

    #[test]
    fn a_trial_gives_up_after_too_many_cards() {
        // Protection makes 20 packs exactly enough, and three of them are gifts.
        let cards = cards([49, 0, 0, 0]);
        let req = request(
            &cards,
            vec![
                gift(3, commons_only(&cards, Normal)),
                buy(commons_only(&cards, Normal)),
            ],
            DustMode::Off,
        );
        assert_eq!(run_with_limit(&req, 5, 1, 81).unwrap().packs, [17; 5]);
        let missing_copies = 98 - 19 * 5;
        let result = run_with_limit(&req, 5, 1, 80);
        assert_eq!(result, Err(EngineError::Unreachable { missing_copies }));
        // Dust for one common card leaves one copy less to get.
        let with_dust = Request {
            starting_dust: 79,
            ..req.clone()
        };
        let missing_copies = missing_copies - 1;
        let result = run_with_limit(&with_dust, 5, 1, 80);
        assert_eq!(result, Err(EngineError::Unreachable { missing_copies }));

        // The chance of the rare card is above 0, but too low to wait for it.
        let mut cards = needs_a_rare([4, 4, 4, 4]);
        cards
            .iter_mut()
            .for_each(|card| card.pack_qualities = [true; 3]);
        let rows = [Legendary, Epic].into_iter().flat_map(|rarity| {
            let row = move |quality| drop(rarity, quality, 0.67, 2);
            Quality::ALL.map(row)
        });
        let pack = buy(pack_of(&cards, rows.collect(), Normal, 1e-12));
        let req = request(&cards, vec![pack], DustMode::Off);
        let result = run_with_limit(&req, 1, 1, 50_000);
        assert_eq!(result, Err(EngineError::Unreachable { missing_copies: 2 }));
    }

    #[test]
    fn every_trial_ends() {
        let mut rng = Rng::new(1);
        let (mut finished, mut unreachable, mut rejected) = (0, 0, 0);
        for round in 0..6_000 {
            let req = random_request(&mut rng);
            // Without a limit, so that a trial that waits for nothing never ends.
            match run_with_limit(&req, 3, round, usize::MAX) {
                Ok(_) => finished += 1,
                Err(EngineError::Unreachable { missing_copies }) => {
                    assert!(missing_copies > 0);
                    if prepare(&req).is_err() {
                        unreachable += 1;
                        assert_never_finishes(&req, missing_copies);
                    } else {
                        // The extra copies for rerolls ran out during a trial. Without
                        // rerolls only a gift could do that, and none does here.
                        assert!(req.rules.reroll, "{req:?}");
                    }
                }
                Err(EngineError::InvalidRequest(reason)) => {
                    let is_expected = ["places", "rare_share"].iter().any(|s| reason.contains(s));
                    assert!(is_expected, "{reason}: {req:?}");
                    rejected += 1;
                }
            }
        }
        let counts = [finished, unreachable, rejected];
        assert!(counts.iter().all(|&n| n > 1_000), "{counts:?}");
    }

    /// Copies of the goal that are missing after the dust is spent.
    fn missing_after_crafting(c: &Collection, cards: &[Card]) -> u32 {
        let numbers = 0..cards.len() as u32;
        let mut prices: Vec<u64> = numbers.flat_map(|card| c.craft_prices(card, 0)).collect();
        prices.sort_unstable();
        let mut dust = c.dust();
        let can_pay = |&price: &u64| {
            let is_enough = price <= dust;
            dust = dust.saturating_sub(price);
            is_enough
        };
        let crafted = prices.into_iter().take_while(can_pay).count();
        c.missing_copies().saturating_sub(crafted as u32)
    }

    /// Opens a lot of packs of all kinds in turn. It never finishes the goal, and
    /// without a dust mode and rerolls it comes as close as `missing_copies` says.
    fn assert_never_finishes(req: &Request, missing_copies: u32) {
        // A card that may drop only before another one that is always dusted is
        // possible but not certain.
        if req.rules.protection == Protection::Legendary && req.dust != DustMode::Off {
            return;
        }
        // `missing_copies` does not count how many copies there are for rerolls.
        let is_exact = req.dust == DustMode::Off && !req.rules.reroll;
        let bought = req.packs.iter().filter(|kind| kind.for_sale);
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
        let mut is_as_close = false;
        for round in 0..100_000 {
            if round >= 500 && is_as_close {
                return;
            }
            for opener in &mut openers {
                opener.open(&mut c, rules, &mut rng, &mut ());
                assert!(!c.is_done(), "{req:?}");
            }
            is_as_close = !is_exact || missing_after_crafting(&c, cards) == missing_copies;
        }
        panic!("{missing_copies} of {c:?}: {req:?}");
    }
}
