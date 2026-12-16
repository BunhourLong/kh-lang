# decisions (append-only; orchestrator writes, subagents read)

## 2026-11-06 — T3 compound segmentation
The embedded SIL dictionary contains `សូមស្វាគមន៍` (freq 46), `មកកាន់` (69), and
`ប្រទេសកម្ពុជា` (577). On `សូមស្វាគមន៍មកកាន់ប្រទេសកម្ពុជា` both bimm and viterbi
therefore produce the correct 3-token output. The earlier brief's ">= 4 tokens" and
"bimm == viterbi on arbitrary samples" were arbitrary; the test now pins the exact
3 compounds and both algorithms' agreement. Do not force a 4th token.

Reviewer follow-ups accepted: OOV test asserts one token per cluster; mixed fixture
(digits, ZWSP, emoji, trailing coeng) asserts losslessness.

## 2026-11-06 — T4 segmenter semantics
`segment` runs on the raw input, never on `normalize` output: dropping ZWSP/BOM would
violate acceptance #2 (`concat(tokens) == original input`). ZWSP/BOM stay inside
`Other` tokens; `normalize` remains a separate public API. `insert_zwsp` inserts U+200B
only between adjacent Khmer-Khmer token boundaries, skips a left token ending in coeng
U+17D2, and skips Khmer digit pairs U+17E0..U+17E9.

## 2026-11-06 — Workflow runner
`opencode serve` + `opencode run --attach` died with EPROTO/TLS on long jobs on this
machine. The runner now executes the job directly inside the cmux split and signals
completion via `.kh-lang/jobs/ai-<role>.done`; visibility and fresh-context isolation
are unchanged. Jobs past ~30k context are also avoided by keeping briefs tight.

## 2026-11-06 — T5 JS surface semantics
- `dictionary` in the `Segmenter` constructor and `addWords` are ADDITIVE on top of
  the embedded dictionary (spec calls them "custom words"); v1 has no JS API to
  replace the base table.
