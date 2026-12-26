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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_playset_is_two_copies_or_one_legendary() {
        let copies = [
            Rarity::Common,
            Rarity::Rare,
            Rarity::Epic,
            Rarity::Legendary,
        ]
        .map(Rarity::max_copies);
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
}
