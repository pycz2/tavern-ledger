//! Opening of normal, golden and signature packs: which rarities and qualities
//! a pack holds, and which cards these are.

use crate::collection::Collection;
use crate::drops::{Averages, DropRow, LEAST_LEFT, check_rare_share};
use crate::pool::CardPool;
use crate::rng::Rng;
use crate::types::{Card, EngineError, FixedPack, Quality, Rarity, Rules, Waited, invalid};

const PACK_SIZE: usize = 5;

/// Opens packs of one kind during one trial.
///
/// Many openers may share one `Collection`. From `new` or `reset` on, an opener
/// must see the same collection, where the collected copies never fall.
#[derive(Clone, Debug)]
pub struct Opener {
    rows: Vec<DropRow>,
    /// By `Rarity`.
    pools: [CardPool; 4],
    filler: Quality,
    rare_share: f64,
}

impl Opener {
    /// `opened_before` is how many packs of this kind the player has opened
    /// before. If there are any, `Drop::first_within` does not apply. Every row
    /// starts to wait for its drop from zero in both cases.
    pub fn new(
        pack: &FixedPack,
        cards: &[Card],
        opened_before: u32,
    ) -> Result<Opener, EngineError> {
        let mut listed = vec![false; cards.len()];
        let pools = CardPool::by_rarity("the pack", &pack.cards, cards, &mut listed)?;
        let has_rares = !pools[Rarity::Rare as usize].is_empty();
        if pools[Rarity::Common as usize].is_empty() {
            return invalid("the pack has no common cards".to_string());
        }
        check_rare_share(pack.rare_share)?;
        if pack.rare_share > 0.0 && !has_rares {
            return invalid("rare_share is above 0, but the pack has no rare cards".to_string());
        }

        let mut kinds = vec![(Rarity::Common, pack.filler)];
        if has_rares {
            kinds.push((Rarity::Rare, pack.filler));
        }
        kinds.extend(pack.drops.iter().map(|drop| (drop.rarity, drop.quality)));
        for (rarity, quality) in kinds {
            let pool = &pools[rarity as usize];
            if !pool.can_give(quality) {
                return invalid(format!(
                    "no card of the pack can be {rarity:?} and {quality:?}"
                ));
            }
            if quality == Quality::Signature && !pool.can_give(Quality::Golden) {
                return invalid(format!(
                    "signature cards fall back to golden ones when all are collected, \
                     but no card of the pack can be {rarity:?} and Golden"
                ));
            }
        }

        Ok(Opener {
            rows: DropRow::for_pack(&pack.drops, opened_before, PACK_SIZE)?,
            pools,
            filler: pack.filler,
            rare_share: pack.rare_share,
        })
    }

    /// Every trial begins with these pity timers, see `PackKind::waited`.
    pub(crate) fn start_from(&mut self, waited: &[Waited]) -> Result<(), EngineError> {
        DropRow::start_from(&mut self.rows, waited)
    }

    pub(crate) fn guess_start(&mut self, rng: &mut Rng) {
        self.rows.iter_mut().for_each(|row| row.guess_start(rng));
    }

    /// Back to the state after `new`, for the next trial.
    pub fn reset(&mut self) {
        self.rows.iter_mut().for_each(DropRow::reset);
        self.pools.iter_mut().for_each(CardPool::reset);
    }

    /// Cards in a pack on average over many packs, before a signature card turns
    /// golden because no new one is left.
    pub(crate) fn averages(&self) -> Averages {
        let mut averages = [[0.0; 3]; 4];
        let mut places = PACK_SIZE as f64;
        // Close to the chance that no row gives a rare card or a better one.
        let mut only_commons = 1.0;
        for row in &self.rows {
            let average = row.average();
            averages[row.rarity as usize][row.quality as usize] = average;
            places -= average;
            if row.rarity != Rarity::Common {
                only_commons *= 1.0 - average;
            }
        }
        let guaranteed = if self.needs_guarantee() {
            only_commons
        } else {
            0.0
        };
        let left = (places - guaranteed).max(LEAST_LEFT);
        let filler = self.filler as usize;
        averages[Rarity::Rare as usize][filler] += guaranteed + left * self.rare_share;
        averages[Rarity::Common as usize][filler] += left * (1.0 - self.rare_share);
        averages
    }

    /// Whether packs where no row gives a rare card or a better one keep coming.
    ///
    /// None of these rows may be due in such a pack. A row can always drop before
    /// it is due, so this only takes a place for each of them shortly before. The
    /// rows with `max_gap` 2 all need it in the one pack before.
    fn needs_guarantee(&self) -> bool {
        let is_tight = |row: &&DropRow| row.rarity != Rarity::Common && row.max_gap == 2;
        let has_rares = !self.pools[Rarity::Rare as usize].is_empty();
        has_rares && self.rows.iter().filter(is_tight).count() <= PACK_SIZE
    }

    /// Opens a pack and adds its cards to the collection, one after another.
    // See `PackOpener::open`.
    #[inline(always)]
    pub fn open(
        &mut self,
        c: &mut Collection,
        rules: &Rules,
        rng: &mut Rng,
    ) -> [(u32, Quality); PACK_SIZE] {
        let kinds = self.choose_kinds(rng);
        let mut pack = [(0, self.filler); PACK_SIZE];
        for (i, (rarity, quality)) in kinds.into_iter().enumerate() {
            let pool = &mut self.pools[rarity as usize];
            let (card, quality) = pool.pick_card(quality, &pack[..i], c, rules, rng);
            c.add(card, quality, rng, &pool.incomplete);
            pack[i] = (card, quality);
        }
        pack
    }

