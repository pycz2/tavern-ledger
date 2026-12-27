//! The engine for JavaScript: a request and an answer as JSON text.

use engine::{EngineError, Request};
use serde::Serialize;
use wasm_bindgen::prelude::wasm_bindgen;

/// Runs `trials` trials of the request, the first one from `seed`, see
/// `engine::run`.
///
/// Returns a `Batch` as JSON, or `{"error": ...}` with an `EngineError`. Text
/// that is not a request is an `invalid-request`.
#[wasm_bindgen]
pub fn run(request_json: &str, trials: u32, seed: u64) -> String {
    answer(request_json, |request| engine::run(request, trials, seed))
}

/// The account of the trial with this seed, see `engine::explain`.
///
/// Returns a `Journal` as JSON, or an error like `run`.
#[wasm_bindgen]
pub fn explain(request_json: &str, seed: u64) -> String {
    answer(request_json, |request| engine::explain(request, seed))
}

/// What the next pack should be, from `trials` trials, see `engine::advise`.
///
/// Returns an `Advice` as JSON, or an error like `run`.
#[wasm_bindgen]
pub fn advise(request_json: &str, trials: u32, seed: u64) -> String {
    answer(request_json, |request| {
        engine::advise(request, trials, seed)
    })
}

#[derive(Serialize)]
#[serde(untagged)]
enum Answer<T> {
    Success(T),
    Failure { error: EngineError },
}

fn answer<T: Serialize>(
    request_json: &str,
    ask: impl FnOnce(&Request) -> Result<T, EngineError>,
) -> String {
    let result = serde_json::from_str(request_json)
        .map_err(|error| EngineError::InvalidRequest(error.to_string()))
        .and_then(|request| ask(&request));
    let answer = match result {
        Ok(success) => Answer::Success(success),
        Err(error) => Answer::Failure { error },
    };
    serde_json::to_string(&answer).expect("an answer is always valid JSON")
}
