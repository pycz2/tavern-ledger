//! Which pack to open next. Other than `Choice`, which has to decide within a
//! moment, this looks at many packs in a row, so the pity timers count too.

use serde::{Deserialize, Serialize};

use crate::collection::Collection;
use crate::rng::{Rng, splitmix64};
use crate::sim::{MOST_TRIALS, Observer, PackOpener, prepare_any};
use crate::types::{EngineError, Quality, Rarity, Request, invalid};

/// The player can stop after so many packs of one kind. Single packs say little:
/// luck makes them look better or worse than they are.
const STOPS: [u32; 3] = [5, 10, 20];

/// The next pack alone is opened so many times more in every trial: a single card of
/// the goal can come once in a thousand packs.
const TRIES: u32 = 8;

/// A trial for a kind of packs that gives no legendary cards has to end too.
const MOST_PACKS: u32 = 40;

/// What `trials` trials say about the packs of a request. The sums of several
/// parts of a series add up to those of the whole series.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Advice {
    pub trials: u32,
    /// `Collection::missing_copies` before the first pack.
    pub missing_copies: u32,
    /// The dust from the start and for the copies that the mode gives up at once.
    pub dust: u64,
    /// What the missing copies cost. `None` if too few of them can be crafted.
    pub craft_cost: Option<u64>,
    /// Whether `Stop::gain` is dust. If dust cannot finish the goal, it is the number
    /// of copies.
    pub is_dust: bool,
    /// The cards and the dust are enough. If not, it can still be that no kind helps.
    pub is_reached: bool,
    /// One for each kind of the request, the gifts too.
    pub prospects: Vec<Prospect>,
}

/// What packs of one kind bring if the player opens only them.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prospect {
    /// Ways to go on: until the next legendary card, and for 5, 10 and 20 packs. All
    /// of them end earlier if the goal is reached. The best way to go on has the
    /// highest gain per pack.
    pub stops: Vec<Stop>,
    /// The next pack alone: how many times it was opened, how many of these packs had a
    /// copy for the goal, and the copies and the dust of all of them.
    pub tries: u32,
    pub helpful: u32,
    pub copies: u64,
    pub dust: u64,
}

/// Sums over the trials.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stop {
    /// How much closer the goal is, and never more than what was missing.
    pub gain: i64,
    pub packs: u64,
}

/// Opens many packs of each kind in a row, every time from the collection of the
/// request. Trial `i` depends only on `seed + i`, as in `run`. The goal may be out of
/// reach.
pub fn advise(req: &Request, trials: u32, seed: u64) -> Result<Advice, EngineError> {
    if trials == 0 || trials > MOST_TRIALS {
        return invalid(format!(
            "the number of trials must be from 1 to {MOST_TRIALS}"
        ));
    }
    let (openers, start, _) = prepare_any(req)?;
    let is_dust = start.can_dust_finish();
    let mut observer = Recent {
        req,
        cards: Vec::new(),
        has_legendary: false,
    };
    let mut c = start.clone();
    let mut prospects = Vec::new();
    for mut opener in openers {
        let mut prospect = Prospect {
            stops: vec![Stop::default(); STOPS.len() + 1],
            ..Prospect::default()
        };
        for i in 0..trials {
            let mut rng = Rng::new(splitmix64(seed.wrapping_add(u64::from(i))));
            opener.reset();
            opener.guess_start(&mut rng);
            go_on(
                &mut prospect,
                &mut opener,
                (&mut c, &start),
                is_dust,
                &mut rng,
                &mut observer,
            );
            c.undo(&start, &observer.cards);
            observer.cards.clear();
            // A finished goal has nothing to wait for.
            for _ in 0..if start.is_done() { 0 } else { TRIES } {
                opener.reset();
                opener.guess_start(&mut rng);
                opener.open(&mut c, &req.rules, &mut rng, &mut observer);
                let copies = start.missing_copies() - c.missing_copies();
                prospect.tries += 1;
                prospect.helpful += u32::from(copies > 0);
                prospect.copies += u64::from(copies);
                prospect.dust += c.dust() - start.dust();
                c.undo(&start, &observer.cards);
                observer.cards.clear();
            }
        }
        prospects.push(prospect);
    }
    Ok(Advice {
        trials,
        missing_copies: start.missing_copies(),
        dust: start.dust(),
        craft_cost: start.craft_cost(),
        is_dust,
        is_reached: start.is_done(),
        prospects,
    })
}

