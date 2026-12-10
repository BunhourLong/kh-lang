# STATE.md — the only state that survives /clear
| task | status | commit | blocker |
|------|--------|--------|---------|
| T1 data | done | 462aaaa | — |
| T2 core-foundation | done | 6027859 | — |
| T3 core-matchers | done | 73ab4a2 | — |
| T4 core-segmenter | done | 1ce81e1 | — |
| T5 napi-glue | done | 69fc69c | — |
| T6 tests+ci+docs | done | 68dbb73 | — |
| T7 review+publish | done (all 6 pkgs live on npm @0.1.0; clean install verified) | 8e96ef1 | — |
| T8 v0.1.1-core-correctness | done | 4aba07c | — |
| T9 v0.1.1-js-validation-and-release | done (pushed & tagged v0.1.1) | 567e485, 45779a2, 4358724 | — |
| T10 v0.2.0-dictionary-overlay-and-prefix-lookup | done | 1d4081a | — |
| T11 v0.2.0-release-profile-and-benchmarks | done (pushed & tagged v0.2.0; all 6 pkgs live @0.2.0) | a19ed86, ee1c4b0, 75be0c0, cdc2a4c | — |
| T12 v0.3.0-musl-win-arm64 | done (local, not pushed; audits passed; WASM split to T16) | 6f933b3, 5be571c | push waits on user reserving 3 npm names |
| T13 v0.3.0-crates-io-and-js-api | done (local, not pushed; steps 1-3 + 0.3.0 bump; tag/publish waits on user) | 2eca37b..52c05ab | push waits on T12 npm name reservation and user request |
| T14 v0.4.0-real-world-corpus-and-dict | todo | — | queued for v0.4.0 (after v0.3.0) |
| T15 v0.4.0-oss-governance-and-oidc | todo | — | blocked on T14 |
| T16 wasm32-wasi-fallback | todo | — | WASI binding fails 5/49 tests (emnapi); emnapi runtime is beta |

Verified at T4: 50 unit + 9 doctests green; fmt/clippy clean; independent tester
losslessness checks on Khmer, mixed Latin/digits/emoji, and ZWSP inputs passed.
Reviewer APPROVE; its 7 NITs were fixed before 1ce81e1 (see decisions.md).

Verified at T6: tester ALL PASS — fmt/clippy/50 unit + 9 doctests green; clean-clone
`npm ci && npm test` 25/25; Node 18 27/27; `tsc --noEmit`; generator determinism guard;
`npm pack` 7 files including `licenses/` and no internal paths; F1 bimm 0.9439 vs
viterbi 0.9847. Reviewer APPROVE (0 BLOCKING) after one fix round; 5 NITs fixed.

Workflow: `run-agent.sh` now prints the brief, titles the session, streams tool
activity, and prints `opencode --session <id>` so jobs are inspectable in OpenCode.
Verified at T7 (subagents on Sonnet 5.5 via Claude Code; opencode's `steps` cap sends an
assistant prefill that Sonnet 5.5 rejects): whole-project review → 2 fix rounds (user
approved the 2nd) → final APPROVE. Tester ALL PASS: fmt/clippy/tests, npm test 25/25, tsc,
pack has no `.node`, `npm ci` on unchanged lockfile, gold determinism, and a packed
root + darwin-arm64 platform package install that segments losslessly. Binaries ship as napi
platform packages (`npm/`), published by `.github/workflows/release.yml` on tag `v*`.
Post-review, CI fixes: Node floor raised to >=20 (napi CLI needs util.styleText), and
`node --test` default discovery (Node 22+ rejects `node --test test/`). CI is all green.
Release run 42236039161: all 5 builds and smoke tests passed. In publish, the darwin-x64,
darwin-arm64, linux-x64-gnu and linux-arm64-gnu 0.1.0 releases went into npm's staged queue,
since a new package's first version is always staged; the public version reads `0.0.0-stage`.
kh-lang-win32-x64-msvc got E403 "Package name triggered spam detection", so root `kh-lang`
was never published.
Next steps:
1. The user asks npm support to clear the spam block.
2. The user approves the 4 staged packages (npmjs.com → Staged Packages, with 2FA).
3. `gh run rerun 42236039161 --failed`.
4. Approve the staged win32 and root `kh-lang`.

