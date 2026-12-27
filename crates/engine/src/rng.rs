//! xoshiro256++ seeded through splitmix64.

/// How many random items `pick` tries before it searches the whole list.
const PICK_TRIES: u32 = 16;

/// The step between the states of splitmix64.
const GOLDEN_GAMMA: u64 = 0x9e3779b97f4a7c15;

/// The first number of splitmix64 with this seed. Close seeds give results that
/// have nothing in common.
pub(crate) fn splitmix64(seed: u64) -> u64 {
    let mut z = seed.wrapping_add(GOLDEN_GAMMA);
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
    z ^ (z >> 31)
}

#[derive(Clone, Debug)]
pub struct Rng {
    state: [u64; 4],
}

impl Rng {
    pub fn new(seed: u64) -> Rng {
        let step = |i: usize| seed.wrapping_add(GOLDEN_GAMMA.wrapping_mul(i as u64));
        Rng {
            state: std::array::from_fn(|i| splitmix64(step(i))),
        }
    }

    /// A uniform number in `[0, 1)`.
    pub fn unit(&mut self) -> f64 {
        const STEP: f64 = 1.0 / (1u64 << 53) as f64;
        (self.next_u64() >> 11) as f64 * STEP
    }

    /// A uniform integer in `0..n`. `n` must be positive.
    pub fn below(&mut self, n: u32) -> u32 {
        assert!(n > 0, "below(0) has no possible result");
        // Lemire's multiply-shift, rejecting the draws that would cause bias.
        let mut product = (self.next_u64() >> 32) * u64::from(n);
        if (product as u32) < n {
            let threshold = n.wrapping_neg() % n;
            while (product as u32) < threshold {
                product = (self.next_u64() >> 32) * u64::from(n);
            }
        }
        (product >> 32) as u32
    }

    /// An even choice among the items that are allowed, or `None` if there are
    /// none. Takes constant time while they are a fair share of `items`.
    pub fn pick(&mut self, items: &[u32], is_allowed: impl Fn(u32) -> bool) -> Option<u32> {
        if items.is_empty() {
            return None;
        }
        for _ in 0..PICK_TRIES {
            let item = items[self.below(items.len() as u32) as usize];
            if is_allowed(item) {
                return Some(item);
            }
        }
        let allowed = || items.iter().copied().filter(|&item| is_allowed(item));
        match allowed().count() as u32 {
            0 => None,
            count => allowed().nth(self.below(count) as usize),
        }
    }

    /// Puts the items in a random order.
    pub fn shuffle<T>(&mut self, items: &mut [T]) {
        for unplaced in (2..=items.len()).rev() {
            items.swap(unplaced - 1, self.below(unplaced as u32) as usize);
        }
    }

    fn next_u64(&mut self) -> u64 {
        let [s0, s1, s2, s3] = &mut self.state;
        let result = s0.wrapping_add(*s3).rotate_left(23).wrapping_add(*s0);
        let t = *s1 << 17;
        *s2 ^= *s0;
        *s3 ^= *s1;
        *s1 ^= *s2;
        *s0 ^= *s3;
        *s2 ^= t;
        *s3 = s3.rotate_left(45);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_xoshiro256_plus_plus_reference() {
        let mut rng = Rng {
            state: [1, 2, 3, 4],
        };
        let expected: [u64; 6] = [
            41943041,
            58720359,
            3588806011781223,
            3591011842654386,
            9228616714210784205,
            9973669472204895162,
        ];
        assert_eq!(expected.map(|_| rng.next_u64()), expected);
    }

    #[test]
    fn seeds_state_with_splitmix64() {
        assert_eq!(
            Rng::new(0).state[..3],
            [0xe220a8397b1dcdaf, 0x6e789e6aa1b965f4, 0x06c45d188009454f]
        );
    }

    #[test]
    fn unit_is_in_half_open_range() {
        let mut rng = Rng::new(1);
        let mut sum = 0.0;
        for _ in 0..100_000 {
            let x = rng.unit();
            assert!((0.0..1.0).contains(&x));
            sum += x;
        }
        assert!((sum / 100_000.0 - 0.5).abs() < 0.005);
    }

    #[test]
    fn below_covers_its_range_evenly() {
        let mut rng = Rng::new(2);
        let mut counts = [0u32; 6];
        for _ in 0..60_000 {
            counts[rng.below(6) as usize] += 1;
        }
        assert!(
            counts.iter().all(|&c| c.abs_diff(10_000) < 500),
            "{counts:?}"
        );
        assert_eq!(rng.below(1), 0);
    }

    #[test]
    fn pick_is_even_among_allowed_items() {
        let mut rng = Rng::new(4);
        let items: Vec<u32> = (0..200).collect();
        // Half of the items, and so few that most picks search the list.
        for (step, count) in [(2, 100), (67, 3)] {
            let mut counts = [0u32; 200];
            for _ in 0..count * 10_000 {
                let item = rng.pick(&items, |item| item % step == 0).unwrap();
                counts[item as usize] += 1;
            }
            for (item, &n) in (0..).zip(&counts) {
                let expected = if item % step == 0 { 10_000 } else { 0 };
                assert!(n.abs_diff(expected) < 500, "{item}: {n}");
            }
        }
        assert_eq!(rng.pick(&items, |_| false), None);
        assert_eq!(rng.pick(&[], |_| true), None);
    }

    #[test]
    fn shuffle_makes_every_order_equally_often() {
        let mut rng = Rng::new(5);
        let mut counts = std::collections::HashMap::new();
        for _ in 0..240_000 {
            let mut items = [1, 2, 3, 4];
            rng.shuffle(&mut items);
            *counts.entry(items).or_insert(0u32) += 1;
        }
        assert_eq!(counts.len(), 24);
        assert!(
            counts.values().all(|n| n.abs_diff(10_000) < 500),
            "{counts:?}"
        );
        rng.shuffle::<u8>(&mut []);
    }

    // With n = 3 * 2^30, taking a 32-bit draw modulo n puts half of the results
    // in the lowest third; a multiply-shift without rejection puts half of them
    // on multiples of 3.
    #[test]
    fn below_has_no_modulo_bias() {
        let mut rng = Rng::new(3);
        let n = 3 << 30;
        let (mut low, mut multiples) = (0, 0);
        for _ in 0..100_000 {
            let x = rng.below(n);
            assert!(x < n);
            low += u32::from(x < n / 3);
            multiples += u32::from(x.is_multiple_of(3));
        }
        for count in [low, multiples] {
            assert!((f64::from(count) / 100_000.0 - 1.0 / 3.0).abs() < 0.01);
        }
    }
}
