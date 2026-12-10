# tasks

## T1 data — DONE (orchestrator)
Dictionary prepared; `data/khmer.lbdict.txt` (33,895 entries) + build script + license.

## T2 core-foundation — implementer
Create `crates/kh-lang-core` (new crate, edition 2024, no deps; e.g. width-fun / unicode-width-not needed).
Modules & items (doc-commented, unit tests inline, `#![deny(missing_docs)]`):
- `normalizer::normalize(&str) -> Cow<str>`: NFC-equivalent cleanup WITHOUT external crates:
  rebuild string dropping U+200B ZWSP, U+FEFF BOM, and reordering combining Khmer marks
  only if they appear out of canonical order (leave exotic cases untouched — do NOT
  attempt full NFD/NFC; document why). Risk: NFC over-engineering — forbid: politely refuse via push-back rule.
- `cluster::ClusterIter<'a>`: Khmer grapheme-safe cluster iterator: iterate chars but
  bind `(U+17D2 coeng + base)` pairs and attach following combining marks (U+17B6..U+17C5
  vowel signs, U+17C6 nikhahit, shifter U+17B7..?) — safest rule: a cluster = strongest
  char (consonant/vowel) + all following [\u{17B6}-\u{17C5}\u{17C6}\u{17C7}\u{17C8}] and a
  coeng+base pair kept together; non-Khmer chars are single-char clusters.
- `run::runs(text) -> Vec<Range<usize>>` classify chars into Khmer / non-Khmer runs
  (merge contiguous same-class).
Tests: losslessness of normalizer w.r.t. visible chars (zwsp removed), cluster binding cases
("ខ្ញ" coeng, "ខ្ញុំ", English "abc", mixed runs).
Verification: `cargo fmt --all --check && cargo clippy --all-targets -- -D warnings && cargo test`

## T3 core-matchers — implementer (after T2)
- `dictionary::Dictionary::embedded() -> &'static Dictionary` (OnceLock),
  `Dictionary::from_text(&str)`, `.insert(word, freq)`, `.contains`, `.freq`,
  `add`/`add_words(&[&str])`. Parse: `word\tfreq`, unknown freq → skip default freq 10_000; malformed → skip.
- `matcher::bimm(&Dictionary, &str) -> Vec<Range<usize>>`: forward maximal match +
  backward maximal match, dynamic programming pick of fewer tokens; ties → prefer forward path.
  Longest match against dictionary only; OOV → single-cluster fallback.
- `matcher::viterbi(&Dictionary, &str) -> Vec<Range<usize>>`: HMM-lite DP: score(word) =
  log(freq / Σfreq) as f64; unseen-word emissions use a small constant cost so OOV is
  handled by splitting, never by discarding chars.
Tests: known examples ខ្ញុំ/ស្រលាញ់/ភ្នំពេញ; bimm and viterbi both yield the 3 dictionary
compounds for "សូមស្វាគមន៍មកកាន់ប្រទេសកម្ពុជា"; OOV garbage string returns one token per
cluster and preserves losslessness; mixed digits/ZWSP/emoji/trailing-coeng is lossless.
Verification: same as T2.

## T4 core-segmenter — DONE
`Segmenter` type in `crates/kh-lang-core/src/segmenter.rs`:
- `Segmenter::new()` (embedded dict, Bimm), `.builder()` -> `SegmenterBuilder`
  (mode, dictionary override, extra words).
- `pub enum Mode { Bimm, Viterbi }`, `pub struct Token { text, start: usize(bytes), end }`?
  finalize: public `Segmenter::segment(&self, &str) -> Vec<Token>` where Token { text:
  String, start: u32, end: u32 } — offsets in UTF-16 code units (compute at call time);
  plus `fn insert_zwsp(&self, &str) -> String`.
Runs: whitespace/punct/Latin/digit runs = single tokens (run::runs from T2).
Property test: round-trip `concat(segment(s))) == s` (use fixed pseudo-random fixture cases, no external crates).
Verification: same as T2.

