//! The native answer to a fixed request. `tests/wasm.test.ts` compares the
//! WebAssembly build with the same file, byte for byte.
//!
//! If a change of the engine is meant to change the answer, make the file again
//! and look at its diff:
//!
//! ```sh
//! UPDATE_GOLDEN=1 cargo test -p engine --test golden
//! ```

use std::fs;

const REQUEST: &str = include_str!("../../../tests/fixtures/request-small.json");
const BATCH: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/fixtures/batch-small.json"
);

#[test]
fn the_answer_to_the_small_request_is_stable() {
    let request = serde_json::from_str(REQUEST).unwrap();
    let batch = engine::run(&request, 200, 42).unwrap();
    let answer = serde_json::to_string(&batch).unwrap();
    if std::env::var_os("UPDATE_GOLDEN").is_some() {
        fs::write(BATCH, &answer).unwrap();
    }
    assert_eq!(answer, fs::read_to_string(BATCH).unwrap());
}
