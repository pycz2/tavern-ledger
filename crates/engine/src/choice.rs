//! Which pack to buy next.

use crate::catchup::{FEWEST_CARDS, MOST_CARDS, slot_size};
use crate::collection::{Collection, Gain};
use crate::market::Market;
use crate::pool::{NEVER, place_in_queue};
use crate::types::{DustMode, Quality, Rarity};

/// Compares the packs on sale by what their cards bring on average. The state of
/// the collection counts, the pity timers do not.
///
/// A new copy for the goal is worth its craft cost, and the copies that the
/// player gives up are worth their dust. While dust cannot finish the goal, only
/// new copies for the goal count.
///
/// All values are kept between packs, and a pack changes only those that depend
/// on its cards.
pub(crate) struct Choice<'a> {
    market: Market<'a>,
    /// Worth of a new copy for the goal, by `Rarity`.
    copy_worth: [f64; 4],
    /// `Collection::gains_by_key`, which are the same in every trial.
    gains: Vec<[Gain; 3]>,
    /// What is out of date in `State::worths`.
    stale: Vec<(u32, Rarity)>,
    /// The last result of `Market::first_useful`, to search only once the card does
    /// not help any more.
    wanted: Option<(usize, u32)>,
    start: State,
    now: State,
}

/// What changes during a trial.
#[derive(Clone, Debug, PartialEq)]
struct State {
    /// By card.
    outlooks: Vec<Outlook>,
    /// By slot.
    totals: Vec<Totals>,
    /// What the cards of each `Rarity` bring in a pack, or in one card of a
    /// Catch-Up pack, by slot.
    worths: Vec<[f64; 4]>,
    /// The value of each kind.
    values: Ranking,
    /// Whether dust counts. Never goes back to `false` during a trial.
    dust_counts: bool,
}

/// What a card adds to the totals of its slots.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Outlook {
    gain_key: u16,
    /// By `Quality`: the result of `place_in_queue`.
    places: [u8; 3],
    /// Collected copies, up to a playset.
    collected: u8,
}

/// Adds nothing.
const NOT_COUNTED: Outlook = Outlook {
    gain_key: 0,
    places: [NEVER as u8; 3],
    collected: 0,
};

