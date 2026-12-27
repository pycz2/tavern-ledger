//! Opening of Catch-Up packs: how many cards each set gives, which rarities they
//! have, and which cards these are.

use crate::collection::Collection;
use crate::drops::{Averages, DropRow, LEAST_LEFT, ROUNDING, check_rare_share};
use crate::pool::CardPool;
use crate::rng::Rng;
use crate::types::{Card, CatchUpPack, EngineError, Quality, Rarity, Rules, Waited, invalid};

pub(crate) const FEWEST_CARDS: usize = 5;
pub(crate) const MOST_CARDS: usize = 50;

/// Shares of a set between which a slot shrinks from `cap` to one card.
const SHRINKS_FROM: f64 = 0.25;
const SHRINKS_TO: f64 = 0.75;

/// Cards in a slot when the player has collected `owned_share` of its copies,
/// from 0 to 1. The fraction is the chance of one more card.
pub fn slot_size(owned_share: f64, p: &CatchUpPack) -> f64 {
    if owned_share <= SHRINKS_FROM {
        p.cap
    } else if owned_share >= SHRINKS_TO {
        1.0
    } else {
        p.base - p.slope * owned_share
    }
}

/// Opens Catch-Up packs of one kind during one trial.
///
/// Shares a `Collection` with other openers on the same terms as `Opener`.
#[derive(Clone, Debug)]
pub struct CatchUpOpener {
    pack: CatchUpPack,
    rows: Vec<DropRow>,
    /// The cards of each slot by `Rarity`.
    slots: Vec<[CardPool; 4]>,
}

impl CatchUpOpener {
    /// `opened_before` counts packs and has the same effect as in `Opener::new`.
    pub fn new(
        pack: &CatchUpPack,
        cards: &[Card],
        opened_before: u32,
    ) -> Result<CatchUpOpener, EngineError> {
        // Each slot gives at least one card.
        if !(1..=MOST_CARDS).contains(&pack.slots.len()) {
            return invalid(format!(
                "a Catch-Up pack must have from 1 to {MOST_CARDS} slots, got {}",
                pack.slots.len()
            ));
        }
        check_sizes(pack)?;
        check_rare_share(pack.rare_share)?;
        if let Some(drop) = pack.drops.iter().find(|d| d.quality != Quality::Normal) {
            return invalid(format!(
                "a Catch-Up pack has only normal cards, but a drop row gives {:?} {:?}",
                drop.quality, drop.rarity
            ));
        }

        let rows = DropRow::for_pack(&pack.drops, opened_before, 1)?;
        check_rares(pack, &rows)?;

        let dropped = pack.drops.iter().map(|drop| drop.rarity);
        let needed: Vec<Rarity> = [Rarity::Common, Rarity::Rare]
            .into_iter()
            .chain(dropped)
            .collect();
        let mut listed = vec![false; cards.len()];
        let mut slots = Vec::new();
        for (i, numbers) in pack.slots.iter().enumerate() {
            let name = format!("slot {i}");
            let pools = CardPool::by_rarity(&name, numbers, cards, &mut listed)?;
            for &rarity in &needed {
                if !pools[rarity as usize].can_give(Quality::Normal) {
                    return invalid(format!("{name} has no normal card that is {rarity:?}"));
                }
            }
            slots.push(pools);
        }

        Ok(CatchUpOpener {
            pack: pack.clone(),
            rows,
            slots,
        })
    }

    /// As in `Opener::start_from`.
    pub(crate) fn start_from(&mut self, waited: &[Waited]) -> Result<(), EngineError> {
        DropRow::start_from(&mut self.rows, waited)
    }

    pub(crate) fn guess_start(&mut self, rng: &mut Rng) {
        self.rows.iter_mut().for_each(|row| row.guess_start(rng));
    }

    /// Back to the state after `new`, for the next trial.
    pub fn reset(&mut self) {
        self.rows.iter_mut().for_each(DropRow::reset);
        self.slots.iter_mut().flatten().for_each(CardPool::reset);
    }

    /// The share of each kind among the cards of many packs.
    pub(crate) fn averages(&self) -> Averages {
        const QUALITY: usize = Quality::Normal as usize;
        let mut averages = [[0.0; 3]; 4];
        let mut left = 1.0;
        for row in &self.rows {
            averages[row.rarity as usize][QUALITY] = row.average();
            left -= row.average();
        }
        let left = left.max(LEAST_LEFT);
        let common =
            averages[Rarity::Common as usize][QUALITY] + left * (1.0 - self.pack.rare_share);
        // Five common cards in a row are not possible in the smallest packs. In
        // large ones the rule changes less.
        let replaced = common * common * common * common * common / 5.0;
        averages[Rarity::Common as usize][QUALITY] = common - replaced;
        averages[Rarity::Rare as usize][QUALITY] += left * self.pack.rare_share + replaced;
        averages
    }

