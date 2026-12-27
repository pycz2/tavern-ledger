//! Which copies the player has, what is dusted, and how far the goal is.

use crate::rng::Rng;
use crate::types::{Card, DustMode, Goal, Quality, Rarity, Rules};

/// Dust from a normal and a golden copy, by rarity.
const DUST: [[u64; 2]; 4] = [[5, 50], [20, 100], [100, 400], [400, 1600]];
/// Cost of a normal and a golden copy, by rarity.
const CRAFT: [[u64; 2]; 4] = [[40, 400], [100, 800], [400, 1600], [1600, 3200]];

/// Dust for one copy.
pub(crate) fn dust_value(rarity: Rarity, quality: Quality) -> u64 {
    DUST[rarity as usize][usize::from(quality != Quality::Normal)]
}

/// The player's cards and dust during one trial.
///
/// Every trial of a request starts from the same state: prepare it once with
/// `new` and clone it, which copies one flat array.
#[derive(Clone, Debug)]
pub struct Collection {
    cards: Vec<Holding>,
    dust: u64,
    mode: DustMode,
    goal_quality: Quality,
    reroll: bool,
    /// Whether the goal can use golden upgrades.
    golden_upgrade: bool,
    signature_dust: bool,
    /// Copies in the goal, and how many of them the percent asks for.
    goal_copies: u32,
    needed_copies: u32,
    /// Copies of the goal that the player does not have, ignoring the percent.
    missing: u32,
    /// The craftable ones among them, by `price_index`.
    craftable: [u32; 8],
    prices: [u64; 8],
    /// See `changed`. Short even if nobody reads it, because every card can
    /// change only a few times.
    changed: Vec<u32>,
}

/// What one more copy of a card brings.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Gain {
    /// How many copies of the goal it adds: 0 or 1.
    pub(crate) goal_copies: u8,
    /// Dust for the copies that the player gives up, as if there were no
    /// rerolls. A normal copy that pays for a golden upgrade is worth its craft
    /// cost, so losing one makes this less, even below 0.
    pub(crate) dust: i32,
}

/// At this alignment no card lies across two cache lines, which makes packs without
/// full protection about 5% faster and costs the others nothing.
#[derive(Clone, Copy, Debug)]
#[repr(align(16))]
struct Holding {
    /// Copies by `Quality`.
    owned: [u8; 3],
    collected: [u8; 3],
    locked: u8,
    rarity: Rarity,
    /// `Card::wanted`.
    wanted: u8,
    craftable: bool,
    /// `Card::pack_qualities`.
    pack_qualities: [bool; 3],
    /// What this card adds to `Collection::missing` and, of that, how many
    /// copies can be made by upgrading a normal one.
    missing: u8,
    upgrades: u8,
}

/// Position of a craft price, from the cheapest to the most expensive: every
/// upgrade costs less than the full price, and no more than any rarer copy.
fn price_index(rarity: Rarity, upgrade: bool) -> usize {
    rarity as usize * 2 + usize::from(!upgrade)
}

impl Holding {
    fn gain(&mut self, quality: Quality) {
        for copies in [&mut self.owned, &mut self.collected] {
            let copies = &mut copies[quality as usize];
            *copies = copies.saturating_add(1);
        }
    }

    fn collected(&self) -> u8 {
        let [normal, golden, signature] = self.collected;
        normal.saturating_add(golden).saturating_add(signature)
    }

    /// Copies that count for a normal goal.
    fn copies(&self) -> u32 {
        self.owned.iter().map(|&n| u32::from(n)).sum::<u32>() + u32::from(self.locked)
    }

    fn copies_above(&self, kept: u8) -> u32 {
        self.copies().saturating_sub(u32::from(kept))
    }

    fn is_owned(&self) -> bool {
        self.owned != [0; 3]
    }

    /// Whether an extra copy of another card may turn into this one.
    fn can_take(&self, quality: Quality) -> bool {
        self.collected() < self.rarity.max_copies() && self.pack_qualities[quality as usize]
    }

    /// Whether another copy would bring the same, and the same copies may drop.
    /// More copies of one quality than two make no difference.
    fn is_like(&self, other: &Holding) -> bool {
        let are_like =
            |a: [u8; 3], b: [u8; 3]| a == b || a.map(|n| n.min(2)) == b.map(|n| n.min(2));
        are_like(self.owned, other.owned) && are_like(self.collected, other.collected)
    }

    /// Takes copies away and returns the dust for them.
    fn turn_to_dust(&mut self, quality: Quality, copies: u8) -> u64 {
        self.owned[quality as usize] -= copies;
        u64::from(copies) * dust_value(self.rarity, quality)
    }
}

impl Collection {
    /// Applies the dust mode to the starting copies too.
    pub fn new(
        cards: &[Card],
        rules: &Rules,
        goal: &Goal,
        mode: DustMode,
        starting_dust: u64,
    ) -> Collection {
        let goal_copies = cards.iter().map(|card| u32::from(card.wanted)).sum::<u32>();
        let mut prices = [0; 8];
        for rarity in Rarity::ALL {
            let [normal, golden] = CRAFT[rarity as usize];
            prices[price_index(rarity, true)] = golden - normal;
            prices[price_index(rarity, false)] = match goal.quality {
                Quality::Normal => normal,
                Quality::Golden | Quality::Signature => golden,
            };
        }

        let mut collection = Collection {
            cards: cards
                .iter()
                .map(|card| Holding {
                    owned: card.owned,
                    collected: card.owned,
                    locked: card.locked,
                    rarity: card.rarity,
                    wanted: card.wanted,
                    craftable: card.craftable && goal.quality != Quality::Signature,
                    pack_qualities: card.pack_qualities,
                    missing: 0,
                    upgrades: 0,
                })
                .collect(),
            dust: starting_dust,
            mode,
            goal_quality: goal.quality,
            reroll: rules.reroll,
            golden_upgrade: rules.golden_upgrade && goal.quality == Quality::Golden,
            signature_dust: rules.signature_dust,
            goal_copies,
            needed_copies: (goal_copies * u32::from(goal.percent)).div_ceil(100).max(1),
            missing: 0,
            craftable: [0; 8],
            prices,
            changed: Vec::new(),
        };
        for card in 0..cards.len() {
            collection.settle(card as u32, collection.cards[card]);
        }
        collection.clear_changed();
        collection
    }

