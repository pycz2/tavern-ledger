//! What the tests of several modules share.

use crate::collection::Collection;
use crate::types::{Card, Drop, DustMode, Goal, Protection, Quality, Rarity, Rules};

pub const RULES: Rules = Rules {
    protection: Protection::All,
    playset_cap_in_pack: true,
    reroll: false,
    golden_upgrade: false,
    signature_dust: true,
};
pub const PROTECTIONS: [Protection; 3] = [Protection::None, Protection::Legendary, Protection::All];

pub fn protected(protection: Protection) -> Rules {
    Rules {
        protection,
        ..RULES
    }
}

pub fn card(rarity: Rarity, owned: [u8; 3]) -> Card {
    Card {
        rarity,
        in_goal: true,
        craftable: true,
        has_signature: rarity == Rarity::Legendary,
        owned,
        locked: 0,
    }
}

/// So many new cards of each rarity, from common to legendary.
pub fn cards(counts: [usize; 4]) -> Vec<Card> {
    let of_rarity = |(rarity, count)| vec![card(rarity, [0; 3]); count];
    Rarity::ALL
        .into_iter()
        .zip(counts)
        .flat_map(of_rarity)
        .collect()
}

pub fn collection(cards: &[Card], rules: &Rules, mode: DustMode) -> Collection {
    let goal = Goal {
        quality: Quality::Normal,
        percent: 100,
    };
    Collection::new(cards, rules, &goal, mode, 0)
}

pub fn drop(rarity: Rarity, quality: Quality, average: f64, max_gap: u32) -> Drop {
    Drop {
        rarity,
        quality,
        average,
        max_gap,
        first_within: None,
    }
}

pub fn assert_close(actual: f64, expected: f64, tolerance: f64) {
    assert!(
        (actual - expected).abs() <= tolerance,
        "{actual} is not {expected} ± {tolerance}"
    );
}

/// `counts` are even among the cards marked in `expected`, others are zero.
pub fn assert_even(counts: &[u32], expected: &[bool]) {
    let total: u32 = counts.iter().sum();
    let share = total / expected.iter().filter(|&&e| e).count() as u32;
    for (&count, &expected) in counts.iter().zip(expected) {
        if expected {
            assert!(count.abs_diff(share) < share / 20, "{counts:?}");
        } else {
            assert_eq!(count, 0, "{counts:?}");
        }
    }
}
