//! What the engine is asked: cards, rules and the goal.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Rarity {
    Common,
    Rare,
    Epic,
    Legendary,
}

impl Rarity {
    pub const ALL: [Rarity; 4] = [
        Rarity::Common,
        Rarity::Rare,
        Rarity::Epic,
        Rarity::Legendary,
    ];

    /// Copies that fit in a deck, which is also what a goal asks for.
    pub fn max_copies(self) -> u8 {
        match self {
            Rarity::Common | Rarity::Rare | Rarity::Epic => 2,
            Rarity::Legendary => 1,
        }
    }
}

/// Ordered from the copy that is given up first to the one kept longest.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Quality {
    Normal,
    Golden,
    Signature,
}

impl Quality {
    pub const ALL: [Quality; 3] = [Quality::Normal, Quality::Golden, Quality::Signature];
}

/// Which rarities do not repeat until all their cards are collected.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Protection {
    None,
    Legendary,
    All,
}

/// What the player turns into dust. Each mode includes the ones before it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DustMode {
    Off,
    /// Copies above the playable number, the lowest quality first. A golden or
    /// signature goal keeps a full set of its own quality.
    Extras,
    /// Also golden and signature copies that the goal does not ask for.
    ExtrasAndPremium,
    /// Also every copy of a card that is not in the goal.
    OutsideGoal,
}

impl DustMode {
    pub const ALL: [DustMode; 4] = [
        DustMode::Off,
        DustMode::Extras,
        DustMode::ExtrasAndPremium,
        DustMode::OutsideGoal,
    ];
}

/// A card and the copies the player starts with.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    pub rarity: Rarity,
    pub in_goal: bool,
    pub craftable: bool,
    pub has_signature: bool,
    /// Copies by `Quality`.
    pub owned: [u8; 3],
    /// Copies on top of `owned` that cannot be dusted.
    pub locked: u8,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rules {
    pub protection: Protection,
    /// No more copies of a card in one pack than fit in a deck.
    pub playset_cap_in_pack: bool,
    /// An extra copy of lower quality turns into another card.
    pub reroll: bool,
    /// A normal copy pays its craft cost towards the golden one.
    pub golden_upgrade: bool,
    /// Signature copies give as much dust as golden ones. Otherwise they cannot
    /// be dusted at all.
    pub signature_dust: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    /// `Normal` accepts copies of any quality, the others only their own.
    pub quality: Quality,
    /// Share of the copies in the goal, from 1 to 100.
    pub percent: u8,
}

/// One line of a pack's odds. It gives at most one card per pack. A Catch-Up
/// pack uses it with another unit, see `CatchUpPack::drops`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Drop {
    pub rarity: Rarity,
    pub quality: Quality,
    /// Long-run number of such cards per pack.
    pub average: f64,
    /// The pack, counted from the last such card, that always has one.
    pub max_gap: u32,
    /// The same limit for the very first such card, unless packs of this kind
    /// were opened before.
    pub first_within: Option<u32>,
}

/// A pack of five cards.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FixedPack {
    /// Cards that the pack can give, as positions in the list of all cards.
    pub cards: Vec<u32>,
    /// From the most valuable to the simplest.
    pub drops: Vec<Drop>,
    /// Quality of the cards that do not come from `drops`.
    pub filler: Quality,
    /// Chance that a place left after `drops` and the guaranteed rare card
    /// holds a rare card and not a common one.
    pub rare_share: f64,
}

/// A pack of 5 to 50 normal cards from several sets. The less of a set the
/// player has collected, the more cards the pack gives from it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatchUpPack {
    /// One slot for each set: the cards that it can give, as positions in the
    /// list of all cards.
    pub slots: Vec<Vec<u32>>,
    /// From the most valuable to the simplest. Here every number of a `Drop`
    /// counts cards and not packs, and a card comes from at most one row.
    pub drops: Vec<Drop>,
    /// Cards in a slot while no more than 25% of its copies are collected.
    pub cap: f64,
    /// Between 25% and 75% a slot has `base - slope * share` cards, from 75% on
    /// it has one.
    pub base: f64,
    pub slope: f64,
    /// Chance that a card that does not come from `drops` is rare and not
    /// common.
    pub rare_share: f64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    content = "details",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum EngineError {
    /// Says what is wrong with the request.
    InvalidRequest(String),
    /// Copies of the goal that no pack gives and no dust can craft.
    Unreachable { missing_copies: u32 },
}

