//! Which card of a rarity comes next: duplicate protection and the playset cap.
//!
//! `#[inline]` marks the hot path. Without it `Opener::open`, which is in another
//! module, takes about 3% more time.

use crate::collection::Collection;
use crate::rng::Rng;
use crate::types::{Card, EngineError, Protection, Quality, Rarity, Rules, invalid};

/// The cards of one rarity in a pack, and which of them may drop.
///
/// The lists below `all` are lazy: they also hold cards that were completed by
/// another pack or a reroll, until a draw finds such a card and removes it.
/// Collected copies never fall, so a removed card would never be eligible again.
#[derive(Clone, Debug)]
pub(crate) struct CardPool {
    rarity: Rarity,
    all: Vec<u32>,
    with_signature: Vec<u32>,
    /// Cards with less than a playset collected. Also the cards that an extra
    /// copy may be rerolled into. Only full protection removes cards from it.
    pub(crate) incomplete: Vec<u32>,
    /// Cards with less than a playset of normal and of golden copies.
    incomplete_in: [Vec<u32>; 2],
    /// Cards whose signature copy was not collected.
    unsigned: Vec<u32>,
}

impl CardPool {
    /// The pools of a pack or of one of its slots, by `Rarity`. `name` is how
    /// errors call it. `listed` marks the cards of the slots before it, and gets
    /// the marks of this one.
    pub(crate) fn by_rarity(
        name: &str,
        numbers: &[u32],
        cards: &[Card],
        listed: &mut [bool],
    ) -> Result<[CardPool; 4], EngineError> {
        let mut by_rarity = [const { Vec::new() }; 4];
        for &number in numbers {
            let Some(card) = cards.get(number as usize) else {
                return invalid(format!("{name} lists card {number} of {}", cards.len()));
            };
            if std::mem::replace(&mut listed[number as usize], true) {
                return invalid(format!("{name}: card {number} is listed twice"));
            }
            by_rarity[card.rarity as usize].push(number);
        }
        Ok(Rarity::ALL.map(|rarity| {
            let numbers = std::mem::take(&mut by_rarity[rarity as usize]);
            CardPool::new(rarity, numbers, cards)
        }))
    }

    fn new(rarity: Rarity, all: Vec<u32>, cards: &[Card]) -> CardPool {
        let has_signature = |card: &u32| cards[*card as usize].has_signature;
        let with_signature: Vec<u32> = all.iter().copied().filter(has_signature).collect();
        CardPool {
            rarity,
            incomplete: all.clone(),
            incomplete_in: [all.clone(), all.clone()],
            unsigned: with_signature.clone(),
            all,
            with_signature,
        }
    }

    pub(crate) fn reset(&mut self) {
        self.incomplete.clone_from(&self.all);
        for list in &mut self.incomplete_in {
            list.clone_from(&self.all);
        }
        self.unsigned.clone_from(&self.with_signature);
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.all.is_empty()
    }

    pub(crate) fn can_give(&self, quality: Quality) -> bool {
        match quality {
            Quality::Normal | Quality::Golden => !self.all.is_empty(),
            Quality::Signature => !self.with_signature.is_empty(),
        }
    }

    /// Copies in a playset of every card.
    pub(crate) fn copies(&self) -> u32 {
        self.all.len() as u32 * u32::from(self.rarity.max_copies())
    }

    /// How many of `copies` the player has ever had.
    pub(crate) fn collected_copies(&self, c: &Collection) -> u32 {
        let playset = self.rarity.max_copies();
        let copies = |&card: &u32| u32::from(c.collected(card).min(playset));
        self.all.iter().map(copies).sum()
    }

    /// Chooses a card of the given quality for a pack that already holds
    /// `pack`. All cards of `pack` must be in the collection.
    ///
    /// The result is golden instead of signature if there is no signature card
    /// left that the player has not collected.
    #[inline]
    pub(crate) fn pick_card(
        &mut self,
        quality: Quality,
        pack: &[(u32, Quality)],
        c: &Collection,
        rules: &Rules,
        rng: &mut Rng,
    ) -> (u32, Quality) {
        let playset = usize::from(self.rarity.max_copies());
        let fits = |card: u32| {
            !rules.playset_cap_in_pack
                || pack.iter().filter(|&&(other, _)| other == card).count() < playset
        };
        self.pick_where(fits, quality, c, rules.protection, rng)
            // The pack has a playset of every card already.
            .or_else(|| self.pick_where(|_| true, quality, c, rules.protection, rng))
            .expect("a pack asks only for cards that it has")
    }