/// Sums over the cards of a slot. They are whole numbers, so adding and
/// subtracting many times leaves no error.
#[derive(Clone, Debug, Default, PartialEq)]
struct Totals {
    /// By `Rarity`, `Quality` and place in the queue, without `NEVER`.
    groups: [[[Group; NEVER]; 3]; 4],
    collected: i32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Group {
    cards: i32,
    goal_copies: i32,
    dust: i64,
}

impl<'a> Choice<'a> {
    /// Every trial begins with the collection `start`.
    pub(crate) fn new(market: Market<'a>, start: &Collection) -> Choice<'a> {
        let state = State {
            outlooks: vec![NOT_COUNTED; market.cards.len()],
            totals: vec![Totals::default(); market.slots.len()],
            worths: vec![[0.0; 4]; market.slots.len()],
            values: Ranking::new(market.kinds.len()),
            dust_counts: start.can_dust_finish(),
        };
        let mut choice = Choice {
            copy_worth: Rarity::ALL.map(|rarity| match market.mode {
                DustMode::Off => 1.0,
                _ => start.full_price(rarity) as f64,
            }),
            gains: start.gains_by_key(),
            stale: Vec::new(),
            wanted: None,
            market,
            start: state.clone(),
            now: state,
        };
        for card in 0..choice.market.cards.len() as u32 {
            choice.look_at(card, start);
        }
        choice.stale.clear();
        choice.revalue_all();
        choice.start = choice.now.clone();
        choice
    }

    /// Back to the state after `new`, for the next trial.
    pub(crate) fn reset(&mut self) {
        self.now = self.start.clone();
        self.wanted = None;
    }

    /// Takes in all that changed in the collection since the last call.
    pub(crate) fn update(&mut self, c: &mut Collection) {
        for &card in c.changed() {
            self.look_at(card, c);
        }
        c.clear_changed();
        if !self.now.dust_counts && c.can_dust_finish() {
            self.now.dust_counts = true;
            self.stale.clear();
            self.revalue_all();
        }
        while let Some((slot, rarity)) = self.stale.pop() {
            self.revalue(slot as usize, rarity);
            let kind = self.market.slots[slot as usize].kind;
            // The next one often belongs to the same kind.
            let is_next =
                |&(next, _): &(u32, Rarity)| self.market.slots[next as usize].kind == kind;
            if !self.stale.last().is_some_and(is_next) {
                self.now.values.set(kind, self.value(kind));
            }
        }
    }

    /// The position in `Request::packs` of the pack to buy now. `None` if no pack
    /// is sure to bring the goal closer.
    pub(crate) fn next(&mut self, c: &Collection) -> Option<usize> {
        let (best, value) = self.now.values.best();
        // If dust can finish the goal, every pack helps sooner or later.
        let kind = if value > 0.0 || self.now.dust_counts {
            best
        } else {
            // The cards that the goal needs may have to wait for others, or need an
            // upgrade with the dust that is there.
            let market = &self.market;
            let wanted = self
                .wanted
                .filter(|&(slot, card)| market.is_useful(slot, card, c));
            self.wanted = wanted.or_else(|| market.first_useful(c));
            market.slots[self.wanted?.0].kind
        };
        Some(self.market.kinds[kind].position)
    }

    pub(crate) fn out_of_reach(&self, c: &Collection) -> u32 {
        self.market.out_of_reach(c)
    }

    /// Brings the totals up to date with one card.
    fn look_at(&mut self, number: u32, c: &Collection) {
        let card = &self.market.cards[number as usize];
        let place = |quality| place_in_queue(number, card, quality, c, self.market.protection);
        let new = Outlook {
            gain_key: c.gain_key(number) as u16,
            places: [
                place(Quality::Normal) as u8,
                place(Quality::Golden) as u8,
                place(Quality::Signature) as u8,
            ],
            collected: c.collected(number).min(card.rarity.max_copies()),
        };
        let old = std::mem::replace(&mut self.now.outlooks[number as usize], new);
        let [old_gains, new_gains] =
            [old, new].map(|outlook| self.gains[usize::from(outlook.gain_key)]);
        debug_assert_eq!(
            new_gains,
            Quality::ALL.map(|quality| c.gain(number, quality))
        );

        for &slot in &self.market.slots_of[number as usize] {
            let totals = &mut self.now.totals[slot as usize];
            let mut is_stale = false;
            for (i, groups) in totals.groups[card.rarity as usize].iter_mut().enumerate() {
                let [before, after] =
                    [(old.places[i], old_gains[i]), (new.places[i], new_gains[i])];
                if before != after {
                    count(groups, before, -1);
                    count(groups, after, 1);
                    is_stale = true;
                }
            }
            if old.collected != new.collected {
                totals.collected += i32::from(new.collected) - i32::from(old.collected);
                // Changes the number of cards in a Catch-Up pack.
                let kind = self.market.slots[slot as usize].kind;
                is_stale |= self.market.kinds[kind].catch_up.is_some();
            }
            if is_stale && !self.stale.contains(&(slot, card.rarity)) {
                self.stale.push((slot, card.rarity));
            }
        }
    }

    fn revalue_all(&mut self) {
        for slot in 0..self.market.slots.len() {
            for rarity in Rarity::ALL {
                self.revalue(slot, rarity);
            }
        }
        for kind in 0..self.market.kinds.len() {
            self.now.values.set(kind, self.value(kind));
        }
    }

    fn value(&self, kind: usize) -> f64 {
        let kind = &self.market.kinds[kind];
        let worth = |slot: usize| self.now.worths[slot].iter().sum::<f64>();
        let Some(pack) = kind.catch_up else {
            return worth(kind.slots.start);
        };
        let (mut cards, mut value) = (0.0, 0.0);
        for slot in kind.slots.clone() {
            let collected = f64::from(self.now.totals[slot].collected);
            let size = slot_size(collected / f64::from(self.market.slots[slot].copies), pack);
            cards += size;
            value += size * worth(slot);
        }
        // The pack corrects the number of its cards.
        value * cards.clamp(FEWEST_CARDS as f64, MOST_CARDS as f64) / cards
    }

    fn revalue(&mut self, slot: usize, rarity: Rarity) {
        let averages = &self.market.kinds[self.market.slots[slot].kind].averages[rarity as usize];
        let groups = &self.now.totals[slot].groups[rarity as usize];
        let first = |quality: Quality| groups[quality as usize].iter().find(|g| g.cards > 0);
        let mut worth = 0.0;
        for quality in Quality::ALL {
            let average = averages[quality as usize];
            if average == 0.0 {
                continue;
            }
            let group = match quality {
                Quality::Signature => first(quality).or_else(|| first(Quality::Golden)),
                Quality::Normal | Quality::Golden => first(quality),
            };
            let group = group.expect("a pack gives only cards that it has");
            let dust = if self.now.dust_counts { group.dust } else { 0 };
            let sum = f64::from(group.goal_copies) * self.copy_worth[rarity as usize] + dust as f64;
            worth += average * sum / f64::from(group.cards);
        }
        self.now.worths[slot][rarity as usize] = worth;
    }
}

/// Adds a card to the group at its place, or takes it away if `sign` is -1.
fn count(groups: &mut [Group; NEVER], (place, gain): (u8, Gain), sign: i32) {
    if let Some(group) = groups.get_mut(usize::from(place)) {
        group.cards += sign;
        group.goal_copies += sign * i32::from(gain.goal_copies);
        group.dust += i64::from(sign * gain.dust);
    }
}

/// Numbers with the highest one always at hand: a tournament where every node
/// keeps the winner of the two below it. A change takes a few steps. A search
/// among all kinds after almost every pack would take longer.
#[derive(Clone, Debug, PartialEq)]
struct Ranking {
    /// Up to a power of two, places without a number never win.
    values: Vec<f64>,
    /// `winners[1]` is the winner of all. Below node `n` are `2 * n` and
    /// `2 * n + 1`, and the second half are the numbers themselves.
    winners: Vec<u32>,
}

impl Ranking {
    fn new(count: usize) -> Ranking {
        let size = count.next_power_of_two();
        let mut values = vec![0.0; count];
        values.resize(size, f64::NEG_INFINITY);
        let mut ranking = Ranking {
            values,
            winners: vec![0; size],
        };
        ranking.winners.extend(0..size as u32);
        (1..size).rev().for_each(|node| ranking.play(node));
        ranking
    }