2026-11-11 update: 4 platform pkgs approved & live (darwin-arm64/x64, linux-x64/arm64-gnu @0.1.0).
Rerun of 42236039161 failed differently: publish is not idempotent — `napi prepublish`
re-published already-live platform pkgs and died on kh-lang-darwin-x64 E403 before reaching
win32/root. Fix: release.yml publish job made idempotent (skip `npm view`-published pkgs,
root optionalDependencies wired manually + `--ignore-scripts`; version-match trust boundary
in the loop). Impl glm-5.3-flash PASS, reviewer deepseek-v4.1-flash PASS. Committed 2cf041a;
v0.1.0 tag force-moved to it; new run 43017693366. Context windows on opencode-go for both
glm-5.3-flash and deepseek-v4.1-flash are 1M tokens — no subagent context cap needed.
2026-11-27 update: npm support cleared `kh-lang-win32-x64-msvc`, workflow refreshed
to Delikit (`.claude/run-task.md`, `ac19ad7`), CI/Release hardened (`edd270a`), and T8
queued for `v0.1.1` (`8e96ef1`) with zero Rust/JS runtime changes. Both CI runs
(`45931016494` on `main`, `45931018234` on `v0.1.0`) passed. After rotating `NPM_TOKEN`
(Read & Write on All packages + Bypass 2FA), `Release` rerun `45931018317` passed all
jobs (`publish` skipped the 4 live `0.1.0` packages and published both
`kh-lang-win32-x64-msvc@0.1.0` and root `kh-lang@0.1.0` with Sigstore provenance).
Live npm status verified:
- All 6 packages (`kh-lang`, `kh-lang-darwin-arm64`, `kh-lang-darwin-x64`, `kh-lang-linux-arm64-gnu`, `kh-lang-linux-x64-gnu`, `kh-lang-win32-x64-msvc`) are live at `0.1.0` (with SLSA provenance on `kh-lang` and `kh-lang-win32-x64-msvc`).
- End-to-end clean `npm install kh-lang` verified via Haiku in an isolated temp dir under both CommonJS and ESM (`segment` in `bimm`/`viterbi`, `Segmenter.segment`/`.split` UTF-16 offsets, `insertZwsp`, `addWords`, `normalize`, `ERR_KH_OPTIONS`/`ERR_KH_WORDS`).
Verified at T8 (`4aba07c`): `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (59 unit + 9 doctests), `npm test` (31/31; `gold-100`: 25 mode disagreements, BIMM F1 `0.9434`, Viterbi F1 `0.9845`, byte-identical `generate-gold.mjs`), and `npx tsc --noEmit` all pass. Implemented by Opus 5.5 (`claudeAgent_2`); fresh reviews by Codex GPT-6.2 Sol (`codex`) through 2 repair rounds (fixed-point `insert_zwsp` idempotency choice recorded in `decisions.md`).
Verified at T9 (`567e485`, `45779a2`, `4358724`, pushed & tagged `v0.1.1`): `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (0 + 59 unit + 9 doctests), `npm test` (43/43), `npx tsc --noEmit`, byte-identical `generate-gold.mjs` (100 sentences, 25 mode disagreements), and `npm pack --dry-run` (`0.1.1`, 6 files) all pass. Implemented by Opus 5.5 (`claudeAgent_2`); fresh Codex GPT-6.2 Sol (`codex`) coding reviews across 2 repair rounds plus user-approved final cleanup (`has_own_property` descriptor guard in `has_slot` and excluding `isCryptoKey`/`isKeyObject`); fresh Opus 5.5 (`claudeAgent_2`, `effort: high`) pre-push branch `security-audit` (`origin/main..HEAD`, `6dcbfd3..45779a2`, `.github/` unchanged) returned `0 confirmed findings` (noting one pre-existing NIT at `crates/kh-lang-core/src/segmenter.rs:168`).
Verified at T10 (`1d4081a`, local): `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (0 + 71 core unit + 11 doctests), `npm test` (45/45), `npx tsc --noEmit`, and byte-identical `generate-gold.mjs` / `index.js` / `index.d.ts` all pass after the final edit. Implemented by Opus 5.5 (`claudeAgent_2`, `effort: high`); fresh Codex GPT-6.2 Sol (`codex`, `reasoningEffort: high`) high-risk reviews across 2 repair rounds returned final `APPROVE` (0 BLOCKING, 2 NITs resolved inline in `matcher.rs`).
Verified at T11 (`a19ed86`, `ee1c4b0`, local): `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (0 + 71 core unit + 11 doctests; `cargo test --workspace --all-targets` also passes), `npm test` (45/45), `npx tsc --noEmit`, `npm pack --dry-run` (`0.2.0`, 6 files, no `bench/`), `node bench/bench.mjs` and `cargo bench --bench core` all pass after the final edit. darwin-arm64 release `.node` 1,611,568 -> 1,343,296 bytes. Implemented by Opus 5.5 (`claudeAgent_2`, `effort: high`); fresh Codex GPT-6.2 Sol (`codex`, `reasoningEffort: high`) review returned REQUEST_CHANGES (1 BLOCKING: `NAPI_RS_NATIVE_LIBRARY_PATH` bypassed the release-build guard; 3 NITs: `cargo test --bench core` exit 1, README labels), all reproduced and fixed inline before commit. Pre-push Opus 5.5 `security-audit` of `origin/main..HEAD` (T10 + T11): 1 confirmed low finding — custom words have no length cap, and the T10 dual trie costs ~196 B/char (10M-char word -> ~2 GB native RSS, uncatchable abort); suggested fix: cap word length in `validate_word` (`src/index.rs`) with `ERR_KH_WORDS` + regression test. Longest embedded entry is 30 chars.
Audit fix (`75be0c0`, local, 2026-12-10; user chose fix now with a 256-character cap): `validate_word` caps custom words at 256 code points (`ERR_KH_WORDS`), and words are validated during `parse_words` so repeated huge strings fail on the first entry. Bug reproduced first (257-char word accepted; getter test showed later entries read). Verified after the final edit: `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (0 + 71 core unit + 11 doctests), `npm test` (47/47), `npx tsc --noEmit`; `index.js`/`index.d.ts` unchanged. Written inline by Opus 5.5 (main session); fresh Codex GPT-6.2 Sol (`codex`, `reasoningEffort: high`) review returned REQUEST_CHANGES (1 BLOCKING: `parse_words` copied every entry before validation; 1 NIT: test gaps), both fixed; fresh re-review APPROVE (0 findings).
Second pre-push audit (Opus 5.5, `effort: high`, `4358724..729df4d`): 75be0c0 holds; 2 confirmed low findings (F1 no total custom-word bound, F2 O(fanout) trie insertion). User chose budget only; fixed in `cdc2a4c` (100,000 words / 1,000,000 chars per `Segmenter`, `ERR_KH_WORDS`), reproduced first by failing tests. Verified after the final edit: fmt, clippy, `cargo test --workspace` (0 + 71 + 11), `npm test` (49/49), `tsc --noEmit`; `index.js`/`index.d.ts` unchanged. Fresh Codex GPT-6.2 Sol (`reasoningEffort: high`) review APPROVE; its 1 NIT (budget rollback test) applied.
Workflow rule changed (`729df4d`, user request): commit verified work without asking; push/tag only on user request, after the pre-push audit passes; run that audit as soon as unpushed commits are ready.
Third pre-push audit (Opus 5.5, `effort: high`, `4358724..f0993ba`): `0 confirmed findings`; 75be0c0 and cdc2a4c verified (re-entrant `addWords` budget bypass blocked by napi-rs borrow check). Non-blocking notes: one 256-char custom word makes 200k-cluster `segment` take ~3 s bimm / ~6 s viterbi (linear, not a regression); re-entrant calls from `addWords` getters throw napi-rs `InvalidArg` rather than `ERR_KH_*` (pre-existing).
v0.2.0 released (2026-12-10, user request): pushed `main` and tag `v0.2.0` at 692113b; Release run `48437439857` passed (5 builds, publish with provenance); npm `latest` reads 0.2.0.
Verified at T12 (`6f933b3`, local): adds `x86_64-unknown-linux-musl`, `aarch64-unknown-linux-musl`, `aarch64-pc-windows-msvc` (napi targets, `npm/` platform packages, CI musl job running the full suite in Alpine via `docker run`, `windows-11-arm` in the CI node matrix, release `build-musl` job and win-arm64 build matrix entry, publish waits on both). After the final edit: fmt, clippy, `cargo test --workspace` (0 + 71 + 11), `npm test` (49/49), `tsc --noEmit`, YAML parse, actionlint (Docker) 0 findings, `npm pack --dry-run` unchanged 6 files, `index.js`/`index.d.ts` regenerate identically. Writer Opus 5.5 (`claudeAgent_2`, `effort: high`; one resume after a usage limit) built both musl targets locally in node:20-alpine (49/49); win-arm64 never built locally, CI is its first run. WASM dropped by user decision (forced WASI binding failed 5/49: Proxy/exotic-object option validation, `Object.prototype.get` running during brand checks, lone surrogate decoded as U+10000; emnapi 2.0.0-beta.3 runtime dep) and queued as T16. Fresh Codex GPT-6.2 Sol (`reasoningEffort: high`) review REQUEST_CHANGES: BLOCKING "root can go live while a new platform package's first version is staged" judged not a regression (npm install still exits 0 with unavailable optional deps, verified; only the 3 new platforms stay unusable until the user approves the staged packages, as today), and gating root on `npm view` would fail on registry lag; NIT floating `apk`/`rustup stable` in Alpine accepted (matches other jobs' floating `stable`).
v0.3.0 release note: the 3 new platform packages' first versions will be staged by npm; approve them on npmjs.com (Staged Packages) after the release run.
Pre-push audit (Opus 5.5, `effort: high`, `692113b..6400d6a`): 1 confirmed medium finding — the platform publish loop skipped packages on registry state (version present or `0.0.0-stage`) without checking ownership, so a squatter of a new platform name could get their binary wired into root `optionalDependencies`. User chose ownership check + reserving the 3 new names. Fixed in `5be571c` (skips only after `npm owner ls` lists `npm whoami`; a foreign owner fails the release; a failed lookup falls through to `npm publish`), bypass reproduced first with a fake `npm` (squatted names skipped, exit 0). Fresh Codex GPT-6.2 Sol review REQUEST_CHANGES (BLOCKING: transient `npm view` failure skipped the check; NIT: awk numeric compare), both fixed in the amended commit; fresh re-review APPROVE. Gates after the final edit: actionlint 0, YAML OK, fmt, clippy, `cargo test --workspace` (0 + 71 + 11), `npm test` 49/49, `tsc --noEmit`.
Re-audit (Opus 5.5, `effort: high`, `692113b..5be571c`): `0 confirmed findings`. Unconfirmed low gap left as is by user decision: a squatter who adds our account as co-owner would pass the owner check (npm consent behavior undocumented); reserving names covers the 3 new ones.
Before push (user action): reserve `kh-lang-linux-x64-musl`, `kh-lang-linux-arm64-musl`, `kh-lang-win32-arm64-msvc` on npm (e.g. placeholder `0.0.0`) and approve them under Staged Packages.
Next: push `main` when the user asks (after the names are reserved); then `T13`.
Verified at T13 (`2eca37b`..`52c05ab`, local, 2026-12-10): user chose moving the dictionary + SIL license into `crates/kh-lang-core/{data,licenses}/` (cargo packages only crate-local files; `ci.yml:118` tarball check path updated). New core/JS APIs `split_sentences`/`splitSentences`, `khmer_digits_to_ascii`/`khmerDigitsToAscii`, `ascii_digits_to_khmer`/`asciiDigitsToKhmer`, JS `clusters`; `package.json` `exports` map (deep imports now `ERR_PACKAGE_PATH_NOT_EXPORTED`); crates.io metadata, crate README (doctested), crate `LICENSE` copy guarded by a Node equality test; MSRV corrected to 1.88 (let chains; reviewer reproduced E0658 on 1.85); redundant rustdoc link fixed; 0.3.0 bump. Gates after the final edit: fmt, clippy, `cargo test --workspace` (0 + 84 + 15), `npm test` 60/60, `tsc --noEmit`, `RUSTDOCFLAGS='-D warnings' cargo doc -p kh-lang-core`, `cargo package -p kh-lang-core` (17 files incl. dictionary, both licenses), `npm pack --dry-run` (8 files; npm auto-adds the crate README and LICENSE), byte-identical gold regeneration; every intermediate commit re-verified in a scratch worktree (clippy, cargo test, npm test, tsc). Writer Opus 5.5 (`claudeAgent_2`, `effort: high`, reused once for the blocker); orchestrator fixed napi `.d.ts` mangling Khmer combining marks (U+17D2 -> U+1732; regression test). Fresh Codex GPT-6.2 Sol (`reasoningEffort: high`) review REQUEST_CHANGES: 2 BLOCKING (MSRV 1.85 wrong; crate lacked project LICENSE) and 3 NITs (deep-import break, documented; stale plan/tasks paths, fixed; rustdoc warning, fixed) — all resolved; no re-review (metadata/docs + one test). `kh-lang-core` name free on crates.io (404). Known limit: `ល។` splits.
Pre-push audit (Opus 5.5, `effort: high`, `security-audit` + `github-actions-hardening`, `b162a62..f95621a`): `0 confirmed findings`; adversarial FFI harness (2M-char terminator/closer/whitespace runs, lone surrogates, non-string args) showed no panics, lossless round-trips, linear time; npm tarball and crate contents as expected; lockfile diffs are version strings only. Unconfirmed notes: crate README/LICENSE ride along in the npm tarball (clutter only); the `unwrap`/`expect`/`panic!` ban has no clippy lint (pre-existing; candidate follow-up: `clippy::unwrap_used`/`expect_used`/`panic`/`indexing_slicing` for non-test code).
Next: push/tag/publish v0.3.0 (npm + `cargo publish -p kh-lang-core`) on user request after the 3 npm names are reserved.