    /// The same among the cards that pass `fits`. `None` if there are none.
    #[inline]
    fn pick_where(
        &mut self,
        fits: impl Fn(u32) -> bool,
        quality: Quality,
        c: &Collection,
        protection: Protection,
        rng: &mut Rng,
    ) -> Option<(u32, Quality)> {
        let quality = match quality {
            Quality::Signature => {
                let is_new = |card| c.collected_of(card, quality) == 0;
                if let Some(card) = draw(&mut self.unsigned, rng, is_new, &fits) {
                    return Some((card, quality));
                }
                Quality::Golden
            }
            Quality::Normal | Quality::Golden => quality,
        };
        let playset = self.rarity.max_copies();
        let eligible = match protection {
            Protection::All => {
                let is_short = |card| c.collected(card) < playset;
                let is_short_in = |card| c.collected_of(card, quality) < playset;
                draw(&mut self.incomplete, rng, is_short, &fits).or_else(|| {
                    let list = &mut self.incomplete_in[quality as usize];
                    draw(list, rng, is_short_in, &fits)
                })
            }
            // Not a lazy list: a card that was dusted can drop again.
            Protection::Legendary if self.rarity == Rarity::Legendary => {
                rng.pick(&self.all, |card| !c.is_owned(card) && fits(card))
            }
            Protection::Legendary | Protection::None => None,
        };
        eligible
            .or_else(|| rng.pick(&self.all, fits))
            .map(|card| (card, quality))
    }
}

/// The result of `place_in_queue` for a card that does not drop in this quality,
/// or not any more.
pub(crate) const NEVER: usize = 3;

/// The place of a card in the queue for a copy of `quality`: 0, 1, 2 or `NEVER`.
/// A pool gives one of the cards with the lowest number, as
/// `CardPool::pick_card` does.
#[inline]
pub(crate) fn place_in_queue(
    number: u32,
    card: &Card,
    quality: Quality,
    c: &Collection,
    protection: Protection,
) -> usize {
    if quality == Quality::Signature {
        let is_new = card.has_signature && c.collected_of(number, quality) == 0;
        return if is_new { 0 } else { NEVER };
    }
    let playset = card.rarity.max_copies();
    match protection {
        Protection::All if c.collected(number) < playset => 0,
        Protection::All if c.collected_of(number, quality) < playset => 1,
        Protection::Legendary if card.rarity == Rarity::Legendary && !c.is_owned(number) => 0,
        _ => 2,
    }
}

/// An even choice among the cards of a lazy list that pass both checks. Cards
/// that are not eligible leave the list, cards that only do not fit stay.
#[inline]
fn draw(
    list: &mut Vec<u32>,
    rng: &mut Rng,
    is_eligible: impl Fn(u32) -> bool,
    fits: impl Fn(u32) -> bool,
) -> Option<u32> {
    while !list.is_empty() {
        let position = rng.below(list.len() as u32) as usize;
        let card = list[position];
        if !is_eligible(card) {
            list.swap_remove(position);
        } else if fits(card) {
            return Some(card);
        } else {
            return rng.pick(list, |card| is_eligible(card) && fits(card));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_utils::{PROTECTIONS, assert_even, card, collection, protected};
    use crate::types::DustMode;
    use Quality::{Golden, Normal, Signature};
    use Rarity::{Common, Legendary};

    /// How often each card comes next, in 30,000 draws, in a pack that already
    /// holds a playset of card 0. All cards have the rarity of the first one.
    fn next_cards(
        cards: &[Card],
        asked: Quality,
        protection: Protection,
        mode: DustMode,
    ) -> Vec<u32> {
        let rules = protected(protection);
        let rarity = cards[0].rarity;
        let pack = vec![(0, Normal); usize::from(rarity.max_copies())];
        let mut rng = Rng::new(1);
        let mut c = collection(cards, &rules, mode);
        for &(card, quality) in &pack {
            c.add(card, quality, &mut rng, &[]);
        }
        let mut pool = CardPool::new(rarity, (0..cards.len() as u32).collect(), cards);
        let mut counts = vec![0; cards.len()];
        for _ in 0..30_000 {
            pool.reset();
            let (card, quality) = pool.pick_card(asked, &pack, &c, &rules, &mut rng);
            assert_eq!(quality, asked);
            counts[card as usize] += 1;
        }
        counts
    }

    #[test]
    fn choice_is_even_when_the_cap_rejects_a_card() {
        let new = |rarity| vec![card(rarity, [0; 3]); 6];
        let others = [false, true, true, true, true, true];

        let counts = next_cards(&new(Common), Normal, Protection::None, DustMode::Off);
        assert_even(&counts, &others);

        // Card 0 was dusted at once, so protection alone would allow it.
        let mut cards = new(Legendary);
        cards.iter_mut().for_each(|card| card.in_goal = false);
        let mode = DustMode::OutsideGoal;
        let counts = next_cards(&cards, Normal, Protection::Legendary, mode);
        assert_even(&counts, &others);

        // Every card has a playset. All but the last one, card 0 too, may still
        // come in golden.
        let mut cards = vec![card(Common, [2, 0, 0]); 6];
        cards[0].owned = [0; 3];
        cards[5].owned = [0, 2, 0];
        let counts = next_cards(&cards, Golden, Protection::All, DustMode::Off);
        assert_even(&counts, &[false, true, true, true, true, false]);

        // Nobody has the signature copy of card 0, but it is in the pack.
        for protection in PROTECTIONS {
            let counts = next_cards(&new(Legendary), Signature, protection, DustMode::Off);
            assert_even(&counts, &others);
        }
    }
}