    /// Opens a pack and adds its cards to the collection, one after another.
    pub fn open(
        &mut self,
        c: &mut Collection,
        rules: &Rules,
        rng: &mut Rng,
    ) -> Vec<(u32, Quality)> {
        let sizes = self.choose_sizes(c, rng);
        // The slot of each card. The order is random, so that no slot gets the
        // pity more often.
        let mut origins: Vec<usize> = (0..sizes.len())
            .flat_map(|slot| std::iter::repeat_n(slot, sizes[slot]))
            .collect();
        rng.shuffle(&mut origins);
        let rarities = self.choose_rarities(origins.len(), rng);

        let mut pack = Vec::with_capacity(origins.len());
        for (slot, rarity) in origins.into_iter().zip(rarities) {
            let pool = &mut self.slots[slot][rarity as usize];
            let (card, quality) = pool.pick_card(Quality::Normal, &pack, c, rules, rng);
            c.add(card, quality, rng, &pool.incomplete);
            pack.push((card, quality));
        }
        pack
    }

    /// Cards from each slot, at least one.
    fn choose_sizes(&self, c: &Collection, rng: &mut Rng) -> Vec<usize> {
        let mut sizes: Vec<usize> = Vec::with_capacity(self.slots.len());
        for pools in &self.slots {
            let size = slot_size(collected_share(pools, c), &self.pack);
            let whole = size as u32;
            let has_one_more = rng.unit() < size - f64::from(whole);
            sizes.push(whole as usize + usize::from(has_one_more));
        }

        // Corrects the total card by card. The slots take turns in a random order.
        let mut total: usize = sizes.iter().sum();
        let mut turns: Vec<usize> = (0..sizes.len()).collect();
        rng.shuffle(&mut turns);
        for &slot in turns.iter().cycle() {
            if total < FEWEST_CARDS {
                sizes[slot] += 1;
                total += 1;
            } else if total <= MOST_CARDS {
                break;
            } else if sizes[slot] > 1 {
                sizes[slot] -= 1;
                total -= 1;
            }
        }
        sizes
    }

    fn choose_rarities(&mut self, count: usize, rng: &mut Rng) -> Vec<Rarity> {
        let mut rarities = Vec::with_capacity(count);
        for _ in 0..count {
            let mut dropped = None;
            for row in &mut self.rows {
                if row.drops(dropped.is_none(), rng) {
                    dropped = Some(row.rarity);
                }
            }
            rarities.push(match dropped {
                Some(rarity) => rarity,
                None if rng.unit() < self.pack.rare_share => Rarity::Rare,
                None => Rarity::Common,
            });
        }

        // At least a fifth of the cards, rounded up, is rare or better.
        let mut commons: Vec<usize> = (0..count)
            .filter(|&i| rarities[i] == Rarity::Common)
            .collect();
        let better = count - commons.len();
        let too_few = count.div_ceil(5).saturating_sub(better);
        rng.shuffle(&mut commons);
        for &i in &commons[..too_few] {
            rarities[i] = Rarity::Rare;
        }
        rarities
    }
}

/// Every size that `slot_size` can give is between the ones checked here.
fn check_sizes(pack: &CatchUpPack) -> Result<(), EngineError> {
    let line = |share| pack.base - pack.slope * share;
    for (name, size) in [
        ("cap", pack.cap),
        ("base - slope * 0.25", line(SHRINKS_FROM)),
        ("base - slope * 0.75", line(SHRINKS_TO)),
    ] {
        if !(1.0..=MOST_CARDS as f64).contains(&size) {
            return invalid(format!(
                "{name} must be from 1 to {MOST_CARDS} cards, got {size}"
            ));
        }
    }
    Ok(())
}

/// Rare cards must keep coming. Without a share or a row of their own they come
/// only in packs where less than a fifth of the cards is better. If the rows give
/// more better cards than that, such packs are next to impossible or never come.
fn check_rares(pack: &CatchUpPack, rows: &[DropRow]) -> Result<(), EngineError> {
    if pack.rare_share > 0.0 || rows.iter().any(|row| row.rarity == Rarity::Rare) {
        return Ok(());
    }
    let better = rows.iter().filter(|row| row.rarity != Rarity::Common);
    let share: f64 = better.map(DropRow::average).sum();
    if share > 0.2 + ROUNDING {
        return invalid(format!(
            "rare_share is 0, but {share} of the cards are better than rare, so a pack \
             may never need a rare card"
        ));
    }
    Ok(())
}