/// One trial. `c` is a copy of `start`.
fn go_on(
    prospect: &mut Prospect,
    opener: &mut PackOpener,
    (c, start): (&mut Collection, &Collection),
    is_dust: bool,
    rng: &mut Rng,
    observer: &mut Recent,
) {
    let missing = distance(start, is_dust);
    let gain = |c: &Collection| missing - distance(c, is_dust).max(0);
    let mut had_legendary = false;
    let mut packs = 0;
    while !c.is_done() && packs < MOST_PACKS {
        observer.has_legendary = false;
        opener.open(c, &observer.req.rules, rng, observer);
        packs += 1;
        let is_last = c.is_done() || packs == MOST_PACKS;
        let (to_legendary, fixed) = prospect.stops.split_first_mut().unwrap();
        if !had_legendary && (observer.has_legendary || is_last) {
            had_legendary = true;
            to_legendary.gain += gain(c);
            to_legendary.packs += u64::from(packs);
        }
        for (stop, most) in fixed.iter_mut().zip(STOPS) {
            if packs == most || (is_last && packs < most) {
                stop.gain += gain(c);
                stop.packs += u64::from(packs);
            }
        }
        if had_legendary && packs >= STOPS[STOPS.len() - 1] {
            break;
        }
    }
}

/// How far the goal is: the dust that the player still needs, or the copies if dust
/// cannot finish the goal.
fn distance(c: &Collection, is_dust: bool) -> i64 {
    match c.craft_cost() {
        Some(cost) if is_dust => cost as i64 - c.dust() as i64,
        _ => i64::from(c.missing_copies()),
    }
}

/// The cards since the start of a trial.
struct Recent<'a> {
    req: &'a Request,
    cards: Vec<u32>,
    has_legendary: bool,
}