    fn set(&mut self, i: usize, value: f64) {
        self.values[i] = value;
        let mut node = (self.values.len() + i) / 2;
        while node > 0 {
            self.play(node);
            node /= 2;
        }
    }

    fn play(&mut self, node: usize) {
        let [first, second] = [2 * node, 2 * node + 1].map(|below| self.winners[below]);
        let is_higher = self.values[second as usize] > self.values[first as usize];
        self.winners[node] = if is_higher { second } else { first };
    }

    /// The position of the highest number, the first one if there are several,
    /// and the number.
    fn best(&self) -> (usize, f64) {
        let best = self.winners[1] as usize;
        (best, self.values[best])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rng::Rng;
    use crate::sim::PackOpener;
    use crate::test_utils::{
        PROTECTIONS, assert_close, buy, drop, normal_pack, pack_of, protected, random_request,
        request,
    };
    use crate::types::{Card, CatchUpPack, FixedPack, Goal, PackContent, PackKind, Request, Rules};
    use Quality::{Golden, Normal, Signature};
    use Rarity::{Common, Epic, Legendary, Rare};

    fn openers(req: &Request) -> Vec<PackOpener> {
        let new = |kind| PackOpener::new(kind, &req.cards).unwrap();
        req.packs.iter().map(new).collect()
    }

    fn start(req: &Request) -> Collection {
        Collection::new(
            &req.cards,
            &req.rules,
            &req.goal,
            req.dust,
            req.starting_dust,
        )
    }

    fn choice<'a>(req: &'a Request, start: &Collection) -> Choice<'a> {
        let averages: Vec<_> = openers(req).iter().map(PackOpener::averages).collect();
        Choice::new(Market::new(req, &averages), start)
    }