    /// Gives the player a copy, then rerolls or dusts what became extra.
    ///
    /// `pool` holds the cards that an extra copy of lower quality may turn into:
    /// distinct numbers of cards with the same rarity from the same pack. A
    /// complete card, whose `collected` has reached `max_copies`, is never
    /// chosen, so complete cards (this one included) may stay in `pool`. Nor is a
    /// card that packs do not give in the quality of the extra copy. The choice
    /// is even among the others and takes constant time while they are a fair
    /// share of `pool`; if they are rare, it searches the whole `pool`.
    /// Pass an empty `pool` once all cards of the rarity are complete. Without
    /// `Rules::reroll` it is not read.
    pub fn add(&mut self, card: u32, quality: Quality, rng: &mut Rng, pool: &[u32]) {
        if quality == Quality::Normal {
            // The usual cases late in a trial: the new copy is dusted at once, or it
            // is one more of many. Nothing else changes, so the rest of the function
            // would do the same, but slower.
            let holding = &mut self.cards[card as usize];
            let playset = u32::from(holding.rarity.max_copies());
            let is_dusted = self.mode != DustMode::Off && holding.copies() >= playset;
            let is_one_of_many =
                self.mode == DustMode::Off && holding.owned[Quality::Normal as usize] >= 2;
            if is_dusted || is_one_of_many {
                if holding.collected[Quality::Normal as usize] < 2 {
                    self.changed.push(card);
                }
                holding.gain(quality);
                if is_dusted {
                    self.dust += holding.turn_to_dust(quality, 1);
                }
                return;
            }
        }

        let mut new = self.cards[card as usize];
        new.gain(quality);
        // This card is complete: it has an extra copy besides the new one.
        let can_take = |other: u32, extra: Quality| {
            other != card && self.cards[other as usize].can_take(extra)
        };
        if let Some(extra) = self.rerolled_quality(&new, quality)
            && let Some(replacement) = rng.pick(pool, |other| can_take(other, extra))
        {
            new.owned[extra as usize] -= 1;
            let mut other = self.cards[replacement as usize];
            debug_assert_eq!(
                other.rarity, new.rarity,
                "a reroll gives a card of the same rarity"
            );
            other.gain(extra);
            self.settle(replacement, other);
        }
        self.settle(card, new);
    }

    /// The cards that changed since `clear_changed` so that `gain` or the choice
    /// of the next card in a pack may differ. A card may be there twice.
    pub(crate) fn changed(&self) -> &[u32] {
        &self.changed
    }

    pub(crate) fn clear_changed(&mut self) {
        self.changed.clear();
    }

    /// Brings back `start`, where this collection was cloned from. `added` are the
    /// cards that `add` has got since then. Takes much less time than a new clone.
    /// Nobody may have called `clear_changed` in between.
    pub(crate) fn undo(&mut self, start: &Collection, added: &[u32]) {
        // A card that a reroll gave changes its `collected`, so `changed` has it.
        for &card in added.iter().chain(&self.changed) {
            self.cards[card as usize] = start.cards[card as usize];
        }
        self.changed.clear();
        self.dust = start.dust;
        self.missing = start.missing;
        self.craftable = start.craftable;
    }

    /// What `add` would bring now.
    pub(crate) fn gain(&self, card: u32, quality: Quality) -> Gain {
        self.gain_for(&self.cards[card as usize], quality)
    }

    fn gain_for(&self, before: &Holding, quality: Quality) -> Gain {
        let (after, dust) = self.with_copy(before, quality);
        let (missing_before, upgrades_before) = self.count_missing(before);
        let (missing, upgrades) = self.count_missing(&after);
        let saved_by_upgrade = CRAFT[before.rarity as usize][Quality::Normal as usize] as i32;
        Gain {
            goal_copies: missing_before - missing,
            dust: dust as i32
                + (i32::from(upgrades) - i32::from(upgrades_before)) * saved_by_upgrade,
        }
    }

    /// `gain` by `Quality` for a card with each `gain_key`. The same for all
    /// states of a collection.
    pub(crate) fn gains_by_key(&self) -> Vec<[Gain; 3]> {
        let gains = |key: usize| {
            let digit = |n: u32| (key / 3usize.pow(n) % 3) as u8;
            let mut copies = Holding {
                owned: [digit(0), digit(1), digit(2)],
                locked: digit(3),
                rarity: Rarity::ALL[key / 81 % 4],
                wanted: (key / 324) as u8,
                // The rest does not matter.
                collected: [0; 3],
                craftable: false,
                pack_qualities: [false; 3],
                missing: 0,
                upgrades: 0,
            };
            self.dust_unwanted(&mut copies);
            Quality::ALL.map(|quality| self.gain_for(&copies, quality))
        };
        (0..81 * 4 * 3).map(gains).collect()
    }

    /// Number of the state that decides `gain`. More copies of one quality than
    /// two make no difference.
    pub(crate) fn gain_key(&self, card: u32) -> usize {
        let card = &self.cards[card as usize];
        let [normal, golden, signature] = card.owned.map(|n| usize::from(n.min(2)));
        let locked = usize::from(card.locked.min(2));
        normal
            + 3 * golden
            + 9 * signature
            + 27 * locked
            + 81 * card.rarity as usize
            + 324 * usize::from(card.wanted)
    }

    /// Whether the player has the card right after `add`.
    pub(crate) fn keeps_card(&self, card: u32, quality: Quality) -> bool {
        self.with_copy(&self.cards[card as usize], quality)
            .0
            .is_owned()
    }

    /// Whether the player has one more normal copy of the card after `add`.
    pub(crate) fn keeps_normal(&self, card: u32) -> bool {
        let card = &self.cards[card as usize];
        let normal = Quality::Normal as usize;
        self.with_copy(card, Quality::Normal).0.owned[normal] > card.owned[normal]
    }

    /// Whether an extra normal copy of another card may turn into this one, and the
    /// player keeps it.
    pub(crate) fn can_take_normal(&self, card: u32) -> bool {
        let holding = &self.cards[card as usize];
        holding.can_take(Quality::Normal) && self.keeps_normal(card)
    }

    /// Whether the mode dusts every copy of the card in this quality, needed or not.
    pub(crate) fn dusts_at_once(&self, card: u32, quality: Quality) -> bool {
        self.dusts_all(&self.cards[card as usize], quality)
    }

    /// The card after `add` without a reroll, and the dust from it.
    fn with_copy(&self, card: &Holding, quality: Quality) -> (Holding, u64) {
        let mut card = *card;
        card.gain(quality);
        let dust = self.dust_unwanted(&mut card);
        (card, dust)
    }

    pub fn dust(&self) -> u64 {
        self.dust
    }

    /// Copies the player has ever had, dusted ones too, but not `locked` ones.
    /// Never falls, and stops at 255.
    pub fn collected(&self, card: u32) -> u8 {
        self.cards[card as usize].collected()
    }

    /// The same as `collected`, for one quality.
    pub fn collected_of(&self, card: u32, quality: Quality) -> u8 {
        self.cards[card as usize].collected[quality as usize]
    }

    /// Copies the player has now, without `locked` ones. Stops at 255.
    pub fn owned(&self, card: u32, quality: Quality) -> u8 {
        self.cards[card as usize].owned[quality as usize]
    }

    /// Whether packs give the card in this quality.
    pub(crate) fn drops_in(&self, card: u32, quality: Quality) -> bool {
        self.cards[card as usize].pack_qualities[quality as usize]
    }

    /// Whether the player has any copy that is not `locked`.
    pub(crate) fn is_owned(&self, card: u32) -> bool {
        self.cards[card as usize].is_owned()
    }

    /// Copies of the card that the goal asks for and the player does not have.
    pub(crate) fn missing_of(&self, card: u32) -> u8 {
        self.cards[card as usize].missing
    }

    /// Craft prices of the copies in `missing_of`, cheapest first. Empty if the
    /// card cannot be crafted. `more_upgrades` counts upgrades that normal copies
    /// still to come will make possible.
    pub(crate) fn craft_prices(&self, card: u32, more_upgrades: u8) -> impl Iterator<Item = u64> {
        let card = &self.cards[card as usize];
        let copies = if card.craftable { card.missing } else { 0 };
        let upgrades = card.upgrades + more_upgrades;
        (0..copies).map(move |copy| self.prices[price_index(card.rarity, copy < upgrades)])
    }

