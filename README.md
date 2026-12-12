# kh-lang

[![CI](https://github.com/BunhourLong/kh-lang/actions/workflows/ci.yml/badge.svg)](https://github.com/BunhourLong/kh-lang/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/kh-lang.svg)](https://www.npmjs.com/package/kh-lang)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![SLSA provenance](https://img.shields.io/badge/SLSA_provenance-npm-brightgreen.svg)](https://www.npmjs.com/package/kh-lang)

Khmer word segmentation for Node.js, powered by a pure-Rust core.

`kh-lang` splits Khmer text into words without losing characters: for
well-formed JavaScript strings, concatenating the returned tokens reproduces the
input exactly. It ships with the SIL Khmer Line Breaking Dictionary and exposes
one function, a reusable `Segmenter` class, and a small normalizer.

## Install

```sh
npm install kh-lang
```

Requires Node.js 20.16+ (or 22.3+ / 24+). The package is a native addon built with
[napi-rs](https://napi.rs/). Prebuilt binaries ship for macOS (x64/arm64),
Linux glibc (x64/arm64), Linux musl such as Alpine (x64/arm64), and Windows
(x64/arm64) as platform packages (`kh-lang-<platform>`) that npm installs
automatically through `optionalDependencies`. Every other platform needs a
local Rust toolchain; see
[Build from source](#build-from-source).

## Quick start

```js
import { segment } from 'kh-lang'

console.log(segment('ខ្ញុំស្រលាញ់ភ្នំពេញ'))
// [ 'ខ្ញុំ', 'ស្រលាញ់', 'ភ្នំពេញ' ]
```

CommonJS works too:

```js
const { segment, Segmenter, normalize } = require('kh-lang')
```

## API

### `segment(text, options?)`

Returns `string[]`: the token texts, in order. `options.mode` is `'bimm'`
(default) or `'viterbi'`; the exported `SegmentMode` object holds the same
strings (`SegmentMode.Viterbi === 'viterbi'`).

```js
segment('ខ្ញុំស្រលាញ់ភ្នំពេញ', { mode: 'viterbi' })
segment('ខ្ញុំស្រលាញ់ភ្នំពេញ', { mode: SegmentMode.Viterbi })
```

### `new Segmenter(options?)`

Creates a reusable segmenter.

```js
const segmenter = new Segmenter({
  mode: 'bimm',
  dictionary: ['ស្រលាញ់ភ្នំពេញ'],
})
```

- `mode` — `'bimm'` (default) or `'viterbi'`.
- `dictionary` — custom words as `string[]`, or as `Record<string, number>`
  mapping each word to a frequency. Custom words are **additive**: they layer on
  top of the embedded dictionary and never replace it.

Methods:

- `.segment(text)` — returns `Token[]`.
- `.split(text)` — alias for `.segment(text)`.
- `.insertZwsp(text)` — returns text with U+200B ZWSP between adjacent Khmer
  words. Existing ZWSP are preserved; removing the inserted ZWSP restores the
  input.
- `.addWords(words)` — adds words (array or frequency map) to the receiver in
  place and returns `this` (the same `Segmenter` instance) so calls can chain.
  If validation fails it throws and leaves the receiver unchanged.

A `Token` has three fields:

```ts
interface Token {
  text: string  // exact characters from the input
  start: number // UTF-16 code-unit offset of the first code unit
  end: number   // UTF-16 code-unit offset one past the last code unit
}
```

Offsets are UTF-16 units, matching `String.prototype.slice` and
`String.prototype.length`. Tokens are contiguous, so
`text.slice(tokens[0].start, tokens.at(-1).end) === text`.

### Losslessness and malformed input

For well-formed JavaScript strings, `segment`, `Segmenter#segment`,
`Segmenter#split`, `insertZwsp`, `clusters` and `splitSentences` are lossless. Lone or unpaired UTF-16
surrogates are not representable in UTF-8, so the napi-rs string conversion
replaces them with U+FFFD before the Rust core sees them; those code units come
back as U+FFFD instead of the original value. The library never panics or
aborts the process on arbitrary input, including invalid or truncated UTF-16.

### `normalize(text)`

Removes U+200B ZWSP and U+FEFF BOM only. Every other character, including Khmer
combining marks, is preserved unchanged and never reordered.

```js
normalize('ខ្ញុំ\u200Bស្រលាញ់') // 'ខ្ញុំស្រលាញ់'
```

### `clusters(text)`

Returns `string[]`: grapheme-safe Khmer clusters. A coeng (U+17D2) binds to the
Khmer letter (U+1780–U+17B3) after it, while combining marks and the joiners
ZWNJ (U+200C) and ZWJ (U+200D) attach to the cluster before them, so a stacked
glyph is never split. Every other character (Latin, digits, whitespace,
emoji, ZWSP) is its own cluster, one code point each, so a multi-code-point
emoji comes back as several clusters. `clusters(text).join('') === text`.

```js
clusters('ស្ត្រី abc') // [ 'ស្ត្រី', ' ', 'a', 'b', 'c' ]
```

### `splitSentences(text)`

Returns `string[]`: the sentences of `text`. Joining them reproduces `text`, no
sentence is empty, and `''` returns `[]`.

- A terminator run is a maximal run of `។` (U+17D4), `៕` (U+17D5), `.`, `!`
  and `?`.
- Closing quotes and brackets (`"` `'` `)` `]` `”` `’` `»`) directly after the
  run stay with the sentence.
- A run containing `។` or `៕` always ends a sentence. A run of only ASCII
  `.` `!` `?` ends one only when it (plus any closers) is followed by
  whitespace, U+200B ZWSP, the end of the text, or a Khmer character
  (U+1780–U+17FF, U+19E0–U+19FF) other than a Khmer digit (U+17E0–U+17E9). So
  `អ្វី?ខ្ញុំ` splits, while `3.14`, `១២.៥០`, `U.S.A` and `example.com` stay
  intact.
- Whitespace and ZWSP after the end attach to the preceding sentence.

Limitation: `។` always ends a sentence, so the abbreviation `ល។` ("etc.")
splits mid-sentence. It is not special-cased because ordinary words such as
`ពេល` also end in `ល` before a real sentence end.

```js
splitSentences('ខ្ញុំទៅផ្សារ។ Pi is 3.14! Yes')
// [ 'ខ្ញុំទៅផ្សារ។ ', 'Pi is 3.14! ', 'Yes' ]
```

### `khmerDigitsToAscii(text)` / `asciiDigitsToKhmer(text)`

Convert Khmer digits `០`–`៩` (U+17E0–U+17E9) to ASCII `0`–`9` and back. Every
other character is unchanged.

```js
khmerDigitsToAscii('ឆ្នាំ ២០២៦') // 'ឆ្នាំ 2026'
asciiDigitsToKhmer('ឆ្នាំ 2026') // 'ឆ្នាំ ២០២៦'
```

Like the other string APIs, these replace lone UTF-16 surrogates with U+FFFD
(see [Losslessness and malformed input](#losslessness-and-malformed-input)).

### Module resolution

`package.json` declares an `exports` map, so `import` (ESM), `require` (CJS)
and TypeScript with `moduleResolution` `NodeNext`, `Node16` or `Bundler` all
resolve the same entry point and types. Only `kh-lang` and
`kh-lang/package.json` are importable; deep imports such as `kh-lang/index.js`
throw `ERR_PACKAGE_PATH_NOT_EXPORTED`.

### Errors

Inputs are validated in Rust. Invalid values throw an error with a stable
`code`:

- `ERR_KH_INPUT` (`TypeError`) — a text argument that is not a primitive
  string, including `null`, `undefined`, a missing argument and boxed
  `new String(...)` objects. Objects are never coerced, so no `toString` or
  `valueOf` runs.
- `ERR_KH_OPTIONS` (`Error`) — unknown mode or malformed options.
- `ERR_KH_WORDS` (`Error`) — empty/whitespace-only word, a word longer than 256
  characters (Unicode code points), a word containing tab, CR, or LF, a
  non-finite, non-positive, or out-of-range frequency, or more than 100,000
  custom words or 1,000,000 custom-word characters in total for one
  `Segmenter` (constructor and every `.addWords()` call combined; re-adding
  a word counts again).

## Modes

- **`bimm`** (default, deterministic) — bidirectional maximal matching against
  the embedded dictionary.
- **`viterbi`** — dynamic programming over dictionary frequencies; it can prefer
  a more probable split when several valid segmentations exist.

For well-formed strings both modes are lossless and treat Latin, digits,
whitespace, punctuation, and other non-Khmer runs as single tokens. Both modes
also keep these as one token each:

- Khmer-digit numbers with single `:` `,` `.` `/` separators between digits,
  like ASCII numbers: `៧:៣០`, `៥,៥០០`, `១៨/០២/២០២៦`.
- Dotted abbreviations that start a Khmer stretch: `ឧ.`, `ស.ម.`, `ប.ស.ស.`.
  A period after a longer Khmer stretch (`ផ្សារ.`) stays separate. Limits: an
  abbreviation glued to the word before it is only partly kept (`ឆ្នាំព.ស.`
  gives `ឆ្នាំ`, `ព`, `.`, `ស.`), and a one-cluster Khmer word just before an
  ASCII period, at the start of the text or after a non-Khmer character,
  counts as one (`អត់ ទេ.` gives `ទេ.`).
- `។ល។` ("etc."), unless a custom word that contains `។` (such as `ល។`)
  matches across it.
- Unknown words: adjacent grapheme clusters that start with a Khmer letter
  but are not dictionary words (`ឃ្ឈញ្ឈ`). One-letter dictionary words such as
  `គ` still split (`គគ` gives `គ`, `គ`); add a custom word to keep a name whole.

```js
segment('៧:៣០ ប.ស.ស. ។ល។') // [ '៧:៣០', ' ', 'ប.ស.ស.', ' ', '។ល។' ]
```

## Custom words

Custom words are additive in both the constructor and `.addWords()`:

```js
import { Segmenter } from 'kh-lang'

const segmenter = new Segmenter()
  .addWords(['ស្រលាញ់ភ្នំពេញ'])
  .addWords({ 'ភ្នំពេញខ្ញុំ': 25000 })

segmenter.segment('ស្រលាញ់ភ្នំពេញ').map((token) => token.text)
// [ 'ស្រលាញ់ភ្នំពេញ' ]
```

The embedded dictionary still works after adding custom words.

## How does kh-lang compare with `Intl.Segmenter`?

Node’s built-in `Intl.Segmenter` scored highest on news. Use kh-lang if you
need custom words or want to keep numbers like `៧:៣០` and abbreviations like
`ប.ស.ស.` intact. Both modes keep those examples whole. For `ព្រឹកនេះ`, only
`bimm` keeps one token. Both `viterbi` and `Intl.Segmenter` split it into
`ព្រឹក` and `នេះ`.

Word-boundary F1 (higher is better), measured 2026-12-13 on Node.js v26.13.0,
ICU 78.3, with `new Intl.Segmenter('km', { granularity: 'word' })`.

| Fixture | `bimm` | `viterbi` | `Intl.Segmenter` |
| --- | ---: | ---: | ---: |
| gold-100 | 0.9449 | 0.9845 | 0.9485 |
| real-khmer | 0.9594 | 0.9739 | 0.8746 |
| real-khmer / news | 0.9434 | 0.9533 | 0.9630 |
| real-khmer / chat | 0.9116 | 0.9404 | 0.8933 |
| real-khmer / tech | 0.9891 | 0.9947 | 0.8756 |
| real-khmer / numbers | 0.9778 | 0.9778 | 0.7640 |
| real-khmer / abbreviations | 0.9658 | 0.9925 | 0.8657 |

Compare scores within each row. [gold-100](test/fixtures/gold-100.mjs) uses
words from kh-lang’s dictionary. The 60 original sentences in
[real-khmer](test/fixtures/real-khmer.mjs) follow kh-lang’s conventions for
spaces, punctuation and numbers, and helped shape its dictionary supplement.
Both fixtures count every internal token boundary, including those around spaces.

Run `npm run build && node bench/compare.mjs` to reproduce the table.
`npm test` checks losslessness and reports F1 by genre for both kh-lang modes.

## Benchmarks

Measured on an Apple M5 (10 cores, 16 GB), macOS 26.6.2, Node.js v26.13.0,
rustc 1.99.1. The input is the 100 sentences of `test/fixtures/gold-100.mjs`
joined with spaces (6,165 UTF-8 bytes). Each figure is the median of 11 samples
after a warm-up; ranges span three runs on a lightly loaded machine. Results
vary with system load and core scheduling, so compare runs on the same machine.
Node.js numbers include the N-API string and array conversion. The Node.js
segmentation rows call the top-level `segment()`, which parses options and
builds a segmenter on every call; the Rust rows reuse one `Segmenter`.
Instantiation rows are warm (the embedded dictionary is already loaded), and
their 100 custom words are the 100 corpus sentences added as dictionary entries.

| Case | Node.js addon | Rust core |
| --- | --- | --- |
| Segment corpus, `bimm` | 123–126 µs (49–50 MB/s) | 80–83 µs (74–77 MB/s) |
| Segment corpus, `viterbi` | 129–130 µs (47–48 MB/s) | 81 µs (76 MB/s) |
| Default instantiation | 0.64–0.66 µs | 0.5–0.7 ns |
| Instantiation with 100 custom entries | 108–111 µs | 77–84 µs |
| `new Segmenter().addWords(100 entries)` | 104–108 µs | — |

The release profile (LTO, one codegen unit, stripped symbols) shrinks the
darwin-arm64 addon from 1,611,568 to 1,343,296 bytes.

Reproduce:

```sh
npm run build            # release addon; bench.mjs refuses a debug build
node bench/bench.mjs     # Node.js addon
cargo bench --bench core # Rust core
```

## Build from source

Prerequisites: Node.js 20+, npm, and a stable Rust toolchain with `rustfmt` and
`clippy`.

```sh
git clone https://github.com/BunhourLong/kh-lang.git
cd kh-lang
npm ci
npm run build   # release addon
npm test        # builds a debug addon and runs the node:test suite
```

For development, `npm run build:debug` builds without optimizations. The core
crate lives in `crates/kh-lang-core` and has no external dependencies; the
napi-rs glue is in `src/index.rs`.

From the repository root, run `bash scripts/fetch-dict.sh` to fetch the pinned
SIL sources into `scripts/data-source/` and rebuild the embedded dictionary with
the [kh-lang supplement](crates/kh-lang-core/data/supplement.txt); after that,
`node scripts/build-dict.mjs` rebuilds it offline.

## ភាសាខ្មែរ

`kh-lang` គឺជាបណ្ណាល័យបំបែកពាក្យខ្មែរសម្រាប់ Node.js ដែលសរសេរដោយ Rust។
វាប្រើវចនានុក្រមខ្មែរដែលបានបញ្ចូលមកជាមួយ ដើម្បីបំបែកប្រយោគជាពាក្យ
ដោយមិនបាត់តួអក្សរណាមួយឡើយ សម្រាប់ខ្សែអក្សរ UTF-16 ដែលត្រឹមត្រូវ។

```js
import { segment } from 'kh-lang'

const text = 'ខ្ញុំស្រលាញ់ភ្នំពេញ'
console.log(segment(text))
// [ 'ខ្ញុំ', 'ស្រលាញ់', 'ភ្នំពេញ' ]
```

លទ្ធផលដែលបានត្រឡប់មកវិញ គឺជាបញ្ជីពាក្យដែលនៅជាប់គ្នា។ ប្រសិនបើអ្នក
បញ្ចូលពាក្យទាំងអស់គ្នាវិញ អ្នកនឹងទទួលបានអត្ថបទដើមដូចដើម។ អ្នកក៏អាច
ប្រើ `Segmenter` ដើម្បីបន្ថែមពាក្យថ្មីៗ និងជ្រើសរើសរបៀបបំបែក `viterbi`
បានផងដែរ។

## Changelog, contributing and security

See [CHANGELOG.md](CHANGELOG.md) for release notes and
[CONTRIBUTING.md](CONTRIBUTING.md) to contribute. Report vulnerabilities
privately as described in [SECURITY.md](SECURITY.md).

## License

MIT © 2026 BunhourLong. See [LICENSE](LICENSE).

The embedded dictionary uses the SIL Khmer Line Breaking Dictionary
(`khmerlbdict`) under its
[MIT license](crates/kh-lang-core/licenses/khmerlbdict-LICENSE). The kh-lang
supplement is project-owned and covered by the project's [MIT license](LICENSE).
