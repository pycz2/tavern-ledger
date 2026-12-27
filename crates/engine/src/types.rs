//! What the engine is asked, and what it answers.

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
    /// How many copies the goal asks for: 0 for a card outside of it, and no more
    /// than fit in a deck.
    pub wanted: u8,
    pub craftable: bool,
    /// By `Quality`: whether a pack may give the card in it. Says nothing about
    /// crafting, nor about the copies that the player has.
    pub pack_qualities: [bool; 3],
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
    /// list of all cards. The collected share counts every card listed here, so
    /// leave out those that never come as normal copies.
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

/// What a pack holds. In JSON the fields of the pack stand next to `kind`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum PackContent {
    Fixed(FixedPack),
    CatchUp(CatchUpPack),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackKind {
    pub content: PackContent,
    /// How many of these packs the player already has. The gifts of all kinds are
    /// opened before the first bought pack. The pity timers go on from the gifts
    /// to the bought packs of the same kind.
    pub gift: u32,
    /// Whether the player can buy more of these packs.
    pub for_sale: bool,
    /// Packs of this kind that the player opened before the trial.
    pub opened_before: u32,
    /// The pity timer of each `Drop` at the start, in their order. Empty if nobody
    /// has counted.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub waited: Vec<Waited>,
}

/// What is known about a pity timer.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Waited {
    /// Packs since the last such card, or cards for a Catch-Up pack.
    pub count: u32,
    /// `false` if there may be more of them that nobody has counted.
    pub is_exact: bool,
}

/// Several packs that are sold together.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bundle {
    pub packs: u32,
    /// In hundredths of the currency. Gold and runestones are counted in whole
    /// units.
    pub price: u64,
}

/// Prices of the packs in one currency.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceList {
    /// For each `PackKind`, the bundles that sell it. A bundle can be bought any
    /// number of times. `None` if the price is not known or the kind is not for
    /// sale.
    pub bundles: Vec<Option<Vec<Bundle>>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub cards: Vec<Card>,
    pub packs: Vec<PackKind>,
    pub rules: Rules,
    pub goal: Goal,
    pub dust: DustMode,
    pub starting_dust: u64,
    /// One list for each currency.
    pub prices: Vec<PriceList>,
}

/// The result of a series of trials.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    /// Bought packs in each trial.
    pub packs: Vec<u32>,
    /// Opened packs of each kind in all trials together, gifts too.
    pub by_kind: Vec<u64>,
    /// Price of the bought packs by currency, in the order of `Request::prices`,
    /// and trial. `None` if a pack with no known price was bought.
    pub costs: Vec<Vec<Option<u64>>>,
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
    /// Copies of the goal that the packs on sale and dust may never give.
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
            wanted: 1,
            craftable: false,
            pack_qualities: [true, false, true],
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
            r#"{"rarity":"legendary","wanted":1,"craftable":false,"packQualities":[true,false,true],"owned":[1,0,2],"locked":3}"#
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
    fn request_and_batch_json_is_stable() {
        let json = concat!(
            r#"{"cards":[],"packs":["#,
            r#"{"content":{"kind":"fixed","cards":[4],"drops":[],"filler":"golden","rareShare":0.5},"gift":0,"forSale":true,"openedBefore":10},"#,
            r#"{"content":{"kind":"catch-up","slots":[[4]],"drops":[],"cap":1.5,"base":1.5,"slope":0.5,"rareShare":0.5},"gift":3,"forSale":false,"openedBefore":0}"#,
            r#"],"rules":{"protection":"none","playsetCapInPack":false,"reroll":false,"goldenUpgrade":false,"signatureDust":false},"#,
            r#""goal":{"quality":"golden","percent":1},"dust":"extras-and-premium","startingDust":7,"prices":[{"bundles":[[{"packs":2,"price":299}],null]}]}"#
        );
        let fixed = FixedPack {
            cards: vec![4],
            drops: vec![],
            filler: Quality::Golden,
            rare_share: 0.5,
        };
        let catch_up = CatchUpPack {
            slots: vec![vec![4]],
            drops: vec![],
            cap: 1.5,
            base: 1.5,
            slope: 0.5,
            rare_share: 0.5,
        };
        let request = Request {
            cards: vec![],
            packs: vec![
                PackKind {
                    content: PackContent::Fixed(fixed),
                    gift: 0,
                    for_sale: true,
                    opened_before: 10,
                    waited: vec![],
                },
                PackKind {
                    content: PackContent::CatchUp(catch_up),
                    gift: 3,
                    for_sale: false,
                    opened_before: 0,
                    waited: vec![],
                },
            ],
            rules: Rules {
                protection: Protection::None,
                playset_cap_in_pack: false,
                reroll: false,
                golden_upgrade: false,
                signature_dust: false,
            },
            goal: Goal {
                quality: Quality::Golden,
                percent: 1,
            },
            dust: DustMode::ExtrasAndPremium,
            starting_dust: 7,
            prices: vec![PriceList {
                bundles: vec![
                    Some(vec![Bundle {
                        packs: 2,
                        price: 299,
                    }]),
                    None,
                ],
            }],
        };
        assert_eq!(serde_json::to_string(&request).unwrap(), json);
        assert_eq!(serde_json::from_str::<Request>(json).unwrap(), request);

        let json = r#"{"packs":[20,21],"byKind":[41,6],"costs":[[2000,null]]}"#;
        let batch = Batch {
            packs: vec![20, 21],
            by_kind: vec![41, 6],
            costs: vec![vec![Some(2000), None]],
        };
        assert_eq!(serde_json::to_string(&batch).unwrap(), json);
        assert_eq!(serde_json::from_str::<Batch>(json).unwrap(), batch);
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