    /// How many more upgrades of the card would help, if the player had enough
    /// normal copies.
    pub(crate) fn missing_upgrades(&self, card: u32) -> u8 {
        let card = &self.cards[card as usize];
        if self.golden_upgrade && card.craftable {
            card.missing - card.upgrades
        } else {
            0
        }
    }

    /// Craft price of a copy in the goal quality, for cards that cannot be
    /// crafted too.
    pub(crate) fn full_price(&self, rarity: Rarity) -> u64 {
        self.prices[price_index(rarity, false)]
    }

    /// Copies still needed for the goal's percent, before any crafting.
    pub fn missing_copies(&self) -> u32 {
        self.needed_copies
            .saturating_sub(self.goal_copies - self.missing)
    }

    /// `missing_copies` that are left after crafting as many as the dust pays
    /// for.
    pub(crate) fn missing_after_dust(&self) -> u32 {
        let mut missing = self.missing_copies();
        let mut dust = self.dust;
        for (&copies, &price) in self.craftable.iter().zip(&self.prices) {
            let affordable = dust.checked_div(price).unwrap_or(u64::MAX);
            let crafted = u64::from(missing.min(copies)).min(affordable);
            dust -= crafted * price;
            missing -= crafted as u32;
        }
        missing
    }

    /// Price of the missing copies, cheapest first. `None` if too few of them
    /// can be crafted.
    pub fn craft_cost(&self) -> Option<u64> {
        let mut needed = self.missing_copies();
        let mut cost = 0;
        for (&copies, &price) in self.craftable.iter().zip(&self.prices) {
            let crafted = needed.min(copies);
            cost += u64::from(crafted) * price;
            needed -= crafted;
        }
        (needed == 0).then_some(cost)
    }

    /// What `craft_cost` pays for, by `Rarity`: copies at the full price, and
    /// upgrades of normal copies.
    pub(crate) fn crafted_copies(&self) -> [[u32; 2]; 4] {
        let mut needed = self.missing_copies();
        let mut copies = [[0; 2]; 4];
        for rarity in Rarity::ALL {
            for upgrade in [true, false] {
                let crafted = needed.min(self.craftable[price_index(rarity, upgrade)]);
                copies[rarity as usize][usize::from(upgrade)] = crafted;
                needed -= crafted;
            }
        }
        copies
    }

    /// The goal is met, or the dust is enough to craft the rest.
    pub fn is_done(&self) -> bool {
        self.craft_cost().is_some_and(|cost| cost <= self.dust)
    }

    /// Whether the dust that is still to come can pay for all that is missing.
    pub(crate) fn can_dust_finish(&self) -> bool {
        self.mode != DustMode::Off && self.craft_cost().is_some()
    }

    fn can_be_dusted(&self, quality: Quality) -> bool {
        quality != Quality::Signature || self.signature_dust
    }

    /// Whether the mode dusts every copy of this quality, needed or not.
    fn dusts_all(&self, card: &Holding, quality: Quality) -> bool {
        let premium_outside_goal =
            quality != Quality::Normal && !(card.wanted > 0 && quality == self.goal_quality);
        let unwanted = match self.mode {
            DustMode::Off | DustMode::Extras => false,
            DustMode::ExtrasAndPremium => premium_outside_goal,
            DustMode::OutsideGoal => premium_outside_goal || card.wanted == 0,
        };
        unwanted && self.can_be_dusted(quality)
    }

    /// So many copies of a card stay with the player, and the others are extra: a
    /// playset, or only what the goal asks for if all the rest turns into dust.
    fn kept_copies(&self, card: &Holding) -> u8 {
        if self.mode == DustMode::OutsideGoal && card.wanted > 0 {
            card.wanted
        } else {
            card.rarity.max_copies()
        }
    }

    /// Copies of this quality that may be given up when the card has extra ones:
    /// a premium goal keeps all that it needs of its own quality.
    fn spare_copies(&self, card: &Holding, quality: Quality) -> u8 {
        if !self.can_be_dusted(quality) {
            return 0;
        }
        let protected =
            card.wanted > 0 && quality != Quality::Normal && quality == self.goal_quality;
        let kept = if protected { self.kept_copies(card) } else { 0 };
        card.owned[quality as usize].saturating_sub(kept)
    }

    /// The quality of the copy that the arrival of a better one lets the player
    /// turn into another card.
    fn rerolled_quality(&self, card: &Holding, arrived: Quality) -> Option<Quality> {
        let playset = card.rarity.max_copies();
        if !self.reroll || card.copies_above(playset) == 0 || self.dusts_all(card, arrived) {
            return None;
        }
        Quality::ALL
            .into_iter()
            .find(|&quality| self.spare_copies(card, quality) > 0)
            .filter(|&extra| extra < arrived)
    }

    /// Replaces the copies of a card by `new`, dusts what the mode does not keep
    /// and brings the counters up to date.
    fn settle(&mut self, card: u32, mut new: Holding) {
        self.dust += self.dust_unwanted(&mut new);
        self.recount(&mut new);
        let old = std::mem::replace(&mut self.cards[card as usize], new);
        if !new.is_like(&old) {
            self.changed.push(card);
        }
    }

    /// Takes away what the mode does not keep and returns the dust for it.
    fn dust_unwanted(&self, card: &mut Holding) -> u64 {
        if self.mode == DustMode::Off {
            return 0;
        }
        let mut dust = 0;
        for quality in Quality::ALL {
            if self.dusts_all(card, quality) {
                dust += card.turn_to_dust(quality, card.owned[quality as usize]);
            }
        }
        let kept = self.kept_copies(card);
        for quality in Quality::ALL {
            let spare = self.spare_copies(card, quality);
            let copies = card.copies_above(kept).min(u32::from(spare));
            dust += card.turn_to_dust(quality, copies as u8);
        }
        dust
    }

    /// Copies of the goal that the player does not have, and how many of them can
    /// be made by upgrading a normal one.
    fn count_missing(&self, card: &Holding) -> (u8, u8) {
        if card.wanted == 0 {
            return (0, 0);
        }
        let counted = match self.goal_quality {
            Quality::Normal => card.copies(),
            Quality::Golden | Quality::Signature => {
                u32::from(card.owned[self.goal_quality as usize])
            }
        };
        let missing = card.wanted - counted.min(u32::from(card.wanted)) as u8;
        let upgrades = if self.golden_upgrade {
            missing.min(card.owned[Quality::Normal as usize])
        } else {
            0
        };
        (missing, upgrades)
    }

