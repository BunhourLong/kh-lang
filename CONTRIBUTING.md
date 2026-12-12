# Contributing

## Prerequisites

- Rust 1.88 or newer (stable) with `rustfmt` and `clippy`.
- Node.js `^20.16.0 || >=22.3.0` and npm.

## Build

```sh
npm ci --ignore-scripts
npm run build   # release addon
```

`npm test` builds a debug addon first.

## Verify

Run every gate before opening a pull request. CI checks the whole workspace
on the minimum supported Rust version (1.88) and runs the other Rust checks
on stable. Install the minimum version with `rustup toolchain install 1.88 --profile minimal`.

```sh
cargo +1.88 check --workspace --all-targets
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
npm test
npx tsc --noEmit
```

## Architecture rules

- `crates/kh-lang-core` is pure Rust: no external crates and no napi or wasm
  types. It keeps `#![deny(missing_docs)]`.
- Non-test Rust code must not use `unwrap()`, `expect()`, `panic!()` or
  unchecked indexing. Return a structured error instead; the Node.js surface
  reports `ERR_KH_*` codes.
- `src/index.rs` only translates between JavaScript and the core.
- Segmentation is lossless: for well-formed strings, joining the tokens must
  reproduce the input exactly.
- A word added to `crates/kh-lang-core/data/supplement.txt` must be a real
  Khmer word, justified by a sentence in `test/fixtures/real-khmer.mjs` that
  shows the SIL dictionary lacks it (cite the fixture id). Then rebuild the
  embedded dictionary: `bash scripts/fetch-dict.sh` the first time, after that
  `node scripts/build-dict.mjs`.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`,
`fix:`, `docs:`, ...), one concern per commit.

## Security

Do not report vulnerabilities in public issues. See [SECURITY.md](SECURITY.md).
