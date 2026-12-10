# kh-lang-core

Pure-Rust Khmer text segmentation with **zero dependencies**: dictionary-based
word segmentation (bidirectional maximal matching or Viterbi), grapheme-safe
Khmer clusters, lossless sentence splitting, Khmer/ASCII digit conversion and
ZWSP insertion for display. The SIL Khmer dictionary (33,895 entries) is
embedded, so there is nothing to download or configure.

It is the core of the [`kh-lang`](https://www.npmjs.com/package/kh-lang)
Node.js package.

```rust
use kh_lang_core::{Segmenter, clusters, khmer_digits_to_ascii, split_sentences};

let words: Vec<String> = Segmenter::new()
    .segment("ខ្ញុំស្រលាញ់ភ្នំពេញ")
    .into_iter()
    .map(|token| token.text)
    .collect();
assert_eq!(words, ["ខ្ញុំ", "ស្រលាញ់", "ភ្នំពេញ"]);

assert_eq!(clusters("ខ្ញុំ").count(), 1);
assert_eq!(split_sentences("ក។ ខ៕"), ["ក។ ", "ខ៕"]);
assert_eq!(khmer_digits_to_ascii("២០២៦"), "2026");
```

Segmentation is lossless: tokens, clusters and sentences always concatenate
back to the input. Token offsets are UTF-16 code units (for JavaScript
interop); cluster offsets are UTF-8 byte offsets.

Minimum supported Rust version: 1.88.

## License

MIT (see [`LICENSE`](LICENSE)). The embedded dictionary comes from the SIL Khmer Line Breaking Dictionary
(`khmerlbdict`) and is used under the MIT license; see
[`licenses/khmerlbdict-LICENSE`](licenses/khmerlbdict-LICENSE).
