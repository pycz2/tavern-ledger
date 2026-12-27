//! The engine for JavaScript: a request and an answer as JSON text.

use engine::{Batch, EngineError, Request};
use serde::Serialize;
use wasm_bindgen::prelude::wasm_bindgen;

/// Runs `trials` trials of the request, the first one from `seed`, see
/// `engine::run`.
///
/// Returns a `Batch` as JSON, or `{"error": ...}` with an `EngineError`. Text
/// that is not a request is an `invalid-request`.
#[wasm_bindgen]
pub fn run(request_json: &str, trials: u32, seed: u64) -> String {
    let answer = match simulate(request_json, trials, seed) {
        Ok(batch) => Answer::Batch(batch),
        Err(error) => Answer::Failure { error },
    };
    serde_json::to_string(&answer).expect("an answer is always valid JSON")
}

#[derive(Serialize)]
#[serde(untagged)]
enum Answer {
    Batch(Batch),
    Failure { error: EngineError },
}

fn simulate(request_json: &str, trials: u32, seed: u64) -> Result<Batch, EngineError> {
    let request: Request = serde_json::from_str(request_json)
        .map_err(|error| EngineError::InvalidRequest(error.to_string()))?;
    engine::run(&request, trials, seed)
}
