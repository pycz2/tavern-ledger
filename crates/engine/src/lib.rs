//! Card pack simulation. Knows nothing about set names or dates.
//!
//! The same request and seed must give the same answer natively and in
//! WebAssembly, so floating-point code here uses only `+ - * /` and comparisons.

pub mod catchup;
pub mod collection;
mod drops;
pub mod opening;
pub mod pity;
mod pool;
pub mod rng;
#[cfg(test)]
mod test_utils;
pub mod types;

pub use catchup::{CatchUpOpener, slot_size};
pub use collection::Collection;
pub use opening::Opener;
pub use pity::PityCurve;
pub use rng::Rng;
pub use types::{
    Card, CatchUpPack, Drop, DustMode, EngineError, FixedPack, Goal, Protection, Quality, Rarity,
    Rules,
};