    fn choose_kinds(&mut self, rng: &mut Rng) -> [(Rarity, Quality); PACK_SIZE] {
        let mut kinds = [(Rarity::Common, self.filler); PACK_SIZE];
        let mut taken = 0;
        for row in &mut self.rows {
            if row.drops(taken < PACK_SIZE, rng) {
                kinds[taken] = (row.rarity, row.quality);
                taken += 1;
            }
        }
        let only_commons = kinds[..taken].iter().all(|kind| kind.0 == Rarity::Common);
        let has_rares = !self.pools[Rarity::Rare as usize].is_empty();
        if only_commons && has_rares && taken < PACK_SIZE {
            kinds[taken].0 = Rarity::Rare;
            taken += 1;
        }
        for kind in &mut kinds[taken..] {
            if rng.unit() < self.rare_share {
                kind.0 = Rarity::Rare;
            }
        }
        kinds
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_utils::{
        PROTECTIONS, RULES, assert_close, assert_even, card, cards, collection, drop, normal_pack,
        pack_of, protected,
    };
    use crate::types::{DustMode, Protection};
    use Quality::{Golden, Normal, Signature};
    use Rarity::{Common, Epic, Legendary, Rare};

    fn golden_pack(cards: &[Card]) -> FixedPack {
        let drops = vec![
            drop(Legendary, Signature, 0.05, 40),
            drop(Legendary, Golden, 0.05, 40),
            drop(Epic, Golden, 0.21, 10),
        ];
        pack_of(cards, drops, Golden, 0.0697)
    }

    fn signature_pack(cards: &[Card]) -> FixedPack {
        let drops = vec![
            drop(Legendary, Signature, 0.151, 14),
            drop(Legendary, Golden, 0.05, 40),
            drop(Epic, Golden, 0.21, 10),
        ];
        pack_of(cards, drops, Golden, 0.0638)
    }

    fn opener(pack: &FixedPack, cards: &[Card]) -> Opener {
        Opener::new(pack, cards, 0).unwrap()
    }

    /// Cards per pack by rarity and quality.
    fn rates(pack: impl Fn(&[Card]) -> FixedPack, packs: u32) -> Averages {
        // Enough legendary cards never to run out of new signature ones.
        let cards = cards([49, 36, 27, 70_000]);
        let mut opener = opener(&pack(&cards), &cards);
        let mut c = collection(&cards, &RULES, DustMode::Extras);
        let mut rng = Rng::new(1);
        let mut counts = [[0u32; 3]; 4];
        for _ in 0..packs {
            for (card, quality) in opener.open(&mut c, &RULES, &mut rng) {
                counts[cards[card as usize].rarity as usize][quality as usize] += 1;
            }
        }
        counts.map(|by_quality| by_quality.map(|n| f64::from(n) / f64::from(packs)))
    }

    #[test]
    fn normal_pack_matches_official_rates() {
        let [common, rare, epic, legendary] = rates(normal_pack, 400_000);
        for (actual, expected, tolerance) in [
            (legendary[2], 0.006, 0.08),
            (legendary[1], 0.006, 0.08),
            (legendary[0], 0.05, 0.03),
            (epic[1], 0.014, 0.03),
            (epic[0], 0.21, 0.03),
            (rare[1], 0.071, 0.03),
            (common[1], 0.081, 0.03),
        ] {
            assert_close(actual, expected, expected * tolerance);
        }
        assert_close(common[0], 3.5, 0.02);
    }

    /// For packs without normal cards. `signature` is the rate of signature
    /// legendary cards.
    fn assert_golden_rates(rates: [[f64; 3]; 4], signature: f64) {
        let [common, _, epic, legendary] = rates;
        assert_close(legendary[2], signature, signature * 0.03);
        assert_close(legendary[1], 0.05, 0.05 * 0.03);
        assert_close(epic[1], 0.21, 0.21 * 0.03);
        assert_close(common[1], 3.7, 0.02);
        assert_eq!(rates.map(|by_quality| by_quality[0]), [0.0; 4]);
    }

    #[test]
    fn golden_pack_matches_official_rates() {
        assert_golden_rates(rates(golden_pack, 400_000), 0.05);
    }

    #[test]
    fn signature_pack_matches_official_rate() {
        assert_golden_rates(rates(signature_pack, 400_000), 0.151);
    }

    #[test]
    fn averages_match_opened_packs() {
        let frequent = |cards: &[Card]| {
            let drops = vec![
                drop(Legendary, Golden, 0.3, 10),
                drop(Rare, Normal, 0.2, 10),
                drop(Common, Golden, 0.5, 4),
            ];
            pack_of(cards, drops, Normal, 0.4)
        };
        let only_commons = |cards: &[Card]| FixedPack {
            cards: (0..49).collect(),
            ..pack_of(cards, vec![], Golden, 0.0)
        };
        let packs: [fn(&[Card]) -> FixedPack; 5] = [
            normal_pack,
            golden_pack,
            signature_pack,
            frequent,
            only_commons,
        ];
        for pack in packs {
            let cards = cards([49, 36, 27, 23]);
            let expected = opener(&pack(&cards), &cards).averages();
            for (actual, expected) in rates(pack, 100_000)
                .iter()
                .flatten()
                .zip(expected.iter().flatten())
            {
                assert_close(*actual, *expected, 0.01);
            }
        }
    }

    #[test]
    fn averages_name_all_that_keeps_coming() {
        let mut cards = cards([5, 5, 5, 5]);
        cards
            .iter_mut()
            .for_each(|card| card.pack_qualities = [true; 3]);
        let mut rng = Rng::new(20);
        let mut without_guarantee = 0;
        for round in 0..400 {
            let mut kinds = Vec::new();
            for rarity in Rarity::ALL {
                kinds.extend(Quality::ALL.map(|quality| (rarity, quality)));
            }
            // In half of the rounds a rare card comes only from the guarantee, and
            // the rows take as many places as they can.
            let is_tight = round % 2 == 0;
            let (rows, rare_share) = if is_tight {
                kinds.retain(|&kind| kind != (Rare, Normal));
                (5 + rng.below(3), 0.0)
            } else {
                (rng.below(8), [0.0, 0.3, 1.0][rng.below(3) as usize])
            };
            rng.shuffle(&mut kinds);
            kinds.truncate(rows as usize);
            let mut row = |(rarity, quality)| {
                let max_gap = 2 + if is_tight { 0 } else { rng.below(6) };
                let lowest = 2.0 / f64::from(max_gap + 1);
                drop(rarity, quality, lowest + 0.001, max_gap)
            };
            let drops = kinds.into_iter().map(&mut row).collect();
            let pack = pack_of(&cards, drops, Normal, rare_share);
            let mut opener = opener(&pack, &cards);
            let mut counts = [[0u32; 3]; 4];
            for i in 0..6_000 {
                for (rarity, quality) in opener.choose_kinds(&mut rng) {
                    // What comes only at the start does not count.
                    counts[rarity as usize][quality as usize] += u32::from(i >= 1_000);
                }
            }
            let averages = opener.averages();
            without_guarantee += u32::from(averages[Rare as usize][Normal as usize] == 0.0);
            for (count, average) in counts.iter().flatten().zip(averages.iter().flatten()) {
                assert!(*average >= 0.0, "{averages:?}: {pack:?}");
                assert!(*count == 0 || *average > 0.0, "{averages:?}: {pack:?}");
                assert!(*count > 0 || *average < 0.005, "{averages:?}: {pack:?}");
            }
        }
        assert!(without_guarantee > 10, "{without_guarantee}");
    }

    #[test]
    fn gap_never_exceeds_limit() {
        let cards = cards([49, 36, 27, 23]);
        let mut opener = opener(&normal_pack(&cards), &cards);
        let mut c = collection(&cards, &RULES, DustMode::Extras);
        let mut rng = Rng::new(2);
        let kinds = [Legendary, Epic];
        let (mut since_last, mut longest) = ([0; 2], [0; 2]);
        for _ in 0..400_000 {
            let pack = opener.open(&mut c, &RULES, &mut rng);
            for (i, kind) in kinds.into_iter().enumerate() {
                since_last[i] += 1;
                longest[i] = longest[i].max(since_last[i]);
                let is_kind = |&(card, quality): &(u32, Quality)| {
                    cards[card as usize].rarity == kind && quality == Normal
                };
                if pack.iter().any(is_kind) {
                    since_last[i] = 0;
                }
            }
        }
        assert_eq!(longest, [40, 10]);
    }

    /// In which pack the first two normal legendary cards come, for 20,000
    /// players.
    fn first_legendaries(opened_before: u32) -> Vec<(u32, u32)> {
        let cards = cards([49, 36, 27, 23]);
        let mut opener = Opener::new(&normal_pack(&cards), &cards, opened_before).unwrap();
        let start = collection(&cards, &RULES, DustMode::Extras);
        let mut rng = Rng::new(3);
        let mut first_two = || {
            opener.reset();
            let mut c = start.clone();
            let mut with_legendary = (1..).filter(|_| {
                let pack = opener.open(&mut c, &RULES, &mut rng);
                pack.iter()
                    .any(|&(card, q)| cards[card as usize].rarity == Legendary && q == Normal)
            });
            let first = with_legendary.next().unwrap();
            (first, with_legendary.next().unwrap() - first)
        };
        (0..20_000).map(|_| first_two()).collect()
    }

    #[test]
    fn first_legendary_within_ten() {
        let series = first_legendaries(0);
        assert_eq!(series.iter().map(|s| s.0).max(), Some(10));
        assert!(series.iter().any(|s| s.0 < 10));
        assert_eq!(series.iter().map(|s| s.1).max(), Some(40), "only the first");
    }

    #[test]
    fn packs_opened_before_use_up_the_first_limit() {
        let series = first_legendaries(1);
        assert_eq!(series.iter().map(|s| s.0).max(), Some(40));
    }

    #[test]
    fn every_pack_has_rare_or_better() {
        let cards = cards([49, 36, 27, 23]);
        for (pack, filler) in [
            (normal_pack(&cards), Normal),
            (golden_pack(&cards), Golden),
            (signature_pack(&cards), Golden),
            (pack_of(&cards, vec![], Golden, 0.0), Golden),
        ] {
            let mut opener = opener(&pack, &cards);
            let mut c = collection(&cards, &RULES, DustMode::Extras);
            let mut rng = Rng::new(4);
            for _ in 0..50_000 {
                let opened = opener.open(&mut c, &RULES, &mut rng);
                let rarity = |card: u32| cards[card as usize].rarity;
                assert!(opened.iter().any(|&(card, _)| rarity(card) != Common));
                if pack.drops.is_empty() {
                    let rares = opened.iter().filter(|&&(card, _)| rarity(card) == Rare);
                    assert_eq!(rares.count(), 1, "one guaranteed rare card, no more");
                    assert!(opened.iter().all(|&(_, quality)| quality == filler));
                }
            }
        }
    }

    /// In how many of 200 trials a card of the rarity came above its playset
    /// while another one was still short of it.
    fn early_repeats(rarity: Rarity, protection: Protection, mode: DustMode) -> u32 {
        let rules = protected(protection);
        let mut cards = cards([12, 8, 6, 5]);
        for card in &mut cards {
            card.wanted = 0;
        }
        let mut pack = normal_pack(&cards);
        pack.drops.retain(|row| row.quality != Signature);
        let mut opener = opener(&pack, &cards);
        let start = collection(&cards, &rules, mode);
        let has_early_repeat = |seed| {
            opener.reset();
            let (mut c, mut rng) = (start.clone(), Rng::new(seed));
            // Copies that each card of the rarity is short of.
            let copies = |card: &Card| u8::from(card.rarity == rarity) * rarity.max_copies();
            let mut short: Vec<u8> = cards.iter().map(copies).collect();
            while short.iter().any(|&n| n > 0) {
                for (card, _) in opener.open(&mut c, &rules, &mut rng) {
                    let card = card as usize;
                    if cards[card].rarity != rarity {
                        continue;
                    }
                    if short[card] > 0 {
                        short[card] -= 1;
                    } else if short.iter().any(|&n| n > 0) {
                        return true;
                    }
                }
            }
            false
        };
        (0..200).map(has_early_repeat).map(u32::from).sum()
    }

    #[test]
    fn no_protection_allows_early_duplicates() {
        for rarity in Rarity::ALL {
            let trials = early_repeats(rarity, Protection::None, DustMode::Off);
            assert!(trials > 150, "{rarity:?}: {trials}");
        }
    }

    #[test]
    fn legendary_protection() {
        let trials = |rarity| early_repeats(rarity, Protection::Legendary, DustMode::Extras);
        assert_eq!(trials(Legendary), 0);
        for rarity in [Common, Rare, Epic] {
            assert!(trials(rarity) > 150, "{rarity:?}");
        }
    }

    #[test]
    fn legendary_protection_forgets_dusted_cards() {
        let trials = early_repeats(Legendary, Protection::Legendary, DustMode::OutsideGoal);
        assert!(trials > 150, "{trials}");
    }

    #[test]
    fn full_protection_counts_dusted_cards() {
        for rarity in Rarity::ALL {
            for mode in [DustMode::Off, DustMode::OutsideGoal] {
                assert_eq!(early_repeats(rarity, Protection::All, mode), 0);
            }
        }
    }

    /// How often each card comes as the first one of the pack, in 30,000 packs
    /// that are all opened with the same collection.
    fn first_cards(pack: &FixedPack, cards: &[Card], rules: &Rules) -> Vec<u32> {
        let mut opener = opener(pack, cards);
        let start = collection(cards, rules, DustMode::Off);
        let mut rng = Rng::new(5);
        let mut counts = vec![0; cards.len()];
        for _ in 0..30_000 {
            opener.reset();
            let [(first, _), ..] = opener.open(&mut start.clone(), rules, &mut rng);
            counts[first as usize] += 1;
        }
        counts
    }

    /// The pack holds only common cards, all of the filler quality.
    fn commons_only(cards: &[Card], filler: Quality) -> FixedPack {
        pack_of(cards, vec![], filler, 0.0)
    }

    /// The first card is legendary in 99% of the packs.
    fn legendary_first(cards: &[Card], quality: Quality) -> FixedPack {
        let drops = vec![drop(Legendary, quality, 0.99, 2)];
        pack_of(cards, drops, Normal, 0.0)
    }

    #[test]
    fn choice_is_even_among_eligible_commons() {
        let owned = [[2, 0, 0], [0, 0, 0], [1, 0, 0], [0, 1, 1], [0, 1, 0]];
        let mut cards = owned.map(|owned| card(Common, owned));
        cards[1].locked = 2;
        let pack = commons_only(&cards, Normal);
        for (protection, expected) in [
            (Protection::None, [true; 5]),
            (Protection::Legendary, [true; 5]),
            (Protection::All, [false, true, true, false, true]),
        ] {
            let counts = first_cards(&pack, &cards, &protected(protection));
            assert_even(&counts, &expected);
        }
    }

    #[test]
    fn choice_is_even_among_eligible_legendaries() {
        let owned = [[1, 0, 0], [0; 3], [0, 1, 0], [0, 0, 1], [0; 3]];
        let mut cards: Vec<Card> = owned.map(|owned| card(Legendary, owned)).into();
        cards[1].locked = 1;
        cards.push(card(Common, [0; 3]));
        for quality in [Normal, Golden] {
            let pack = legendary_first(&cards, quality);
            for (protection, expected) in [
                (Protection::None, [true; 5]),
                (Protection::Legendary, [false, true, false, false, true]),
                (Protection::All, [false, true, false, false, true]),
            ] {
                let counts = first_cards(&pack, &cards, &protected(protection));
                assert_even(&counts[..5], &expected);
            }
        }
    }

    #[test]
    fn after_full_set_quality_is_completed() {
        // Every card has a playset. Half of them miss copies of the filler.
        for (filler, complete, incomplete) in [
            (Golden, [2, 2, 0], [2, 0, 0]),
            (Golden, [0, 2, 0], [2, 0, 0]),
            (Normal, [2, 0, 0], [0, 2, 0]),
        ] {
            let mut owned = [complete; 6];
            for i in [0, 2, 3] {
                owned[i] = incomplete;
            }
            let cards = owned.map(|owned| card(Common, owned));
            let pack = commons_only(&cards, filler);
            let expected = [true, false, true, true, false, false];
            assert_even(&first_cards(&pack, &cards, &RULES), &expected);
        }
    }

    #[test]
    fn a_quality_is_complete_with_a_playset() {
        let cards = [[2, 1, 0], [2, 2, 0], [2, 0, 0]].map(|owned| card(Common, owned));
        let pack = commons_only(&cards, Golden);
        assert_even(&first_cards(&pack, &cards, &RULES), &[true, false, true]);
    }

    #[test]
    fn any_card_drops_when_nothing_is_left_to_collect() {
        let cards = vec![card(Common, [2, 2, 0]); 4];
        for filler in [Normal, Golden] {
            let pack = commons_only(&cards, filler);
            assert_even(&first_cards(&pack, &cards, &RULES), &[true; 4]);
        }
        // Every legendary card is owned.
        let mut cards = vec![card(Legendary, [0, 1, 0]); 4];
        cards.push(card(Common, [0; 3]));
        let pack = legendary_first(&cards, Normal);
        for protection in PROTECTIONS {
            let counts = first_cards(&pack, &cards, &protected(protection));
            assert_even(&counts[..4], &[true; 4]);
        }
    }

    /// Every card that may come next in a pack that holds `pack`, by the rules
    /// alone. `asked` is what the pack's odds gave.
    fn candidates(
        cards: &[Card],
        c: &Collection,
        rules: &Rules,
        pack: &[(u32, Quality)],
        asked: (Rarity, Quality),
    ) -> Vec<(u32, Quality)> {
        let (rarity, quality) = asked;
        let playset = rarity.max_copies();
        // What drops when no signature card is left.
        let plain = if quality == Signature {
            Golden
        } else {
            quality
        };
        let in_pack = |card: u32| pack.iter().filter(|&&(other, _)| other == card).count();
        let not_owned = |card: u32| [Normal, Golden, Signature].map(|q| c.owned(card, q)) == [0; 3];
        let legendary_only = rules.protection == Protection::Legendary && rarity == Legendary;
        let all = rules.protection == Protection::All;
        for cap in [rules.playset_cap_in_pack, false] {
            // From the strictest rule to any card at all.
            for step in 0..5 {
                let given = if step == 0 { Signature } else { plain };
                let is_candidate = |card: u32| match step {
                    0 => quality == Signature && c.collected_of(card, Signature) == 0,
                    1 => all && c.collected(card) < playset,
                    2 => all && c.collected_of(card, plain) < playset,
                    3 => legendary_only && not_owned(card),
                    _ => true,
                };
                let found: Vec<_> = (0..cards.len() as u32)
                    .filter(|&card| cards[card as usize].rarity == rarity)
                    .filter(|&card| cards[card as usize].pack_qualities[given as usize])
                    .filter(|&card| !cap || in_pack(card) < usize::from(playset))
                    .filter(|&card| is_candidate(card))
                    .map(|card| (card, given))
                    .collect();
                if !found.is_empty() {
                    return found;
                }
            }
        }
        unreachable!("the pack has cards for everything that it asks for")
    }

    #[test]
    fn every_card_follows_the_rules() {
        let mut rng = Rng::new(10);
        for round in 0..1_200 {
            let rules = Rules {
                playset_cap_in_pack: round % 2 == 0,
                ..protected(PROTECTIONS[round / 2 % 3])
            };
            let mode = DustMode::ALL[round / 6 % 4];
            let mut cards = cards([4, 3, 2, 4]);
            for card in &mut cards {
                card.wanted = rng.below(2) as u8 * card.rarity.max_copies();
                card.pack_qualities = [0; 3].map(|_| rng.below(3) > 0);
                card.owned = [0; 3].map(|_| rng.below(4).saturating_sub(1) as u8);
                card.locked = rng.below(2) as u8;
            }
            // A card for each kind that the packs below ask for.
            for (card, quality) in [
                (0, Normal),
                (1, Golden),
                (4, Normal),
                (7, Golden),
                (9, Normal),
                (10, Golden),
                (12, Signature),
            ] {
                cards[card].pack_qualities[quality as usize] = true;
            }
            // Two kinds of packs with the same cards take turns, so each opener
            // meets cards that the other one has completed.
            let new_opener = |quality| {
                let drops = vec![
                    drop(Legendary, quality, 0.5, 4),
                    drop(Legendary, Normal, 0.5, 4),
                    drop(Epic, Golden, 0.4, 5),
                    drop(Common, Golden, 0.5, 4),
                ];
                opener(&pack_of(&cards, drops, Normal, 0.2), &cards)
            };
            let mut openers = [Signature, Golden].map(|quality| (new_opener(quality), quality));
            let mut c = collection(&cards, &rules, mode);
            for turn in 0..30 {
                let mut before = c.clone();
                let (opener, premium) = &mut openers[turn % 2];
                let opened = opener.open(&mut c, &rules, &mut rng);
                for (i, &(card, quality)) in opened.iter().enumerate() {
                    let rarity = cards[card as usize].rarity;
                    // A golden legendary card may stand in for a signature one.
                    let asked = if rarity == Legendary && quality != Normal {
                        *premium
                    } else {
                        quality
                    };
                    let expected =
                        candidates(&cards, &before, &rules, &opened[..i], (rarity, asked));
                    assert!(
                        expected.contains(&(card, quality)),
                        "card {i} of {opened:?} is not in {expected:?}, {rules:?} {mode:?}"
                    );
                    before.add(card, quality, &mut Rng::new(0), &[]);
                }
            }
        }
    }

    /// The most copies of one card in a pack above its playset, by protection.
    fn most_above_playset(cap: bool, counts: [usize; 4]) -> [u8; 3] {
        let cards = cards(counts);
        // Drops are frequent, so that cards of all rarities meet in a pack.
        let drops = vec![
            drop(Legendary, Signature, 0.6, 3),
            drop(Legendary, Golden, 0.6, 3),
            drop(Legendary, Normal, 0.6, 3),
            drop(Epic, Golden, 0.6, 3),
            drop(Common, Golden, 0.6, 3),
        ];
        let pack = pack_of(&cards, drops, Normal, 0.3);
        PROTECTIONS.map(|protection| {
            let rules = Rules {
                playset_cap_in_pack: cap,
                ..protected(protection)
            };
            let mut opener = opener(&pack, &cards);
            // Dusted cards can drop again even with legendary protection.
            let mut c = collection(&cards, &rules, DustMode::ExtrasAndPremium);
            let mut rng = Rng::new(6);
            let mut most = 0;
            for _ in 0..5_000 {
                let opened = opener.open(&mut c, &rules, &mut rng);
                for (card, _) in opened {
                    let copies = opened.iter().filter(|&&(other, _)| other == card).count() as u8;
                    let playset = cards[card as usize].rarity.max_copies();
                    most = most.max(copies.saturating_sub(playset));
                }
            }
            most
        })
    }

    #[test]
    fn playset_cap() {
        // Just enough cards for a pack of one rarity.
        let counts = [3, 3, 1, 3];
        assert_eq!(most_above_playset(true, counts), [0; 3]);
        assert!(most_above_playset(false, counts).iter().all(|&n| n > 0));
    }

    #[test]
    fn playset_cap_gives_way_when_the_pack_has_too_few_cards() {
        assert!(
            most_above_playset(true, [1, 1, 1, 1])
                .iter()
                .all(|&n| n > 0)
        );
    }

    #[test]
    fn all_signatures_owned_gives_golden() {
        // Only the first three legendary cards have a signature version.
        let mut cards = cards([20, 0, 0, 5]);
        cards[23].pack_qualities[Signature as usize] = false;
        cards[24].pack_qualities[Signature as usize] = false;
        let drops = vec![drop(Legendary, Signature, 0.151, 14)];
        let pack = pack_of(&cards, drops, Golden, 0.0);
        let mut opener = opener(&pack, &cards);
        for seed in 0..500 {
            opener.reset();
            let mut c = collection(&cards, &RULES, DustMode::Extras);
            let mut rng = Rng::new(seed);
            let mut legendaries = Vec::new();
            while legendaries.len() < 8 {
                let opened = opener.open(&mut c, &RULES, &mut rng);
                legendaries.extend(opened.into_iter().filter(|&(card, _)| card >= 20));
            }
            // New signatures, then golden copies of cards never seen, then of
            // the others.
            for (range, expected) in [
                (
                    0..3,
                    vec![(20, Signature), (21, Signature), (22, Signature)],
                ),
                (3..5, vec![(23, Golden), (24, Golden)]),
                (5..8, vec![(20, Golden), (21, Golden), (22, Golden)]),
            ] {
                let part = &mut legendaries[range];
                part.sort_unstable();
                assert_eq!(part, expected);
            }
        }
    }

    #[test]
    fn golden_drop_skips_cards_without_golden() {
        // From nothing to a playset of both qualities, for each step of the choice.
        for owned in [[0; 3], [2, 0, 0], [2, 2, 0]] {
            for rarity in [Common, Legendary] {
                let mut cards = vec![card(rarity, owned); 6];
                for i in [1, 4] {
                    cards[i].pack_qualities[Golden as usize] = false;
                }
                cards.push(card(Common, [0; 3]));
                for (quality, expected) in [
                    (Golden, [true, false, true, true, false, true]),
                    (Normal, [true; 6]),
                ] {
                    let pack = match rarity {
                        Common => commons_only(&cards[..6], quality),
                        _ => legendary_first(&cards, quality),
                    };
                    for protection in PROTECTIONS {
                        let counts = first_cards(&pack, &cards, &protected(protection));
                        assert_even(&counts[..6], &expected);
                    }
                }
            }
        }
    }

    #[test]
    fn signature_only_card_comes_only_as_signature() {
        let mut cards = cards([5, 4, 3, 5]);
        let signature_only = [12, 14];
        for card in signature_only {
            cards[card].pack_qualities = [false, false, true];
        }
        let drops = vec![
            drop(Legendary, Signature, 0.4, 5),
            drop(Legendary, Golden, 0.4, 5),
            drop(Legendary, Normal, 0.4, 5),
        ];
        let mut opener = opener(&pack_of(&cards, drops, Normal, 0.2), &cards);
        for protection in PROTECTIONS {
            let rules = Rules {
                reroll: true,
                ..protected(protection)
            };
            for seed in 0..50 {
                opener.reset();
                let mut c = collection(&cards, &rules, DustMode::Off);
                let mut rng = Rng::new(seed);
                let packs = [(); 100].map(|_| opener.open(&mut c, &rules, &mut rng));
                for card in signature_only.map(|card| card as u32) {
                    let drops = packs.iter().flatten().filter(|drop| drop.0 == card);
                    assert_eq!(drops.collect::<Vec<_>>(), [&(card, Signature)]);
                    // No reroll gave one more.
                    let collected = Quality::ALL.map(|q| c.collected_of(card, q));
                    assert_eq!(collected, [0, 0, 1]);
                }
            }
        }
    }

    #[test]
    fn signature_drops_for_an_owned_card() {
        // Among cards with a signature version, the first two have no such copy.
        let mut cards: Vec<Card> = [[1, 1, 0], [0; 3], [0, 0, 1], [0; 3]]
            .map(|owned| card(Legendary, owned))
            .into();
        cards[3].pack_qualities[Signature as usize] = false;
        cards.push(card(Common, [0; 3]));
        let pack = legendary_first(&cards, Signature);
        for protection in PROTECTIONS {
            let counts = first_cards(&pack, &cards, &protected(protection));
            assert_even(&counts[..4], &[true, true, false, false]);
        }
    }

    #[test]
    fn rerolled_copies_stay_in_the_pack_and_rarity() {
        let mut cards = cards([12, 9, 7, 6]);
        for card in &mut cards {
            card.owned[0] = card.rarity.max_copies();
        }
        // The first two cards of each rarity are the only new ones, and the
        // second of them is not in the pack.
        let outside = [1, 13, 22, 29];
        for card in outside {
            cards[card - 1].owned[0] = 0;
            cards[card].owned[0] = 0;
        }
        let mut pack = golden_pack(&cards);
        pack.cards
            .retain(|&card| !outside.contains(&(card as usize)));
        let mut opener = opener(&pack, &cards);
        // With full protection only a signature copy can make others extra.
        for (protection, rarities) in [
            (Protection::None, &Rarity::ALL[..]),
            (Protection::All, &[Legendary]),
        ] {
            let rules = Rules {
                reroll: true,
                ..protected(protection)
            };
            let start = collection(&cards, &rules, DustMode::Off);
            let mut rerolled = [0; 4];
            for seed in 0..200 {
                opener.reset();
                let (mut c, mut rng) = (start.clone(), Rng::new(seed));
                let mut opened = [0; 4];
                for _ in 0..20 {
                    for (card, _) in opener.open(&mut c, &rules, &mut rng) {
                        opened[cards[card as usize].rarity as usize] += 1;
                    }
                }
                for rarity in Rarity::ALL {
                    let sum = |copies: &dyn Fn(u32) -> u8| -> u32 {
                        let numbers = (0..cards.len() as u32)
                            .filter(|&card| cards[card as usize].rarity == rarity);
                        numbers.map(|card| u32::from(copies(card))).sum()
                    };
                    let owned = |c: &Collection| {
                        sum(&|card| Quality::ALL.map(|q| c.owned(card, q)).iter().sum())
                    };
                    let opened = opened[rarity as usize];
                    assert_eq!(owned(&c), owned(&start) + opened, "{rarity:?}");
                    // A rerolled copy is collected as two cards.
                    rerolled[rarity as usize] += sum(&|card| c.collected(card)) - owned(&c);
                }
                assert!(outside.iter().all(|&card| c.collected(card as u32) == 0));
            }
            for &rarity in rarities {
                assert!(rerolled[rarity as usize] > 20, "{rarity:?}: {rerolled:?}");
            }
        }
    }

    #[test]
    fn a_drop_without_a_free_place_is_not_lost() {
        let cards = cards([5, 5, 5, 5]);
        let drops = vec![
            drop(Legendary, Signature, 0.9, 2),
            drop(Legendary, Golden, 0.9, 2),
            drop(Legendary, Normal, 0.9, 2),
            drop(Epic, Golden, 0.9, 2),
            drop(Epic, Normal, 0.9, 2),
            drop(Rare, Golden, 0.5, 3),
        ];
        let pack = pack_of(&cards, drops, Normal, 0.0);
        let mut opener = opener(&pack, &cards);
        let mut c = collection(&cards, &RULES, DustMode::Extras);
        let mut rng = Rng::new(7);
        let (mut waited, mut overdue) = (0, 0);
        for _ in 0..20_000 {
            let opened = opener.open(&mut c, &RULES, &mut rng);
            let kinds = opened.map(|(card, quality)| (cards[card as usize].rarity, quality));
            waited += 1;
            if kinds.contains(&(Rare, Golden)) {
                overdue += u32::from(waited > 3);
                waited = 0;
            } else {
                // Only the first five rows give epic and legendary cards.
                let is_full = kinds.iter().all(|kind| [Epic, Legendary].contains(&kind.0));
                assert!(waited < 3 || is_full, "{waited}: {opened:?}");
            }
        }
        assert!(overdue > 100, "{overdue}");
        // Rows that wait leave places, although the averages add up to five.
        let commons = (0..5).map(|card| u32::from(c.collected_of(card, Normal)));
        assert!(commons.sum::<u32>() > 100);
        assert!(opener.averages()[Common as usize][Normal as usize] > 0.0);
    }

    #[test]
    fn a_pack_may_have_no_rare_cards() {
        let cards = cards([49, 0, 0, 0]);
        let mut opener = opener(&commons_only(&cards, Normal), &cards);
        let mut c = collection(&cards, &RULES, DustMode::Off);
        let mut rng = Rng::new(8);
        for _ in 0..19 {
            opener.open(&mut c, &RULES, &mut rng);
        }
        assert_eq!(c.missing_copies(), 3);
        opener.open(&mut c, &RULES, &mut rng);
        assert!(c.is_done());
    }

    #[test]
    fn rare_share_fills_the_other_places() {
        let cards = cards([9, 9, 0, 0]);
        for (rare_share, expected) in [(0.0, 1.0), (0.25, 2.0), (1.0, 5.0)] {
            let pack = pack_of(&cards, vec![], Normal, rare_share);
            let mut opener = opener(&pack, &cards);
            let mut c = collection(&cards, &RULES, DustMode::Off);
            let mut rng = Rng::new(9);
            let mut rares = 0;
            for _ in 0..50_000 {
                let opened = opener.open(&mut c, &RULES, &mut rng);
                rares += opened.iter().filter(|&&(card, _)| card >= 9).count();
            }
            assert_close(rares as f64 / 50_000.0, expected, 0.02);
        }
    }

    #[test]
    fn a_reset_opener_is_like_a_new_one() {
        let cards = cards([9, 7, 5, 4]);
        for protection in PROTECTIONS {
            let rules = Rules {
                reroll: true,
                ..protected(protection)
            };
            let pack = normal_pack(&cards);
            let mut used = opener(&pack, &cards);
            for seed in 0..50 {
                let series = |opener: &mut Opener| {
                    let mut c = collection(&cards, &rules, DustMode::Extras);
                    let mut rng = Rng::new(seed);
                    let packs = [(); 60].map(|_| opener.open(&mut c, &rules, &mut rng));
                    (packs, c.dust())
                };
                used.reset();
                assert_eq!(series(&mut used), series(&mut opener(&pack, &cards)));
            }
        }
    }

    #[test]
    fn rejects_bad_packs() {
        let mut cards = cards([3, 2, 2, 2]);
        cards[8].pack_qualities[Signature as usize] = false;
        let good = FixedPack {
            cards: vec![0, 1, 2, 3, 4, 5, 6, 7, 8],
            ..normal_pack(&cards)
        };
        type Change = fn(&mut FixedPack);
        /// The same odds for all seven rows.
        fn change_rows(pack: &mut FixedPack, average: f64, max_gap: u32) {
            for row in &mut pack.drops {
                (row.average, row.max_gap) = (average, max_gap);
            }
        }
        let accepted: [Change; 7] = [
            |_| {},
            // Seven rows for five places, but not all of them in every pack.
            |pack| change_rows(pack, 0.71, 2),
            |pack| pack.rare_share = 0.0,
            |pack| pack.rare_share = 1.0,
            |pack| pack.drops[2].first_within = Some(1),
            |pack| pack.cards = vec![7, 5, 4, 0],
            // No rare cards, and nothing asks for them.
            |pack| {
                pack.cards = vec![0, 1, 5, 7];
                pack.drops.retain(|row| row.rarity != Rare);
                pack.rare_share = 0.0;
            },
        ];
        for (i, change) in accepted.into_iter().enumerate() {
            let mut pack = good.clone();
            change(&mut pack);
            assert!(Opener::new(&pack, &cards, 0).is_ok(), "accepted {i}");
        }

        let rejected: [(Change, &str); 21] = [
            (|pack| change_rows(pack, 0.72, 2), "places"),
            (|pack| pack.cards.push(9), "9"),
            (|pack| pack.cards.push(3), "3"),
            // A row without a card for it: rarity, then signature quality.
            (
                |pack| pack.cards.retain(|card| ![5, 6].contains(card)),
                "Epic",
            ),
            (|pack| pack.cards.retain(|&card| card != 7), "Signature"),
            (|pack| pack.drops[4].quality = Signature, "Epic"),
            (|pack| pack.filler = Signature, "Signature"),
            (|pack| pack.rare_share = -0.1, "rare_share"),
            (|pack| pack.rare_share = 1.1, "rare_share"),
            (|pack| pack.rare_share = f64::NAN, "rare_share"),
            (
                |pack| {
                    pack.cards = vec![0, 1, 5, 7];
                    pack.drops.retain(|row| row.rarity != Rare);
                },
                "rare",
            ),
            (|pack| pack.cards = vec![3, 5, 7], "common"),
            (|pack| pack.cards.clear(), "common"),
            // Two rows of one kind, next to each other and apart.
            (
                |pack| pack.drops[1].quality = Signature,
                "Signature Legendary",
            ),
            (
                |pack| pack.drops.push(pack.drops[0].clone()),
                "Signature Legendary",
            ),
            (|pack| pack.drops[0].average = 0.0, "average"),
            (|pack| pack.drops[0].average = f64::NAN, "average"),
            (|pack| pack.drops[0].average = 0.001, "average"),
            (|pack| pack.drops[0].max_gap = 0, "max_gap"),
            (|pack| pack.drops[0].max_gap = 100_001, "max_gap"),
            (|pack| pack.drops[0].first_within = Some(0), "first_within"),
        ];
        for (i, (change, reason)) in rejected.into_iter().enumerate() {
            let mut pack = good.clone();
            change(&mut pack);
            match Opener::new(&pack, &cards, 0) {
                Err(EngineError::InvalidRequest(message)) => {
                    assert!(message.contains(reason), "{i}: {message}");
                }
                other => panic!("{i}: {:?}", other.map(|_| "accepted")),
            }
        }
    }

    #[test]
    fn every_kind_needs_a_card_in_its_quality() {
        // One card of each rarity, so each quality it lacks leaves a kind without
        // cards. The normal pack asks for all but these.
        let all = cards([1; 4]);
        let not_asked = [(Common, Signature), (Rare, Signature), (Epic, Signature)];
        for rarity in Rarity::ALL {
            for quality in Quality::ALL {
                let mut cards = all.clone();
                cards[rarity as usize].pack_qualities[quality as usize] = false;
                match Opener::new(&normal_pack(&cards), &cards, 0) {
                    Ok(_) => assert!(not_asked.contains(&(rarity, quality))),
                    Err(EngineError::InvalidRequest(message)) => {
                        let expected =
                            format!("no card of the pack can be {rarity:?} and {quality:?}");
                        assert!(message.contains(&expected), "{message}");
                    }
                    Err(other) => panic!("{other:?}"),
                }
            }
        }

        // When all signature cards are collected, golden ones come.
        let mut cards = all;
        cards[3].pack_qualities[Golden as usize] = false;
        assert!(Opener::new(&legendary_first(&cards, Normal), &cards, 0).is_ok());
        let result = Opener::new(&legendary_first(&cards, Signature), &cards, 0);
        let Err(EngineError::InvalidRequest(message)) = result else {
            panic!("a signature row without golden cards");
        };
        assert!(message.contains("fall back to golden"), "{message}");
    }

    #[test]
    fn a_signature_filler_needs_signature_commons_and_rares() {
        for (common, rare) in [(false, false), (true, false), (false, true), (true, true)] {
            let mut cards = cards([2, 1, 0, 0]);
            cards[0].pack_qualities[Signature as usize] = common;
            cards[2].pack_qualities[Signature as usize] = rare;
            let pack = pack_of(&cards, vec![], Signature, 0.0);
            assert_eq!(Opener::new(&pack, &cards, 0).is_ok(), common && rare);
        }
    }
}