- `addWords` mutates the receiver and returns a Segmenter so
  `new Segmenter().addWords([...]).segment(...)` chains (spec #5). Returning a cheap
  copy is acceptable; object identity is not guaranteed. Returning `void` would
  violate spec #5.
- Class `.segment` and `.split` both return `Token[]` (UTF-16 offsets); top-level
  `segment` returns `string[]`. `.split` is documented as an alias.
- Stable error codes: `ERR_KH_OPTIONS` (invalid mode/options), `ERR_KH_WORDS` (empty
  or whitespace-only word, tab/CR/LF in word, non-finite/non-positive/too-large
  frequency). Invalid frequencies and words must throw, never panic.
- Generated `index.js` / `index.d.ts` are committed package artifacts;
  `napi build --platform --no-const-enum` emits string-literal unions instead of
  const enums.

## 2026-11-06 — T5 review outcome
- napi-rs converts string enums/typed option objects before the Rust function body,
  which would bypass custom codes. T5 therefore accepts `Unknown` for options/words
  and validates inside the body, keeping the generated d.ts typed via `ts_arg_type`.
  Reviewer accepted the deviation; `ERR_KH_OPTIONS` / `ERR_KH_WORDS` are stable.
- `addWords` shares the built core segmenter via `Arc` and rebuilds from the custom
  word list on each call, which deep-clones the 33,895-entry embedded table. Fine for
  occasional calls; add a core `(word, freq)` builder hook if it becomes hot.
- Known NIT: a non-array object with a custom prototype (e.g. `Map`, `Date`) is read
  as an empty word map instead of throwing. Tighten when hardening JS input parsing.
- Reviewer APPROVE (0 BLOCKING) after one fix round: removed a JS-length-driven
  `Vec::with_capacity`, corrected `normalize` docs, added own-property guards against
  prototype pollution. Tester ALL PASS.

## 2026-11-06 — T6 tests/CI/docs
- `node:test` acceptance suite (no jest/vitest): exact segmentation, losslessness in
  both modes, UTF-16 offsets, `insertZwsp`, custom words/chaining, stable error codes,
  malformed-UTF-16 no-abort, package type surface.
- Gold fixture: 100 unique pure-Khmer sentences built from embedded-dictionary
  headwords (gold by construction, every token dictionary-verified), fixed seed,
  25 bimm/viterbi disagreement sentences, selected without correctness filtering.
  F1: bimm 0.9439, viterbi 0.9847 (viterbi >= bimm).
- N-API converts lone/unpaired UTF-16 surrogates to U+FFFD, so losslessness is
  guaranteed for well-formed strings only; `segment("\uD800")` never panics
  (spec #4). Documented in README.
- CI: Rust fmt/clippy/test; native build matrix 3 OSes x Node 18/20; `npm test`
  self-contained via `pretest`; generator determinism guard; `npm pack` asserts
  JS/d.ts/README/LICENSE/licenses/*.node and no test/.kh-lang/target artifacts.
- Known NIT accepted: `.npmignore` is advisory because package.json `files` is
  authoritative; the pack assertion is the real guard.
- Workflow: `run-agent.sh` prints the brief, titles the session, streams tool
  activity, and prints `opencode --session <id>` so jobs are inspectable in OpenCode.
- Ponytail is now required before code work (global AGENTS.md) and applied in the
  builder/reviewer agent instructions, subordinate to the quality rules.

## 2026-11-27 — Delikit refresh, CI/release hardening, and v0.1.0/v0.1.1 split
- Migrated project workflow to `delikit` via `.claude/run-task.md` (inheriting `~/.agents/routing.md`) and updated `AGENTS.md`; removed legacy `scripts/run-agent.sh`, `opencode.json`, `.opencode/agents/*`, and `.kh-lang/prompts/*.md`.
- Hardened `.github/workflows/ci.yml` and `.github/workflows/release.yml` (40-char commit SHA pins for all actions including `dtolnay/rust-toolchain`, top-level `permissions: {}` with least-privilege job scopes, `persist-credentials: false`, `--ignore-scripts`, removed `cache: npm` from `release.yml`, added `verify` job and `.node` binary-presence guard before `npm publish`, sorted directory enumeration and exact `npm view` version matching), added `.github/dependabot.yml`, and pinned `scripts/fetch-dict.sh` to `silnrsi/khmerlbdict` commit `54abc6b87f4ffa6a0c95c09836c7c86648002273`.
- Version-skew guard: npm support cleared `kh-lang-win32-x64-msvc`, while the 4 macOS/Linux `0.1.0` packages are already live and immutable on npm. Rust/FFI fixes (`T8`: missing Khmer combining marks in `cluster.rs` and strict plain-object validation in `src/index.rs`) are therefore queued for `v0.1.1` after `v0.1.0` completes without binary skew.
- Governance & security gates: added root `CLAUDE.md` importing `@AGENTS.md`, added the codebase-as-memory banned-patterns policy (fix root causes, enforce deterministically, ban bad patterns in `AGENTS.md`), enforced strict local-commit-until-explicit-user-push discipline, and required a pre-push/rollout `security-audit` pen-test on `claudeAgent_2` / `claude-opus-5-5` (`effort: high`) before pushing to `main` or releasing.

## 2026-11-27 — T8 core correctness
- Extended `is_khmer_mark` in `cluster.rs` to `U+17B4..=U+17D1`, `U+17D3`, and `U+17DD` (including `U+17B4..=U+17B5`, which are Unicode `Mn` / `Extend` marks with zero embedded-dictionary hits) and fixed cluster-initial coeng (`U+17D2`) forward binding with `.get(..)` slicing.
- Added `RunKind::KhmerDigit` (`U+17E0..=U+17E9`) in `run.rs` so contiguous Khmer digits emit as one token before dictionary matching, preventing SIL Bible digit entries (e.g. `ទី១`) from splitting numbers like `ទី១០` while keeping Khmer digits separate from `Other` runs and preserving ZWSP between Khmer words and digits.
- Suppressed `insert_zwsp` before closing signs (`។` `U+17D4`, `៕` `U+17D5`, `៖` `U+17D6`, `ៗ` `U+17D7`, `៚` `U+17DA`, `៛` `U+17DB`), marks, and coeng while keeping ZWSP allowed at token boundaries after closing signs (never splitting inside an atomic dictionary token). `write_khmer_run_with_zwsp` iteratively re-segments multi-token suppressed chunks and Viterbi chunks to a fixed point so `insert_zwsp` is strictly idempotent across custom closing-sign-initial words and IEEE-754 rounding ties (prioritizing strict idempotency and full-run segmentation over strict subset-of-`segment` boundaries on synthetic edge cases).
- Deterministically regenerated `test/fixtures/gold-100.mjs` via `node scripts/generate-gold.mjs` after fixing `U+17C9` resolved BIMM's split on `យូររបៀបថៃក្រម៉ា` (restoring 25 mode disagreements without weakening `test/gold-100.test.mjs`, and pinning `យូររបៀបថៃក្រម៉ា` explicitly in Rust and JS tests).

## 2026-11-27 — T9 JS validation, receiver identity, and v0.1.1 prep
- Plain-object validation boundary (`expect_object` / `is_branded` / `has_object_prototype` / `has_slot` in `src/index.rs`): rejects arrays (including null-prototype arrays), N-API wrapped native objects (`napi_unwrap`), N-API exotics, 14 `util.types` predicates via `process.getBuiltinModule('node:util')` (excluding `isCryptoKey`/`isKeyObject`, whose Node 20.16/22.3 symbol lookups can invoke symbol getters), `WeakRef`/`FinalizationRegistry` internal slots (with `has_own_property` guards on descriptors so `Object.prototype.get` never runs), and falls back to pure-ECMAScript internal-slot checks plus `Reflect.getPrototypeOf` vs `napi_get_prototype` Proxy detection when `process.getBuiltinModule` is absent; accepts `{}` literals, `Object.create(null)`, and cross-realm `node:vm` plain objects verified by native `Object` constructor identity. Deliberately stops short of an unbounded Web-API denylist for `Object.setPrototypeOf(webApiObj, null)` objects, which remain safe because only own enumerable string keys are read and type-validated.
- Sparse array and frequency-map hardening (`parse_words`): checks `array.has_own_property(&index.to_string())` before reading elements so `Array.prototype[i]` never leaks into `dictionary` or `addWords`; enumerates plain frequency objects with `get_all_property_names(OwnOnly, Enumerable, NumbersToStrings)` + `has_own_property_js(key)` + `get_property::<_, f64>(key)` using the original JS key and `Vec<(String, f64)>` so colliding lone-surrogate keys (`'\uD800'`/`'\uD801'`) are each validated while own Symbol getters stay uninvoked.
- `Segmenter#addWords` identity: accepts `this: This<'env>` and returns `Result<This<'env>>` with `#[napi(ts_args_type = "words: string[] | Record<string, number>", ts_return_type = "this")]` (avoiding `napi-derive-backend`'s `Result<&mut Self>` incompatibility with custom `Error<Status>`), guaranteeing `returned === segmenter` and leaving the receiver untouched on validation failure.
- Engine floor alignment: raised `engines.node` to `^20.16.0 || >=22.3.0` across `package.json`, `package-lock.json`, all five `npm/*/package.json` manifests, and `README.md` so supported Node releases ship `process.getBuiltinModule`.

## 2026-11-27 — T10 dictionary overlay and prefix-pruned lookup
- `Dictionary` (`crates/kh-lang-core/src/dictionary.rs`) stores forward (`chars()`) and backward (`chars().rev()`) `char`-keyed arena tries with sorted child slices and iterative explicit-stack `PartialEq`/`Eq` (no call-stack recursion, no `max_word_len` field needed); `Trie::advance` checks `self.nodes.get(node)` before iterating so invalid indices and empty arenas return `None`.
- `DictionaryOverlay` layers custom words over `&'static Dictionary` without cloning the 33,895-entry embedded table, tracking `replaced_base_total` so combined `total_freq` stays exact across additions, base-word overrides, and repeated updates; `SegmenterBuilder::build` uses `map_or_else` so replacement dictionaries never eagerly initialize `Dictionary::embedded()`.
- `bimm_view` (`crates/kh-lang-core/src/matcher.rs`) runs work-balanced lockstep `ForwardPass`/`BackwardPass` (`bimm_with_steps`) over `TrieView`, stopping as soon as the token-count winner is decided (preserving forward tie-breaking and bounding discarded-pass work on asymmetric long-word traps). `viterbi_view` walks `dict.forward()` shortest-first with `has_dict_hit` to preserve exact longest-first tie-breaking while keeping OOV strictly beaten.
- `src/index.rs` removes `Arc`, duplicate `mode`/`extras` storage, and `build_segmenter` (the legacy embedded-dictionary clone); `Segmenter::new` and `Segmenter::add_words` validate all entries first via `extras_from_words` and apply them in order via `CoreSegmenter::add_word_with_freq`.

## 2026-12-10 — v0.2.0 pre-push audit fix: custom word length cap
- `validate_word` (`src/index.rs`) rejects custom words longer than `MAX_WORD_CHARS = 256` Unicode code points with `ERR_KH_WORDS` (the dual trie costs about 200 B per character; the longest embedded entry is 30 characters). Counted with `chars().nth(256)` so the check stops at the cap.
- Words are validated inside `parse_words` as each array entry or object key is retained, not afterwards in `extras_from_words` (which now only validates frequencies), so an array repeating one huge JS string fails on its first entry instead of accumulating one native copy per entry. Side effect: the first invalid entry wins, so a constructor `dictionary` such as `['', 5]` now reports `ERR_KH_WORDS` instead of the later entry's `ERR_KH_OPTIONS`. The cap bounds each word, not the total number of distinct custom words.
- Second pre-push audit (2026-12-10) found the per-word cap did not bound the total (F1: ~250 B native per custom character, so ~40 MB of distinct words could OOM-abort) and that sorted-`Vec` trie child insertion is O(fanout) (F2: 100,000 descending single-code-point words block ~2.2 s). User chose a budget-only fix in the napi glue: `WordBudget` caps each `Segmenter` at `MAX_CUSTOM_WORDS = 100_000` words and `MAX_CUSTOM_CHARS = 1_000_000` code points across the constructor and every `addWords` call (`ERR_KH_WORDS`), charged in `validate_word` during parsing, and committed by `addWords` only after the whole call succeeds. Re-added words are charged again (`shortcut:` in `src/index.rs`). The core trie structure is unchanged; F2's residual ~2 s worst case within the budget is an accepted risk.

## 2026-12-10 — T12: musl and Windows ARM64 targets, WASM deferred
- Musl binaries are built natively (not cross-compiled) by running `node:20-alpine` (pinned by multi-arch index digest) with plain `docker run` on x64 and arm64 runners, because JavaScript actions cannot run inside Alpine job containers on arm64 runners. Rust comes from Alpine's `rustup` package (Alpine's own `cargo` uses `*-alpine-linux-musl` triples), and `CARGO_TARGET_*_MUSL_LINKER=gcc` overrides napi's cross-linker assumption.
- Windows ARM64 builds natively on `windows-11-arm`; CI also runs the full Node matrix there.
- WASM (`wasm32-wasip1-threads`) was dropped from T12 by user decision and queued as T16: under emnapi the forced WASI binding fails 5 of 49 tests (option validation for Proxies and exotic objects is bypassed, a polluted `Object.prototype.get` runs during brand checks, a lone surrogate decodes as U+10000 instead of U+FFFD), and the wasm package would carry emnapi 2.0.0-beta.3 as a runtime dependency.
- The publish job still publishes the root after platform packages even when a new package's first version is staged by npm. Accepted: npm install of the root still succeeds with an unavailable optional dependency, so only the newly added platforms wait for staged approval, and gating on `npm view` would trip over registry propagation lag.

## 2026-12-10 — T12 audit fix: npm ownership check before publish skips
- The platform publish loop in `release.yml` skips a package (release version already present, or `latest` = `0.0.0-stage`) only after `npm owner ls` succeeds and lists the `npm whoami` account in the first field (string compare). A name that exists with other owners fails the release. A failed owner lookup (new name or transient error) falls through to `npm publish`, which cannot overwrite a foreign package or an existing version, so it fails closed and a legitimate rerun may need retrying.
- Accepted gap (user decision): ownership means "we are an owner", not "sole owner", so a squatter who adds our account as a co-owner would pass. New platform names are reserved on npm before their workflow changes are pushed.

## 2026-12-10 — T13: crates.io packaging, text utilities, exports map
- The embedded dictionary and SIL license live in `crates/kh-lang-core/{data,licenses}/` (user decision) because Cargo packages only files inside the crate directory; the root npm tarball ships the license at `crates/kh-lang-core/licenses/khmerlbdict-LICENSE`. The crate keeps a copy of the root MIT `LICENSE` (both `license` and `license-file` make Cargo warn; `license-file` alone shows a non-standard license on crates.io); a Node test keeps the copy identical.
- MSRV is 1.88: edition 2024 let chains are used in `dictionary.rs` and `segmenter.rs`.
- `split_sentences`: `។`/`៕` always terminate; ASCII `.!?` runs terminate only before whitespace, ZWSP, end of text or a Khmer non-digit character (`3.14`, `១២.៥០`, `example.com` stay whole); closing quotes/brackets and trailing whitespace/ZWSP attach to the preceding sentence. `ល។` ("etc.") splits by design: a bigram exception would also hit real sentence ends such as `ពេល។`.
- napi's `.d.ts` generator corrupts some Khmer combining marks in `///` docs on `#[napi]` items (shifts them by -0xA0 into U+1700..U+177F); keep such text out of those docs. `test/api.test.mjs` enforces it.
- The `exports` map blocks deep imports (`kh-lang/index.js`); accepted for 0.3.0 under 0.x semver.

## T14 — dictionary supplement layer (2026-12-10)
- Project-owned words live in `crates/kh-lang-core/data/supplement.txt` (MIT, part of kh-lang), never mixed into the SIL source files; `scripts/build-dict.mjs` merges them into the embedded `khmer.lbdict.txt` at build time, so the runtime still reads one file and the core stays unchanged.
- A supplement word must be a real Khmer word that the real-Khmer fixture shows SIL lacks, cited by fixture id; `test/real-khmer.test.mjs` enforces that every supplement word is embedded and appears in a gold token. Supplement words get frequency 1 and never override SIL frequencies.
- Gold convention (user decision): Khmer-digit numbers keep internal separators as one token (`៧:៣០`, `៥,៥០០`), matching maximal ASCII runs such as `8:15`.

## T15 — OSS governance, Node 24 actions, and repo protections (2026-12-10)
- `github-release` uses the runner's built-in `gh` CLI with `-R "$REPO"` and zero checkout, isolated to `permissions: { contents: write }`, and gated on `needs.publish.outputs.root-published == 'true'` so a staged root `kh-lang` skip (`0.0.0-stage`) never creates a GitHub release (platform packages keep the T12 staged-skip behavior without blocking root on `npm view` due to registry lag).
- Prereleases (`${ver%%+*}` / `${TAG%%+*}` matching `*-*`) pass `--tag next` to `npm publish` (required by npm 11+) and `--prerelease` to `gh release create`, stripping `+` build metadata first.
- `actions/setup-node` v7 sets `package-manager-cache: false` on every `release.yml` job to preserve cache-poisoning hardening (`setup-node` v5+ enables automatic caching by default).
- `publish` moved to Node 24 (`npm >= 11.5.1`) while keeping `NPM_TOKEN` and the `npm whoami` + `npm owner ls` check until the 3 new T12 platform packages exist on npm and Trusted Publishing is configured on all 9 packages (user decision).
- Solo-maintainer GitHub repo protections enabled on `BunhourLong/kh-lang` (user decision): `Protect main` ruleset `29203172` (`deletion`, `non_fast_forward`), `Protect release tags` ruleset `29203174` (`refs/tags/v*`: `deletion`, `update`, `non_fast_forward`), Dependabot vulnerability alerts, Dependabot automated security fixes, and Private Vulnerability Reporting.

## 2026-12-10 — T16: WASI fallback stays blocked
- napi-rs v3 wasm builds need emnapi v2 (`napi-build` exports `emnapi_create_env`), so the wasm package cannot use the stable emnapi 1.x line; v2 is beta only.
- Under emnapi the binding's trust-boundary guarantees do not hold: `napi_is_*` brand checks use `instanceof` (prototype-based, runs Proxy traps), `napi_get_prototype` sees through Proxies, property descriptors inherit `Object.prototype` (polluted `get` runs), and the UTF-8 encoder mis-joins lone surrogates. Tests are not weakened to fit a WASI build; reopen T16 only when a stable emnapi fixes these upstream.

## 2026-12-11 — T18: JS text input errors and `SegmentMode` value
- Text parameters are `Unknown` (d.ts kept `string` via `ts_arg_type`) and go through `text_arg` in `src/index.rs`: only primitive strings are accepted; boxed `String` objects and every other value throw `TypeError` `ERR_KH_INPUT` without coercion, so no user `toString`/`valueOf` runs. Strings use napi's own `String::from_napi_value`, so lone surrogates still become U+FFFD. Measured cost: about 1-6 ns per call (release, A/B).
- napi throws a returned `Error<Status>` as a plain `Error`; `text_arg` first throws a coded `TypeError` with `env.throw_type_error`, and napi 3.x `throw_into` rethrows the pending exception. Tests assert `instanceof TypeError`, so a napi change to that path fails CI.
- `SegmentMode` keeps `#[napi(string_enum)]` (type union + runtime object) plus a `#[napi] const SegmentMode` of a readonly literal-typed `SegmentModeValues` object, which adds `export declare const SegmentMode` to `index.d.ts`. Both register an equal `SegmentMode` export, so generated `index.js` assigns it twice (harmless). Rejected: `--runtime-string-enum` (makes `{ mode: 'viterbi' }` a TS error and needs `package.json`/workflow changes). `test/exports.test.mjs` keeps runtime exports equal to declared value exports.

## 2026-12-11 — T19: joiners and stray coeng
- ZWNJ `U+200C` and ZWJ `U+200D` join whatever precedes them: `runs()` keeps a joiner in the run it follows (any kind), and `clusters()` attaches it to the preceding cluster. Only a joiner at the start of the text is classified by `RunKind::of` (unchanged: ZWNJ Khmer, ZWJ Other) and stays its own token. `RunKind::of` was left unchanged so its public behaviour and `zwsp_allowed` keep working: a ZWSP may follow a ZWNJ but never a ZWJ. Side effect: Persian ZWNJ and emoji ZWJ sequences now stay inside one non-Khmer run (ZWNJ used to split them).
- A coeng binds forward only to a Khmer letter `U+1780..=U+17B3`. Independent vowels are included because the dictionary spells `អម្ឫត` and `ហ្ឫទ័យ` with coeng + `U+17AB`; marks, coengs and joiners still attach after a coeng.
- Dictionary tries skip joiners on insert and walk, so a word followed by a joiner still matches and joiner spellings are one entry (a joiner-only word stores the empty key). `TrieView::advance` kills the cursor on a joiner-only cluster, so a leading joiner never starts a word. Rejected: matching words that include the joiner (no entry is spelled that way, so `ស្រលាញ់` + ZWNJ split into OOV clusters — found in review). `build-dict.mjs` strips joiners from SIL words (max-frequency merge) and rejects them in the supplement.

## 2026-12-11 — T21: join adjacent unknown clusters (measured experiment, shipped)
- Rule: after `bimm`/`viterbi` choose their path, adjacent tokens that matched no dictionary word (always single clusters) and start with a Khmer letter `U+1780..=U+17B3` are joined into one unknown-word token (`ងងឹតឃ្ឈញ្ឈ` -> `ងងឹត`, `ឃ្ឈញ្ឈ`). Joining after the choice keeps bimm's fewer-tokens rule and viterbi's scores unchanged; joining inside the passes would make OOV-heavy paths win on token count. Signs (`ៗ`, `។`), marks, digits, ZWSP and other non-letter clusters still split. Custom words count as dictionary words. A ZWNJ/ZWJ between unknown clusters is part of the preceding cluster (T19), so `ឃ្ឈ`+ZWNJ+`ញ្ឈ` is one token; ZWSP still splits.
- The task's example `ងងឹតគគ` does not change: `គ` is an embedded word (freq 87), so `["ងងឹត","គ","គ"]` is dictionary output, not OOV.
- Boundary F1 before -> after (both sets, both modes; neither dropped, so shipped):

  | set | bimm | viterbi |
  | --- | --- | --- |
  | gold-100 | 0.9434 -> 0.9449 | 0.9845 -> 0.9845 |
  | real-khmer overall | 0.9594 -> 0.9594 | 0.9739 -> 0.9739 |
  | real-khmer genres (news/chat/tech/numbers/abbreviations) | unchanged (0.9434/0.9116/0.9891/0.9778/0.9658) | unchanged (0.9533/0.9404/0.9947/0.9778/0.9925) |

- Measured and rejected: also treating any single-character token as unknown (so `ងងឹតគគ` -> `ងងឹត`, `គគ`). Same F1 on both sets (the fixtures do not exercise it), but it would glue real one-letter words such as `ក` and `ឬ` ("or") to neighbouring unknown text.
- Performance: a first version looked up every token in the dictionary inside `Segmenter` and cost +18-22% on `cargo bench --bench core`. The shipped version reuses the matchers' own hit/miss knowledge (miss indices from the bimm passes, `next[k] = 0` for viterbi's OOV edge) and returns the ranges untouched unless two misses are adjacent; interleaved minima are within run-to-run noise (bimm ~86.4 -> ~86.6 us, viterbi ~88.7 -> ~88.3 us).

