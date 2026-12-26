//! Card pack simulation. Knows nothing about set names or dates.
//!
//! The same request and seed must give the same answer natively and in
//! WebAssembly, so floating-point code here uses only `+ - * /` and comparisons.

pub mod collection;
pub mod pity;
pub mod rng;
pub mod types;

pub use collection::Collection;
pub use pity::PityCurve;
pub use rng::Rng;
pub use types::{Card, DustMode, Goal, Protection, Quality, Rarity, Rules};
