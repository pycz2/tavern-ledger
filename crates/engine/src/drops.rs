//! The odds of a pack: its drop rows with their pity timers.

use crate::pity::PityCurve;
use crate::rng::Rng;
use crate::types::{Drop, EngineError, Quality, Rarity, Waited, invalid};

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
    /// What `reset` brings back to `waited`.
    waited_at_start: Waited,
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
            waited_at_start: Waited {
                count: 0,
                is_exact: opened_before == 0,
            },
            first_within,
            first_within_at_start: first_within,
        })
    }

    /// Sets the pity timers of the rows, see `PackKind::waited`.
    pub(crate) fn start_from(rows: &mut [DropRow], waited: &[Waited]) -> Result<(), EngineError> {
        if waited.is_empty() {
            return Ok(());
        }
        if waited.len() != rows.len() {
            let (timers, rows) = (waited.len(), rows.len());
            return invalid(format!("{timers} pity timers for {rows} drop rows"));
        }
        for (row, &waited) in rows.iter_mut().zip(waited) {
            // More packs than the limit mean that somebody counted wrong. The next one
            // has the card in any case.
            let count = waited.count.min(row.max_gap - 1);
            row.waited_at_start = Waited { count, ..waited };
            row.reset();
        }
        Ok(())
    }

    /// Sets a pity timer that nobody has counted to one of the numbers that it can
    /// have, as often as players in the middle of their packs have it.
    pub(crate) fn guess_start(&mut self, rng: &mut Rng) {
        let Waited { count, is_exact } = self.waited_at_start;
        if is_exact {
            return;
        }
        // The chance to have waited for `n` attempts is in proportion to the chance
        // that `n` attempts in a row give nothing.
        let nothing_in = |n: &mut f64, attempt: u32| {
            *n *= 1.0 - self.curve.chance(attempt);
            *n
        };
        let mut nothing = 1.0;
        let later = count + 1..self.max_gap;
        let all: f64 = 1.0
            + later
                .clone()
                .map(|n| nothing_in(&mut nothing, n))
                .sum::<f64>();
        let mut place = rng.unit() * all - 1.0;
        nothing = 1.0;
        self.waited = count;
        for attempt in later {
            if place < 0.0 {
                break;
            }
            place -= nothing_in(&mut nothing, attempt);
            self.waited = attempt;
        }
    }

    pub(crate) fn reset(&mut self) {
        self.waited = self.waited_at_start.count;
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