## T5 napi-glue — implementer (after T4)
Root `Cargo.toml` + `src/index.rs` napi exports per plan.md D6, register, `Token` class
struct (#[napi(object)]), Options handling napi::Error with `.code` (e.g. `ERR_KH_DICT`),
package.json (name kh-lang, napi config targets native; scripts build/test/bench stub),
index.js shim once built, tsconfig, index.d.ts generated via `npx napi generate`.
Verify: `cargo clippy && cargo build -p kh-lang && npx napi build --platform && node -e
"const k=require('./index.js');console.log(k.segment('ខ្ញុំស្រលាញ់ភ្នំពេញ'))"` (PATH=$HOME/.cargo/bin:$PATH)

## T6 tests+ci+docs — implementer (after T5)
`test/*.test.mjs` node:test suite covering spec.md acceptance list, README.md
(bilingual short EN + KH snippet), LICENSE MIT, .github/workflows/ci.yml (fmt→clippy→test
→napi build matrix→jest-free npm test), .npmignore, npm pack dry-run check.
Verify: `npm test` green from clean clone.

## T7 review+publish — DONE (v0.1.0 live on npm)
Reviewer subagent on whole diff; fix loop; split conventional commits; push to
BunhourLong/kh-lang (origin). No co-author.
T7a: Delikit refresh (`.claude/run-task.md`, `AGENTS.md`, remove legacy runners), GitHub Actions & supply-chain hardening, and complete `v0.1.0` npm publish (all 6 packages live on npm at `0.1.0`).

---

## Milestone v0.1.1 — Khmer correctness & JS input hardening

### T8 v0.1.1-core-correctness — next
Allowed files: `crates/kh-lang-core/src/{cluster,run,segmenter}.rs`, `test/segment.test.mjs`, `test/gold-100.test.mjs` (read-only verification unless invariant changes).
1. Extend `is_khmer_mark` in `crates/kh-lang-core/src/cluster.rs` to cover `U+17B6..=U+17D1`, `U+17D3`, and `U+17DD` (and evaluate `U+17B4..=U+17B5`), keeping OOV diacritics (`គ់`, `គ៉ា`, `គ៍`, `ក័ង`) bound to their base consonants.
2. Group contiguous Khmer digits (`U+17E0..=U+17E9`) into a single token (e.g., `ឆ្នាំ២០២៦` → `["ឆ្នាំ", "២០២៦"]`, `តម្លៃ១០០០៛` → `["តម្លៃ", "១០០០", "៛"]`), preserving exact losslessness and UTF-16 offsets.
3. Suppress `insert_zwsp` before Khmer closing punctuation/signs (`។` `U+17D4`, `៕` `U+17D5`, `៖` `U+17D6`, `ៗ` `U+17D7`, `៚` `U+17DA`, `៛` `U+17DB`) so browsers/editors never orphan punctuation onto a new line.
4. Add regression tests in Rust and `test/segment.test.mjs`; verify `test/gold-100.test.mjs` boundary F1 stays green (`viterbi >= bimm`).

### T9 v0.1.1-js-validation-and-release
Allowed files: `src/index.rs`, `test/api.test.mjs`, `README.md`, and version bump files (`Cargo.toml`, `crates/kh-lang-core/Cargo.toml`, `package.json`, `npm/*/package.json`, `index.js`) when releasing `v0.1.1`.
1. Reject non-plain JS objects (`new Date()`, `new Map()`, `/regex/`, `Buffer.from('x')`, `new Uint8Array()`) passed as `options`, `dictionary`, or `addWords` with `ERR_KH_OPTIONS` / `ERR_KH_WORDS` (keep plain `{}` literals and `Object.create(null)` accepted).
2. Clarify or fix `Segmenter#addWords` chaining identity semantics (`this` return vs documented copy behavior) with regression tests in `test/api.test.mjs` and README docs.
3. Run fresh-context high-risk review + branch `security-audit`, commit, tag, and publish `v0.1.1`.

---

## Milestone v0.2.0 — Performance & binary size

### T10 v0.2.0-dictionary-overlay-and-prefix-lookup
Allowed files: `crates/kh-lang-core/src/{dictionary,matcher,segmenter}.rs`, `src/index.rs`, `test/*.test.mjs`.
1. Replace the 33,895-entry `Dictionary` deep-clone on custom words (`new Segmenter({ dictionary })` / `.addWords()`) with a lightweight overlay over `&'static Dictionary`.
2. Add zero-dependency prefix-pruned dictionary lookup so `bimm` and `viterbi` stop scanning as soon as no dictionary word shares the prefix; preserve determinism, losslessness, and `test/gold-100.test.mjs` F1.

### T11 v0.2.0-release-profile-and-benchmarks
Allowed files: `Cargo.toml`, `bench/*` (new), `README.md`, and version bump files for `v0.2.0`.
1. Add `[profile.release]` (`lto = true`, `codegen-units = 1`, `strip = "symbols"`) in root `Cargo.toml` and verify `.node` binary size reduction.
2. Add reproducible zero-dependency JS + Rust throughput/instantiation benchmarks (`bench/bench.mjs`) and document benchmark numbers in `README.md`.
3. Run fresh-context high-risk review + branch `security-audit`, commit, tag, and publish `v0.2.0`.

---

## Milestone v0.3.0 — Platform reach, ecosystem & cohesive APIs

### T12 v0.3.0-musl-win-arm64 (WASM moved to T16)
Allowed files: `package.json`, `npm/*`, `.github/workflows/{ci,release}.yml`, `index.js`, `index.d.ts`, `README.md`.
1. Add Linux musl (`x86_64-unknown-linux-musl`, `aarch64-unknown-linux-musl`), Windows ARM64 (`aarch64-pc-windows-msvc`), and WASM/edge fallback (`wasm32-wasi`) targets with CI/release builds and smoke tests.

### T16 wasm32-wasi-fallback (deferred from T12, 2026-12-10)
Allowed files: same as T12, plus `src/index.rs` if needed to make the WASI binding pass.
1. Add the napi-rs `wasm32-wasip1-threads` target (`kh-lang-wasm32-wasi`) only once the WASI binding passes the full `node --test` suite with `NAPI_RS_FORCE_WASI=error`, CI runs that full suite (not just a smoke test), and its emnapi runtime dependencies are a stable (non-beta) release.

### T13 v0.3.0-crates-io-and-js-api
Allowed files: `crates/kh-lang-core/{Cargo.toml,README.md,src/*}`, `src/index.rs`, `package.json`, `index.d.ts`, `test/*.test.mjs`, `README.md`, and version bump files for `v0.3.0`.
1. Prepare `kh-lang-core` metadata and crate README for publishing on crates.io (`repository`, `homepage`, `readme`, `keywords`, `categories`).
2. Add an explicit `"exports"` map to `package.json` for strict ESM/CJS/`NodeNext` TypeScript resolution.
3. Expose cohesive Rust + JS APIs: `clusters(text)` (grapheme-safe Khmer clusters), `khmerDigitsToAscii` / `asciiDigitsToKhmer`, and `splitSentences(text)` (`។`/`៕` + standard punctuation), with full Rust + Node + TypeScript tests.
4. Run fresh-context high-risk review + branch `security-audit`, commit, tag, and publish `v0.3.0`.

---

## Milestone v0.4.0 — Real-world corpus, OSS governance & OIDC release

### T14 v0.4.0-real-world-corpus-and-dict
Allowed files: `test/fixtures/real-khmer.mjs` (new), `test/real-khmer.test.mjs` (new), `scripts/build-dict.mjs`, `crates/kh-lang-core/data/*`, `README.md`.
1. Add a curated real-world Khmer evaluation fixture (news, colloquial text, modern tech/loanwords, dates/prices, abbreviations) and a clean dictionary supplement layer separated from upstream SIL `khmerlbdict`.

### T15 v0.4.0-oss-governance-and-oidc
Allowed files: `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, `README.md`, `.github/workflows/{ci,release}.yml`.
1. Add `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, README status badges (npm, CI, license, SLSA provenance), and an isolated `github-release` job (`permissions: { contents: write }` on that job only) in `release.yml`.
2. Upgrade SHA-pinned GitHub Actions off deprecated Node 20 runtime majors.
3. Migrate `release.yml` to npm Trusted Publishing (OIDC) once enabled on npmjs.com (removing static `NPM_TOKEN`), and enable/document GitHub repo protections (`main` branch ruleset, `v*` tag ruleset, Dependabot security alerts).

---

## Milestone v0.5.0 — Hardening, segmentation quality & browser reach

Queued 2026-12-10 from a read-only research pass (core, JS surface, ecosystem, CI/release). Every
behavior claim below was reproduced on `0783ba5` with the debug `.node` build. Ordered by priority.
Deliberately not queued (no user need yet): async/worker `segmentAsync`, `segmentMany`, zero-copy
range API, dictionary trie compaction (~18 ms / ~19 MB build), `no_std`, romanization, POS tagging,
Limon conversion, stopwords, OSS-Fuzz, Scorecard, release-please, merging third-party lexicons
(CC BY-NC-SA corpora such as ALT/khPOS and LGPL Chuon Nath data cannot be embedded).

### T17 lint-enforce-panic-ban
Tier: low · Depends: none
Allowed files: `crates/kh-lang-core/Cargo.toml`, `Cargo.toml`, `clippy.toml` (new, repo root), `AGENTS.md`.
- Goal: the AGENTS.md ban on `unwrap()`/`expect()`/`panic!()`/unchecked indexing in non-test Rust is enforced by clippy instead of review.
- Context: today only `bench/core.rs:6-11` denies these. Running `cargo clippy -p kh-lang-core --lib` and `cargo clippy -p kh-lang --lib` with `-W clippy::unwrap_used -W clippy::expect_used -W clippy::panic -W clippy::indexing_slicing` gives 0 warnings, so this is pure enforcement. Test code must stay free to use them: clippy.toml `allow-unwrap-in-tests`, `allow-expect-in-tests`, `allow-panic-in-tests`, `allow-indexing-slicing-in-tests` (check each key exists in the installed clippy). Workspace `[lints]` inheritance (`[workspace.lints]` + `lints.workspace = true`) is the one-place option.
- Expected result: `[lints.clippy]` denies `unwrap_used`, `expect_used`, `panic`, `indexing_slicing`, `unreachable` for both crates; a temporary `.unwrap()` added to `crates/kh-lang-core/src/run.rs` or `src/index.rs` non-test code fails `cargo clippy --workspace --all-targets -- -D warnings` (revert after checking); `#[cfg(test)]` code and `bench/` still pass; AGENTS.md banned-pattern line notes it is clippy-enforced.
- Done when: gates pass; the temporary-unwrap check failed as expected and was reverted.

### T18 js-input-errors-and-enum-types
Tier: high (`src/index.rs`) · Depends: none
Allowed files: `src/index.rs`, `index.d.ts`, `index.js` (regenerated only), `test/api.test.mjs`, `test/exports.test.mjs`, `test/types/*`, `README.md`, `CHANGELOG.md`.
- Goal: every JS entry point rejects non-string text with a structured `ERR_KH_*` error, and TypeScript users can use the `SegmentMode` runtime object that `index.js` already exports.
- Context: `segment(null)`, `segment(1)`, `new Segmenter().segment(undefined)` (and `clusters`, `normalize`, `insertZwsp`, `splitSentences`, digit converters) throw napi's `code: 'StringExpected'` because text params are plain `String` (`src/index.rs:110,135,152,244`); no test covers it. AGENTS.md requires structured errors. New code name `ERR_KH_INPUT` (assumed; `TypeError`, message names the parameter). Keep the d.ts typed via `ts_arg_type` (decisions.md:46). `SegmentMode` is `#[napi(string_enum = "lowercase")]` (`src/index.rs:65`); `index.js:844` exports `SegmentMode` at runtime but `index.d.ts:116` declares only `export type SegmentMode`. `index.js`/`index.d.ts` are generated by `napi build --no-const-enum` and committed (decisions.md:39) — fix via napi attributes/CLI flags, not hand edits; napi mangles Khmer marks in `///` docs (decisions.md:121).
- Expected result: each exported function/method throws `{ code: 'ERR_KH_INPUT' }` for `null`, `undefined`, numbers, objects and `String` objects (decide and document whether boxed strings are accepted); valid strings behave as before; `import { SegmentMode } from 'kh-lang'; SegmentMode.Viterbi` type-checks in `test/types/{cjs.cts,esm.mts}`; a test asserts the set of runtime export names equals the set of value exports declared in `index.d.ts`.
- Done when: tests above fail first, then pass; gates pass; `npm pack --dry-run` file list unchanged.

### T19 core-joiner-and-coeng-edges
Tier: high (`cluster.rs`, `run.rs`) · Depends: T17
Allowed files: `crates/kh-lang-core/src/{cluster,run,dictionary}.rs`, `scripts/build-dict.mjs`, `crates/kh-lang-core/data/khmer.lbdict.txt` (rebuilt only), `test/segment.test.mjs`, `test/text.test.mjs`.
- Goal: ZWJ/ZWNJ and stray coeng no longer produce detached joiners or clusters that swallow non-Khmer text.
- Context (all reproduced): `run.rs:41` treats ZWNJ (U+200C) but not ZWJ (U+200D) as Khmer, so `segment("‍ពូជ")` -> `["‍","ពូជ"]`; `cluster.rs:44-46` does not attach ZWNJ to the preceding cluster, so `ខ្ញុំ‌ស្រលាញ់` yields a standalone ZWNJ token; `cluster.rs:74-78` binds a coeng to any next char: `clusters("ក្ ខ")` -> `["ក្ ","ខ"]`, `clusters("ក្a")` -> `["ក្a"]`. The dictionary has 1 entry containing U+200D and 2 containing U+200C; entries that can never match after the fix should be dropped or normalized by `build-dict.mjs` with a test (do not hand-edit the data file). Segmentation must stay lossless.
- Expected result: ZWJ and ZWNJ attach to the preceding Khmer cluster (a leading joiner with no preceding cluster stays its own token); coeng binds only to a following Khmer consonant, so `clusters("ក្ ខ")` -> `["ក្"," ","ខ"]` and `clusters("ក្a")` -> `["ក្","a"]`; gold-100 and real-khmer F1 not lower than before (bimm 0.9434 / viterbi 0.9845; bimm 0.9152 / viterbi 0.9298).
- Done when: Rust unit tests + JS tests for each case above fail first, then pass; gates pass; dictionary rebuild deterministic.

### T20 core-numbers-and-abbreviations
Tier: high (`segmenter.rs`) · Depends: T19
Allowed files: `crates/kh-lang-core/src/{segmenter,run,cluster}.rs`, `test/real-khmer.test.mjs`, `test/segment.test.mjs`, `README.md`, `CHANGELOG.md`.
- Goal: Khmer-digit numbers with internal separators, dotted abbreviations and `។ល។` come out as single tokens, matching the gold rules the user already set in `test/fixtures/real-khmer.mjs:1-5`.
- Context: today `segment("៧:៣០ ប.ស.ស. ។ល។")` -> `["៧",":","៣០"," ","ប",".","ស",".","ស",". ","។","ល","។"]` (note `". "` also glues the space). Gold expects `៧:៣០`, `៥,៥០០`, `ឧ.`, `ម.`, `ស.ម.`, `គ.ម.`, `ព.ស.`, `។ល។` as one token each and the following space as its own token (`real-khmer.mjs:249-280`). The abbreviations genre scores lowest (bimm 0.82, viterbi 0.85). Rules to implement (assumed, confirm against gold): a Khmer digit run joined by single `:` `,` `.` `/` between digits is one token; a maximal sequence of (one Khmer cluster + `.`) pairs is one token; `។ល។` is one token. ASCII numbers already keep separators — match that path.
- Expected result: the strings above segment as gold in both modes; real-khmer abbreviations genre F1 >= 0.95 in both modes (assumed target; record actual); overall floors in `test/real-khmer.test.mjs:33` raised to the new measured values rounded down to 2 decimals; gold-100 F1 not lower.
- Done when: new tests fail first, then pass; gates pass; byte-identical `scripts/generate-gold.mjs` output or the diff explained.

### T21 core-oov-run-merge (measured experiment)
Tier: high (`matcher.rs`) · Depends: T20
Allowed files: `crates/kh-lang-core/src/{matcher,segmenter}.rs`, `test/segment.test.mjs`, `.kh-lang/decisions.md`.
- Goal: consecutive out-of-dictionary clusters form one unknown-word token instead of one token per cluster — kept only if it does not lower accuracy.
- Context: `matcher.rs:192-197` (bimm) and `matcher.rs:271-272,310` (viterbi single-cluster OOV edge) emit each OOV cluster alone: `segment("ងងឹតគគ")` -> `["ងងឹត","គ","គ"]` in both modes. Unknown names/loanwords are the main OOV source, which ICU-style segmenters group.
- Expected result: measure gold-100 and real-khmer F1 for both modes before and after; if neither mode drops on either set, ship it with tests (e.g. `ងងឹតគគ` -> `["ងងឹត","គគ"]`); otherwise revert the code and record the numbers in `decisions.md`. Either outcome closes the task.
- Done when: before/after table recorded in `decisions.md`; gates pass.

### T22 intl-segmenter-comparison
Tier: low · Depends: T20
Allowed files: `bench/compare.mjs` (new), `README.md`.
- Goal: README answers "why not `Intl.Segmenter`?" with measured numbers.
- Context: Node's `new Intl.Segmenter('km', { granularity: 'word' })` uses ICU's Khmer dictionary and is free; on `ព្រឹកនេះ` it splits `ព្រឹក|នេះ` while kh-lang keeps one token. Reuse `boundaryF1` from `test/helpers.mjs`. External corpora (ALT, khPOS) are CC BY-NC-SA — never commit them; an optional `--gold <path>` for a user-downloaded file is fine. https://www.w3.org/TR/2024/DNOTE-khmr-gap-20240710/ — dictionary line breaking merges long place names (fetched 2026-12-10).
- Expected result: `node bench/compare.mjs` prints boundary F1 for kh-lang bimm, kh-lang viterbi and `Intl.Segmenter` on gold-100 and real-khmer (overall and per genre), plus Node/ICU version (`process.versions.icu`); README gets a short comparison table with those numbers and the date.
- Done when: script runs and its output matches the README table; gates pass.

### T23 ci-msrv-and-api-checks
Tier: high (`.github/workflows/*`) · Depends: none
Allowed files: `.github/workflows/ci.yml`, `.github/dependabot.yml`, `CONTRIBUTING.md`.
- Goal: CI proves the declared MSRV and keeps dependency-update noise low.
- Context: both `Cargo.toml` files declare `rust-version = "1.88"` but `ci.yml` only uses stable (MSRV was once wrong: let chains, E0658 on 1.85 — STATE T13). Dependabot covers `github-actions`, `cargo`, `npm` weekly with no `groups`. `cargo-semver-checks` needs a published baseline, so it waits for T24. Follow the workflow banned patterns in AGENTS.md (SHA-pinned actions, `permissions: {}`, `persist-credentials: false`, `--ignore-scripts`).
- Expected result: a `msrv` job installs 1.88 via the already-pinned `dtolnay/rust-toolchain` SHA and runs `cargo check --workspace --all-targets` (the napi crate must also build on 1.88, or the job scopes to `-p kh-lang-core` with the reason documented); Dependabot groups napi crates and minor/patch updates per ecosystem.
- Done when: actionlint (Docker) 0 findings, YAML parses, `cargo +1.88 check` passes locally; gates pass; `github-actions-hardening` applies at pre-push.

### T24 release-crates-io-trusted-publishing
Tier: high (release workflow) · Depends: v0.3.0 released with a manual first `cargo publish -p kh-lang-core` (user action), T23
Allowed files: `.github/workflows/{release,ci}.yml`, `SECURITY.md`, `CONTRIBUTING.md`.
- Goal: tagged releases publish `kh-lang-core` to crates.io without a long-lived token.
- Context: `release.yml` has no `cargo publish` step; crates.io Trusted Publishing requires the first version to be published manually, then the repo/workflow linked in crates.io settings, then `rust-lang/crates-io-auth-action` (SHA-pinned) with `id-token: write` on that job only. Facts from a research pass (crates.io docs, 2026-12-10; URL not re-verified) — check the current crates.io Trusted Publishing docs before writing.
- Expected result: an isolated `publish-crate` job after `verify`, idempotent (skips when the version already exists on crates.io), runs `cargo publish -p kh-lang-core` with the OIDC token; a `semver-checks` CI job runs `cargo semver-checks check-release -p kh-lang-core` against the published baseline; SECURITY.md documents the setup steps.
- Done when: actionlint 0 findings; a dry-run path (`cargo publish --dry-run -p kh-lang-core`) passes locally; real publish verified on the next release.

### T25 wasm-bindgen-browser-package (design exploration first)
Tier: high (new release surface) · Depends: none (independent of blocked T16)
Allowed files: `crates/kh-lang-wasm/*` (new), `Cargo.toml` (workspace members), `.kh-lang/decisions.md`; prototypes may live in a scratch directory.
- Goal: browsers, Deno, Bun-on-web and edge runtimes get kh-lang without the napi WASI path that T16 is blocked on.
- Context: T16 stays blocked — checked 2026-12-10: emnapi stable is 1.11.3, v2 only `2.0.0-beta.6` (2026-12-06); `napi-build` 2.7.0 still exports `emnapi_create_env` (https://github.com/napi-rs/napi-rs/blob/main/crates/build/src/wasi.rs); napi 3.17.0 adopts emnapi beta.5 (https://github.com/napi-rs/napi-rs/releases/tag/napi-v3.17.0). `crates/kh-lang-core` is zero-dep and napi-free, so a thin `wasm-bindgen` crate over it avoids emnapi entirely. Open decisions for the user: npm package name (`kh-lang-wasm` assumed; must be reserved like the T12 names), output target (`web` vs `bundler` vs both), and whether it replaces T16.
- Expected result (this task): a prototype `kh-lang-wasm` exposing `segment`, `clusters`, `normalize`, `splitSentences`, `insertZwsp` runs the same gold-100 + real-khmer expectations in Node via the wasm build and in one browser page; record `.wasm` size (raw and gzip), init time and segment throughput vs the native build in `decisions.md`; the user picks name/target/scope before any packaging, CI or release work (a follow-up task).
- Done when: prototype numbers and the user's decisions are recorded; native gates still pass; nothing is published.

---

Verification (all tasks):
`export PATH="$HOME/.cargo/bin:$PATH" && cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && npm test && npx tsc --noEmit`
-- STATE.md tracks status per task.