    /// Brings the counters of the card and of the collection up to date.
    fn recount(&mut self, card: &mut Holding) {
        let (missing, upgrades) = self.count_missing(card);
        let replace = |total: &mut u32, old: u8, new: u8| {
            *total = *total + u32::from(new) - u32::from(old);
        };
        replace(&mut self.missing, card.missing, missing);
        if card.craftable {
            replace(
                &mut self.craftable[price_index(card.rarity, true)],
                card.upgrades,
                upgrades,
            );
            replace(
                &mut self.craftable[price_index(card.rarity, false)],
                card.missing - card.upgrades,
                missing - upgrades,
            );
        }
        card.missing = missing;
        card.upgrades = upgrades;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::Protection;
    use DustMode::{Extras, ExtrasAndPremium, Off, OutsideGoal};
    use Quality::{Golden, Normal, Signature};
    use Rarity::{Common, Epic, Legendary, Rare};

    const RULES: Rules = Rules {
        protection: Protection::All,
        playset_cap_in_pack: true,
        reroll: false,
        golden_upgrade: false,
        signature_dust: true,
    };
    const REROLL: Rules = Rules {
        reroll: true,
        ..RULES
    };
    const UPGRADE: Rules = Rules {
        golden_upgrade: true,
        ..RULES
    };
    const NO_SIGNATURE_DUST: Rules = Rules {
        signature_dust: false,
        ..RULES
    };

    fn card(rarity: Rarity, owned: [u8; 3]) -> Card {
        Card {
            rarity,
            wanted: rarity.max_copies(),
            craftable: true,
            pack_qualities: [true; 3],
            owned,
            locked: 0,
        }
    }

    fn all_of(quality: Quality) -> Goal {
        Goal {
            quality,
            percent: 100,
        }
    }

    /// A full goal of any quality, without starting dust.
    fn start(cards: &[Card], rules: &Rules, mode: DustMode) -> Collection {
        Collection::new(cards, rules, &all_of(Normal), mode, 0)
    }

    /// Adds one copy of card 0, with nothing to turn an extra copy into.
    fn add(c: &mut Collection, quality: Quality) {
        c.add(0, quality, &mut Rng::new(1), &[]);
    }

    fn copies(c: &Collection, card: u32) -> [u8; 3] {
        Quality::ALL.map(|q| c.owned(card, q))
    }

    #[test]
    fn extra_common_gives_dust() {
        let mut c = start(&[card(Common, [2, 0, 0])], &RULES, Extras);
        add(&mut c, Normal);
        assert_eq!((c.dust(), copies(&c, 0)), (5, [2, 0, 0]));
    }

    #[test]
    fn extras_keep_the_golden_copy() {
        let mut c = start(&[card(Common, [2, 0, 0])], &RULES, Extras);
        add(&mut c, Golden);
        assert_eq!((c.dust(), copies(&c, 0)), (5, [1, 1, 0]));
    }

    #[test]
    fn premium_mode_dusts_needed_golden() {
        let mut c = start(&[card(Legendary, [0; 3])], &RULES, ExtrasAndPremium);
        add(&mut c, Golden);
        assert_eq!((c.dust(), copies(&c, 0)), (1600, [0, 0, 0]));
        assert_eq!(c.collected(0), 1);
    }

    #[test]
    fn outside_goal_is_dusted() {
        let outside = Card {
            wanted: 0,
            ..card(Rare, [0; 3])
        };
        let mut c = start(&[outside], &RULES, OutsideGoal);
        add(&mut c, Normal);
        assert_eq!((c.dust(), copies(&c, 0)), (20, [0, 0, 0]));
    }

    #[test]
    fn off_never_gives_dust() {
        let mut c = start(&[card(Common, [2, 0, 0])], &RULES, Off);
        add(&mut c, Normal);
        assert_eq!((c.dust(), copies(&c, 0)), (0, [3, 0, 0]));
    }

    #[test]
    fn signature_dust_follows_rules() {
        for (rules, dust, kept) in [
            (RULES, 1600, [1, 0, 0]),
            // The signature copy stays, so the normal one is extra.
            (NO_SIGNATURE_DUST, 400, [0, 0, 1]),
        ] {
            let mut c = start(&[card(Legendary, [1, 0, 0])], &rules, ExtrasAndPremium);
            add(&mut c, Signature);
            assert_eq!((c.dust(), copies(&c, 0)), (dust, kept));
        }
    }

    #[test]
    fn locked_copy_counts_but_stays() {
        let locked = Card {
            locked: 1,
            ..card(Legendary, [0; 3])
        };
        let mut c = start(&[locked], &RULES, Extras);
        assert_eq!(c.collected(0), 0);
        add(&mut c, Normal);
        assert_eq!((c.dust(), copies(&c, 0)), (400, [0, 0, 0]));
        assert_eq!(c.collected(0), 1);
        assert!(c.is_done());
    }

    #[test]
    fn golden_upgrade_costs_the_difference() {
        for (rules, cost) in [(UPGRADE, 1600), (RULES, 3200)] {
            let cards = [card(Legendary, [1, 0, 0])];
            let c = Collection::new(&cards, &rules, &all_of(Golden), Extras, 0);
            assert_eq!(c.craft_cost(), Some(cost));
        }
    }

    #[test]
    fn reroll_replaces_lower_copy() {
        let cards = [card(Common, [2, 0, 0]), card(Common, [0; 3])];
        let mut c = start(&cards, &REROLL, Extras);
        c.add(0, Golden, &mut Rng::new(1), &[0, 1]);
        assert_eq!(c.dust(), 0);
        assert_eq!(copies(&c, 0), [1, 1, 0]);
        assert_eq!(copies(&c, 1), [1, 0, 0]);
        assert_eq!((c.collected(0), c.collected(1)), (3, 1));
    }

    #[test]
    fn cheapest_cards_are_crafted_first() {
        let cards = [card(Legendary, [0; 3]), card(Common, [0; 3])];
        let goal = Goal {
            quality: Normal,
            percent: 50,
        };
        let c = Collection::new(&cards, &RULES, &goal, Extras, 0);
        assert_eq!(c.missing_copies(), 2);
        assert_eq!(c.craft_cost(), Some(80));
    }

    #[test]
    fn dust_values_by_rarity_and_quality() {
        for (rarity, values) in [
            (Common, [5, 50, 50]),
            (Rare, [20, 100, 100]),
            (Epic, [100, 400, 400]),
            (Legendary, [400, 1600, 1600]),
        ] {
            for (quality, value) in Quality::ALL.into_iter().zip(values) {
                let outside = Card {
                    wanted: 0,
                    ..card(rarity, [0; 3])
                };
                let mut c = start(&[outside], &RULES, OutsideGoal);
                add(&mut c, quality);
                assert_eq!(c.dust(), value, "{quality:?} {rarity:?}");
            }
        }
    }

    #[test]
    fn craft_costs_by_rarity_and_quality() {
        for (rarity, normal, golden, upgrade) in [
            (Common, 40, 400, 360),
            (Rare, 100, 800, 700),
            (Epic, 400, 1600, 1200),
            (Legendary, 1600, 3200, 1600),
        ] {
            // One copy is missing, whatever the rarity.
            let cards = [card(rarity, [0; 3])];
            let one_copy = |quality, rules| {
                let goal = Goal {
                    quality,
                    percent: 1,
                };
                Collection::new(&cards, rules, &goal, Extras, 0).craft_cost()
            };
            assert_eq!(one_copy(Normal, &UPGRADE), Some(normal));
            assert_eq!(one_copy(Golden, &UPGRADE), Some(golden));

            let cards = [card(rarity, [1, 0, 0])];
            let goal = Goal {
                quality: Golden,
                percent: 1,
            };
            let c = Collection::new(&cards, &UPGRADE, &goal, Extras, 0);
            assert_eq!(c.craft_cost(), Some(upgrade));
        }
    }

    #[test]
    fn each_normal_copy_pays_for_one_upgrade() {
        let cost = |owned, locked| {
            let cards = [Card {
                locked,
                ..card(Common, owned)
            }];
            Collection::new(&cards, &UPGRADE, &all_of(Golden), Extras, 0).craft_cost()
        };
        assert_eq!(cost([0, 0, 0], 0), Some(800));
        assert_eq!(cost([1, 0, 0], 0), Some(760));
        assert_eq!(cost([2, 0, 0], 0), Some(720));
        assert_eq!(cost([1, 1, 0], 0), Some(360));
        assert_eq!(cost([0, 0, 0], 2), Some(800), "a locked copy cannot pay");
    }

    #[test]
    fn premium_mode_keeps_the_goal_quality() {
        let cards = [card(Rare, [0; 3])];
        for (goal, quality, dust, kept) in [
            (Golden, Golden, 0, [0, 1, 0]),
            (Golden, Signature, 100, [0, 0, 0]),
            (Signature, Signature, 0, [0, 0, 1]),
            (Signature, Golden, 100, [0, 0, 0]),
        ] {
            for mode in [ExtrasAndPremium, OutsideGoal] {
                let mut c = Collection::new(&cards, &RULES, &all_of(goal), mode, 0);
                add(&mut c, quality);
                assert_eq!((c.dust(), copies(&c, 0)), (dust, kept), "{goal:?} {mode:?}");
            }
        }
    }

    #[test]
    fn premium_copies_of_other_cards_are_not_in_the_goal() {
        let outside = Card {
            wanted: 0,
            ..card(Epic, [0; 3])
        };
        let mut c = Collection::new(&[outside], &RULES, &all_of(Golden), ExtrasAndPremium, 0);
        add(&mut c, Golden);
        assert_eq!((c.dust(), copies(&c, 0)), (400, [0, 0, 0]));
        add(&mut c, Normal);
        assert_eq!((c.dust(), copies(&c, 0)), (400, [1, 0, 0]));
    }

    #[test]
    fn golden_goal_dusts_extra_normal_copies() {
        let cards = [card(Common, [2, 0, 0])];
        let mut c = Collection::new(&cards, &RULES, &all_of(Golden), Extras, 0);
        assert_eq!(c.missing_copies(), 2);
        add(&mut c, Golden);
        assert_eq!((c.dust(), copies(&c, 0)), (5, [1, 1, 0]));
        assert_eq!(c.missing_copies(), 1);
        add(&mut c, Golden);
        assert_eq!((c.dust(), copies(&c, 0)), (10, [0, 2, 0]));
        assert!(c.is_done());
        add(&mut c, Golden);
        assert_eq!((c.dust(), copies(&c, 0)), (60, [0, 2, 0]));
    }

    #[test]
    fn normal_goal_counts_every_quality_and_locked_copies() {
        for (owned, locked) in [([1, 0, 1], 0), ([0, 1, 1], 0), ([0, 1, 0], 1)] {
            let cards = [Card {
                locked,
                ..card(Epic, owned)
            }];
            assert!(start(&cards, &RULES, Off).is_done(), "{owned:?}");
        }
    }

    #[test]
    fn locked_copy_does_not_count_for_a_premium_goal() {
        let cards = [Card {
            locked: 1,
            ..card(Common, [0; 3])
        }];
        for goal in [Golden, Signature] {
            let mut c = Collection::new(&cards, &UPGRADE, &all_of(goal), Extras, 0);
            assert_eq!(c.missing_copies(), 2);
            add(&mut c, goal);
            assert_eq!((c.dust(), c.missing_copies()), (0, 1));
        }
    }

    #[test]
    fn goal_quality_is_kept_beside_a_locked_copy() {
        let cards = [Card {
            locked: 1,
            ..card(Legendary, [0; 3])
        }];
        for goal in [Golden, Signature] {
            for mode in DustMode::ALL {
                let mut c = Collection::new(&cards, &REROLL, &all_of(goal), mode, 0);
                add(&mut c, goal);
                assert_eq!((c.dust(), c.owned(0, goal)), (0, 1), "{goal:?} {mode:?}");
                assert_eq!(c.missing_copies(), 0);
                // One more is above the playable number of this quality.
                add(&mut c, goal);
                let left = if mode == Off { (0, 2) } else { (1600, 1) };
                assert_eq!((c.dust(), c.owned(0, goal)), left, "{goal:?} {mode:?}");
            }
        }
    }

    #[test]
    fn golden_goal_gives_up_the_signature_copy() {
        let pool = &[0, 1];
        for (owned, arrived) in [([0, 0, 1], Golden), ([0, 1, 0], Signature)] {
            let cards = [card(Legendary, owned), card(Legendary, [0; 3])];
            for (mode, dust, kept) in [(Extras, 1600, [0, 1, 0]), (Off, 0, [0, 1, 1])] {
                let mut c = Collection::new(&cards, &REROLL, &all_of(Golden), mode, 0);
                c.add(0, arrived, &mut Rng::new(1), pool);
                assert_eq!((c.dust(), copies(&c, 0)), (dust, kept), "{arrived:?}");
                assert_eq!(copies(&c, 1), [0, 0, 0], "no reroll");
            }
        }
    }

    #[test]
    fn signature_goal_gives_up_the_golden_copy() {
        let cards = [card(Legendary, [0, 1, 0]), card(Legendary, [0; 3])];
        for (rules, dust, other) in [(RULES, 1600, [0, 0, 0]), (REROLL, 0, [0, 1, 0])] {
            let mut c = Collection::new(&cards, &rules, &all_of(Signature), Extras, 0);
            c.add(0, Signature, &mut Rng::new(1), &[0, 1]);
            assert_eq!((c.dust(), copies(&c, 0)), (dust, [0, 0, 1]));
            assert_eq!(copies(&c, 1), other);
        }
    }

    #[test]
    fn only_a_playset_of_the_goal_quality_is_protected() {
        for (owned, dust, kept) in [
            ([2, 2, 1], 10 + 50, [0, 2, 0]),
            ([1, 3, 0], 5 + 50, [0, 2, 0]),
            ([0, 1, 2], 50, [0, 1, 1]),
        ] {
            let cards = [card(Common, owned)];
            let c = Collection::new(&cards, &RULES, &all_of(Golden), Extras, 0);
            assert_eq!((c.dust(), copies(&c, 0)), (dust, kept), "{owned:?}");
        }
        // Outside the goal the golden copy is the lowest, as usual.
        let outside = Card {
            wanted: 0,
            ..card(Common, [0, 1, 2])
        };
        let c = Collection::new(&[outside], &RULES, &all_of(Golden), Extras, 0);
        assert_eq!((c.dust(), copies(&c, 0)), (50, [0, 0, 2]));
    }

    #[test]
    fn signature_copy_stays_when_it_cannot_be_dusted() {
        for mode in DustMode::ALL {
            for in_goal in [true, false] {
                let cards = [Card {
                    wanted: u8::from(in_goal),
                    ..card(Legendary, [0; 3])
                }];
                let mut c = start(&cards, &NO_SIGNATURE_DUST, mode);
                add(&mut c, Signature);
                assert_eq!((c.dust(), copies(&c, 0)), (0, [0, 0, 1]), "{mode:?}");
                assert_eq!(c.is_done(), in_goal, "counts for a normal goal");
                add(&mut c, Signature);
                assert_eq!((c.dust(), copies(&c, 0)), (0, [0, 0, 2]), "{mode:?}");
            }
            let cards = [card(Legendary, [0, 0, 3])];
            let c = start(&cards, &NO_SIGNATURE_DUST, mode);
            assert_eq!((c.dust(), copies(&c, 0)), (0, [0, 0, 3]), "{mode:?}");
        }
    }

    #[test]
    fn signature_that_cannot_be_dusted_makes_other_copies_extra() {
        let cards = [card(Legendary, [1, 0, 0]), card(Legendary, [0; 3])];
        let reroll = Rules {
            reroll: true,
            ..NO_SIGNATURE_DUST
        };
        for mode in [Extras, ExtrasAndPremium, OutsideGoal] {
            for (rules, dust, other) in [
                (&NO_SIGNATURE_DUST, 400, [0, 0, 0]),
                (&reroll, 0, [1, 0, 0]),
            ] {
                let mut c = start(&cards, rules, mode);
                c.add(0, Signature, &mut Rng::new(1), &[0, 1]);
                assert_eq!((c.dust(), copies(&c, 0)), (dust, [0, 0, 1]), "{mode:?}");
                assert_eq!(copies(&c, 1), other, "{mode:?}");
            }
            // The starting collection follows the same rule, without rerolls.
            let c = start(&[card(Legendary, [1, 0, 1])], &reroll, mode);
            assert_eq!((c.dust(), copies(&c, 0)), (400, [0, 0, 1]), "{mode:?}");
        }
    }

    #[test]
    fn uncraftable_copies_must_drop() {
        let cards = [
            card(Common, [0; 3]),
            Card {
                craftable: false,
                ..card(Common, [0; 3])
            },
        ];
        let cost = |percent| {
            let goal = Goal {
                quality: Normal,
                percent,
            };
            let c = Collection::new(&cards, &RULES, &goal, Extras, 1_000_000);
            (c.missing_copies(), c.craft_cost(), c.is_done())
        };
        assert_eq!(cost(50), (2, Some(80), true));
        assert_eq!(cost(51), (3, None, false));
    }

    #[test]
    fn signature_goal_cannot_be_crafted() {
        let cards = [card(Legendary, [1, 0, 0])];
        let mut c = Collection::new(&cards, &UPGRADE, &all_of(Signature), Extras, 1_000_000);
        assert_eq!((c.craft_cost(), c.is_done()), (None, false));
        add(&mut c, Signature);
        assert_eq!((c.craft_cost(), c.is_done()), (Some(0), true));
    }

    #[test]
    fn needed_copies_round_up_and_are_at_least_one() {
        let cards = [card(Common, [0; 3]), card(Legendary, [0; 3])];
        for (percent, copies) in [(1, 1), (33, 1), (34, 2), (66, 2), (67, 3), (100, 3)] {
            let goal = Goal {
                quality: Normal,
                percent,
            };
            let c = Collection::new(&cards, &RULES, &goal, Extras, 0);
            assert_eq!(c.missing_copies(), copies, "{percent}%");
        }
    }

    #[test]
    fn an_empty_goal_is_never_met() {
        let c = start(&[], &RULES, Extras);
        assert_eq!((c.missing_copies(), c.craft_cost()), (1, None));
        assert!(!c.is_done());
    }

    #[test]
    fn done_as_soon_as_dust_covers_the_rest() {
        let cards = [card(Common, [2, 0, 0]), card(Common, [1, 0, 0])];
        let mut c = Collection::new(&cards, &RULES, &all_of(Normal), Extras, 34);
        add(&mut c, Normal);
        assert_eq!((c.dust(), c.is_done()), (39, false));
        add(&mut c, Normal);
        assert_eq!((c.dust(), c.is_done()), (44, true));
        assert_eq!(c.missing_copies(), 1, "crafting is not counted as owning");
    }

    #[test]
    fn dust_mode_applies_to_the_starting_collection() {
        let owned = [3, 1, 0];
        for (mode, in_goal, dust, kept) in [
            (Off, true, 7, [3, 1, 0]),
            (Extras, true, 7 + 10, [1, 1, 0]),
            (Extras, false, 7 + 10, [1, 1, 0]),
            (ExtrasAndPremium, true, 7 + 50 + 5, [2, 0, 0]),
            (OutsideGoal, false, 7 + 50 + 15, [0, 0, 0]),
        ] {
            let cards = [Card {
                wanted: u8::from(in_goal) * 2,
                ..card(Common, owned)
            }];
            let c = Collection::new(&cards, &REROLL, &all_of(Normal), mode, 7);
            assert_eq!((c.dust(), copies(&c, 0)), (dust, kept), "{mode:?}");
            assert_eq!(c.collected(0), 4);
        }
    }

    #[test]
    fn collected_copies_never_fall() {
        let mut c = start(&[card(Common, [1, 1, 0])], &RULES, ExtrasAndPremium);
        let per_quality = |c: &Collection| Quality::ALL.map(|q| c.collected_of(0, q));
        assert_eq!((c.collected(0), per_quality(&c)), (2, [1, 1, 0]));
        add(&mut c, Golden);
        add(&mut c, Signature);
        assert_eq!((c.collected(0), per_quality(&c)), (4, [1, 2, 1]));
        for _ in 0..300 {
            add(&mut c, Normal);
        }
        assert_eq!((c.collected(0), per_quality(&c)), (255, [255, 2, 1]));
    }

    #[test]
    fn owned_copies_do_not_overflow() {
        let mut c = start(&[card(Common, [250, 0, 0])], &RULES, Off);
        for _ in 0..10 {
            add(&mut c, Normal);
        }
        assert_eq!(copies(&c, 0), [255, 0, 0]);
    }

    #[test]
    fn reroll_works_when_dusting_is_off() {
        let cards = [card(Common, [2, 0, 0]), card(Common, [0; 3])];
        let mut c = start(&cards, &REROLL, Off);
        c.add(0, Golden, &mut Rng::new(1), &[0, 1]);
        assert_eq!(copies(&c, 0), [1, 1, 0]);
        assert_eq!(copies(&c, 1), [1, 0, 0]);
    }

    #[test]
    fn no_reroll_unless_the_rules_allow_it() {
        let cards = [card(Common, [2, 0, 0]), card(Common, [0; 3])];
        let mut c = start(&cards, &RULES, Extras);
        c.add(0, Golden, &mut Rng::new(1), &[0, 1]);
        assert_eq!((c.dust(), copies(&c, 0)), (5, [1, 1, 0]));
        assert_eq!(copies(&c, 1), [0, 0, 0]);
    }

    #[test]
    fn extra_copy_follows_the_mode_when_nothing_can_replace_it() {
        let cards = [card(Common, [2, 0, 0]), card(Common, [2, 0, 0])];
        for pool in [&[][..], &[0], &[0, 1]] {
            for (mode, dust, kept) in [(Extras, 5, [1, 1, 0]), (Off, 0, [2, 1, 0])] {
                let mut c = start(&cards, &REROLL, mode);
                c.add(0, Golden, &mut Rng::new(1), pool);
                assert_eq!((c.dust(), copies(&c, 0)), (dust, kept), "{mode:?} {pool:?}");
                assert_eq!(copies(&c, 1), [2, 0, 0]);
            }
        }
    }

    #[test]
    fn reroll_needs_an_extra_copy_of_lower_quality() {
        let other = card(Common, [0; 3]);
        for (owned, locked, quality, kept) in [
            ([1, 0, 0], 0, Golden, [1, 1, 0]), // not extra
            ([2, 0, 0], 0, Normal, [2, 0, 0]), // same quality
            ([0, 2, 0], 0, Golden, [0, 2, 0]), // same quality
            ([0, 0, 2], 0, Golden, [0, 0, 2]), // the copy that arrived is the lowest
            ([0, 0, 0], 2, Golden, [0, 0, 0]), // locked copies stay
        ] {
            let cards = [
                Card {
                    locked,
                    ..card(Common, owned)
                },
                other.clone(),
            ];
            let mut c = start(&cards, &REROLL, Extras);
            c.add(0, quality, &mut Rng::new(1), &[0, 1]);
            assert_eq!(copies(&c, 0), kept, "{owned:?} {locked} {quality:?}");
            assert_eq!(copies(&c, 1), [0, 0, 0], "{owned:?} {locked} {quality:?}");
        }
    }

    #[test]
    fn copy_that_is_dusted_at_once_starts_no_reroll() {
        let cards = [card(Common, [2, 0, 0]), card(Common, [0; 3])];
        for quality in [Golden, Signature] {
            let mut c = start(&cards, &REROLL, ExtrasAndPremium);
            c.add(0, quality, &mut Rng::new(1), &[0, 1]);
            assert_eq!((c.dust(), copies(&c, 0)), (50, [2, 0, 0]));
            assert_eq!(copies(&c, 1), [0, 0, 0]);
        }
    }

    #[test]
    fn reroll_respects_the_quality() {
        let only = |pack_qualities| Card {
            pack_qualities,
            ..card(Legendary, [0; 3])
        };
        for (owned, arrived, taker) in [
            ([1, 0, 0], Golden, 2),
            ([1, 0, 0], Signature, 2),
            ([0, 1, 0], Signature, 3),
        ] {
            let cards = [
                card(Legendary, owned),
                only([false, false, true]),
                only([true, false, true]),
                only([false, true, true]),
            ];
            for seed in 0..50 {
                let mut c = start(&cards, &REROLL, Extras);
                c.add(0, arrived, &mut Rng::new(seed), &[0, 1, 2, 3]);
                assert_eq!(copies(&c, taker), owned, "{arrived:?}");
                assert_eq!((c.dust(), c.missing_copies()), (0, 2));

                // Without that card the copy is extra as usual.
                let mut c = start(&cards, &REROLL, Extras);
                let others: Vec<u32> = (0..4).filter(|&card| card != taker).collect();
                c.add(0, arrived, &mut Rng::new(seed), &others);
                let dust = if owned[0] == 1 { 400 } else { 1600 };
                assert_eq!((c.dust(), c.missing_copies()), (dust, 3), "{arrived:?}");
            }
        }
    }

    #[test]
    fn rerolled_copy_keeps_its_quality() {
        let cards = [card(Legendary, [0, 1, 0]), card(Legendary, [0; 3])];
        let mut c = start(&cards, &REROLL, Extras);
        c.add(0, Signature, &mut Rng::new(1), &[0, 1]);
        assert_eq!((copies(&c, 0), copies(&c, 1)), ([0, 0, 1], [0, 1, 0]));
        assert_eq!((c.dust(), c.collected_of(1, Golden)), (0, 1));
    }

    #[test]
    fn rerolled_copy_follows_the_mode() {
        let outside = Card {
            wanted: 0,
            ..card(Legendary, [0; 3])
        };
        let cards = [card(Legendary, [1, 0, 0]), outside];
        for (mode, dust, kept) in [(Extras, 0, [1, 0, 0]), (OutsideGoal, 400, [0, 0, 0])] {
            let mut c = Collection::new(&cards, &REROLL, &all_of(Golden), mode, 0);
            c.add(0, Golden, &mut Rng::new(1), &[0, 1]);
            assert_eq!(copies(&c, 0), [0, 1, 0]);
            assert_eq!((c.dust(), copies(&c, 1)), (dust, kept), "{mode:?}");
            assert_eq!(c.collected(1), 1);
        }
    }

    #[test]
    fn a_reroll_never_starts_another() {
        // The golden copy that card 1 gets makes its normal copy extra.
        let second = Card {
            locked: 1,
            ..card(Common, [1, 0, 0])
        };
        let cards = [card(Common, [0, 2, 0]), second, card(Common, [0; 3])];
        let mut c = start(&cards, &REROLL, Extras);
        c.add(0, Signature, &mut Rng::new(1), &[0, 1]);
        assert_eq!(copies(&c, 0), [0, 1, 1]);
        assert_eq!((c.dust(), copies(&c, 1)), (5, [0, 1, 0]));
        assert_eq!(copies(&c, 2), [0, 0, 0]);
    }

    #[test]
    #[cfg(debug_assertions)]
    #[should_panic(expected = "same rarity")]
    fn pool_of_another_rarity_is_a_mistake() {
        let cards = [card(Common, [2, 0, 0]), card(Rare, [0; 3])];
        let mut c = start(&cards, &REROLL, Extras);
        c.add(0, Golden, &mut Rng::new(1), &[1]);
    }

    #[test]
    fn reroll_picks_evenly_among_incomplete_cards() {
        // Cards 0..=100 are complete, so most of the pool is stale.
        let mut cards = vec![card(Common, [2, 0, 0]); 101];
        cards.extend([card(Common, [0; 3]), card(Common, [1, 0, 0])]);
        cards.push(card(Common, [0; 3]));
        let pool: Vec<u32> = (0..104).collect();
        let fresh = start(&cards, &REROLL, Extras);
        let mut rng = Rng::new(5);
        let mut picked = [0u32; 3];
        for _ in 0..30_000 {
            let mut c = fresh.clone();
            c.add(0, Golden, &mut rng, &pool);
            assert_eq!(c.dust(), 0);
            for (i, count) in picked.iter_mut().enumerate() {
                *count += u32::from(c.collected(101 + i as u32) > fresh.collected(101 + i as u32));
            }
        }
        assert_eq!(picked.iter().sum::<u32>(), 30_000);
        assert!(
            picked.iter().all(|&n| n.abs_diff(10_000) < 400),
            "{picked:?}"
        );
    }

    #[test]
    fn gain_is_what_a_copy_brings() {
        let mut rng = Rng::new(8);
        let mut brought = [0; 3];
        for round in 0..3_000 {
            let mut flip = || rng.below(2) == 1;
            let rules = Rules {
                golden_upgrade: flip(),
                signature_dust: flip(),
                ..RULES
            };
            let goal = all_of(Quality::ALL[round % 3]);
            let mode = DustMode::ALL[round / 3 % 4];
            let wanted = rng.below(4) as u8;
            let rarity = Rarity::ALL[rng.below(4) as usize];
            let card = Card {
                wanted: wanted.min(rarity.max_copies()),
                craftable: true,
                locked: rng.below(5).saturating_sub(2) as u8,
                ..card(rarity, [0; 3].map(|_| rng.below(4).saturating_sub(1) as u8))
            };
            let before = Collection::new(std::slice::from_ref(&card), &rules, &goal, mode, 0);
            let by_key = before.gains_by_key()[before.gain_key(0)];
            for quality in Quality::ALL {
                let gain = before.gain(0, quality);
                assert_eq!(gain, by_key[quality as usize]);

                let mut after = before.clone();
                add(&mut after, quality);
                let state = || format!("{quality:?} to {before:?}");
                let copies = before.missing_of(0) - after.missing_of(0);
                assert_eq!(gain.goal_copies, copies, "{}", state());
                assert_eq!(
                    after.is_owned(0),
                    before.keeps_card(0, quality),
                    "{}",
                    state()
                );
                // The dust, and what the upgrades save on top of the full price.
                let saved = |c: &Collection| {
                    let full = u64::from(c.missing_of(0)) * c.full_price(card.rarity);
                    c.dust() + full - c.craft_prices(0, 0).sum::<u64>()
                };
                if goal.quality != Signature {
                    let dust = saved(&after) as i64 - saved(&before) as i64;
                    assert_eq!(i64::from(gain.dust), dust, "{}", state());
                }

                let is_noted = after.changed() == [0];
                let gains = |c: &Collection| Quality::ALL.map(|q| c.gain(0, q));
                assert!(is_noted || gains(&before) == gains(&after), "{}", state());
                let results = [gain.goal_copies > 0, gain.dust > 0, gain.dust < 0];
                for (count, result) in brought.iter_mut().zip(results) {
                    *count += u32::from(result);
                }
            }
        }
        assert!(brought.iter().all(|&n| n > 50), "{brought:?}");
    }

    /// Missing copies and craft cost, counted card by card.
    fn slow_count(
        c: &Collection,
        cards: &[Card],
        rules: &Rules,
        goal: &Goal,
    ) -> (u32, Option<u64>) {
        let (mut total, mut have) = (0, 0);
        let mut prices = Vec::new();
        for (i, card) in (0..).zip(cards).filter(|(_, card)| card.wanted > 0) {
            let [normal, golden, signature] = copies(c, i).map(u32::from);
            let wanted = u32::from(card.wanted);
            let counted = match goal.quality {
                Normal => normal + golden + signature + u32::from(card.locked),
                Golden => golden,
                Signature => signature,
            }
            .min(wanted);
            total += wanted;
            have += counted;
            if !card.craftable || goal.quality == Signature {
                continue;
            }
            let (normal_cost, golden_cost) = match card.rarity {
                Common => (40, 400),
                Rare => (100, 800),
                Epic => (400, 1600),
                Legendary => (1600, 3200),
            };
            for copy in 0..wanted - counted {
                prices.push(match goal.quality {
                    Normal => normal_cost,
                    _ if rules.golden_upgrade && copy < normal => golden_cost - normal_cost,
                    _ => golden_cost,
                });
            }
        }
        let needed = (1..)
            .find(|n| n * 100 >= total * u32::from(goal.percent))
            .unwrap();
        let missing = needed.saturating_sub(have);
        prices.sort_unstable();
        let cost = prices
            .get(..missing as usize)
            .map(|cheapest| cheapest.iter().sum());
        (missing, cost)
    }

    /// Nothing is given up that the goal needs or that cannot be dusted, and
    /// nothing extra is left.
    fn check_kept_copies(
        c: &Collection,
        i: u32,
        card: &Card,
        rules: &Rules,
        goal: &Goal,
        mode: DustMode,
    ) {
        let owned = copies(c, i);
        let state = || format!("{owned:?} of {card:?}, {mode:?} {rules:?} {goal:?}");
        let kept = match mode {
            OutsideGoal if card.wanted > 0 => card.wanted,
            _ => card.rarity.max_copies(),
        };
        let mut spare = owned;
        if card.wanted > 0 && goal.quality != Normal {
            let goal_copies = owned[goal.quality as usize];
            let had = c.collected_of(i, goal.quality);
            assert!(goal_copies >= had.min(kept), "{}", state());
            spare[goal.quality as usize] = goal_copies.saturating_sub(kept);
        }
        if !rules.signature_dust {
            assert_eq!(owned[2], c.collected_of(i, Signature), "{}", state());
            spare[2] = 0;
        }
        if mode == Off {
            return;
        }
        if mode != Extras {
            for quality in [Golden, Signature] {
                if card.wanted == 0 || goal.quality != quality {
                    assert_eq!(spare[quality as usize], 0, "{}", state());
                }
            }
        }
        if mode == OutsideGoal && card.wanted == 0 {
            assert_eq!(spare, [0, 0, 0], "{}", state());
        }
        let total = owned.iter().sum::<u8>() + card.locked;
        assert!(total <= kept || spare == [0, 0, 0], "{}", state());
    }

    #[test]
    fn counters_match_a_slow_recount() {
        let mut rng = Rng::new(7);
        let (mut rerolls, mut crafted, mut impossible) = (0, 0, 0);
        for round in 0..1_200 {
            let mode = DustMode::ALL[round % 4];
            let goal = Goal {
                quality: Quality::ALL[round / 4 % 3],
                percent: 1 + rng.below(100) as u8,
            };
            let mut flip = || rng.below(2) == 1;
            let rules = Rules {
                reroll: flip(),
                golden_upgrade: flip(),
                signature_dust: flip(),
                ..RULES
            };
            let cards: Vec<Card> = (0..24)
                .map(|i| Card {
                    rarity: [Common, Rare, Epic, Legendary][i % 4],
                    wanted: (rng.below(4) as u8).min([2, 2, 2, 1][i % 4]),
                    craftable: rng.below(5) > 0,
                    pack_qualities: [true; 3],
                    owned: [0; 3].map(|_| rng.below(4).saturating_sub(1) as u8),
                    locked: rng.below(5).saturating_sub(2) as u8,
                })
                .collect();
            let mut c = Collection::new(&cards, &rules, &goal, mode, 0);
            for _ in 0..60 {
                assert_eq!(
                    (c.missing_copies(), c.craft_cost()),
                    slow_count(&c, &cards, &rules, &goal),
                    "{mode:?} {rules:?} {goal:?}"
                );
                let done = match c.craft_cost() {
                    Some(cost) => cost <= c.dust(),
                    None => false,
                };
                assert_eq!(c.is_done(), done);
                crafted += u32::from(done && c.missing_copies() > 0);
                impossible += u32::from(c.craft_cost().is_none());

                let card = rng.below(24);
                let quality = Quality::ALL[rng.below(3) as usize];
                let pool: Vec<u32> = (card % 4..24).step_by(4).collect();
                let others = |c: &Collection| -> u32 {
                    let others = (0..24).filter(|&i| i != card);
                    others.map(|i| u32::from(c.collected(i))).sum()
                };
                let before = others(&c);
                c.add(card, quality, &mut rng, &pool);
                rerolls += others(&c) - before;
                for (i, card) in (0..).zip(&cards) {
                    check_kept_copies(&c, i, card, &rules, &goal, mode);
                }
            }
        }
        // The rounds above are worth something only if they reach these states.
        assert!(rerolls > 1_000 && crafted > 1_000 && impossible > 1_000);
    }
}
