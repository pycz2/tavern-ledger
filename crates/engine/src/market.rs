//! The packs on sale, and which copies they can give sooner or later.

use std::ops::Range;

use crate::collection::Collection;
use crate::drops::Averages;
use crate::pool::{NEVER, place_in_queue};
use crate::types::{
    Card, CatchUpPack, DustMode, PackContent, Protection, Quality, Rarity, Request,
};

pub(crate) struct Market<'a> {
    pub(crate) cards: &'a [Card],
    pub(crate) protection: Protection,
    pub(crate) mode: DustMode,
    pub(crate) kinds: Vec<Kind<'a>>,
    pub(crate) slots: Vec<Slot<'a>>,
    /// The slots that hold each card, as positions in `slots`.
    pub(crate) slots_of: Vec<Vec<u32>>,
}

/// A kind of packs that the player can buy.
pub(crate) struct Kind<'a> {
    /// Position in `Request::packs`.
    pub(crate) position: usize,
    pub(crate) slots: Range<usize>,
    /// For a pack, or for each card of a Catch-Up pack.
    pub(crate) averages: Averages,
    pub(crate) catch_up: Option<&'a CatchUpPack>,
}

/// The cards of a pack, or of one set in a Catch-Up pack.
pub(crate) struct Slot<'a> {
    /// Position in `Market::kinds`.
    pub(crate) kind: usize,
    pub(crate) cards: &'a [u32],
    /// Copies in a playset of every card.
    pub(crate) copies: u32,
}

impl<'a> Market<'a> {
    /// `averages` belong to the kinds of `req`.
    pub(crate) fn new(req: &'a Request, averages: &[Averages]) -> Market<'a> {
        let playset = |&card: &u32| u32::from(req.cards[card as usize].rarity.max_copies());
        let mut kinds = Vec::new();
        let mut slots = Vec::new();
        for (position, (kind, &averages)) in req.packs.iter().zip(averages).enumerate() {
            if kind.gift.is_some() {
                continue;
            }
            let (lists, catch_up) = match &kind.content {
                PackContent::Fixed(pack) => (std::slice::from_ref(&pack.cards), None),
                PackContent::CatchUp(pack) => (&pack.slots[..], Some(pack)),
            };
            let first = slots.len();
            let kind = kinds.len();
            slots.extend(lists.iter().map(|cards| Slot {
                kind,
                cards,
                copies: cards.iter().map(playset).sum(),
            }));
            kinds.push(Kind {
                position,
                slots: first..slots.len(),
                averages,
                catch_up,
            });
        }
        let mut slots_of = vec![Vec::new(); req.cards.len()];
        for (i, slot) in (0..).zip(&slots) {
            for &card in slot.cards {
                slots_of[card as usize].push(i);
            }
        }
        Market {
            cards: &req.cards,
            protection: req.rules.protection,
            mode: req.dust,
            kinds,
            slots,
            slots_of,
        }
    }

    /// The first kind that is sure to give a copy for the goal, sooner or later.
    pub(crate) fn first_useful(&self, c: &Collection) -> Option<&Kind<'a>> {
        self.kinds.iter().find(|kind| {
            kind.slots.clone().any(|slot| {
                let mut cards = self.slots[slot].cards.iter();
                cards.any(|&card| self.copies_from(slot, card, c) > 0)
            })
        })
    }

    /// How many of the copies that the goal still needs may never come, however
    /// many packs the player buys.
    pub(crate) fn out_of_reach(&self, c: &Collection) -> u32 {
        if c.can_dust_finish() {
            return 0;
        }
        let mut needed = c.missing_copies();
        let mut prices = Vec::new();
        for (card, slots) in (0..).zip(&self.slots_of) {
            let from = |&slot: &u32| self.copies_from(slot as usize, card, c);
            let dropped = slots.iter().map(from).max().unwrap_or(0);
            needed = needed.saturating_sub(u32::from(dropped));
            let left = c.missing_of(card) - dropped;
            prices.extend(c.craft_prices(card).take(usize::from(left)));
        }
        // Without a dust mode there is only the dust from the start.
        let mut dust = match self.mode {
            DustMode::Off => c.dust(),
            _ => u64::MAX,
        };
        prices.sort_unstable();
        for price in prices {
            if needed == 0 || price > dust {
                break;
            }
            dust -= price;
            needed -= 1;
        }
        needed
    }

    /// How many missing copies of the card the slot is sure to give, sooner or
    /// later.
    fn copies_from(&self, slot: usize, card: u32, c: &Collection) -> u8 {
        let missing = c.missing_of(card);
        if missing == 0 {
            return 0;
        }
        let counts = |quality| {
            self.can_give(slot, card, quality, c) && c.gain(card, quality).goal_copies > 0
        };
        if (counts(Quality::Normal) || counts(Quality::Golden))
            && !self.may_wait_forever(slot, card, c)
        {
            missing
        } else {
            // A signature copy drops only once.
            u8::from(counts(Quality::Signature))
        }
    }

    /// Whether the slot can give the card in this quality, now or later.
    fn can_give(&self, slot: usize, number: u32, quality: Quality, c: &Collection) -> bool {
        let card = &self.cards[number as usize];
        let averages = &self.kinds[self.slots[slot].kind].averages[card.rarity as usize];
        let [normal, golden, signature] = averages.map(|average| average > 0.0);
        match quality {
            Quality::Normal => normal,
            // Golden copies come instead when no signature card is left.
            Quality::Golden => golden || signature,
            Quality::Signature => {
                signature && place_in_queue(number, card, quality, c, self.protection) != NEVER
            }
        }
    }

    /// With legendary protection, a card that the player owns drops again only
    /// when the player owns all the others too. This may never happen: the copies
    /// of a card outside the goal can all be dusted at once.
    fn may_wait_forever(&self, slot: usize, card: u32, c: &Collection) -> bool {
        let is_legendary = |card: u32| self.cards[card as usize].rarity == Rarity::Legendary;
        if self.protection != Protection::Legendary || !is_legendary(card) {
            return false;
        }
        let can_keep = |slot: usize, card: u32, quality: Quality| {
            self.can_give(slot, card, quality, c) && c.keeps_card(card, quality)
        };
        // The player owns the card before the goal has the copy that it needs.
        let may_be_owned = c.is_owned(card)
            || self.slots_of[card as usize].iter().any(|&slot| {
                Quality::ALL.into_iter().any(|quality| {
                    can_keep(slot as usize, card, quality) && c.gain(card, quality).goal_copies == 0
                })
            });
        let is_never_owned = |other: u32| {
            let mut qualities = Quality::ALL.into_iter();
            !qualities.any(|quality| can_keep(slot, other, quality))
        };
        let mut others = self.slots[slot].cards.iter().copied();
        may_be_owned && others.any(|other| is_legendary(other) && is_never_owned(other))
    }
}
