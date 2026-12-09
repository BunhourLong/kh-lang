//! Zero-dependency benchmark of the pure-Rust core.
//!
//! Run: `cargo bench --bench core`. It is a standalone bench target and is
//! never linked into the napi addon.

#![deny(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::indexing_slicing
)]

use std::hint::black_box;
use std::time::Instant;

use kh_lang_core::{Mode, Segmenter};

const SAMPLES: usize = 11;
const FIXTURE: &str = include_str!("../test/fixtures/gold-100.mjs");

/// Runs `f` `iters` times as warm-up, then times `SAMPLES` batches of `iters`
/// calls and prints the median time per call.
fn bench(name: &str, iters: u32, bytes: usize, mut f: impl FnMut()) -> Result<(), String> {
    for _ in 0..iters {
        f();
    }
    // f64 seconds, not `Duration / iters`, which truncates to whole nanoseconds.
    let mut times: Vec<f64> = (0..SAMPLES)
        .map(|_| {
            let start = Instant::now();
            for _ in 0..iters {
                f();
            }
            start.elapsed().as_secs_f64() / f64::from(iters)
        })
        .collect();
    times.sort_by(f64::total_cmp);
    let secs = *times.get(SAMPLES / 2).ok_or("no samples")?;
    let rate = if bytes > 0 {
        format!("  {:>7.1} MB/s", bytes as f64 / secs / 1e6)
    } else {
        String::new()
    };
    println!("{name:<44}{:>12.1} ns/op{rate}", secs * 1e9);
    Ok(())
}

fn main() -> Result<(), String> {
    if cfg!(debug_assertions) {
        // Exit 0 so `cargo test --all-targets`, which runs this target, still passes.
        eprintln!("debug build, nothing measured; run `cargo bench --bench core`");
        return Ok(());
    }
    let words: Vec<&str> = FIXTURE
        .split("{ text: \"")
        .skip(1)
        .filter_map(|rest| rest.split_once('"').map(|(text, _)| text))
        .collect();
    if words.len() != 100 {
        return Err(format!(
            "expected 100 gold-100 texts, parsed {}",
            words.len()
        ));
    }
    let corpus = words.join(" ");
    let bimm = Segmenter::new();
    let viterbi = Segmenter::builder().mode(Mode::Viterbi).build();

    println!(
        "corpus: {} gold-100 sentences, {} UTF-8 bytes, median of {SAMPLES}",
        words.len(),
        corpus.len()
    );
    bench("Segmenter::segment(corpus) bimm", 500, corpus.len(), || {
        black_box(bimm.segment(black_box(&corpus)));
    })?;
    bench(
        "Segmenter::segment(corpus) viterbi",
        500,
        corpus.len(),
        || {
            black_box(viterbi.segment(black_box(&corpus)));
        },
    )?;
    bench("Segmenter::new()", 20_000, 0, || {
        black_box(Segmenter::new());
    })?;
    bench(
        "Segmenter::builder().add_words(100).build()",
        2_000,
        0,
        || {
            black_box(Segmenter::builder().add_words(black_box(&words)).build());
        },
    )
}
