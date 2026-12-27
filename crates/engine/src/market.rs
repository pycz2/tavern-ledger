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
    reroll: bool,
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
            reroll: req.rules.reroll,
            kinds,
            slots,
            slots_of,
        }
    }

    /// A slot to buy from and the card that will help, sooner or later: with a copy
    /// for the goal, or else with a normal copy for one of the cheapest upgrades.
    /// The first of several.
    ///
    /// The cheapest upgrades are enough, because `out_of_reach` counts on them
    /// first.
    ///
    /// If the slots give no such card, an extra copy of another one may still turn
    /// into it. This is not certain, because it may also turn into a third card.
    pub(crate) fn first_useful(&self, c: &Collection) -> Option<(usize, u32)> {
        self.first(|slot, card| self.copies_from(slot, card, c) > 0)
            .or_else(|| self.first_by_rarity(|slot, card| self.upgrades_from(slot, card, c) > 0))
            .or_else(|| self.first_by_rarity(|slot, card| self.helps_by_reroll(slot, card, c)))
            .or_else(|| {
                // The copy for the reroll has to come first.
                let ways = (0..).zip(self.ways_to_normal(c));
                ways.filter_map(|(card, way)| Some((way?, card)))
                    .filter(|&(_, card)| self.needs_normal(card, c))
                    .min_by_key(|&(_, card)| self.cards[card as usize].rarity as usize)
            })
    }

    /// Whether the card would still help as in `first_useful`. `false` if it needs a
    /// copy from another slot first: the best slot may change with every pack then.
    pub(crate) fn is_useful(&self, slot: usize, card: u32, c: &Collection) -> bool {
        self.slots_of[card as usize].contains(&(slot as u32))
            && (self.copies_from(slot, card, c) > 0
                || self.upgrades_from(slot, card, c) > 0
                || self.helps_by_reroll(slot, card, c))
    }

    fn first(&self, passes: impl Fn(usize, u32) -> bool) -> Option<(usize, u32)> {
        self.slots.iter().enumerate().find_map(|(i, slot)| {
            let mut cards = slot.cards.iter().copied();
            cards.find(|&card| passes(i, card)).map(|card| (i, card))
        })
    }

    fn first_by_rarity(&self, passes: impl Fn(usize, u32) -> bool) -> Option<(usize, u32)> {
        Rarity::ALL.into_iter().find_map(|rarity| {
            self.first(|slot, card| {
                self.cards[card as usize].rarity == rarity && passes(slot, card)
            })
        })
    }

    /// How many of the copies that the goal still needs may never come, however
    /// many packs the player buys. Counts on every card that a reroll can bring,
    /// even if there are not enough extra copies for all of them.
    pub(crate) fn out_of_reach(&self, c: &Collection) -> u32 {
        if c.can_dust_finish() {
            return 0;
        }
        let mut needed = c.missing_copies();
        let mut prices = Vec::new();
        let ways = self.ways_to_normal(c);
        for (card, slots) in (0..).zip(&self.slots_of) {
            let by_reroll = |copies| ways[card as usize].map_or(0, |_| copies);
            let most = |from: &dyn Fn(usize) -> u8| {
                let slots = slots.iter().map(|&slot| from(slot as usize));
                slots.max().unwrap_or(0)
            };
            let dropped = most(&|slot| self.copies_from(slot, card, c))
                .max(by_reroll(self.copies_by_normal(card, c)));
            needed = needed.saturating_sub(u32::from(dropped));
            let left = c.missing_of(card) - dropped;
            let upgrades = most(&|slot| self.upgrades_from(slot, card, c))
                .max(by_reroll(self.upgrades_by_normal(card, c)));
            prices.extend(c.craft_prices(card, upgrades).take(usize::from(left)));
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
        let comes_again =
            |quality| counts(quality) && !self.may_wait_forever(slot, card, quality, c);
        if comes_again(Quality::Normal) || comes_again(Quality::Golden) {
            missing
        } else {
            // A signature copy drops only once.
            u8::from(counts(Quality::Signature))
        }
    }

    /// How many upgrades of the card the slot is sure to make possible with normal
    /// copies, sooner or later.
    fn upgrades_from(&self, slot: usize, card: u32, c: &Collection) -> u8 {
        // Without a dust mode the player keeps every card, so that no card waits
        // forever for the others.
        if self.can_give(slot, card, Quality::Normal, c) {
            self.upgrades_by_normal(card, c)
        } else {
            0
        }
    }

    /// How many missing copies of the card normal ones can be.
    fn copies_by_normal(&self, card: u32, c: &Collection) -> u8 {
        match c.gain(card, Quality::Normal).goal_copies {
            0 => 0,
            _ => c.missing_of(card),
        }
    }

    /// How many more upgrades of the card would help, if normal copies came.
    fn upgrades_by_normal(&self, card: u32, c: &Collection) -> u8 {
        match self.mode {
            DustMode::Off => c.missing_upgrades(card),
            // There is dust for the full price too.
            _ => 0,
        }
    }

    fn needs_normal(&self, card: u32, c: &Collection) -> bool {
        self.copies_by_normal(card, c) > 0 || self.upgrades_by_normal(card, c) > 0
    }

    /// Whether the card needs a normal copy, and one that the player has may turn
    /// into it in this slot.
    fn helps_by_reroll(&self, slot: usize, card: u32, c: &Collection) -> bool {
        let rarity = self.cards[card as usize].rarity;
        self.reroll
            && self.needs_normal(card, c)
            && c.can_take_normal(card)
            && self
                .of_rarity(slot, rarity)
                .any(|other| c.owned(other, Quality::Normal) > 0 && self.turns_over(slot, other, c))
    }

    fn of_rarity(&self, slot: usize, rarity: Rarity) -> impl Iterator<Item = u32> {
        let cards = self.slots[slot].cards.iter().copied();
        cards.filter(move |&card| self.cards[card as usize].rarity == rarity)
    }

    /// Whether the slot can give a better copy of the card, which turns an extra
    /// normal one into another card, now or later.
    fn turns_over(&self, slot: usize, card: u32, c: &Collection) -> bool {
        let comes_and_stays =
            |quality| self.can_give(slot, card, quality, c) && !c.dusts_at_once(card, quality);
        comes_and_stays(Quality::Signature)
            || comes_and_stays(Quality::Golden)
                && !self.may_wait_forever(slot, card, Quality::Golden, c)
    }

    /// For each card that may still come as a normal copy which the player keeps:
    /// the slot to buy from now. This slot gives the copy, or the first one of a
    /// chain of rerolls. Without rerolls all are `None`.
    fn ways_to_normal(&self, c: &Collection) -> Vec<Option<usize>> {
        let mut ways = vec![None; self.cards.len()];
        if !self.reroll {
            return ways;
        }
        for (card, slots) in (0..).zip(&self.slots_of) {
            // No such card waits forever: with a dust mode, a legendary card that
            // keeps one more copy is not owned yet.
            let gives = |&slot: &usize| self.can_give(slot, card, Quality::Normal, c);
            if c.keeps_normal(card) {
                ways[card as usize] = slots.iter().map(|&slot| slot as usize).find(gives);
            }
        }
        let mut is_changed = true;
        while is_changed {
            is_changed = false;
            for slot in 0..self.slots.len() {
                for rarity in Rarity::ALL {
                    let source = self.of_rarity(slot, rarity).find_map(|card| {
                        let is_owned = c.owned(card, Quality::Normal) > 0;
                        let way = if is_owned {
                            Some(slot)
                        } else {
                            ways[card as usize]
                        };
                        way.filter(|_| self.turns_over(slot, card, c))
                    });
                    let Some(way) = source else { continue };
                    for card in self.of_rarity(slot, rarity) {
                        if ways[card as usize].is_none() && c.can_take_normal(card) {
                            ways[card as usize] = Some(way);
                            is_changed = true;
                        }
                    }
                }
            }
        }
        ways
    }

    /// Whether the slot can give the card in this quality, now or later.
    fn can_give(&self, slot: usize, number: u32, quality: Quality, c: &Collection) -> bool {
        let card = &self.cards[number as usize];
        let averages = &self.kinds[self.slots[slot].kind].averages[card.rarity as usize];
        let [normal, golden, signature] = averages.map(|average| average > 0.0);
        let gives_quality = match quality {
            Quality::Normal => normal,
            // Golden copies come instead when no signature card is left.
            Quality::Golden => golden || signature,
            Quality::Signature => signature,
        };
        gives_quality && place_in_queue(number, card, quality, c, self.protection) != NEVER
    }

    /// With legendary protection, a card that the player owns drops again only
    /// when the player owns all the others that come in this quality too. This may
    /// never happen: the copies of a card outside the goal can all be dusted at
    /// once.
    fn may_wait_forever(&self, slot: usize, card: u32, quality: Quality, c: &Collection) -> bool {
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
        may_be_owned
            && others.any(|other| {
                is_legendary(other)
                    && self.can_give(slot, other, quality, c)
                    && is_never_owned(other)
            })
    }
}
