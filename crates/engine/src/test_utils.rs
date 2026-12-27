//! What the tests of several modules share.

use crate::collection::Collection;
use crate::rng::Rng;
use crate::types::{
    Card, CatchUpPack, Drop, DustMode, FixedPack, Goal, PackContent, PackKind, Protection, Quality,
    Rarity, Request, Rules,
};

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
        wanted: rarity.max_copies(),
        craftable: true,
        pack_qualities: [true, true, rarity == Rarity::Legendary],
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

/// A pack that can give all of `cards`.
pub fn pack_of(cards: &[Card], drops: Vec<Drop>, filler: Quality, rare_share: f64) -> FixedPack {
    FixedPack {
        cards: (0..cards.len() as u32).collect(),
        drops,
        filler,
        rare_share,
    }
}

/// A pack with the official odds of a normal pack.
pub fn normal_pack(cards: &[Card]) -> FixedPack {
    use Quality::{Golden, Normal, Signature};
    use Rarity::{Common, Epic, Legendary, Rare};
    let drops = vec![
        drop(Legendary, Signature, 0.006, 361),
        drop(Legendary, Golden, 0.006, 361),
        Drop {
            first_within: Some(10),
            ..drop(Legendary, Normal, 0.05, 40)
        },
        drop(Epic, Golden, 0.014, 142),
        drop(Epic, Normal, 0.21, 10),
        drop(Rare, Golden, 0.071, 29),
        drop(Common, Golden, 0.081, 25),
    ];
    pack_of(cards, drops, Normal, 0.0986)
}

/// A kind of packs that the player buys.
pub fn buy(pack: FixedPack) -> PackKind {
    PackKind {
        content: PackContent::Fixed(pack),
        gift: 0,
        for_sale: true,
        opened_before: 0,
        waited: vec![],
    }
}

/// Packs that the player already has and cannot buy.
pub fn gift(count: u32, pack: FixedPack) -> PackKind {
    PackKind {
        gift: count,
        for_sale: false,
        ..buy(pack)
    }
}

/// All copies of any quality, with today's protection.
pub fn request(cards: &[Card], packs: Vec<PackKind>, dust: DustMode) -> Request {
    Request {
        cards: cards.to_vec(),
        packs,
        rules: RULES,
        goal: Goal {
            quality: Quality::Normal,
            percent: 100,
        },
        dust,
        starting_dust: 0,
        prices: vec![],
    }
}

/// A small request with everything random. Some have so frequent drop rows that
/// openers reject the pack. Golden goals and `DustMode::Off` come more often than
/// others, because upgrades with the dust from the start need both.
pub fn random_request(rng: &mut Rng) -> Request {
    let mut cards = Vec::new();
    let mut by_rarity = [const { Vec::new() }; 4];
    for rarity in Rarity::ALL {
        for i in 0..2 + rng.below(5) {
            by_rarity[rarity as usize].push(cards.len() as u32);
            // Each slot of a Catch-Up pack needs a card that comes as a normal one.
            let is_normal = i < 2 || rng.below(4) > 0;
            cards.push(Card {
                rarity,
                wanted: (rng.below(3) as u8).min(rarity.max_copies()),
                craftable: rng.below(3) > 0,
                pack_qualities: [is_normal, rng.below(4) > 0, rng.below(3) > 0],
                owned: [0; 3].map(|_| rng.below(5).saturating_sub(2) as u8),
                locked: rng.below(6).saturating_sub(4) as u8,
            });
        }
    }
    cards[0].wanted = 2;

    let mut packs = Vec::new();
    for _ in 0..rng.below(4) {
        packs.push(buy(random_pack(&cards, &by_rarity, rng)));
    }
    if packs.is_empty() || rng.below(3) == 0 {
        packs.push(PackKind {
            content: PackContent::CatchUp(random_catch_up_pack(&by_rarity, rng)),
            gift: 0,
            for_sale: true,
            opened_before: 0,
            waited: vec![],
        });
    }
    // Free packs of a kind that the player buys too.
    for kind in &mut packs {
        kind.gift = rng.below(8).saturating_sub(4);
    }
    if rng.below(2) == 0 {
        let count = 1 + rng.below(3);
        packs.push(gift(count, random_pack(&cards, &by_rarity, rng)));
    }
    for kind in &mut packs {
        kind.opened_before = rng.below(2);
    }

    let mut flip = || rng.below(2) == 0;
    Request {
        rules: Rules {
            playset_cap_in_pack: flip(),
            reroll: flip(),
            golden_upgrade: flip(),
            signature_dust: flip(),
            protection: PROTECTIONS[rng.below(3) as usize],
        },
        goal: Goal {
            quality: Quality::ALL[[0, 1, 1, 2][rng.below(4) as usize]],
            percent: [1, 50, 90, 100][rng.below(4) as usize],
        },
        dust: DustMode::ALL[[0, 0, 1, 2, 3][rng.below(5) as usize]],
        starting_dust: u64::from(rng.below(2) * rng.below(30_000)),
        ..request(&cards, packs, DustMode::Off)
    }
}