/// An `InvalidRequest` as a result of any type.
pub(crate) fn invalid<T>(reason: String) -> Result<T, EngineError> {
    Err(EngineError::InvalidRequest(reason))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_playset_is_two_copies_or_one_legendary() {
        let copies = Rarity::ALL.map(Rarity::max_copies);
        assert_eq!(copies, [2, 2, 2, 1]);
    }

    #[test]
    fn json_names_are_stable() {
        let card = Card {
            rarity: Rarity::Legendary,
            in_goal: true,
            craftable: false,
            has_signature: true,
            owned: [1, 0, 2],
            locked: 3,
        };
        let rules = Rules {
            protection: Protection::All,
            playset_cap_in_pack: true,
            reroll: false,
            golden_upgrade: true,
            signature_dust: false,
        };
        let goal = Goal {
            quality: Quality::Signature,
            percent: 90,
        };
        assert_eq!(
            serde_json::to_string(&card).unwrap(),
            r#"{"rarity":"legendary","inGoal":true,"craftable":false,"hasSignature":true,"owned":[1,0,2],"locked":3}"#
        );
        assert_eq!(
            serde_json::to_string(&rules).unwrap(),
            r#"{"protection":"all","playsetCapInPack":true,"reroll":false,"goldenUpgrade":true,"signatureDust":false}"#
        );
        assert_eq!(
            serde_json::to_string(&goal).unwrap(),
            r#"{"quality":"signature","percent":90}"#
        );
        assert_eq!(
            serde_json::from_str::<[DustMode; 4]>(
                r#"["off","extras","extras-and-premium","outside-goal"]"#
            )
            .unwrap(),
            DustMode::ALL
        );
    }

    #[test]
    fn pack_json_is_stable() {
        let json = r#"{"cards":[0,7],"drops":[{"rarity":"epic","quality":"golden","average":0.014,"maxGap":142,"firstWithin":null}],"filler":"normal","rareShare":0.0986}"#;
        let pack = FixedPack {
            cards: vec![0, 7],
            drops: vec![Drop {
                rarity: Rarity::Epic,
                quality: Quality::Golden,
                average: 0.014,
                max_gap: 142,
                first_within: None,
            }],
            filler: Quality::Normal,
            rare_share: 0.0986,
        };
        assert_eq!(serde_json::to_string(&pack).unwrap(), json);
        assert_eq!(serde_json::from_str::<FixedPack>(json).unwrap(), pack);

        let json = r#"{"slots":[[0,7],[3]],"drops":[],"cap":17.0,"base":25.5,"slope":32.0,"rareShare":0.24}"#;
        let pack = CatchUpPack {
            slots: vec![vec![0, 7], vec![3]],
            drops: vec![],
            cap: 17.0,
            base: 25.5,
            slope: 32.0,
            rare_share: 0.24,
        };
        assert_eq!(serde_json::to_string(&pack).unwrap(), json);
        assert_eq!(serde_json::from_str::<CatchUpPack>(json).unwrap(), pack);
    }

    #[test]
    fn error_json_is_stable() {
        for (error, json) in [
            (
                EngineError::InvalidRequest("no cards".to_string()),
                r#"{"kind":"invalid-request","details":"no cards"}"#,
            ),
            (
                EngineError::Unreachable { missing_copies: 2 },
                r#"{"kind":"unreachable","details":{"missingCopies":2}}"#,
            ),
        ] {
            assert_eq!(serde_json::to_string(&error).unwrap(), json);
            assert_eq!(serde_json::from_str::<EngineError>(json).unwrap(), error);
        }
    }
}