/// Which share of a slot's copies the player has ever had.
fn collected_share(pools: &[CardPool; 4], c: &Collection) -> f64 {
    let collected: u32 = pools.iter().map(|pool| pool.collected_copies(c)).sum();
    let all: u32 = pools.iter().map(CardPool::copies).sum();
    f64::from(collected) / f64::from(all)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_utils::{
        PROTECTIONS, RULES, assert_close, assert_even, card, cards, collection, drop, protected,
    };
    use crate::types::{Drop, DustMode, Protection};
    use Quality::{Golden, Normal};
    use Rarity::{Common, Epic, Legendary, Rare};

    /// `cap`, `base` and `slope` for 3, 4 and 5 sets.
    const SIZES: [(usize, [f64; 3]); 3] = [
        (3, [17.0, 25.0, 32.0]),
        (4, [12.5, 18.25, 23.0]),
        (5, [10.0, 14.5, 18.0]),
    ];
    /// Cards of a usual set by rarity.
    const SET: [usize; 4] = [49, 36, 27, 23];

    /// The cards of `count` equal new sets, one set after another.
    fn sets(count: usize, set: [usize; 4]) -> Vec<Card> {
        vec![cards(set); count].concat()
    }

    /// The same cards with a full playset of each.
    fn all_owned(mut cards: Vec<Card>) -> Vec<Card> {
        for card in &mut cards {
            card.owned[0] = card.rarity.max_copies();
        }
        cards
    }

    fn official_drops() -> Vec<Drop> {
        vec![
            Drop {
                first_within: Some(50),
                ..drop(Legendary, Normal, 0.012309, 163)
            },
            drop(Epic, Normal, 0.0448, 45),
        ]
    }

    /// Divides `cards` into so many equal slots.
    fn pack_of(cards: &[Card], slots: usize, sizes: [f64; 3], drops: Vec<Drop>) -> CatchUpPack {
        let numbers: Vec<u32> = (0..cards.len() as u32).collect();
        let [cap, base, slope] = sizes;
        CatchUpPack {
            slots: numbers
                .chunks(cards.len() / slots)
                .map(<[u32]>::to_vec)
                .collect(),
            drops,
            cap,
            base,
            slope,
            rare_share: 0.24,
        }
    }

    /// A pack of three sets with the official numbers.
    fn three_sets(cards: &[Card]) -> CatchUpPack {
        pack_of(cards, 3, SIZES[0].1, official_drops())
    }

    fn opener(pack: &CatchUpPack, cards: &[Card]) -> CatchUpOpener {
        CatchUpOpener::new(pack, cards, 0).unwrap()
    }

    /// Cards from each slot, in `packs` packs that are all opened with the same
    /// collection.
    fn sizes_of_slots(pack: &CatchUpPack, cards: &[Card], packs: usize) -> Vec<Vec<usize>> {
        let mut opener = opener(pack, cards);
        let start = collection(cards, &RULES, DustMode::Off);
        let mut rng = Rng::new(1);
        let mut sizes = || {
            opener.reset();
            let opened = opener.open(&mut start.clone(), &RULES, &mut rng);
            let in_slot = |slot: &Vec<u32>| {
                opened
                    .iter()
                    .filter(|(card, _)| slot.contains(card))
                    .count()
            };
            pack.slots.iter().map(in_slot).collect()
        };
        (0..packs).map(|_| sizes()).collect()
    }

    #[test]
    fn slot_size_examples() {
        for ((count, sizes), expected) in SIZES.into_iter().zip([7.4, 5.6, 4.6]) {
            let pack = pack_of(&sets(count, SET), count, sizes, vec![]);
            let [cap, base, slope] = sizes;
            assert_close(slot_size(0.55, &pack), expected, 1e-9);
            for share in [0.0, 0.1, 0.25] {
                assert_eq!(slot_size(share, &pack), cap, "{count} sets, {share}");
            }
            for share in [0.75, 0.76, 1.0] {
                assert_eq!(slot_size(share, &pack), 1.0, "{count} sets, {share}");
            }
            for share in [0.26, 0.4, 0.74] {
                assert_eq!(slot_size(share, &pack), base - slope * share);
            }
        }
    }

    #[test]
    fn total_is_5_to_50() {
        for (count, sizes) in SIZES {
            let new = sets(count, SET);
            let owned = all_owned(new.clone());
            let total = |sizes: Vec<usize>| sizes.iter().sum::<usize>();
            let totals = |cards: &[Card]| -> Vec<usize> {
                let pack = pack_of(cards, count, sizes, official_drops());
                let sizes = sizes_of_slots(&pack, cards, 200);
                sizes.into_iter().map(total).collect()
            };
            assert!(totals(&owned).iter().all(|&n| n == 5), "{count} sets");
            // Four slots of 12 or 13 cards may also give 48 or 49.
            let least = if count == 4 { 48 } else { 50 };
            let totals_of_new = totals(&new);
            assert!(totals_of_new.iter().all(|n| (least..=50).contains(n)));
            assert!(totals_of_new.contains(&50));

            let mut rng = Rng::new(2);
            for _ in 0..50 {
                let mut cards = new.clone();
                let most = 1 + rng.below(3);
                for card in &mut cards {
                    card.owned[0] = rng.below(most) as u8;
                }
                assert!(totals(&cards).iter().all(|n| (5..=50).contains(n)));
            }
        }
    }

    /// Every slot is the odd one out equally often, the others have `usual`
    /// cards.
    fn assert_one_differs(sizes: &[Vec<usize>], usual: usize, odd: usize) {
        let mut counts = vec![0; sizes[0].len()];
        for sizes in sizes {
            let mut different = (0..sizes.len()).filter(|&slot| sizes[slot] != usual);
            let slot = different.next().expect("one slot differs");
            assert_eq!((sizes[slot], different.next()), (odd, None), "{sizes:?}");
            counts[slot] += 1;
        }
        assert_even(&counts, &vec![true; counts.len()]);
    }

    #[test]
    fn total_is_corrected_in_random_different_slots() {
        let new = sets(3, SET);
        let owned = all_owned(new.clone());
        // 17 cards for each set are one too many, 1 card is two too few.
        assert_one_differs(&sizes_of_slots(&three_sets(&new), &new, 15_000), 17, 16);
        assert_one_differs(&sizes_of_slots(&three_sets(&owned), &owned, 15_000), 2, 1);
    }

    #[test]
    fn a_correction_goes_round_the_slots() {
        let sizes = [50.0, 66.0, 64.0];
        let set = [9, 1, 0, 0];
        let slots_of = |owned: &[bool]| {
            let slot = |&owned| {
                if owned {
                    all_owned(cards(set))
                } else {
                    cards(set)
                }
            };
            let cards: Vec<Card> = owned.iter().flat_map(slot).collect();
            let pack = pack_of(&cards, owned.len(), sizes, vec![]);
            sizes_of_slots(&pack, &cards, 200)
        };
        assert!(slots_of(&[true]).iter().all(|sizes| sizes == &[5]));
        assert!(slots_of(&[false]).iter().all(|sizes| sizes == &[50]));
        assert!(slots_of(&[false; 2]).iter().all(|sizes| sizes == &[25; 2]));
        for sizes in slots_of(&[true; 2]) {
            assert!([[2, 3], [3, 2]].iter().any(|s| s[..] == sizes), "{sizes:?}");
        }
        // The slot with one card cannot give it up.
        for sizes in slots_of(&[false, true, false]) {
            let expected = [[24, 1, 25], [25, 1, 24]];
            assert!(expected.iter().any(|s| s[..] == sizes), "{sizes:?}");
        }
        // As many slots as cards in the largest pack.
        assert!(slots_of(&[false; 50]).iter().all(|sizes| sizes == &[1; 50]));
    }

    #[test]
    fn a_slot_follows_its_own_share() {
        // 20 copies in each slot. The collected ones: 0, 5, 11 and 15.
        let set = [8, 1, 0, 2];
        let slot = |owned: &[(usize, [u8; 3])]| {
            let mut slot = cards(set);
            for card in &mut slot {
                card.wanted = 0;
                card.locked = 2;
            }
            for &(card, copies) in owned {
                slot[card].owned = copies;
            }
            slot
        };
        let cards = [
            slot(&[]),
            slot(&[(0, [2, 0, 0]), (1, [2, 0, 0]), (2, [1, 0, 0])]),
            // Copies above a playset do not count, all qualities do.
            slot(&[
                (0, [2, 0, 0]),
                (1, [9, 3, 0]),
                (2, [1, 1, 0]),
                (3, [0, 1, 2]),
                (4, [0, 1, 0]),
                (8, [1, 0, 0]),
                (9, [1, 1, 0]),
            ]),
            slot(&[
                (0, [2, 0, 0]),
                (1, [2, 0, 0]),
                (2, [2, 0, 0]),
                (3, [2, 0, 0]),
                (4, [2, 0, 0]),
                (5, [2, 0, 0]),
                (6, [2, 0, 0]),
                (7, [1, 0, 0]),
            ]),
        ]
        .concat();
        let pack = pack_of(&cards, 4, SIZES[1].1, vec![]);
        let sizes_with = |mode| {
            let mut opener = opener(&pack, &cards);
            let start = collection(&cards, &RULES, mode);
            let mut rng = Rng::new(3);
            let mut counts = [[0u32; 14]; 4];
            for _ in 0..20_000 {
                opener.reset();
                let mut sizes = [0; 4];
                for (card, _) in opener.open(&mut start.clone(), &RULES, &mut rng) {
                    sizes[card as usize / 11] += 1;
                }
                for (counts, size) in counts.iter_mut().zip(sizes) {
                    counts[size] += 1;
                }
            }
            counts
        };
        // Dusted copies count too.
        for mode in [DustMode::Off, DustMode::OutsideGoal] {
            let [new, quarter, half, most] = sizes_with(mode);
            let share = |n: u32| f64::from(n) / 20_000.0;
            for capped in [new, quarter] {
                assert_eq!(capped[12] + capped[13], 20_000, "{capped:?}");
                assert_close(share(capped[13]), 0.5, 0.02);
            }
            assert_eq!(half[5] + half[6], 20_000, "{half:?}");
            assert_close(share(half[6]), 0.6, 0.02);
            assert_eq!(most[1], 20_000, "{most:?}");
        }
    }

    #[test]
    fn only_normal_cards() {
        let cards = sets(3, SET);
        let mut opener = opener(&three_sets(&cards), &cards);
        let mut c = collection(&cards, &RULES, DustMode::Extras);
        let mut rng = Rng::new(4);
        for _ in 0..2_000 {
            let opened = opener.open(&mut c, &RULES, &mut rng);
            assert!(opened.iter().all(|&(_, quality)| quality == Normal));
        }
        let copies = |quality| -> u32 {
            let numbers = 0..cards.len() as u32;
            numbers.map(|n| u32::from(c.collected_of(n, quality))).sum()
        };
        assert!(copies(Normal) > 10_000, "the cards are in the collection");
        assert_eq!(copies(Golden), 0);
    }

    #[test]
    fn rates_match() {
        const CARDS: u32 = 2_000_000;
        let cards = sets(3, SET);
        let mut opener = opener(&three_sets(&cards), &cards);
        let mut c = collection(&cards, &RULES, DustMode::Extras);
        let mut rng = Rng::new(5);
        let mut counts = [0u32; 4];
        while counts.iter().sum::<u32>() < CARDS {
            for (card, _) in opener.open(&mut c, &RULES, &mut rng) {
                counts[cards[card as usize].rarity as usize] += 1;
            }
        }
        let total = f64::from(counts.iter().sum::<u32>());
        for (rarity, expected) in [(Legendary, 0.012309), (Epic, 0.0448)] {
            let rate = f64::from(counts[rarity as usize]) / total;
            assert_close(rate, expected, expected * 0.03);
        }
        // Nearly all of these packs have five cards.
        for (rarity, count) in Rarity::ALL.into_iter().zip(counts) {
            let expected = opener.averages()[rarity as usize];
            assert_close(f64::from(count) / total, expected[0], 0.002);
            assert_eq!(expected[1..], [0.0; 2]);
        }
    }

    #[test]
    fn averages_name_all_that_keeps_coming() {
        let cards = sets(2, [5, 5, 5, 5]);
        let mut rng = Rng::new(20);
        let (mut accepted, mut only_guaranteed) = (0, 0);
        for _ in 0..300 {
            let mut drops = Vec::new();
            for rarity in Rarity::ALL {
                if rng.below(3) == 0 {
                    let max_gap = 2 + rng.below(30);
                    let lowest = 2.0 / f64::from(max_gap + 1);
                    drops.push(drop(rarity, Normal, lowest + 0.001, max_gap));
                }
            }
            rng.shuffle(&mut drops);
            let pack = CatchUpPack {
                rare_share: [0.0, 0.0, 0.24, 1.0][rng.below(4) as usize],
                ..pack_of(&cards, 2, SIZES[0].1, drops)
            };
            let Ok(mut opener) = CatchUpOpener::new(&pack, &cards, 0) else {
                continue;
            };
            accepted += 1;
            let has_rare_row = pack.drops.iter().any(|drop| drop.rarity == Rare);
            only_guaranteed += u32::from(pack.rare_share == 0.0 && !has_rare_row);
            for size in [5, 10, 30] {
                let mut counts = [0u32; 4];
                for i in 0..2_000 {
                    for rarity in opener.choose_rarities(size, &mut rng) {
                        counts[rarity as usize] += u32::from(i >= 500);
                    }
                }
                for (count, average) in counts.iter().zip(opener.averages()) {
                    assert_eq!(*count > 0, average[0] > 0.0, "{size} {counts:?}: {pack:?}");
                    assert_eq!(average[1..], [0.0; 2]);
                }
            }
        }
        assert!(accepted > 100 && only_guaranteed > 20);
    }

    #[test]
    fn rows_that_wait_leave_cards_to_other_rarities() {
        // The averages add up to all cards of a pack.
        let cards = sets(2, SET);
        let drops = vec![drop(Legendary, Normal, 0.5, 4), drop(Epic, Normal, 0.5, 4)];
        let mut opener = opener(&pack_of(&cards, 2, SIZES[0].1, drops), &cards);
        let mut rng = Rng::new(21);
        let mut counts = [0; 4];
        for _ in 0..1_000 {
            for rarity in opener.choose_rarities(5, &mut rng) {
                counts[rarity as usize] += 1;
            }
        }
        assert!(counts.iter().all(|&n| n > 100), "{counts:?}");
        assert!(opener.averages().iter().all(|average| average[0] > 0.0));
    }

    /// Which cards, counted from 1, are the first two legendary ones, for 3,000
    /// players.
    fn first_legendaries(opened_before: u32) -> Vec<(usize, usize)> {
        let cards = sets(3, SET);
        let mut opener = CatchUpOpener::new(&three_sets(&cards), &cards, opened_before).unwrap();
        let start = collection(&cards, &RULES, DustMode::Off);
        let mut rng = Rng::new(6);
        let mut first_two = || {
            opener.reset();
            let mut c = start.clone();
            let mut opened = Vec::new();
            loop {
                let is_legendary = |i: &usize| {
                    let (card, _): (u32, Quality) = opened[*i];
                    cards[card as usize].rarity == Legendary
                };
                let mut found = (0..opened.len()).filter(is_legendary);
                if let (Some(first), Some(second)) = (found.next(), found.next()) {
                    return (first + 1, second - first);
                }
                opened.extend(opener.open(&mut c, &RULES, &mut rng));
            }
        };
        (0..3_000).map(|_| first_two()).collect()
    }

    #[test]
    fn first_legendary_within_50_cards() {
        let series = first_legendaries(0);
        assert_eq!(series.iter().map(|s| s.0).max(), Some(50));
        assert!(series.iter().any(|s| s.0 < 50));
        assert!(series.iter().any(|s| s.1 > 50), "only the first");
        assert!(series.iter().all(|s| s.1 <= 163));
    }

    #[test]
    fn packs_opened_before_use_up_the_first_limit() {
        let series = first_legendaries(1);
        assert!(series.iter().any(|s| s.0 > 50));
        assert!(series.iter().all(|s| s.0 <= 163));
    }

    #[test]
    fn a_due_epic_waits_for_the_next_card() {
        let cards = sets(3, SET);
        let drops = vec![drop(Legendary, Normal, 0.3, 10), drop(Epic, Normal, 0.4, 4)];
        let mut opener = opener(&pack_of(&cards, 3, SIZES[0].1, drops), &cards);
        let mut c = collection(&cards, &RULES, DustMode::Extras);
        let mut rng = Rng::new(7);
        let (mut waited, mut overdue) = (0, 0);
        for _ in 0..5_000 {
            for (card, _) in opener.open(&mut c, &RULES, &mut rng) {
                let rarity = cards[card as usize].rarity;
                waited += 1;
                if rarity == Epic {
                    overdue += u32::from(waited > 4);
                    waited = 0;
                } else {
                    assert!(waited < 4 || rarity == Legendary, "{waited}: {rarity:?}");
                }
            }
        }
        assert!(overdue > 100, "{overdue}");
    }

    #[test]
    fn at_least_fifth_is_rare() {
        // Drops that alone are often enough for a fifth, and often not.
        let frequent = vec![
            drop(Legendary, Normal, 0.05, 40),
            drop(Epic, Normal, 0.1, 20),
        ];
        let mut rng = Rng::new(8);
        for (drops, rare_share) in [
            (official_drops(), 0.24),
            (official_drops(), 0.0),
            (frequent, 0.0),
            (vec![], 0.0),
        ] {
            let mut sizes = [false; 51];
            for _ in 0..300 {
                let mut cards = sets(3, SET);
                let most = 1 + rng.below(3);
                for card in &mut cards {
                    card.owned[0] = rng.below(most) as u8;
                }
                let pack = CatchUpPack {
                    rare_share,
                    ..pack_of(&cards, 3, SIZES[0].1, drops.clone())
                };
                let mut opener = opener(&pack, &cards);
                let mut c = collection(&cards, &RULES, DustMode::Off);
                for _ in 0..10 {
                    let opened = opener.open(&mut c, &RULES, &mut rng);
                    let count = |rarities: &[Rarity]| {
                        let rarity = |card: u32| cards[card as usize].rarity;
                        let counted =
                            |&&(card, _): &&(u32, Quality)| rarities.contains(&rarity(card));
                        opened.iter().filter(counted).count()
                    };
                    let (rares, dropped) = (count(&[Rare]), count(&[Epic, Legendary]));
                    let fifth = opened.len().div_ceil(5);
                    sizes[opened.len()] = true;
                    assert!((rares + dropped) * 5 >= opened.len(), "{opened:?}");
                    if rare_share == 0.0 {
                        assert_eq!(rares, fifth.saturating_sub(dropped), "no more than needed");
                    }
                }
            }
            assert!(sizes.iter().filter(|&&seen| seen).count() > 20, "{sizes:?}");
        }
    }

    #[test]
    fn any_common_may_become_the_guaranteed_rare() {
        let cards = all_owned(sets(5, SET));
        let pack = CatchUpPack {
            rare_share: 0.0,
            ..pack_of(&cards, 5, SIZES[2].1, vec![])
        };
        let mut opener = opener(&pack, &cards);
        let mut c = collection(&cards, &RULES, DustMode::Extras);
        let mut rng = Rng::new(9);
        let mut counts = [0; 5];
        for _ in 0..30_000 {
            let opened = opener.open(&mut c, &RULES, &mut rng);
            let is_rare = |&(card, _): &(u32, Quality)| cards[card as usize].rarity == Rare;
            counts[opened.iter().position(is_rare).unwrap()] += 1;
        }
        assert_even(&counts, &[true; 5]);
    }

    #[test]
    fn rare_share_applies_to_cards_without_a_drop() {
        let cards = sets(3, SET);
        for (drops, rare_share, expected) in [
            (vec![], 0.5, 0.5),
            (vec![], 1.0, 1.0),
            (vec![drop(Epic, Normal, 0.5, 4)], 0.5, 0.25),
        ] {
            let pack = CatchUpPack {
                rare_share,
                ..pack_of(&cards, 3, SIZES[0].1, drops)
            };
            let mut opener = opener(&pack, &cards);
            let start = collection(&cards, &RULES, DustMode::Off);
            let mut rng = Rng::new(10);
            let mut rares = 0;
            for _ in 0..4_000 {
                opener.reset();
                let opened = opener.open(&mut start.clone(), &RULES, &mut rng);
                let is_rare = |&&(card, _): &&(u32, Quality)| cards[card as usize].rarity == Rare;
                rares += opened.iter().filter(is_rare).count();
            }
            assert_close(rares as f64 / 200_000.0, expected, 0.01);
        }
    }

    #[test]
    fn no_slot_gets_the_pity_more_often() {
        let cards = sets(3, SET);
        let mut opener = opener(&three_sets(&cards), &cards);
        let start = collection(&cards, &RULES, DustMode::Off);
        let mut rng = Rng::new(11);
        let mut counts = [0; 3];
        for _ in 0..15_000 {
            opener.reset();
            let opened = opener.open(&mut start.clone(), &RULES, &mut rng);
            // Most often it is the last card of the pack.
            let legendary =
                |&&(card, _): &&(u32, Quality)| cards[card as usize].rarity == Legendary;
            let (first, _) = opened.iter().find(legendary).unwrap();
            counts[*first as usize / 135] += 1;
        }
        assert_even(&counts, &[true; 3]);
    }

    /// How many cards of each rarity came above a playset while another card of
    /// the same slot and rarity was still short of it.
    fn early_repeats(protection: Protection) -> [u32; 4] {
        let rules = protected(protection);
        let cards = sets(3, [6, 5, 4, 3]);
        let drops = vec![
            drop(Legendary, Normal, 0.15, 14),
            drop(Epic, Normal, 0.2, 10),
        ];
        let mut opener = opener(&pack_of(&cards, 3, SIZES[0].1, drops), &cards);
        let start = collection(&cards, &rules, DustMode::Off);
        let mut repeats = [0; 4];
        for seed in 0..300 {
            opener.reset();
            let (mut c, mut rng) = (start.clone(), Rng::new(seed));
            let mut before = start.clone();
            for _ in 0..10 {
                for (number, quality) in opener.open(&mut c, &rules, &mut rng) {
                    let rarity = cards[number as usize].rarity;
                    let is_short = |other: u32| before.collected(other) < rarity.max_copies();
                    let slot = number / 18 * 18..(number / 18 + 1) * 18;
                    let mut same_pool =
                        slot.filter(|&other| cards[other as usize].rarity == rarity);
                    if !is_short(number) && same_pool.any(is_short) {
                        repeats[rarity as usize] += 1;
                    }
                    before.add(number, quality, &mut Rng::new(0), &[]);
                }
            }
        }
        repeats
    }

    #[test]
    fn protection_works_inside_each_slot() {
        assert_eq!(early_repeats(Protection::All), [0; 4]);
        let [common, rare, epic, legendary] = early_repeats(Protection::Legendary);
        assert!([common, rare, epic].iter().all(|&n| n > 100));
        assert_eq!(legendary, 0);
        let repeats = early_repeats(Protection::None);
        assert!(repeats.iter().all(|&n| n > 100), "{repeats:?}");
    }

    #[test]
    fn playset_cap_holds_for_the_whole_pack() {
        // Enough cards for a slot of one rarity.
        let cards = sets(3, [9, 9, 9, 17]);
        let pack = three_sets(&cards);
        let has_too_many = |cap, protection| {
            let rules = Rules {
                playset_cap_in_pack: cap,
                ..protected(protection)
            };
            let mut opener = opener(&pack, &cards);
            let start = collection(&cards, &rules, DustMode::Off);
            let mut rng = Rng::new(12);
            (0..500).any(|_| {
                opener.reset();
                let opened = opener.open(&mut start.clone(), &rules, &mut rng);
                opened.iter().any(|&(card, _)| {
                    let copies = opened.iter().filter(|&&(other, _)| other == card).count();
                    copies > usize::from(cards[card as usize].rarity.max_copies())
                })
            })
        };
        for protection in PROTECTIONS {
            assert!(!has_too_many(true, protection), "{protection:?}");
        }
        assert!(has_too_many(false, Protection::None));
    }

    #[test]
    fn a_reset_opener_is_like_a_new_one() {
        let cards = sets(3, [9, 7, 5, 4]);
        let pack = three_sets(&cards);
        for protection in PROTECTIONS {
            let rules = protected(protection);
            let mut used = opener(&pack, &cards);
            for seed in 0..50 {
                let series = |opener: &mut CatchUpOpener| {
                    let mut c = collection(&cards, &rules, DustMode::Extras);
                    let mut rng = Rng::new(seed);
                    let packs = [(); 20].map(|_| opener.open(&mut c, &rules, &mut rng));
                    (packs, c.dust())
                };
                used.reset();
                assert_eq!(series(&mut used), series(&mut opener(&pack, &cards)));
            }
        }
    }

    #[test]
    fn copies_stay_in_their_slot_and_rarity_with_rerolls() {
        // Every card has a playset of random qualities or less.
        let mut rng = Rng::new(13);
        let mut cards = sets(3, [9, 7, 5, 4]);
        for card in &mut cards {
            card.owned = match card.rarity {
                Legendary => [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0; 3]],
                _ => [[2, 0, 0], [1, 1, 0], [0, 1, 1], [1, 0, 0]],
            }[rng.below(4) as usize];
        }
        let pack = three_sets(&cards);
        for protection in PROTECTIONS {
            let [with, without] = [true, false].map(|reroll| Rules {
                reroll,
                ..protected(protection)
            });
            let mut opener = opener(&pack, &cards);
            let mut series = |rules: &Rules| {
                opener.reset();
                let mut c = collection(&cards, rules, DustMode::Off);
                let mut rng = Rng::new(14);
                // Copies by slot and rarity: the start and the opened cards.
                let mut expected = [[0u32; 4]; 3];
                for (i, card) in cards.iter().enumerate() {
                    let copies = card.owned.iter().map(|&n| u32::from(n)).sum::<u32>();
                    expected[i / 25][card.rarity as usize] += copies;
                }
                let packs = [(); 40].map(|_| opener.open(&mut c, rules, &mut rng));
                for &(card, _) in packs.iter().flatten() {
                    expected[card as usize / 25][cards[card as usize].rarity as usize] += 1;
                }
                let mut owned = [[0u32; 4]; 3];
                for (i, card) in cards.iter().enumerate() {
                    let copies = Quality::ALL.map(|quality| u32::from(c.owned(i as u32, quality)));
                    owned[i / 25][card.rarity as usize] += copies.iter().sum::<u32>();
                }
                assert_eq!(owned, expected, "{protection:?}");
                packs
            };
            let first = series(&with);
            assert_eq!(series(&with), first, "{protection:?}");
            // No quality is lower than normal, so there is nothing to reroll.
            assert_eq!(series(&without), first, "{protection:?}");
        }
    }

    #[test]
    fn every_slot_needs_normal_cards() {
        // One card of each rarity in each slot.
        let all = sets(3, [1; 4]);
        for i in 0..all.len() {
            for quality in Quality::ALL {
                let mut cards = all.clone();
                cards[i].pack_qualities[quality as usize] = false;
                match CatchUpOpener::new(&three_sets(&cards), &cards, 0) {
                    Ok(_) => assert_ne!(quality, Normal),
                    Err(EngineError::InvalidRequest(message)) => {
                        assert_eq!(quality, Normal);
                        let expected = format!(
                            "slot {} has no normal card that is {:?}",
                            i / 4,
                            cards[i].rarity
                        );
                        assert!(message.contains(&expected), "{message}");
                    }
                    Err(other) => panic!("{other:?}"),
                }
            }
        }
    }

    #[test]
    fn rejects_bad_packs() {
        // The last card is not in the pack.
        let mut cards = sets(3, [2, 2, 2, 2]);
        cards.push(card(Common, [0; 3]));
        let good = three_sets(&cards[..24]);
        type Change = fn(&mut CatchUpPack);
        fn set_rows(pack: &mut CatchUpPack, rows: &[(Rarity, f64, u32)], rare_share: f64) {
            let row = |&(rarity, average, max_gap)| drop(rarity, Normal, average, max_gap);
            pack.drops = rows.iter().map(row).collect();
            pack.rare_share = rare_share;
        }
        let accepted: [Change; 11] = [
            |_| {},
            // All cards can come from the rows.
            |pack| set_rows(pack, &[(Legendary, 0.5, 4), (Epic, 0.5, 4)], 0.24),
            // Without a share, the rows leave the guaranteed rare card some packs.
            |pack| set_rows(pack, &[(Legendary, 0.08, 30), (Epic, 0.12, 20)], 0.0),
            |pack| set_rows(pack, &[(Epic, 0.4, 5), (Rare, 0.1, 40)], 0.0),
            |pack| pack.slots.truncate(1),
            |pack| pack.slots[1].push(24),
            |pack| pack.rare_share = 0.0,
            |pack| pack.rare_share = 1.0,
            |pack| (pack.cap, pack.base, pack.slope) = (1.0, 1.0, 0.0),
            |pack| (pack.cap, pack.base, pack.slope) = (50.0, 50.0, 0.0),
            // No epic and legendary cards, and nothing asks for them.
            |pack| {
                pack.drops.clear();
                pack.slots[2].truncate(4);
            },
        ];
        for (i, change) in accepted.into_iter().enumerate() {
            let mut pack = good.clone();
            change(&mut pack);
            assert!(CatchUpOpener::new(&pack, &cards, 0).is_ok(), "accepted {i}");
        }

        let rejected: [(Change, &str); 33] = [
            (
                |pack| set_rows(pack, &[(Legendary, 0.67, 2), (Epic, 0.67, 2)], 0.24),
                "places",
            ),
            (|pack| set_rows(pack, &[(Epic, 0.4, 5)], 0.0), "rare_share"),
            (
                |pack| set_rows(pack, &[(Legendary, 0.08, 30), (Epic, 0.121, 20)], 0.0),
                "rare_share",
            ),
            (|pack| pack.slots.clear(), "slots"),
            (|pack| pack.slots = vec![vec![0, 2]; 51], "slots"),
            (|pack| pack.slots[1].clear(), "slot 1"),
            (|pack| pack.slots[1].retain(|card| card % 8 > 1), "Common"),
            (
                |pack| pack.slots[1].retain(|card| ![2, 3].contains(&(card % 8))),
                "Rare",
            ),
            (|pack| pack.slots[1].truncate(6), "Legendary"),
            (|pack| pack.slots[2].push(25), "25"),
            (|pack| pack.slots[2].push(16), "16"),
            (|pack| pack.slots[2].push(0), "0"),
            (|pack| pack.drops[1].quality = Golden, "Golden"),
            (|pack| pack.drops[1].rarity = Legendary, "Legendary"),
            (|pack| pack.drops[0].average = 0.0, "average"),
            (|pack| pack.drops[0].max_gap = 0, "max_gap"),
            (|pack| pack.drops[0].first_within = Some(0), "first_within"),
            (|pack| pack.rare_share = -0.1, "rare_share"),
            (|pack| pack.rare_share = 1.1, "rare_share"),
            (|pack| pack.rare_share = f64::NAN, "rare_share"),
            (|pack| pack.cap = 0.999, "cap"),
            (|pack| pack.cap = 50.001, "cap"),
            (|pack| pack.cap = -f64::INFINITY, "cap"),
            (|pack| pack.cap = f64::INFINITY, "cap"),
            (|pack| pack.cap = f64::NAN, "cap"),
            (|pack| pack.base = f64::NAN, "base"),
            (|pack| pack.base = f64::INFINITY, "base"),
            (|pack| pack.slope = f64::NAN, "slope"),
            (|pack| pack.slope = f64::INFINITY, "slope"),
            // The line between 25% and 75% leaves the range at one of its ends.
            (|pack| pack.base = 24.999, "base"),
            (|pack| pack.slope = 32.001, "slope"),
            (|pack| (pack.base, pack.slope) = (80.0, 100.0), "base"),
            (|pack| (pack.base, pack.slope) = (0.0, -80.0), "base"),
        ];
        for (i, (change, reason)) in rejected.into_iter().enumerate() {
            let mut pack = good.clone();
            change(&mut pack);
            match CatchUpOpener::new(&pack, &cards, 0) {
                Err(EngineError::InvalidRequest(message)) => {
                    assert!(message.contains(reason), "{i}: {message}");
                }
                other => panic!("{i}: {:?}", other.map(|_| "accepted")),
            }
        }
    }
}
