//! Card pack simulation. Knows nothing about set names or dates.
//!
//! The same request and seed must give the same answer natively and in
//! WebAssembly, so floating-point code here uses only `+ - * /` and comparisons.

mod advice;
pub mod catchup;
mod choice;
pub mod collection;
pub mod cost;
mod drops;
mod journal;
mod market;
pub mod opening;
pub mod pity;
mod pool;
pub mod rng;
pub mod sim;
#[cfg(test)]
mod test_utils;
pub mod types;

pub use advice::{Advice, Prospect, Stop, advise};
pub use catchup::{CatchUpOpener, slot_size};
pub use collection::Collection;
pub use cost::cost_table;
pub use journal::{Journal, explain};
pub use opening::Opener;
pub use pity::PityCurve;
pub use rng::Rng;
pub use sim::run;
pub use types::{
    Batch, Bundle, Card, CatchUpPack, Drop, DustMode, EngineError, FixedPack, Goal, PackContent,
    PackKind, PriceList, Protection, Quality, Rarity, Request, Rules, Waited,
};
