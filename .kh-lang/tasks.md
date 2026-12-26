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

## Milestone v0.6.0 — Audit follow-ups

Queued 2026-12-17 from a whole-repo audit at `1633e96`. Measurements are from the release addon on darwin-arm64, Node.js v26.13.0, plus a scratch Rust bench over `kh-lang-core`. Every adversarial input tested (OOV runs, `ក។។។…`, long mark/joiner/coeng chains, dotted abbreviations, Latin) scaled linearly in all 4 entry points (`segment` bimm/viterbi, `insertZwsp` bimm/viterbi), and repeated `Segmenter` churn with `gc()` showed no leak (RSS flat at ~132 MB over 6 rounds). Ordered by priority. Tasks touching the same file depend on each other only to avoid edit conflicts. Still deliberately not queued: async/worker `segmentAsync`, `no_std`, OSS-Fuzz, re-segment-free viterbi `insertZwsp` (2x cost by design, for idempotency).

### T26 napi-external-memory
Tier: high (`src/index.rs` FFI) · Depends: none
Allowed files: `src/index.rs`, `test/api.test.mjs` (or a new `test/memory.test.mjs`), `CHANGELOG.md`.
- Goal: dropped `Segmenter`s holding many custom words are reclaimed by the garbage collector instead of growing the process until it runs out of memory.
- Context: the native trie of custom words is invisible to V8, so dropping a large `Segmenter` creates no GC pressure. Reproduced: `new Segmenter({ dictionary: words })` with 100,000 distinct 10-letter Khmer words (the per-`Segmenter` cap, `src/index.rs:891-899`) costs ~76 MB native and builds in ~61 ms. Creating and dropping 12 of them in a loop without manual `gc()` grew RSS 190 → 1,107 MB while `heapUsed` stayed at 13–17 MB. A server that builds a `Segmenter` per request with a custom dictionary will OOM. napi 3.16.1 has `Env::adjust_external_memory(i64)` (`~/.cargo/registry/src/*/napi-3.16.1/src/env.rs:440`) and a custom-finalize hook (`#[napi(custom_finalize)]` + `ObjectFinalize::finalize(self, env)`, `napi-3.16.1/src/bindgen_runtime/mod.rs:32`). Constructor and `addWords` are at `src/index.rs:295-307` and `:364-384`; `WordBudget` already counts custom characters.
- Expected result: the constructor and `addWords` report the custom-word memory they add (an estimate from the charged characters is enough; mark the per-character constant with a `shortcut:` comment naming how it was measured), and finalize gives the same amount back. The 12-iteration loop above, without manual `gc()`, stays far below its current 1.1 GB (target: peak RSS under 400 MB). A `Segmenter` with no custom words reports nothing (no overhead on the common path).
- Done when: a regression test that fails before the fix (e.g. a child `node` process running the loop and asserting bounded RSS growth, with a generous margin so it is not flaky) passes; gates pass; the loop's before/after RSS is recorded in this task's notes in STATE.md.

Design (settled 2026-12-25 by the main session, after prototypes; replaces "Expected result" above where they differ):
- Corrected diagnosis: the growth is in loops that never return to the event loop (synchronous or microtask-only). Node runs N-API finalizers only from `SetImmediate` (`node_napi_env__::EnqueueFinalizer`, checked in Node v20.16.0 and v24.18.1 source), so even a forced `gc()` in every round frees nothing. `adjust_external_memory` alone does not help there. V8's `process.memoryUsage().external` does not show adjusted memory, so tests cannot use it.
- Approaches compared (peak memory footprint, release addon, Node 24.18.1, darwin-arm64):

  | case | today | A: `adjust_external_memory` + finalize | B: A + sweep of dead wrappers |
  | --- | --- | --- | --- |
  | sync, 30k words x 12 | 535 MB | 532 MB | 269 MB (270 MB at 36 rounds) |
  | sync, 1,200 words of 250 chars x 12 | 604 MB | 603 MB | 334 MB (363 MB at 48 rounds) |
  | sync, 50-word glossary per document x 5,000 | 465 MB (893 MB at 10,000) | 465 MB | 74 MB (73 MB at 40,000) |
  | event loop, 30k words x 12 | 296 MB | 227 MB | 227 MB |

  Also considered: C, sharing one trie between Segmenters built from identical words (parsing is 6.0 of 23.4 ms, so up to ~3.9x faster construction, but it does nothing for per-document glossaries); D, a compact trie (that is T31; lowers the constant, growth stays unbounded). **Chosen: B**, the only one that bounds every case.
