//! Pity timer: the chance of a drop grows with the attempts since the last one
//! and reaches 1 at `max_gap`.

/// `h(n) = a + (1 - a) / (max_gap + 1 - n)`, with `a` chosen so that the
/// long-run drop rate equals the published average.
#[derive(Clone, Debug)]
pub struct PityCurve {
    /// `h(1)..=h(max_gap)`, precomputed because `chance` is on the hot path.
    chances: Vec<f64>,
    average: f64,
}

impl PityCurve {
    /// `average` is drops per attempt, `max_gap` the attempt that always drops.
    pub fn fit(average: f64, max_gap: u32) -> Result<PityCurve, String> {
        if !(average > 0.0 && average < 1.0) {
            return Err(format!("average must be between 0 and 1, got {average}"));
        }
        if max_gap == 0 {
            return Err("max_gap must be at least 1".to_string());
        }
        let lowest = average_for(0.0, max_gap);
        if lowest > average {
            return Err(format!(
                "average {average} is impossible: a drop within {max_gap} attempts \
                 means at least {lowest}"
            ));
        }

        // The average grows with `a`, so bisect.
        let (mut low, mut high) = (0.0, 1.0);
        for _ in 0..100 {
            let mid = (low + high) / 2.0;
            if average_for(mid, max_gap) < average {
                low = mid;
            } else {
                high = mid;
            }
        }

        Ok(PityCurve {
            chances: (1..=max_gap).map(|n| hazard(high, n, max_gap)).collect(),
            average: average_for(high, max_gap),
        })
    }

    /// Chance of a drop on attempt `n` after the last one, counting from 1.
    pub fn chance(&self, n: u32) -> f64 {
        // Attempts past the limit are certain: a delayed drop fires at once.
        self.chances[(n as usize).min(self.chances.len()) - 1]
    }

    /// Long-run drops per attempt.
    pub fn average(&self) -> f64 {
        self.average
    }
}

fn hazard(a: f64, n: u32, max_gap: u32) -> f64 {
    if n == max_gap {
        1.0
    } else {
        a + (1.0 - a) / f64::from(max_gap + 1 - n)
    }
}

/// `1 / Σ S(n)`, where `S(n)` is the chance of no drop before attempt `n`.
fn average_for(a: f64, max_gap: u32) -> f64 {
    let mut survival = 1.0;
    let mut expected_gap = 0.0;
    for n in 1..=max_gap {
        expected_gap += survival;
        survival *= 1.0 - hazard(a, n, max_gap);
    }
    1.0 / expected_gap
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_official_averages() {
        for (avg, max) in [
            (0.05, 40),
            (0.21, 10),
            (0.006, 361),
            (0.014, 142),
            (0.071, 29),
            (0.081, 25),
            (0.151, 14),
            (0.012309, 163),
            (0.0448, 45),
        ] {
            let c = PityCurve::fit(avg, max).unwrap();
            assert!((c.average() - avg).abs() < 1e-9);
            assert_eq!(c.chance(max), 1.0);
            assert!((1..max).all(|n| c.chance(n) <= c.chance(n + 1)));
        }
    }

    #[test]
    fn legendary_parameter_is_known() {
        assert!((PityCurve::fit(0.05, 40).unwrap().chance(1) - 0.0269).abs() < 1e-4);
    }

    #[test]
    fn chance_stays_certain_past_the_limit() {
        let c = PityCurve::fit(0.05, 40).unwrap();
        for n in [40, 41, 1000, u32::MAX] {
            assert_eq!(c.chance(n), 1.0);
        }
    }

    #[test]
    fn rejects_average_that_the_limit_makes_impossible() {
        assert!(PityCurve::fit(0.001, 10).is_err());
    }

    #[test]
    fn rejects_bad_input() {
        for avg in [0.0, -0.5, 1.0, 1.5, f64::NAN, f64::INFINITY] {
            assert!(PityCurve::fit(avg, 40).is_err(), "average {avg}");
        }
        assert!(PityCurve::fit(0.05, 0).is_err());
    }
}