    #[test]
    fn kept_values_match_a_fresh_start() {
        let mut rng = Rng::new(1);
        let (mut dust_began_to_count, mut with_catch_up) = (0, 0);
        for _ in 0..300 {
            let req = random_request(&mut rng);
            let is_accepted = |kind| PackOpener::new(kind, &req.cards).is_ok();
            if !req.packs.iter().all(is_accepted) {
                continue;
            }
            let mut openers = openers(&req);
            let mut c = start(&req);
            let mut kept = choice(&req, &c);
            let before = kept.now.clone();
            for _ in 0..20 {
                // Some packs in a row without an update, as with gifts.
                for _ in 0..1 + rng.below(3) {
                    let kind = rng.below(openers.len() as u32) as usize;
                    openers[kind].open(&mut c, &req.rules, &mut rng, &mut ());
                }
                kept.update(&mut c);
                assert_eq!(kept.now, choice(&req, &c).now, "{req:?}");
            }
            dust_began_to_count += u32::from(kept.now.dust_counts && !before.dust_counts);
            with_catch_up += u32::from(kept.market.kinds.iter().any(|k| k.catch_up.is_some()));
            kept.reset();
            assert_eq!(kept.now, before);
        }
        assert!(dust_began_to_count > 5 && with_catch_up > 5);
    }

    /// 60 common, 50 rare, 40 epic and 40 legendary cards in all kinds of states,
    /// or in all kinds of complete ones.
    fn mixed_cards(are_complete: bool, rng: &mut Rng) -> Vec<Card> {
        let counts = [(Common, 60), (Rare, 50), (Epic, 40), (Legendary, 40)];
        let rarities = counts.into_iter().flat_map(|(rarity, n)| vec![rarity; n]);
        rarities
            .map(|rarity| {
                let mut owned = [0; 3].map(|_| rng.below(4).saturating_sub(2) as u8);
                if are_complete {
                    let normal = rng.below(3) as u8;
                    owned[..2].copy_from_slice(&[normal, 2 - normal]);
                }
                Card {
                    rarity,
                    wanted: (rng.below(3) as u8).min(rarity.max_copies()),
                    craftable: true,
                    pack_qualities: [4, 4, 2].map(|one_in| rng.below(one_in) > 0),
                    owned,
                    locked: rng.below(6).saturating_sub(4) as u8,
                }
            })
            .collect()
    }

    /// Checks the value of the only kind in `req` against what packs bring. The
    /// pity timers must not matter, so rows need nearly the same chance in every
    /// pack.
    fn assert_value(req: &Request, packs: u32, tolerance: f64) {
        let start = start(req);
        let mut opener = PackOpener::new(&req.packs[0], &req.cards).unwrap();
        let mut rng = Rng::new(2);
        let mut brought = 0.0;
        // All cards can be crafted, so the cost falls by the worth of a copy.
        let worth = |c: &Collection| match req.dust {
            DustMode::Off => -f64::from(c.missing_copies()),
            _ => c.dust() as f64 - c.craft_cost().unwrap() as f64,
        };
        for _ in 0..packs {
            opener.reset();
            let mut c = start.clone();
            opener.open(&mut c, &req.rules, &mut rng, &mut ());
            brought += worth(&c) - worth(&start);
        }
        let (_, value) = choice(req, &start).now.values.best();
        assert_close(value, brought / f64::from(packs), value * tolerance);
    }