- How B works: a weak `napi_ref` (`napi_create_reference` with count 0) to the JS object reads as empty as soon as the object is collected, before its finalizer runs (`Reference::WeakCallback` resets it). So the addon can free a dead `Segmenter`'s words itself.
  - `Segmenter` holds `Rc<RefCell<State>>` (`State { inner: CoreSegmenter, budget: WordBudget }`, `Default`) plus its own weak `napi_ref`, null until it first has custom words.
  - A `thread_local!` list holds, per `Segmenter` with custom words, the env, that ref and a `std::rc::Weak` to the state. When the bytes charged since the last sweep reach `max(32 MiB, 2 x live bytes after the last sweep)`, the list is swept (amortized O(1) per construction): an entry whose `Weak` is dead is dropped without touching its ref; an entry whose ref reads empty has its state taken (freeing the words) and is dropped; the rest stay.
  - Safety rule: the ref is only read while the `Weak` upgrades, i.e. before the finalizer ran, so the env and the ref are still valid. Only `finalize` deletes the ref. `finalize` never touches the list.
  - Bytes are given back to V8 exactly once: whoever takes the state (sweep or finalize) gives back the bytes of the budget it took. Call `adjust_external_memory` with no `RefCell` borrow held.
  - Constructor and `addWords` share one tracking function. Adding zero characters does nothing.
- Estimate: 160 B per charged character (measured 150-165 B with the prototype; `shortcut:` comment). Make the two older comments that say ~200 B and ~250 B (`MAX_WORD_CHARS`, `MAX_CUSTOM_WORDS`) agree with it.
- If creating the weak ref fails, the `Segmenter` is not watched and its memory is freed by the finalizer as today; no new error code.
- Regression tests in `test/memory.test.mjs` (new), each in a child `node` process, run concurrently: (1) synchronous loop, 10,000 `Segmenter`s with a 50-word glossary: peak RSS under 400 MB; (2) synchronous loop, 24 `Segmenter`s with 1,200 words of 250 characters: peak RSS under 700 MB. In both, a `Segmenter` created before the loop still matches its custom word after it, `addWords` on it still works, and the child exits 0 after yielding to the event loop so the deferred finalizers run. (3) a `Worker` that creates custom-word `Segmenter`s and exits: exit code 0. Both limits must fail on the code before the fix.

#### Notes
Baseline: `594c737`. Implemented design B; uncommitted.

**Deviation: the sweep rule is `charged since last sweep >= max(32 MiB, live / 4)`**, not `2 x live`.
- The design's wording (`charged >= 2 x live`): large test 640-739 MB peak RSS on macOS (one run over the 700 limit).
- The prototype's rule (`live + charged >= 2 x live`, what the design table measured): fine on macOS, flaky on Linux glibc arm64 Node 22: 652-757 MB (8 runs), 639-766 MB at 2 CPUs (12 runs).
- Cause: glibc needs ~230 B per character (69 MB per 300k-char Segmenter; macOS ~160 B) and V8 ran a full GC only about every 5th construction, so collected words waited a whole doubling to be swept.
- Also tried: 230 B estimate alone 576-751 MB (still flaky); sweep every 32 MiB 481-520 MB (cost grows with the live count); `live / 4` 548-601 MB (550-574 at 2 CPUs). Chosen `live / 4`: keeps the 160 B constant and amortized O(1) per charged byte.

