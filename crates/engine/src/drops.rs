//! The odds of a pack: its drop rows with their pity timers.

use crate::pity::PityCurve;
use crate::rng::Rng;
use crate::types::{Drop, EngineError, Quality, Rarity, invalid};

/// `PityCurve::fit` takes time and memory in proportion to the limit.
const LONGEST_GAP: u32 = 100_000;

/// Rounding errors in sums of averages stay below this.
pub(crate) const ROUNDING: f64 = 1e-9;

/// The fewest cards on average that drop rows leave to other kinds. Even rows that
/// add up to all places leave some: a row that has to wait for a place drops less
/// often than its average.
pub(crate) const LEAST_LEFT: f64 = 0.001;

/// Average number of cards by `Rarity` and `Quality`. Above 0 for those that keep
/// coming, however long the player opens packs, and 0 for all others.
pub(crate) type Averages = [[f64; 3]; 4];

pub(crate) fn check_rare_share(rare_share: f64) -> Result<(), EngineError> {
    if !(0.0..=1.0).contains(&rare_share) {
        return invalid(format!("rare_share must be from 0 to 1, got {rare_share}"));
    }
    Ok(())
}

/// A `Drop` with its pity timer.
#[derive(Clone, Debug)]
pub(crate) struct DropRow {
    pub(crate) rarity: Rarity,
    pub(crate) quality: Quality,
    pub(crate) max_gap: u32,
    curve: PityCurve,
    /// Attempts since the last success. An attempt is a pack, or a card of a
    /// Catch-Up pack.
    waited: u32,
    /// The attempt that always succeeds, whatever the curve says. Holds until
    /// the first success.
    first_within: Option<u32>,
    /// What `reset` brings back to `first_within`.
    first_within_at_start: Option<u32>,
}

impl DropRow {
    /// The rows of a pack. `opened_before` is how many packs of its kind the
    /// player has opened before, `places` how many rows can drop in one attempt.
    pub(crate) fn for_pack(
        drops: &[Drop],
        opened_before: u32,
        places: usize,
    ) -> Result<Vec<DropRow>, EngineError> {
        for (i, drop) in drops.iter().enumerate() {
            let is_same = |d: &Drop| d.rarity == drop.rarity && d.quality == drop.quality;
            if drops[..i].iter().any(is_same) {
                return invalid(format!(
                    "two drop rows give {:?} {:?}",
                    drop.quality, drop.rarity
                ));
            }
        }
        let rows = drops
            .iter()
            .map(|drop| DropRow::new(drop, opened_before))
            .collect::<Result<Vec<DropRow>, EngineError>>()?;
        // No row has to drop more often than once in `max_gap` attempts, which is
        // at most 3/4 of its average. So the rows that pass this check leave a
        // place for each other and for other cards again and again.
        let sum: f64 = rows.iter().map(DropRow::average).sum();
        if sum > places as f64 + ROUNDING {
            return invalid(format!(
                "the averages of the drop rows add up to {sum}, more than the places: {places}"
            ));
        }
        Ok(rows)
    }

    fn new(drop: &Drop, opened_before: u32) -> Result<DropRow, EngineError> {
        let name = format!("{:?} {:?}", drop.quality, drop.rarity);
        if drop.max_gap > LONGEST_GAP {
            let gap = drop.max_gap;
            return invalid(format!("{name}: max_gap {gap} is above {LONGEST_GAP}"));
        }
        if drop.first_within == Some(0) {
            return invalid(format!("{name}: first_within must be at least 1"));
        }
        let curve = PityCurve::fit(drop.average, drop.max_gap)
            .or_else(|reason| invalid(format!("{name}: {reason}")))?;
        let first_within = drop.first_within.filter(|_| opened_before == 0);
        Ok(DropRow {
            rarity: drop.rarity,
            quality: drop.quality,
            max_gap: drop.max_gap,
            curve,
            waited: 0,
            first_within,
            first_within_at_start: first_within,
        })
    }

    pub(crate) fn reset(&mut self) {
        self.waited = 0;
        self.first_within = self.first_within_at_start;
    }

    /// Long-run drops per attempt.
    pub(crate) fn average(&self) -> f64 {
        self.curve.average()
    }

    /// Makes the next attempt and says whether it gives this drop. Without a
    /// free place the row keeps waiting, so a drop that is due comes with the
    /// next attempt.
    // Hot, and called from other modules.
    #[inline]
    pub(crate) fn drops(&mut self, has_place: bool, rng: &mut Rng) -> bool {
        self.waited += 1;
        let is_first_due = self.first_within.is_some_and(|limit| self.waited >= limit);
        let drops = has_place && (is_first_due || rng.unit() < self.curve.chance(self.waited));
        if drops {
            self.waited = 0;
            self.first_within = None;
        }
        drops
    }
}