    #[test]
    fn values_match_opened_packs() {
        let steady = |rarity, quality, average| drop(rarity, quality, average, 5_000);
        let mut rng = Rng::new(3);
        for round in 0..36 {
            let cards = mixed_cards(round >= 24, &mut rng);
            let drops = vec![
                steady(Legendary, Signature, 0.1),
                steady(Legendary, Golden, 0.05),
                steady(Legendary, Normal, 0.1),
                steady(Epic, Golden, 0.1),
                steady(Epic, Normal, 0.2),
                steady(Rare, Golden, 0.2),
                steady(Common, Golden, 0.2),
            ];
            let filler = [Normal, Golden][round / 6 % 2];
            let req = Request {
                rules: Rules {
                    golden_upgrade: rng.below(2) == 0,
                    signature_dust: rng.below(2) == 0,
                    ..protected(PROTECTIONS[round % 3])
                },
                goal: Goal {
                    quality: Quality::ALL[round / 4 % 2],
                    percent: 100,
                },
                ..request(
                    &cards,
                    vec![buy(pack_of(&cards, drops, filler, 0.2))],
                    DustMode::ALL[round % 4],
                )
            };
            assert_value(&req, 10_000, 0.06);
        }
    }

    #[test]
    fn catch_up_values_match_opened_packs() {
        let mut rng = Rng::new(4);
        // Cards of the second and third set: about half and all of them.
        for owned in [[0, 0, 0], [0, 1, 2], [1, 1, 2], [2, 2, 2]] {
            let mut sets = [(); 3].map(|_| mixed_cards(false, &mut rng));
            for (set, owned) in sets.iter_mut().zip(owned) {
                for card in set {
                    let copies = card.rarity.max_copies();
                    card.owned = [copies.min(rng.below(owned + 1) as u8), 0, 0];
                    if owned == 2 {
                        card.owned[0] = copies;
                    }
                }
            }
            let cards = sets.concat();
            let numbers: Vec<u32> = (0..cards.len() as u32).collect();
            let kind = PackKind {
                content: PackContent::CatchUp(CatchUpPack {
                    slots: numbers.chunks(190).map(<[u32]>::to_vec).collect(),
                    drops: vec![
                        drop(Legendary, Normal, 0.02, 5_000),
                        drop(Epic, Normal, 0.05, 5_000),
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
            };
            assert_value(&request(&cards, vec![kind], DustMode::Extras), 4_000, 0.06);
        }
    }

    #[test]
    fn new_sets_come_before_collected_ones() {
        // Normal packs of three equal sets. The more cards a set lacks, the
        // earlier it comes, wherever it stands in the list.
        let set = crate::test_utils::cards([10, 7, 5, 4]);
        let mut cards = vec![set.clone(); 3].concat();
        for (i, card) in cards.iter_mut().enumerate() {
            let owned = [2, 0, 1][i / set.len()];
            card.owned[0] = owned.min(card.rarity.max_copies());
        }
        let pack = |first: u32| FixedPack {
            cards: (first..first + set.len() as u32).collect(),
            ..normal_pack(&set)
        };
        let packs = [0, 26, 52].map(|first| buy(pack(first))).to_vec();
        for dust in DustMode::ALL {
            let mut req = request(&cards, packs.clone(), dust);
            let c = start(&req);
            assert_eq!(choice(&req, &c).next(&c), Some(1), "{dust:?}");
            // Free packs do not keep a kind from the shop.
            req.packs[1].gift = 1;
            assert_eq!(choice(&req, &c).next(&c), Some(1), "{dust:?}");
            req.packs[1].for_sale = false;
            assert_eq!(choice(&req, &c).next(&c), Some(2), "{dust:?}");
        }
    }

    #[test]
    fn ranking_finds_the_first_of_the_highest() {
        let mut rng = Rng::new(5);
        for count in 1..70 {
            let mut ranking = Ranking::new(count);
            let mut values = vec![0.0; count];
            assert_eq!(ranking.best(), (0, 0.0));
            for _ in 0..200 {
                let i = rng.below(count as u32) as usize;
                values[i] = f64::from(rng.below(10)) - 5.0;
                ranking.set(i, values[i]);
                let highest = values.iter().copied().fold(f64::MIN, f64::max);
                let first = values.iter().position(|&value| value == highest).unwrap();
                assert_eq!(ranking.best(), (first, highest));
            }
        }
    }
}