## 2026-12-16 — T25: wasm-bindgen prototype (`crates/kh-lang-wasm`, unpublished)
- A thin `wasm-bindgen` cdylib over `kh-lang-core` gives browsers, Deno and Bun kh-lang without emnapi (T16's blocker). It exposes `segment`, `clusters`, `normalize`, `splitSentences` and `insertZwsp`; `index.mjs` validates input in plain JS: `TypeError` `ERR_KH_INPUT` for non-strings (same as native), and `ERR_KH_OPTIONS` unless options are a non-array object whose prototype is this realm's `Object.prototype` or `null`, with an own `mode` of `bimm`/`viterbi`. This is not native parity (review): plain JS cannot detect a Proxy, so `new Proxy({mode:'viterbi'}, traps)` is accepted and its traps run, as are null-prototype Proxies and exotic objects re-prototyped to `null` (native rejects all of these without running traps); a plain object from another realm (`node:vm`, an iframe) is rejected (native accepts it). Getters, inherited `mode`, class instances, boxed strings and a polluted `Object.prototype.mode` match native. Calling an export before `init()` throws wasm-bindgen's uncoded `TypeError`. Top-level `insertZwsp(text, options)` has no native counterpart (native has `Segmenter#insertZwsp`). Prototype scope only: no `Segmenter` class, custom words, offsets or TypeScript wrapper types.
- The crate declares its own empty `[workspace]` (not a root member), so `wasm-bindgen` stays out of the native workspace, root `Cargo.lock` and root gates; it is `publish = false`. Side effect: it does not inherit `[workspace.lints.clippy]`, so no tool enforces the banned patterns there yet (fmt and clippy with those lints were clean by hand on `wasm32-unknown-unknown`); the packaging task must add its own `[lints.clippy]` and a CI job. Each call builds a `Segmenter` that borrows `Dictionary::embedded()` (no clone). `wasm-bindgen` is pinned `=0.2.130` because the CLI must match it exactly. Build and check steps are in `crates/kh-lang-wasm/verify.mjs`.
- Parity: the wasm build matched the native addon on 164 inputs (gold-100, real-khmer, empty, BOM/ZWSP/emoji, stray coeng and joiners, lone surrogate `\uD800` → U+FFFD) for every function and both modes, in Node 26.13, Chromium 153 (Playwright, headless), Deno 2.9.7 and Bun 1.3.14.
- Size: 889,525 bytes raw, 209,362 gzip (release, LTO, `codegen-units = 1`, name section removed; the embedded dictionary dominates). No `wasm-opt` pass yet.
- Measured on Apple Silicon, 2026-12-13, release addon: 5 separate `verify.mjs` invocations; each invocation alternates native and wasm and keeps the median of 11 samples (500 segments each, after one warm-up round); the table gives the median across the 5 invocations (corpus = gold-100 joined, 6,165 UTF-8 bytes). `verify.mjs` now refuses a debug addon via `bench/release-addon.mjs` (`npm test` rebuilds the addon in debug, which runs at ~6 MB/s):

  | | native addon (Node) | wasm (Node) | wasm (Chromium) |
  | --- | --- | --- | --- |
  | load / init | 1.6 ms | 7.3 ms | 9.9 ms |
  | first `segment` (lazy dictionary) | 10.3 ms | 11.2 ms | 11.1 ms |
  | `segment`, `bimm` | 47.2 MB/s | 42.8 MB/s (91%) | 42.9 MB/s |
  | `segment`, `viterbi` | 44.8 MB/s | 41.7 MB/s (93%) | 41.9 MB/s |

  A rebuild on 2026-12-16 produced a byte-identical `.wasm` and the same ratios (bimm 91%, viterbi 94%).
- User decisions (2026-12-16): npm name `kh-lang-wasm` (still to be reserved); `web` target only (explicit `init()`, runs in browsers, Deno, Bun and edge runtimes, and bundlers accept it; `bundler` and dual builds rejected as extra surface); it replaces T16, which is closed as superseded, so the napi WASI/emnapi path is not pursued.
