# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Real-world Khmer evaluation fixture (`test/fixtures/real-khmer.mjs`): 60
  original sentences across news, chat, technology, numbers and abbreviations,
  with curated gold boundaries. `npm test` checks losslessness and overall
  word-boundary F1 floors for both modes, and reports per-genre F1.
- Project-owned MIT dictionary supplement
  (`crates/kh-lang-core/data/supplement.txt`), merged into the embedded
  dictionary by `scripts/build-dict.mjs` when regenerating the dictionary. Every
  supplement word is justified by a fixture sentence. The embedded dictionary
  grows from 33,895 to 33,903 entries.
- `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md` and README status badges.
- A `github-release` job in the release workflow that creates the GitHub
  release for a `v*` tag after npm publishing. It is the only job with
  `contents: write`, checks out no code, and skips a release that already
  exists.
- `SegmentMode` is now declared as a value in `index.d.ts`, so TypeScript
  accepts `import { SegmentMode } from 'kh-lang'` and
  `{ mode: SegmentMode.Viterbi }`. It was already exported at runtime; the
  `'bimm' | 'viterbi'` type and string literals keep working.

### Changed

- Adjacent Khmer clusters that are not dictionary words now form one
  unknown-word token in both modes instead of one token per cluster
  (`ងងឹតឃ្ឈញ្ឈ` gives `ងងឹត`, `ឃ្ឈញ្ឈ`), so `insertZwsp` no longer breaks
  inside unknown names and loanwords. Only clusters that start with a Khmer
  letter join; signs, digits and ZWSP still split. Gold-100 `bimm` F1 rises
  from 0.9434 to 0.9449; other scores are unchanged.
- Segmentation keeps more units whole in both modes: Khmer-digit numbers with
  single `:` `,` `.` `/` separators (`៧:៣០`, `៥,៥០០`), dotted abbreviations
  that start a Khmer stretch (`ឧ.`, `ស.ម.`, `ប.ស.ស.`, taking only the period:
  `ស.ម. ` gives `ស.ម.` then ` `), and `។ល។`. `insertZwsp` no longer splits
  `។ល។`. Real-Khmer fixture F1 rises from 0.9152 to 0.9594 (`bimm`)
  and from 0.9298 to 0.9739 (`viterbi`); gold-100 F1 is unchanged.
- ZWNJ and ZWJ attach to the cluster and token they follow instead of standing
  alone, and dictionary lookups ignore them, so `ស្រលាញ់` + ZWNJ still matches
  the word. A coeng binds forward only to a Khmer letter (U+1780–U+17B3):
  `clusters('ក្ ខ')` is `['ក្', ' ', 'ខ']`. The embedded dictionary drops
  joiners (33,903 to 33,902 entries).
- Every text argument (`segment`, `normalize`, `clusters`, `splitSentences`,
  the digit converters, and `Segmenter` `.segment()`, `.split()` and
  `.insertZwsp()`) must be a primitive string. Anything else, including a
  missing argument and boxed `String` objects, throws a `TypeError` with code
  `ERR_KH_INPUT` instead of napi's `Error` with code `StringExpected`.
  **Breaking** for callers that matched `error.code === 'StringExpected'`.
- GitHub Actions upgraded to Node 24 runtimes, pinned by commit SHA:
  `actions/checkout` v7.0.1, `actions/setup-node` v7.2.0,
  `actions/upload-artifact` v7.0.2 and `actions/download-artifact` v8.0.2.
  Release `setup-node` steps disable the package-manager cache.
- The npm publish job runs on Node 24 (npm 11), ready for npm Trusted
  Publishing.

### Fixed

- The custom words of dropped `Segmenter`s are now freed even in code that
  never returns to the event loop (a synchronous loop, or one that only awaits
  already-resolved promises). The small `Segmenter` object itself is still
  released only when the event loop runs. Before, such a loop, for example one
  `Segmenter` per document with its own glossary, kept growing the process and
  could run it out of memory.