**Other decisions**
- Constructor skips tracking when `this` is already wrapped: `Segmenter.call(instance)` is reachable from JS (throws `InvalidArg`), and napi then drops the value without `finalize`.
- V8 aborts the process (`Check failed: static_cast<int64_t>(amount_before) >= -delta`) if more is given back than was reported, so exactly-once accounting is safety-critical.
- Tests also read the peak memory footprint on macOS (`/usr/bin/time -l`): RSS misses compressed pages, and the broken code showed only 166-442 MB RSS in the failing-first runs.
- The large-dictionary test uses `addWords`, to cover that tracking path.
- One added test reads V8's `--trace-gc-verbose` "External memory reported" line: it covers the guard and both give-back paths, which nothing in the JS API can see.

**Failing first** (footprint; limits 400 / 700 MB)
- Unchanged `src/index.rs`: small glossaries 932 and 928 MB; large 1131 and 1130 MB.
- Final test file on the baseline addon: 929 / 929 MB; 1126 / 1123 MB; accounting test `V8 was told 134 KB` (expects > 3000). The Worker test passes on baseline.

**Linux, final rule** (aarch64, 2 CPUs, 8 runs each; peak RSS small / large max; all 72 tests pass)
- glibc Node 20.20.2: 139 / 583 MB. Node 22.24.0: 143 / 570 MB. Node 24.24.0: 141 / 426 MB.
- musl Node 20.20.2 (CI's pinned Alpine image): 143 / 433 MB.

**macOS, final rule** (6 runs each; small / large max): Node 20.16.0: 117 / 373; 22.19.0: 122 / 415; 24.18.1: 120 / 315; 26.13.0: 126 / 417 MB. All 4 memory tests pass on each.

**Not verified:** x86_64 and Windows.

**Found, outside this task:** current stable cargo warns that `package.homepage` is redundant (`crates/kh-lang-core/Cargo.toml:9`).

**Release table, final code** (peak footprint MB, 3 runs, darwin-arm64, Node 24.18.1)

| case | before | after | design B |
| --- | --- | --- | --- |
| sync, 30k words x 12 | 563 | 239-268 (x36: 239-279) | 269 (x36: 270) |
| sync, 1,200 words of 250 chars x 12 | 638-639 | 306-308 (x48: 306-351) | 334 (x48: 363) |
| sync, 50-word glossary x 5,000 | 487-489 (x10,000: 936-938) | 90-91 (x40,000: 88-89) | 74 (x40,000: 73) |
| event loop, 30k words x 12 | 309-312 | 238-239 | 227 |

**Mutations, final code**
- Sweep disabled: both memory-limit tests fail (930 and 1129 MB).
- Positive `adjust_external_memory` removed: all 4 tests fail (V8 aborts).
- Guard removed: accounting test fails (66,415 KB). Sweep not giving bytes back: accounting test fails (135,852 KB).
- Before the threshold change also: no adjust call at all (large and accounting tests fail), finalizer not giving back (accounting), `addWords` untracked (all 4), sweep taking live Segmenters (3).

**Behaviour:** 17 API probes (errors, subclass, re-entrancy, odd receivers) gave identical output on the baseline and new addon.

**Checks on the final code** (macOS): `cargo fmt --all --check` 0; `cargo clippy --workspace --all-targets -- -D warnings` 0; `cargo test --workspace` 109 passed, 0 failed; `npm test` 77/77 (debug addon); `npx tsc --noEmit` 0; `index.js` / `index.d.ts` unchanged. `test/memory.test.mjs` takes ~4.5 s alone in debug (up to ~10 s under heavy swap). Linux runs above used the same code; only a comment changed afterwards.

**Review & audit (2026-12-26):** fresh high-risk review `APPROVE` (0 blocking, 2 nits applied: clarified `CHANGELOG.md` wording and raised large-dictionary test limit from `700e6` to `850e6` for unmeasured x86_64/Windows headroom; baseline ~1,125 MB still fails); pre-push `security-audit` (`origin/main..HEAD` + T26) `PASS` (0 confirmed findings).

### T27 abbreviation-false-positive
Tier: high (`segmenter.rs`) · Depends: none
Allowed files: `crates/kh-lang-core/src/segmenter.rs`, `test/segment.test.mjs`, `CHANGELOG.md`.
- Goal: an ordinary one-syllable word followed by `.` is no longer glued to the period as if it were an abbreviation.
- Context: `abbreviation_len` (`segmenter.rs:357-378`, called at `:245`) treats any cluster that starts with a Khmer letter, then `.`, at the start of a Khmer run as an abbreviation. Many common words are a single cluster (`ខ្ញុំ`, `ទៅ`, `នេះ`). Reproduced: `segment(' ខ្ញុំ.')` → `[' ', 'ខ្ញុំ.']`; same for `ទៅ.` after a space or at the start of the text. Real abbreviations are bare letters (`ឧ.`) or chains of letter-plus-period pairs (`ស.ម.`, `ព.ស.`).
- Expected result (assumed rule): a single pair counts as an abbreviation only when its cluster is one Khmer letter `U+1780..=U+17B3` plus optional joiners; chains of 2 or more pairs keep the current rule. `segment(' ខ្ញុំ.')` → `[' ', 'ខ្ញុំ', '.']`, `segment('ទៅ.')` → `['ទៅ', '.']`, `segment('ឧ. ')` and `segment('ស.ម.')` unchanged. If the fixtures show a real abbreviation that breaks this rule, record it and adjust the rule rather than the fixture.
- Done when: new tests cover the four cases above; gold-100 and real-khmer F1 do not drop in either mode (record before/after); gates pass.

### T28 core-randomized-invariants
Tier: medium (tests only) · Depends: none
Allowed files: `crates/kh-lang-core/tests/invariants.rs` (new), `test/fuzz.test.mjs`.
- Goal: a deterministic randomized test proves the core's lossless and offset guarantees on the whole Khmer repertoire, so the core rewrites in T29 and T31 cannot silently break them.
- Context: the only randomized test is JS (`test/fuzz.test.mjs:28-50`). Its alphabet has no ZWNJ/ZWJ, none of the marks `U+17C9..U+17D1`, `U+17D3`, `U+17DD` or `U+17B4/5`, no Khmer punctuation `។៕៖ៗ`, no Khmer Symbols `U+19E0..U+19FF`, and always follows a coeng with a base, so lone and trailing coengs, leading marks and joiner chains are never generated. The core has none. It must stay dependency-free (write a small PRNG, as the JS test does with mulberry32).
- Expected result: a Rust integration test generates a fixed-seed corpus (at least 20,000 strings of length 0–64, plus a few of 10,000+ characters) over the whole Khmer block `U+1780..U+17FF`, `U+19E0..U+19FF`, ZWNJ, ZWJ, ZWSP, BOM, ASCII letters, digits, space, `.` `,` `:` `/` `!` `?`, an emoji and an astral character. For each string, in both modes, it asserts: `segment` tokens concatenate to the input with contiguous UTF-16 offsets starting at 0 and ending at the UTF-16 length; `insert_zwsp` is idempotent, and for inputs without U+200B, removing every U+200B restores the input; `clusters`, `runs` and `split_sentences` concatenate back with no empty piece; `normalize` equals the input minus U+200B and U+FEFF; nothing panics. Extend the JS fuzz alphabet with the same missing classes. Runs in under 10 s in a debug `cargo test`.
- Done when: the tests pass on current code (if one fails, record the minimal failing input in STATE.md and stop; the fix is a separate task); gates pass.

### T29 khmer-variant-folding
Tier: high (`cluster.rs`/`matcher.rs`/`dictionary.rs`) · Depends: T28
Allowed files: `crates/kh-lang-core/src/{fold.rs (new),dictionary.rs,matcher.rs,cluster.rs,lib.rs}`, `crates/kh-lang-core/licenses/` (SIL notice), `crates/kh-lang-core/README.md`, `test/fixtures/real-khmer-variants.mjs` (new), `test/real-khmer.test.mjs`, `.kh-lang/decisions.md`, `CHANGELOG.md`.
- Goal: Khmer text typed with a different but visually identical encoding matches the dictionary the same way as the canonical spelling. This is the largest real-world accuracy gap found.
- Context: lookups use the raw code points (`dictionary.rs:59-91`, `TrieView::advance` at `dictionary.rs:409-428`; `normalizer.rs:1-20` explains why no NFC). Reproduced: canonical `ខ្ញុំកើតនៅភ្នំពេញ` → `["ខ្ញុំ","កើត","នៅ","ភ្នំពេញ"]`, but with `ើ` typed as `េ`+`ី` (`U+17C1 U+17B8`) → `["ខ្ញុំ","កេី","ត","នៅ","ភ្នំពេញ"]`; `ពោល` with `ោ` typed as `េ`+`ា` → `["ពេា","ល"]`; subscript DA and TA are the same glyph, yet `ស្ដីពី` → one token while `ស្តីពី` → `["ស្តី","ពី"]`. SIL publishes a Khmer normalizer: https://github.com/sillsdev/khmer-character-specification/blob/master/python/scripts/khnormal — 246 lines, header "Copyright (c) 2021-2024, SIL Global. Licensed under MIT license", uses the Python `regex` package; checked 2026-12-17. A zero-dependency Rust port is allowed with the notice kept under `licenses/`. Check whether khnormal folds subscript DA/TA; if not, add that one fold with a comment.
- Expected result: a folding function maps each cluster's characters to a canonical key. It is applied to dictionary keys at insert and to each cluster while walking the trie (both directions, base and overlay). Tokens still slice the original input, so losslessness, offsets and the public `normalize` are unchanged (assumed: no new public API in this task). The three reproductions above segment like their canonical spellings. A new fixture holds variant spellings of real-khmer sentences (decomposed vowels, reordered marks, DA/TA) whose F1 equals the canonical F1 in both modes. Throughput on `bench/core.rs` drops no more than 10% (use a fast path for clusters that need no folding).
- Done when: before/after F1 (gold-100, real-khmer, variants) and bench numbers are recorded in `decisions.md`; T28 invariants and all gates pass.

### T30 options-validation-fast-path
Tier: high (`src/index.rs` FFI) · Depends: T26
Allowed files: `src/index.rs`, `test/api.test.mjs`, `bench/bench.mjs`, `CHANGELOG.md`.
- Goal: passing an options object no longer makes a call several times slower.
- Context: `segment(short)` takes 1.16 µs but `segment(short, { mode: 'bimm' })` takes 8.11 µs (7x). `new Segmenter()` takes 0.51 µs, `new Segmenter({ mode: 'viterbi' })` 7.47 µs. Short = `ខ្ញុំស្រលាញ់ភ្នំពេញ`, which is typical of per-sentence calls. The cost is the plain-object check: `expect_object` → `is_branded` (`src/index.rs:419-541`) looks up `process.getBuiltinModule('node:util').types` on every call (`:544-556`), calls 14 `util.types` predicates plus 2 `has_slot` probes through `Reflect`, then `has_object_prototype` (`:637-681`). `test/api.test.mjs:308-355` lists the rejected shapes (proxies, null-prototype exotics, cross-realm `vm` objects, boxed primitives, buffers, …). Also `Segmenter::split` (`src/index.rs:331-343`) copies the body of `segment`; make it delegate.
- Expected result: with an options object, both calls cost at most ~2 µs on the same machine (for example: cache the brand predicates once per env with napi instance data, or check the cheap N-API brands first and short-circuit when the prototype is this realm's `Object.prototype`). Every currently rejected shape still throws the same code, and a new case `Object.setPrototypeOf(new Map(), Object.prototype)` is pinned (rejected, or documented as accepted, matching whatever the chosen approach does). Error messages unchanged. `bench/bench.mjs` gains the two options lines.
- Done when: api tests pass, including the new case; before/after numbers in STATE.md; gates pass.

### T31 compact-dictionary-trie (measured experiment)
Tier: medium (`dictionary.rs`) · Depends: T29
Allowed files: `crates/kh-lang-core/src/dictionary.rs`, `bench/core.rs`, `.kh-lang/decisions.md`.
- Goal: the embedded dictionary uses less memory and matching gets faster, without any API or behavior change.
- Context: building the embedded dictionary (33,902 words, ~11 ms) raises process RSS by ~22.5 MB. Each `TrieNode` (`dictionary.rs:38-50`) is `Option<u32>` plus its own `Vec<(char, usize)>` heap allocation, in two tries (forward and backward), so every probe chases a pointer to a separate allocation. In the scratch bench, matching runs at ~106 MB/s while `clusters` (1,039 MB/s) and `runs` (1,183 MB/s) are 10x faster, so trie walks dominate `segment` (87 MB/s in core, 54 MB/s through N-API). The overlay (`DictionaryOverlay`, `:314-350`) must stay cheaply mutable for `addWords`. The `nodes.is_empty()` branch in `Trie::insert` (`:62-64`) is dead (the root always exists).
- Expected result: try a compact layout (for example `u32` node ids, `(char, u32)` children in one shared array after the embedded build, `u32` frequency with a sentinel instead of `Option`). Ship it only if the embedded-dictionary RSS drops at least 40% and `bench/core.rs` bimm throughput improves at least 1.3x; otherwise revert and record the numbers. Either outcome closes the task.
- Done when: a before/after table (RSS, build time, bimm/viterbi MB/s) is in `decisions.md`; T28 invariants and all gates pass.

### T32 real-corpus-evaluation
Tier: medium · Depends: none
Allowed files: `bench/eval-khpos.mjs` (new), `.gitignore`, `README.md` (accuracy section), `.kh-lang/decisions.md`.
- Goal: accuracy is measured on real, independently segmented Khmer text, not only on fixtures this project wrote.
- Context: gold-100 is built by joining dictionary words (`scripts/generate-gold.mjs`), so it cannot show real-text misses. `real-khmer` (60 sentences) is the only real-text check, and `test/real-khmer.test.mjs:19-24` requires every supplement dictionary word to be justified by that same fixture. The F1 floors therefore measure the data the dictionary was tuned on, with no held-out set. khPOS: https://github.com/ye-kyaw-thu/khPOS — 12,000 manually word-segmented sentences (news, economics, politics), license CC BY-NC-SA 4.0, data in `corpus-draft-ver-1.0/`; checked 2026-12-17. It cannot be committed or embedded (v0.5.0 milestone note above), but an evaluation script may download it at run time for non-commercial measurement.
- Expected result: `node bench/eval-khpos.mjs` downloads khPOS pinned to a commit SHA with a checked sha256 into a git-ignored directory, then prints boundary F1 for bimm, viterbi and `Intl.Segmenter('km', { granularity: 'word' })`. It also lists the 30 most frequent gold words the segmenter splits or merges, as input for dictionary and T29 work. Numbers go into `decisions.md` and a short README accuracy note (noting khPOS conventions differ for compounds). No CI job (needs network, assumed).
- Done when: the script runs from a clean checkout and its output is recorded; gates pass.

### T33 wasm-ci-and-lints
Tier: high (`.github/workflows/*`) · Depends: none
Allowed files: `crates/kh-lang-wasm/Cargo.toml`, `crates/kh-lang-wasm/src/lib.rs` (lint fixes only), `.github/workflows/ci.yml`, `CONTRIBUTING.md`.
- Goal: the wasm crate is held to the same panic ban and parity checks as the native addon, so it cannot rot before it is packaged.
- Context: `crates/kh-lang-wasm` has its own empty `[workspace]` and no `[lints]`, so the `unwrap_used`/`expect_used`/`panic`/`indexing_slicing`/`unreachable` bans in the root `Cargo.toml` (`[workspace.lints.clippy]`) do not apply to it, and no CI job builds or tests it. `crates/kh-lang-wasm/verify.mjs:1-5` documents the build (wasm32-unknown-unknown, `wasm-bindgen` CLI `=0.2.130`, `--target web`) and checks parity against the native addon. Packaging, npm name reservation and release stay out of scope (STATE: T25 user decisions).
- Expected result: the wasm `Cargo.toml` declares the same five clippy denies. A `wasm` CI job (SHA-pinned actions, `permissions: {}` plus `contents: read`, `persist-credentials: false`, `npm ci --ignore-scripts`) installs the target and `wasm-bindgen-cli --locked --version 0.2.130`, runs `cargo clippy` and the release build for the wasm crate, builds the native addon, and runs `node crates/kh-lang-wasm/verify.mjs`.
- Done when: actionlint (Docker) 0 findings; the same commands pass locally; gates pass; `github-actions-hardening` applies at pre-push.

### T34 reject-unmatchable-custom-words
Tier: high (`src/index.rs`) · Depends: T30
Allowed files: `src/index.rs`, `index.d.ts` (via build), `test/api.test.mjs`, `README.md`, `CHANGELOG.md`.
- Goal: `addWords` and the `dictionary` option refuse words that can never match, instead of accepting them silently.
- Context: only Khmer runs reach the dictionary (`segmenter.rs:232-258`), and run boundaries split at any non-Khmer character. `validate_word` (`src/index.rs:928-948`) only rejects empty, whitespace-only, overlong and tab/newline words. Today these are accepted and do nothing: `'iPhone'`, `'​'`, a joiner-only `'‌'` (stored as the empty key, adding 10,000 to the viterbi frequency total), `'កូវីដ-19'`, `'ឆ្នាំ២០២៤'` (Khmer letters plus Khmer digits are separate runs).
- Expected result (assumed: reject, since 0.x allows a breaking change with a CHANGELOG entry): a word whose characters do not all form a single `RunKind::Khmer` run throws `ERR_KH_WORDS` with a message naming the reason. The receiver stays unchanged, as today. README documents the rule.
- Done when: api tests cover the five examples above plus one valid word; gates pass.

### T35 token-output-fast-path (measured experiment)
Tier: high (`src/index.rs`) · Depends: T34
Allowed files: `src/index.rs`, `bench/bench.mjs`, `.kh-lang/decisions.md`.
- Goal: `Segmenter#segment`/`split`, which return `{ text, start, end }` objects, get closer to the speed of top-level `segment`, which returns strings.
- Context: on a 162,000-UTF-16-unit paragraph, top-level `segment` runs at 53.7 MB/s and `Segmenter#segment` at 34.8 MB/s. Creating a JS object with 3 named properties per token costs ~55% more. Conversion happens in `#[napi(object)] Token` (`src/index.rs:157-177`, used at `:311-343`). `index.js` is napi-generated, so the change must stay on the Rust side.
- Expected result: try a cheaper object construction (for example one `napi_define_properties` call, or a cached template). Ship it only if `Segmenter#segment` gets at least 25% faster with byte-identical output (deep-equal on gold-100, real-khmer and the fuzz corpus); otherwise revert and record the numbers.
- Done when: before/after numbers are in `decisions.md`; gates pass.

### T36 mixed-script-tokens (design exploration first)
Tier: medium (design exploration; production change is a follow-up) · Depends: none
Allowed files: scratch prototypes only (outside the repo or under a git-ignored directory), `.kh-lang/decisions.md`.
- Goal: the user decides how non-Khmer text inside Khmer sentences should be tokenized.
- Context: every maximal non-Khmer run is one token, including its surrounding spaces (`segmenter.rs:240-243`): `segment('ខ្ញុំប្រើ iPhone 15 Pro ជារៀងរាល់ថ្ងៃ')` → `["ខ្ញុំ","ប្រើ"," iPhone 15 Pro ","ជា","រៀងរាល់ថ្ងៃ"]`; `'ទាក់ទង info@example.com ឬ https://ex.com/a?b=1'` → `[…," info@example.com ","ឬ"," https://ex.com/a?b=1"]`. Search indexing and word counting want ` `, `iPhone`, ` `, `15`, …. Losslessness and Khmer behavior must not change.
- Expected result: two disposable prototypes on the same sample set (the real-khmer fixture plus 20 mixed-script lines with Latin words, numbers, URLs, emails and emoji). A: current behavior. B: non-Khmer runs split into whitespace, word (letters/digits) and punctuation tokens, with URLs and emails kept whole. Show both outputs side by side, the F1 effect on real-khmer, and the API choice (new default in 0.x vs opt-in option). The user picks; record the decision. No production code in this task.
- Done when: both prototypes ran on the same samples, tradeoffs are noted, and the user's choice is recorded in `decisions.md` before any production work starts.

---

Verification (all tasks):
`export PATH="$HOME/.cargo/bin:$PATH" && cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && npm test && npx tsc --noEmit`
-- STATE.md tracks status per task.