impl Observer for Recent<'_> {
    fn opened(&mut self, cards: &[(u32, Quality)], _: &Collection) {
        for &(card, _) in cards {
            self.cards.push(card);
            let rarity = self.req.cards[card as usize].rarity;
            self.has_legendary |= rarity == Rarity::Legendary;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_utils::{
        assert_close, buy, cards, collection, drop, gift, normal_pack, pack_of, random_request,
        request,
    };
    use crate::types::{DustMode, FixedPack, PackKind, Waited};
    use Quality::{Golden, Normal};
    use Rarity::{Common, Epic, Legendary};

    /// A set of a usual size.
    const SET: [usize; 4] = [49, 36, 27, 23];
    const CARDS_IN_SET: u32 = 135;

    /// So many equal sets with a normal pack for each.
    fn sets(count: u32) -> Request {
        let set = cards(SET);
        let pack = |i: u32| FixedPack {
            cards: (i * CARDS_IN_SET..(i + 1) * CARDS_IN_SET).collect(),
            ..normal_pack(&set)
        };
        let packs = (0..count).map(|i| buy(pack(i))).collect();
        request(
            &vec![set.clone(); count as usize].concat(),
            packs,
            DustMode::Extras,
        )
    }

    fn worth(prospect: &Prospect) -> f64 {
        let per_pack = |stop: &Stop| stop.gain as f64 / stop.packs as f64;
        prospect.stops.iter().map(per_pack).fold(0.0, f64::max)
    }

    fn order(req: &Request, trials: u32) -> Vec<usize> {
        let worths: Vec<f64> = advise(req, trials, 1)
            .unwrap()
            .prospects
            .iter()
            .map(worth)
            .collect();
        let mut order: Vec<usize> = (0..worths.len()).collect();
        order.sort_by(|&a, &b| worths[b].total_cmp(&worths[a]));
        order
    }

    fn counted(count: u32) -> Vec<Waited> {
        let is_exact = true;
        let row = |i| Waited {
            count: if i == 2 { count } else { 0 },
            is_exact,
        };
        (0..7).map(row).collect()
    }

    #[test]
    fn undo_brings_back_the_start() {
        let mut rng = Rng::new(1);
        for _ in 0..300 {
            let req = random_request(&mut rng);
            let Ok((mut openers, start, _)) = prepare_any(&req) else {
                continue;
            };
            let mut observer = Recent {
                req: &req,
                cards: vec![],
                has_legendary: false,
            };
            let mut c = start.clone();
            for opener in &mut openers {
                for _ in 0..rng.below(20) {
                    opener.open(&mut c, &req.rules, &mut rng, &mut observer);
                }
                c.undo(&start, &observer.cards);
                assert_eq!(format!("{c:?}"), format!("{start:?}"));
                observer.cards.clear();
                opener.reset();
            }
        }
    }

    #[test]
    fn parts_of_a_series_add_up() {
        let mut req = sets(2);
        req.cards[..70]
            .iter_mut()
            .for_each(|card| card.owned[0] = 1);
        req.packs[0].opened_before = 10;
        let [whole, first, second] =
            [(60, 5), (20, 5), (40, 25)].map(|(trials, seed)| advise(&req, trials, seed).unwrap());
        for (i, prospect) in whole.prospects.iter().enumerate() {
            let [first, second] = [&first.prospects[i], &second.prospects[i]];
            assert_eq!(prospect.tries, first.tries + second.tries);
            assert_eq!(prospect.helpful, first.helpful + second.helpful);
            assert_eq!(prospect.copies, first.copies + second.copies);
            assert_eq!(prospect.dust, first.dust + second.dust);
            for (s, stop) in prospect.stops.iter().enumerate() {
                assert_eq!(stop.gain, first.stops[s].gain + second.stops[s].gain);
                assert_eq!(stop.packs, first.stops[s].packs + second.stops[s].packs);
            }
        }
        assert_eq!(whole.prospects[0].stops.len(), 4);
    }

    #[test]
    fn exact_gain_of_common_cards() {
        // Ten cards that the player lacks, five in each pack: two packs give one copy
        // of each, and two more complete them.
        let cards = cards([10, 0, 0, 0]);
        let pack = pack_of(&cards, vec![], Normal, 0.0);
        for (dust, gain, is_dust) in [(DustMode::Off, 20, false), (DustMode::Extras, 800, true)] {
            let req = request(&cards, vec![buy(pack.clone())], dust);
            let advice = advise(&req, 10, 1).unwrap();
            assert_eq!(advice.is_dust, is_dust);
            assert_eq!((advice.missing_copies, advice.dust), (20, 0));
            assert_eq!(advice.craft_cost, Some(800));
            assert!(!advice.is_reached);
            let prospect = &advice.prospects[0];
            assert_eq!((prospect.tries, prospect.helpful), (10 * TRIES, 10 * TRIES));
            assert_eq!((prospect.copies, prospect.dust), (50 * u64::from(TRIES), 0));
            // The goal is reached after four packs, so all ways to go on end there.
            let stop = Stop {
                gain: gain * 10,
                packs: 40,
            };
            assert_eq!(prospect.stops, [stop; 4]);
        }
    }

    #[test]
    fn a_finished_goal_needs_no_pack() {
        let cards = cards([10, 0, 0, 0]);
        let mut req = request(
            &cards,
            vec![buy(pack_of(&cards, vec![], Normal, 0.0))],
            DustMode::Extras,
        );
        req.starting_dust = 800;
        let advice = advise(&req, 10, 1).unwrap();
        assert_eq!((advice.missing_copies, advice.is_reached), (20, true));
        assert_eq!(advice.prospects[0].stops, [Stop::default(); 4]);
        assert_eq!(advice.prospects[0].tries, 0);
    }

    #[test]
    fn a_goal_out_of_reach_still_gets_advice() {
        let mut req = sets(2);
        // Nobody can get this card.
        req.cards[0].craftable = false;
        req.packs.iter_mut().for_each(|kind| {
            let crate::types::PackContent::Fixed(pack) = &mut kind.content else {
                unreachable!()
            };
            pack.cards.retain(|&card| card != 0);
        });
        req.cards[CARDS_IN_SET as usize..]
            .iter_mut()
            .for_each(|card| card.owned[0] = card.rarity.max_copies());
        assert!(crate::sim::run(&req, 1, 1).is_err());
        let advice = advise(&req, 50, 1).unwrap();
        assert!(!advice.is_dust);
        assert!(worth(&advice.prospects[0]) > 0.0);
        assert_eq!(worth(&advice.prospects[1]), 0.0);
        assert!(!advice.is_reached);
    }

    #[test]
    fn rejects_bad_numbers() {
        let mut req = sets(1);
        for trials in [0, MOST_TRIALS + 1] {
            assert!(matches!(
                advise(&req, trials, 1),
                Err(EngineError::InvalidRequest(_))
            ));
        }
        req.packs[0].waited = counted(3)[..2].to_vec();
        let Err(EngineError::InvalidRequest(reason)) = advise(&req, 1, 1) else {
            panic!("two timers for seven rows");
        };
        assert!(reason.contains("2 pity timers for 7 drop rows"), "{reason}");
    }

    #[test]
    fn the_pity_timer_goes_on() {
        let set = cards(SET);
        let req = |waited: u32| {
            let kind = PackKind {
                opened_before: 10,
                waited: counted(waited),
                ..buy(normal_pack(&set))
            };
            request(&set, vec![kind], DustMode::Extras)
        };
        let packs_to_legendary = |waited| {
            let stop = advise(&req(waited), 2_000, 1).unwrap().prospects[0].stops[0];
            stop.packs as f64 / 2_000.0
        };
        assert_eq!(packs_to_legendary(39), 1.0);
        // Who has counted more packs than possible made a mistake.
        assert_eq!(packs_to_legendary(400), 1.0);
        assert!(packs_to_legendary(30) < packs_to_legendary(10));
        // `run` goes on with the timers too.
        let mean = |waited| {
            let packs = crate::sim::run(&req(waited), 500, 1).unwrap().packs;
            packs.iter().sum::<u32>() as f64 / 500.0
        };
        assert!(mean(39) < mean(0));
    }

    #[test]
    fn an_unknown_pity_timer_gives_the_average() {
        let set = cards([5, 0, 5, 0]);
        let row = drop(Epic, Normal, 0.21, 10);
        let known = |count, is_exact| {
            let kind = PackKind {
                opened_before: 1,
                waited: vec![Waited { count, is_exact }],
                ..buy(pack_of(&set, vec![row.clone()], Normal, 0.0))
            };
            let req = request(&set, vec![kind], DustMode::Off);
            let (mut openers, start, _) = prepare_any(&req).unwrap();
            let mut rng = Rng::new(1);
            let mut epics = 0;
            for _ in 0..100_000 {
                openers[0].reset();
                openers[0].guess_start(&mut rng);
                let mut c = start.clone();
                let mut observer = Recent {
                    req: &req,
                    cards: vec![],
                    has_legendary: false,
                };
                openers[0].open(&mut c, &req.rules, &mut rng, &mut observer);
                epics += observer.cards.iter().filter(|&&card| card >= 5).count();
            }
            epics as f64 / 100_000.0
        };
        assert_close(known(0, false), 0.21, 0.004);
        assert!(known(0, true) < 0.15);
        // With nine empty packs behind there is nothing to guess.
        assert_eq!([known(9, false), known(9, true)], [1.0, 1.0]);
        // Five empty packs at least are better than five exactly.
        assert!(known(5, false) > known(5, true) + 0.02);
    }

    #[test]
    fn the_first_ten_packs_of_a_set_come_first() {
        // The same cards are missing in both sets, but only the second one still has
        // the certain legendary card.
        let mut req = sets(2);
        req.packs[0].opened_before = 1;
        assert_eq!(order(&req, 1_000), [1, 0]);
        // With nearly all packs to the next legendary card behind, the first is better.
        req.packs[0].waited = counted(38);
        assert_eq!(order(&req, 1_000), [0, 1]);
    }

    #[test]
    fn sets_with_more_missing_cards_come_first() {
        let mut req = sets(3);
        req.packs.iter_mut().for_each(|kind| kind.opened_before = 1);
        for (i, card) in req.cards.iter_mut().enumerate() {
            let owned = [2, 0, 1][i / CARDS_IN_SET as usize];
            card.owned[0] = owned.min(card.rarity.max_copies());
        }
        for dust in DustMode::ALL {
            req.dust = dust;
            assert_eq!(order(&req, 300)[0], 1, "{dust:?}");
        }
        // Gifts are compared too.
        req.packs.push(gift(1, normal_pack(&cards(SET))));
        assert_eq!(advise(&req, 1, 1).unwrap().prospects.len(), 4);
    }

    #[test]
    fn only_the_wanted_cards_count() {
        // The goal is one copy of one legendary card of the second set.
        let mut req = sets(2);
        req.cards.iter_mut().for_each(|card| card.wanted = 0);
        req.cards.last_mut().unwrap().wanted = 1;
        for dust in DustMode::ALL {
            req.dust = dust;
            let advice = advise(&req, 2_000, 1).unwrap();
            assert_eq!(advice.missing_copies, 1);
            assert_eq!(advice.prospects[0].copies, 0);
            assert!(
                worth(&advice.prospects[1]) > worth(&advice.prospects[0]),
                "{dust:?}"
            );
        }
        let start = collection(&req.cards, &req.rules, DustMode::Off);
        assert_eq!(start.missing_copies(), 1);
        assert_eq!(req.cards[0].rarity, Common);
        assert_eq!(req.cards.last().unwrap().rarity, Legendary);
        assert!(req.cards[0].pack_qualities[Golden as usize]);
    }
}
