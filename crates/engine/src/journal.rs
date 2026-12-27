//! The account of one trial: what the packs gave, what turned into dust, what was
//! crafted and how the price came about.

use serde::{Deserialize, Serialize};

use crate::collection::{Collection, dust_value};
use crate::cost::{Pricing, cheapest_bundles};
use crate::sim::{MOST_CARDS, Observer, prepare, run_trial};
use crate::types::{DustMode, EngineError, Quality, Rarity, Request};

/// Points of `Journal::course`.
const MOST_POINTS: usize = 60;

/// Number of copies by `Rarity` and `Quality`.
pub type Copies = [[u32; 3]; 4];

/// Every list by rarity goes from common to legendary.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Journal {
    /// Bought packs of each kind. The gifts are in the request.
    pub bought: Vec<u32>,
    /// Cards from all packs, gifts too, as they came: before an extra copy turned
    /// into another card.
    pub cards: Copies,
    /// Copies of the goal that the packs gave, by rarity.
    pub useful: [u32; 4],
    /// Copies of the goal that the packs did not give, by rarity. With a goal below
    /// 100 percent the player does not need all of them.
    pub missing: [u32; 4],
    /// Dust for copies that the player had before the first pack.
    pub dust_from_start: u64,
    /// Copies that turned into dust after that, and the dust for them by rarity.
    pub dusted: Copies,
    pub dust: [u64; 4],
    /// Copies that the player crafted at the end, by rarity, in the quality of the
    /// goal. The second number counts those made from a normal copy.
    pub crafted: [[u32; 2]; 4],
    pub dust_spent: u64,
    pub dust_left: u64,
    /// Opened packs, gifts too, and the copies that the goal still needs after
    /// them. At most 60 points, the first and the last pack among them.
    pub course: Vec<(u32, u32)>,
    /// By currency: the price as in `Batch::costs`, and for each pack kind how many
    /// times the player buys each of its bundles. `None` without a price.
    pub costs: Vec<Option<u64>>,
    pub bundles: Vec<Vec<Option<Vec<u32>>>>,
}

struct Recorder<'a> {
    req: &'a Request,
    cards: Copies,
    /// `Collection::missing_copies` at the start and after each pack.
    missing: Vec<u32>,
}

impl Observer for Recorder<'_> {
    fn opened(&mut self, cards: &[(u32, Quality)], c: &Collection) {
        for &(card, quality) in cards {
            let rarity = self.req.cards[card as usize].rarity;
            self.cards[rarity as usize][quality as usize] += 1;
        }
        self.missing.push(c.missing_copies());
    }
}

/// The account of the trial that `run(req, 1, seed)` makes.
pub fn explain(req: &Request, seed: u64) -> Result<Journal, EngineError> {
    let (mut openers, start, mut choice) = prepare(req)?;
    let mut recorder = Recorder {
        req,
        cards: Copies::default(),
        missing: vec![start.missing_copies()],
    };
    let mut c = start.clone();
    let mut bought = vec![0; req.packs.len()];
    run_trial(
        req,
        (&mut openers, &mut choice),
        &mut c,
        seed,
        MOST_CARDS,
        &mut bought,
        &mut recorder,
    )?;

    let missing_at_start = missing_by_rarity(req, &start);
    let missing = missing_by_rarity(req, &c);
    let mut dusted = Copies::default();
    let mut dust = [0; 4];
    // A reroll turns a copy into another one of the same rarity and quality, so what
    // is not there at the end is dust.
    if req.dust != DustMode::Off {
        let (before, after) = (owned(req, &start), owned(req, &c));
        for rarity in Rarity::ALL {
            for quality in Quality::ALL {
                let (r, q) = (rarity as usize, quality as usize);
                let copies = before[r][q] + recorder.cards[r][q] - after[r][q];
                dusted[r][q] = copies;
                dust[r] += u64::from(copies) * dust_value(rarity, quality);
            }
        }
    }
    let dust_spent = c.craft_cost().expect("the trial has reached the goal");
    let mut pricing = Pricing::new(&req.prices);
    let bundles_of = |(&packs, bundles): (&u32, &Option<Vec<_>>)| {
        bundles
            .as_ref()
            .map(|bundles| cheapest_bundles(packs, bundles))
    };
    Ok(Journal {
        cards: recorder.cards,
        useful: std::array::from_fn(|r| missing_at_start[r].saturating_sub(missing[r])),
        missing,
        dust_from_start: start.dust() - req.starting_dust,
        dusted,
        dust,
        crafted: c.crafted_copies(),
        dust_spent,
        dust_left: c.dust() - dust_spent,
        course: thinned(&recorder.missing),
        costs: (0..req.prices.len())
            .map(|currency| pricing.cost(currency, &bought))
            .collect(),
        bundles: req
            .prices
            .iter()
            .map(|list| bought.iter().zip(&list.bundles).map(bundles_of).collect())
            .collect(),
        bought,
    })
}

fn missing_by_rarity(req: &Request, c: &Collection) -> [u32; 4] {
    let mut missing = [0; 4];
    for (i, card) in req.cards.iter().enumerate() {
        missing[card.rarity as usize] += u32::from(c.missing_of(i as u32));
    }
    missing
}