/// Some of the cards, at least one of each rarity, with random odds.
fn random_pack(cards: &[Card], by_rarity: &[Vec<u32>; 4], rng: &mut Rng) -> FixedPack {
    let gives = |numbers: &[u32], quality: Quality| {
        let mut cards = numbers.iter().map(|&card| &cards[card as usize]);
        cards.any(|card| card.pack_qualities[quality as usize])
    };
    let (lists, fillers) = loop {
        let lists = by_rarity.clone().map(|mut numbers| {
            rng.shuffle(&mut numbers);
            numbers.truncate(1 + rng.below(numbers.len() as u32) as usize);
            numbers
        });
        let mut fillers = vec![Quality::Normal, Quality::Golden];
        fillers.retain(|&filler| lists[..2].iter().all(|numbers| gives(numbers, filler)));
        if !fillers.is_empty() {
            break (lists, fillers);
        }
    };

    let mut drops = Vec::new();
    let one_in = 1 + rng.below(8);
    // All rows together must be too much for a pack.
    let max_gap = (one_in == 1).then_some(2);
    for rarity in Rarity::ALL.into_iter().rev() {
        let numbers = &lists[rarity as usize];
        for quality in Quality::ALL {
            // Golden cards come instead when no signature card is left.
            let is_possible = gives(numbers, quality)
                && (quality != Quality::Signature || gives(numbers, Quality::Golden));
            if is_possible && rng.below(one_in) == 0 {
                drops.push(random_drop(rarity, quality, max_gap, rng));
            }
        }
    }
    FixedPack {
        cards: lists.concat(),
        drops,
        filler: fillers[rng.below(fillers.len() as u32) as usize],
        rare_share: random_rare_share(rng),
    }
}

/// All cards, in one slot or two, with random sizes and odds.
fn random_catch_up_pack(by_rarity: &[Vec<u32>; 4], rng: &mut Rng) -> CatchUpPack {
    // The cards of each rarity go to the slots in turn.
    let count = 1 + rng.below(2) as usize;
    let slot = |first: usize| -> Vec<u32> {
        by_rarity
            .iter()
            .flat_map(|numbers| numbers[first..].iter().copied().step_by(count))
            .collect()
    };
    let one_in = 1 + rng.below(5);
    let mut drops = Vec::new();
    for rarity in Rarity::ALL.into_iter().rev() {
        if rng.below(one_in) == 0 {
            drops.push(random_drop(rarity, Quality::Normal, None, rng));
        }
    }
    // Sizes at 25% and at 75%. Halves leave no rounding errors.
    let large = 1.0 + f64::from(rng.below(20)) / 2.0;
    let small = (1.0 + f64::from(rng.below(20)) / 2.0).min(large);
    let slope = 2.0 * (large - small);
    CatchUpPack {
        slots: (0..count).map(slot).collect(),
        drops,
        cap: large + f64::from(rng.below(4)),
        base: large + slope / 4.0,
        slope,
        rare_share: random_rare_share(rng),
    }
}

/// From rare drops to the most frequent ones that the limit allows.
fn random_drop(rarity: Rarity, quality: Quality, max_gap: Option<u32>, rng: &mut Rng) -> Drop {
    let max_gap = max_gap.unwrap_or([2, 3, 5, 6, 7, 20][rng.below(6) as usize]);
    let lowest = 2.0 / f64::from(max_gap + 1);
    let above_it = [0.001, 0.2, 0.5][rng.below(3) as usize];
    Drop {
        first_within: [None, Some(3)][rng.below(2) as usize],
        ..drop(rarity, quality, lowest + (1.0 - lowest) * above_it, max_gap)
    }
}

fn random_rare_share(rng: &mut Rng) -> f64 {
    [0.0, 0.0, 0.24, 1.0][rng.below(4) as usize]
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