### Security

- `main` and `v*` release tags are protected by repository rulesets, and
  Dependabot alerts, Dependabot security updates and Private Vulnerability
  Reporting are enabled. See [SECURITY.md](SECURITY.md).

## [0.3.0] - Unreleased

Prepared on `main`; it awaits npm name reservation for the new platform
packages and a release tag.

### Added

- Prebuilt binaries for Linux musl x64 and arm64 (such as Alpine) and Windows
  ARM64: `kh-lang-linux-x64-musl`, `kh-lang-linux-arm64-musl` and
  `kh-lang-win32-arm64-msvc`.
- `clusters(text)`: grapheme-safe Khmer clusters.
- `splitSentences(text)` (Rust `split_sentences`): lossless sentence splitting.
- `khmerDigitsToAscii(text)` and `asciiDigitsToKhmer(text)` (Rust
  `khmer_digits_to_ascii` and `ascii_digits_to_khmer`).
- `kh-lang-core` crate metadata, README and license for publishing on
  crates.io.

### Changed

- **Breaking:** `package.json` declares an `exports` map. Only `kh-lang` and
  `kh-lang/package.json` can be imported; deep imports such as
  `kh-lang/index.js` throw `ERR_PACKAGE_PATH_NOT_EXPORTED`.
- The minimum supported Rust version is 1.88 (previously declared as 1.85,
  which cannot compile the let chains the code uses).
- The embedded dictionary and its SIL license moved into
  `crates/kh-lang-core/` so the crate package is self-contained.

### Security

- The release workflow skips an already published platform package only after
  `npm owner ls` confirms the publishing account owns it, and fails if the name
  belongs to someone else.

## [0.2.0] - 2026-12-10

### Added

- Benchmarks for the Node.js addon (`bench/bench.mjs`) and the Rust core
  (`cargo bench --bench core`).

### Changed

- Dictionary lookup uses forward and backward tries with prefix pruning.
- Custom words layer over the embedded dictionary instead of copying it.
- Release builds use LTO, one codegen unit and stripped symbols; the
  darwin-arm64 addon shrinks from 1,611,568 to 1,343,296 bytes.

### Security

- Custom words longer than 256 characters (Unicode code points) are rejected
  with `ERR_KH_WORDS`.
- Each `Segmenter` accepts at most 100,000 custom words and 1,000,000
  custom-word characters in total across the constructor and every
  `addWords()` call (`ERR_KH_WORDS`).

## [0.1.1] - 2026-11-27

### Fixed

- Khmer combining marks U+17B4..U+17D1, U+17D3 and U+17DD stay in their
  cluster, and a cluster-initial coeng binds to the following character.
- Runs of Khmer digits are kept as one token.
- `insertZwsp` no longer inserts ZWSP before closing signs, marks or coeng, and
  is idempotent.
- Options and word maps reject arrays, class instances, Proxies and other
  non-plain objects with `ERR_KH_*` errors, and never read inherited
  properties or array holes from prototypes.
- `Segmenter#addWords` returns the same `Segmenter` instance and leaves it
  unchanged when validation fails.

### Changed

- Requires Node.js `^20.16.0 || >=22.3.0`.

## [0.1.0] - 2026-11-27

### Added

- First release: `segment()`, the reusable `Segmenter` class (`segment`,
  `split`, `insertZwsp`, `addWords`) and `normalize()`.
- `bimm` (default) and `viterbi` segmentation modes over the embedded SIL
  Khmer Line Breaking Dictionary, with lossless tokens and UTF-16 offsets.
- Structured `ERR_KH_OPTIONS` and `ERR_KH_WORDS` errors.
- Prebuilt binaries for macOS x64/arm64, Linux glibc x64/arm64 and Windows
  x64.

[Unreleased]: https://github.com/BunhourLong/kh-lang/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/BunhourLong/kh-lang/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/BunhourLong/kh-lang/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/BunhourLong/kh-lang/tree/v0.1.0
