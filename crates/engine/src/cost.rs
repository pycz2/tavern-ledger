//! What the bought packs cost, with the cheapest bundles.

use crate::types::{Bundle, EngineError, PriceList, invalid};

/// The lowest price of `n` or more packs, for each `n` up to `max`. Every bundle
/// must have at least one pack.
pub fn cost_table(max: u32, bundles: &[Bundle]) -> Vec<u64> {
    let mut table = vec![0];
    extend(&mut table, max as usize + 1, bundles);
    table
}

/// Makes a table of `cost_table` `len` long. An element depends only on those
/// before it.
fn extend(table: &mut Vec<u64>, len: usize, bundles: &[Bundle]) {
    table.reserve(len.saturating_sub(table.len()));
    for packs in table.len()..len {
        let price_with = |bundle: &Bundle| {
            let rest = packs.saturating_sub(bundle.packs as usize);
            bundle.price.saturating_add(table[rest])
        };
        let lowest = bundles.iter().map(price_with).min();
        table.push(lowest.unwrap_or(u64::MAX));
    }
}

/// How many times to buy each of the bundles to get `packs` or more packs for the
/// lowest price, the one in `cost_table`.
pub(crate) fn cheapest_bundles(packs: u32, bundles: &[Bundle]) -> Vec<u32> {
    let table = cost_table(packs, bundles);
    let mut times = vec![0; bundles.len()];
    let mut left = packs as usize;
    while left > 0 {
        let rest = |bundle: &Bundle| left.saturating_sub(bundle.packs as usize);
        let next = bundles
            .iter()
            .position(|bundle| bundle.price.saturating_add(table[rest(bundle)]) == table[left])
            .expect("one of the bundles gave this price");
        times[next] += 1;
        left = rest(&bundles[next]);
    }
    times
}

/// Checks the price lists of a request with `kinds` pack kinds, where a trial
/// buys at most `most_packs` packs.
pub(crate) fn check_prices(
    prices: &[PriceList],
    kinds: usize,
    most_packs: usize,
) -> Result<(), EngineError> {
    // No sum of prices is above the number of packs times the largest one.
    let most_price = u64::MAX / most_packs as u64;
    for (i, list) in prices.iter().enumerate() {
        let priced = list.bundles.len();
        if priced != kinds {
            return invalid(format!("price list {i}: {priced} kinds, not {kinds}"));
        }
        for bundles in list.bundles.iter().flatten() {
            if bundles.is_empty() {
                return invalid(format!("price list {i}: a known price has no bundle"));
            }
            if bundles.iter().any(|bundle| bundle.packs == 0) {
                return invalid(format!("price list {i}: a bundle has no packs"));
            }
            if bundles.iter().any(|bundle| bundle.price > most_price) {
                return invalid(format!("price list {i}: a price is above {most_price}"));
            }
        }
    }
    Ok(())
}

/// The price lists of a request, with the tables that the trials share.
pub(crate) struct Pricing<'a> {
    prices: &'a [PriceList],
    /// By currency and kind: the `cost_table` as far as it was needed.
    tables: Vec<Vec<Vec<u64>>>,
}

impl<'a> Pricing<'a> {
    pub(crate) fn new(prices: &'a [PriceList]) -> Self {
        let tables = prices.iter().map(|list| vec![vec![0]; list.bundles.len()]);
        Pricing {
            prices,
            tables: tables.collect(),
        }
    }

    /// The price of the packs, given by their number of each kind, in one
    /// currency. `None` if one of them has no known price.
    pub(crate) fn cost(&mut self, currency: usize, packs: &[u32]) -> Option<u64> {
        let kinds = self.prices[currency].bundles.iter();
        let mut cost: u64 = 0;
        for ((&packs, bundles), table) in packs.iter().zip(kinds).zip(&mut self.tables[currency]) {
            if packs == 0 {
                continue;
            }
            let bundles = bundles.as_ref()?;
            let packs = packs as usize;
            if packs >= table.len() {
                let mut len = table.len();
                while len <= packs {
                    len *= 2;
                }
                extend(table, len, bundles);
            }
            // `check_prices` leaves no room for an overflow.
            cost = cost.saturating_add(table[packs]);
        }
        Some(cost)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bundles(offers: &[(u32, u64)]) -> Vec<Bundle> {
        let bundle = |&(packs, price)| Bundle { packs, price };
        offers.iter().map(bundle).collect()
    }

    fn dollars() -> Vec<Bundle> {
        bundles(&[(2, 299), (7, 999), (15, 1999), (40, 4999), (60, 6999)])
    }

    #[test]
    fn cheapest() {
        let table = cost_table(60, &dollars());
        assert_eq!(table.len(), 61);
        // For 59 packs one more is cheaper than the exact number.
        for (packs, price) in [(0, 0), (1, 299), (7, 999), (59, 6999), (60, 6999)] {
            assert_eq!(table[packs], price, "{packs}");
        }
        assert_eq!(cost_table(0, &dollars()), [0]);
    }

    #[test]
    fn matches_brute_force() {
        /// Tries every number of each bundle.
        fn try_all(rest: &[Bundle], packs: usize, price: u64, best: &mut [u64]) {
            let Some((bundle, rest)) = rest.split_first() else {
                let covered = best.len().min(packs + 1);
                for lowest in &mut best[..covered] {
                    *lowest = price.min(*lowest);
                }
                return;
            };
            let most = (best.len() as u32 - 1).div_ceil(bundle.packs);
            for times in 0..=most {
                let packs = packs + (times * bundle.packs) as usize;
                try_all(rest, packs, price + u64::from(times) * bundle.price, best);
            }
        }
        let mut best = vec![u64::MAX; 131];
        try_all(&dollars(), 0, 0, &mut best);
        assert_eq!(cost_table(130, &dollars()), best);
    }

    #[test]
    fn bundles_do_not_mix_sets() {
        let prices = [PriceList {
            bundles: vec![Some(dollars()), Some(dollars())],
        }];
        assert_eq!(Pricing::new(&prices).cost(0, &[1, 1]), Some(598));
    }

    #[test]
    fn missing_price_is_none() {
        let prices = [PriceList {
            bundles: vec![Some(dollars()), None],
        }];
        let mut pricing = Pricing::new(&prices);
        assert_eq!(pricing.cost(0, &[1, 1]), None);
        // A kind that was not bought needs no price.
        assert_eq!(pricing.cost(0, &[7, 0]), Some(999));
        assert_eq!(pricing.cost(0, &[0, 0]), Some(0));
    }

    #[test]
    fn gold() {
        let prices = [PriceList {
            bundles: vec![Some(bundles(&[(1, 100)]))],
        }];
        assert_eq!(Pricing::new(&prices).cost(0, &[123]), Some(12_300));
    }

    #[test]
    fn a_table_is_the_same_however_it_grew() {
        let prices = [PriceList {
            bundles: vec![Some(dollars())],
        }];
        let mut pricing = Pricing::new(&prices);
        let whole = cost_table(1_000, &dollars());
        for packs in [1, 0, 2, 3, 60, 59, 61, 500, 7, 1_000] {
            let price = pricing.cost(0, &[packs]);
            assert_eq!(price, Some(whole[packs as usize]), "{packs}");
        }
    }
}