fn owned(req: &Request, c: &Collection) -> Copies {
    let mut copies = Copies::default();
    for (i, card) in req.cards.iter().enumerate() {
        for quality in Quality::ALL {
            copies[card.rarity as usize][quality as usize] += u32::from(c.owned(i as u32, quality));
        }
    }
    copies
}

/// Points at even distances, with their positions.
fn thinned(values: &[u32]) -> Vec<(u32, u32)> {
    let last = values.len() - 1;
    let steps = last.min(MOST_POINTS - 1);
    (0..=steps)
        .map(|step| (step * last).checked_div(steps).unwrap_or(0))
        .map(|i| (i as u32, values[i]))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rng::Rng;
    use crate::sim::run;
    use crate::test_utils::random_request;
    use crate::types::{Bundle, PriceList};

    /// Requests of all kinds, among them the one of `golden.rs`. Two currencies: one has
    /// large bundles and the other no price for the first kind.
    fn requests() -> Vec<Request> {
        let small = include_str!("../../../tests/fixtures/request-small.json");
        let mut requests = vec![serde_json::from_str(small).unwrap()];
        let mut rng = Rng::new(7);
        for _ in 0..300 {
            let mut req = random_request(&mut rng);
            let bundles = [(1, 100), (7, 650), (40, 3_000)]
                .map(|(packs, price)| Bundle { packs, price })
                .to_vec();
            let mut unknown = vec![Some(bundles.clone()); req.packs.len()];
            unknown[0] = None;
            req.prices = [vec![Some(bundles); req.packs.len()], unknown]
                .map(|bundles| PriceList { bundles })
                .to_vec();
            requests.push(req);
        }
        requests
    }

    fn sum(copies: &Copies) -> u32 {
        copies.iter().flatten().sum()
    }

    #[test]
    fn explain_is_the_same_trial() {
        let mut reached = 0;
        for req in requests() {
            for seed in [0, 42, u64::MAX] {
                let (batch, journal) = (run(&req, 1, seed), explain(&req, seed));
                let batch = match batch {
                    Ok(batch) => batch,
                    Err(error) => {
                        assert_eq!(journal, Err(error));
                        continue;
                    }
                };
                let journal = journal.unwrap();
                assert_eq!(journal.bought.iter().sum::<u32>(), batch.packs[0]);
                for ((bought, kind), &opened) in
                    journal.bought.iter().zip(&req.packs).zip(&batch.by_kind)
                {
                    assert_eq!(u64::from(bought + kind.gift), opened);
                }
                let costs: Vec<_> = batch.costs.iter().map(|costs| costs[0]).collect();
                assert_eq!(journal.costs, costs);
                reached += 1;
            }
        }
        assert!(reached > 300, "only {reached} trials");
    }

    #[test]
    fn the_account_adds_up() {
        let (mut dusted, mut crafted, mut upgraded) = (0, 0, 0);
        for req in requests() {
            let Ok(journal) = explain(&req, 42) else {
                continue;
            };
            // Dust: what came is what was spent and what is left.
            assert_eq!(
                req.starting_dust + journal.dust_from_start + journal.dust.iter().sum::<u64>(),
                journal.dust_spent + journal.dust_left,
            );
            // The goal: the packs and the crafting table together gave what was missing.
            let opened: u32 = journal
                .bought
                .iter()
                .zip(&req.packs)
                .map(|(n, kind)| n + kind.gift)
                .sum();
            let (first, last) = (journal.course[0], *journal.course.last().unwrap());
            assert_eq!((first.0, last.0), (0, opened));
            assert!(journal.course.len() <= MOST_POINTS);
            assert!(journal.course.is_sorted_by(|a, b| a.0 < b.0 && a.1 >= b.1));
            let made: u32 = journal.crafted.iter().flatten().sum();
            assert_eq!(made, last.1);
            let found: u32 = journal.useful.iter().sum();
            assert!(found + made >= first.1);
            if made > 0 {
                assert_eq!(found + made, first.1);
            }
            // The price is the sum of the bundles, and they have enough packs.
            for ((cost, bundles), list) in
                journal.costs.iter().zip(&journal.bundles).zip(&req.prices)
            {
                let mut total = 0;
                for ((&packs, times), offers) in
                    journal.bought.iter().zip(bundles).zip(&list.bundles)
                {
                    let (Some(times), Some(offers)) = (times, offers) else {
                        continue;
                    };
                    let parts = || times.iter().zip(offers);
                    assert!(parts().map(|(n, offer)| n * offer.packs).sum::<u32>() >= packs);
                    total += parts()
                        .map(|(&n, offer)| u64::from(n) * offer.price)
                        .sum::<u64>();
                }
                assert!(cost.is_none_or(|cost| cost == total));
            }
            dusted += sum(&journal.dusted);
            crafted += made;
            upgraded += journal.crafted.iter().map(|copies| copies[1]).sum::<u32>();
        }
        assert!(dusted > 0 && crafted > 0 && upgraded > 0);
    }
}
