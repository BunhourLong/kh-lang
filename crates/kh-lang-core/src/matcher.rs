//! Dictionary matchers producing cluster-aligned token byte ranges.
//!
//! Both matchers take any string and return [`Range`]s of its **UTF-8 byte
//! offsets**, aligned to the grapheme-safe cluster boundaries of
//! [`crate::cluster`] — clustering is done once and clusters are the atomic
//! units of every match, so no token can ever split a stacked Khmer glyph.
//! Concatenating `text[r.start..r.end]` over the returned ranges (in order)
//! reproduces the input exactly; empty input yields no ranges.
//!
//! - [`bimm`]: bidirectional incremental/ maximal matching — a forward
//!   greedy pass and a backward greedy pass, then the path with fewer tokens
//!   wins; ties prefer the forward path (documented decision D4).
//! - [`viterbi`]: unigram HMM-lite dynamic program over the dictionary,
//!   `score(word) = ln(freq / Σfreq)` (f64 `ln`, with `freq <= 0` treated as
//!   `1` before taking the log so the log is finite). Candidates the
//!   dictionary does not cover get a small constant emission cost; because a
//!   single-cluster fallback edge always exists, every OOV character is
//!   *emitted* (never dropped).
//!
//! In both matchers, adjacent single-cluster tokens that matched no dictionary
//! word and start with a Khmer letter (`U+1780..=U+17B3`) are then joined into
//! one unknown-word token (`ឃ្ឈញ្ឈ`), after the path is chosen so the join
//! never changes which words win.
//!
//! Caller note: these matchers treat the whole string uniformly (the
//! segmenter task layers run classification on top); the public API contract
//! for this crate keeps them available for arbitrary input.

use std::ops::Range;

use crate::clusters;
use crate::dictionary::{DictView, Dictionary, TrieView};

/// Bidirectional incremental/maximal matching.
///
/// Runs a forward greedy longest-match pass and a backward greedy
/// longest-match pass, then keeps the path with fewer tokens; ties prefer
/// the forward path. Dictionary misses fall back to one cluster per token,
/// and adjacent unknown Khmer-letter clusters are then joined into one token.
///
/// # Examples
///
/// ```
/// use kh_lang_core::dictionary::Dictionary;
/// use kh_lang_core::matcher::bimm;
///
/// let ranges = bimm(Dictionary::embedded(), "ខ្ញុំស្រលាញ់ភ្នំពេញ");
/// assert_eq!(ranges.len(), 3);
/// ```
#[must_use]
pub fn bimm(dict: &Dictionary, text: &str) -> Vec<Range<usize>> {
    bimm_view(DictView::single(dict), text)
}

/// Unigram dynamic-programming matcher ("HMM-lite").
///
/// Every dictionary word spanning whole clusters scores
/// `ln(freq / Σfreq)`; an unseen (OOV) span gets the constant cost
/// `ln(1 / Σfreq) - 5.0` (the documented `OOV_PENALTY` constant). Because
/// `Σfreq >= 1` and the penalty is positive, any real dictionary word
/// (`freq >= 1`) outscores an OOV token spanning the same clusters. The DP
/// maximizes the total score and breaks ties toward the longer first token, so
/// results are deterministic; OOV text is never discarded, and adjacent
/// unknown Khmer-letter clusters come out as one token.
#[must_use]
pub fn viterbi(dict: &Dictionary, text: &str) -> Vec<Range<usize>> {
    viterbi_view(DictView::single(dict), text)
}

/// Penalty subtracted from the baseline OOV score `ln(1 / Σfreq)`.
///
/// The constant only has to be strictly positive so that every dictionary
/// word (whose score is at worst `ln(1 / Σfreq)` for `freq = 1`) beats an OOV
/// token covering the same clusters. `5.0` additionally keeps the DP from
/// building speculative multi-cluster OOV edges: one-cluster OOV edges win by
/// a wide margin (adjacent unknown clusters are joined only after the path is
/// chosen).
const OOV_PENALTY: f64 = 5.0;

/// Cluster boundary table: byte `starts[i]..ends[i]` for cluster `i`.
struct Bounds {
    starts: Vec<usize>,
    ends: Vec<usize>,
}

impl Bounds {
    fn collect(text: &str) -> Self {
        let mut starts = Vec::new();
        let mut ends = Vec::new();
        for cluster in clusters(text) {
            starts.push(cluster.byte_start);
            ends.push(cluster.byte_end);
        }
        Self { starts, ends }
    }

    /// Text of cluster `idx`.
    fn slice<'t>(&self, text: &'t str, idx: usize) -> Option<&'t str> {
        text.get(*self.starts.get(idx)?..*self.ends.get(idx)?)
    }

    /// Byte range covering clusters `from..to` (`to` exclusive).
    fn span(&self, from: usize, to: usize) -> Option<Range<usize>> {
        Some(*self.starts.get(from)?..*self.ends.get(to.checked_sub(1)?)?)
    }
}

/// [`bimm`] over a [`DictView`].
pub(crate) fn bimm_view(dict: DictView<'_>, text: &str) -> Vec<Range<usize>> {
    let (ranges, misses, _) = bimm_with_steps(dict, text);
    join_unknown(text, ranges, &misses)
}

/// Joins adjacent tokens that matched no dictionary word (`misses`: their
/// ascending indices; such tokens are single clusters) and start with a
/// Khmer letter (`U+1780..=U+17B3`) into one unknown-word token.
fn join_unknown(text: &str, ranges: Vec<Range<usize>>, misses: &[usize]) -> Vec<Range<usize>> {
    // Fast path: most text has no two adjacent misses.
    if !misses
        .windows(2)
        .any(|w| matches!(*w, [a, b] if a + 1 == b))
    {
        return ranges;
    }
    let mut out: Vec<Range<usize>> = Vec::with_capacity(ranges.len());
    let mut previous_unknown = false;
    for (i, range) in ranges.into_iter().enumerate() {
        let unknown = misses.binary_search(&i).is_ok()
            && text
                .get(range.clone())
                .is_some_and(|s| s.starts_with(|c| ('\u{1780}'..='\u{17B3}').contains(&c)));
        match out.last_mut() {
            Some(last) if previous_unknown && unknown => last.end = range.end,
            _ => out.push(range),
        }
        previous_unknown = unknown;
    }
    out
}

/// [`bimm`] tokens (before [`join_unknown`]), the ascending indices of those
/// that matched no dictionary word, and the number of cluster probes spent.
///
/// While both greedy passes are active they advance token by token, always
/// stepping the pass with fewer cluster probes so far, and stop as soon as
/// the winner is decided by token count (backward wins only with strictly
/// fewer tokens). Once one pass finishes, the other runs only while it can
/// still win or tie.
fn bimm_with_steps(dict: DictView<'_>, text: &str) -> (Vec<Range<usize>>, Vec<usize>, usize) {
    let cl = Bounds::collect(text);
    let n = cl.starts.len();
    if n == 0 {
        return (Vec::new(), Vec::new(), 0);
    }
    let mut fwd = ForwardPass {
        k: 0,
        out: Vec::new(),
        misses: Vec::new(),
        steps: 0,
    };
    let mut bwd = BackwardPass {
        j: n,
        out: Vec::new(),
        misses: Vec::new(),
        steps: 0,
    };
    loop {
        if fwd.done(n) {
            // Backward needs at least one more token, so it can no longer
            // finish with strictly fewer.
            if fwd.out.len() <= 2 || bwd.done() || bwd.out.len() + 1 >= fwd.out.len() {
                break;
            }
            bwd.step(dict.backward(), text, &cl);
        } else if bwd.done() {
            // Forward needs at least one more token: backward already wins.
            if fwd.out.len() >= bwd.out.len() {
                break;
            }
            fwd.step(dict.forward(), text, &cl);
        } else if bwd.steps < fwd.steps {
            bwd.step(dict.backward(), text, &cl);
        } else {
            fwd.step(dict.forward(), text, &cl);
        }
    }
    let total_steps = fwd.steps.saturating_add(bwd.steps);
    if bwd.done() && (!fwd.done(n) || bwd.out.len() < fwd.out.len()) {
        bwd.out.reverse();
        let last = bwd.out.len().saturating_sub(1);
        let misses = bwd.misses.iter().rev().map(|&i| last.saturating_sub(i));
        (bwd.out, misses.collect(), total_steps)
    } else {
        (fwd.out, fwd.misses, total_steps)
    }
}

/// Forward greedy longest match, one committed token per [`step`](Self::step).
struct ForwardPass {
    k: usize,
    out: Vec<Range<usize>>,
    /// Indices into `out` of tokens that matched no dictionary word.
    misses: Vec<usize>,
    steps: usize,
}

impl ForwardPass {
    fn done(&self, n: usize) -> bool {
        self.k >= n
    }

    /// Commits the longest word starting at `k`, else the single cluster.
    fn step(&mut self, trie: TrieView<'_>, text: &str, cl: &Bounds) {
        let n = cl.starts.len();
        let mut end = self.k + 1;
        let mut known = false;
        let mut cursor = trie.cursor();
        for j in self.k..n {
            self.steps = self.steps.saturating_add(1);
            let Some(piece) = cl.slice(text, j) else {
                break;
            };
            cursor = trie.advance(cursor, piece.chars());
            if !cursor.is_alive() {
                break;
            }
            if trie.freq_at(cursor).is_some() {
                end = j + 1;
                known = true;
            }
            if !trie.has_longer(cursor) {
                break;
            }
        }
        match cl.span(self.k, end) {
            Some(range) => {
                if !known {
                    self.misses.push(self.out.len());
                }
                self.out.push(range);
                self.k = end;
            }
            None => self.k = n,
        }
    }
}

/// Backward greedy longest match over the reversed-word trie, one committed
/// token per [`step`](Self::step); `out` is in reverse source order.
struct BackwardPass {
    j: usize,
    out: Vec<Range<usize>>,
    /// Indices into `out` of tokens that matched no dictionary word.
    misses: Vec<usize>,
    steps: usize,
}

impl BackwardPass {
    fn done(&self) -> bool {
        self.j == 0
    }

    /// Commits the longest word ending at `j`, else the single cluster.
    fn step(&mut self, trie: TrieView<'_>, text: &str, cl: &Bounds) {
        let Some(mut start) = self.j.checked_sub(1) else {
            return;
        };
        let mut known = false;
        let mut cursor = trie.cursor();
        for i in (0..self.j).rev() {
            self.steps = self.steps.saturating_add(1);
            let Some(piece) = cl.slice(text, i) else {
                break;
            };
            cursor = trie.advance(cursor, piece.chars().rev());
            if !cursor.is_alive() {
                break;
            }
            if trie.freq_at(cursor).is_some() {
                start = i;
                known = true;
            }
            if !trie.has_longer(cursor) {
                break;
            }
        }
        match cl.span(start, self.j) {
            Some(range) => {
                if !known {
                    self.misses.push(self.out.len());
                }
                self.out.push(range);
                self.j = start;
            }
            None => self.j = 0,
        }
    }
}

/// [`viterbi`] over a [`DictView`]: a DP over cluster boundaries, computed
/// right-to-left so ties can prefer the longer *first* token.
///
/// A candidate edge `k..j` scores `ln(freq / Σfreq) + best[j]`; an OOV
/// single-cluster edge scores `ln(1 / Σfreq) - OOV_PENALTY + best[j]`.
/// Candidates are visited shortest-first along a prefix-pruned trie walk; a
/// dictionary edge must strictly beat the OOV edge, and among dictionary
/// edges equal scores go to the longer token.
pub(crate) fn viterbi_view(dict: DictView<'_>, text: &str) -> Vec<Range<usize>> {
    let cl = Bounds::collect(text);
    let n = cl.starts.len();
    let log_total = dict.total_freq().max(1.0).ln();
    let oov_score = -log_total - OOV_PENALTY;
    let trie = dict.forward();

    // best[k]: highest score covering clusters k..n; next[k]: its first edge
    // end if that edge is a dictionary word, else 0 (the OOV edge k..k + 1).
    let mut best = vec![f64::NEG_INFINITY; n + 1];
    let mut next = vec![0usize; n + 1];
    if let Some(last) = best.get_mut(n) {
        *last = 0.0;
    }
    let best_at = |best: &[f64], i: usize| best.get(i).copied().unwrap_or(f64::NEG_INFINITY);

    for k in (0..n).rev() {
        // OOV fallback: emit exactly cluster k.
        let mut best_score = oov_score + best_at(&best, k + 1);
        let mut best_j = k + 1;
        let mut has_dict_hit = false;

        let mut cursor = trie.cursor();
        for m in k..n {
            let Some(piece) = cl.slice(text, m) else {
                break;
            };
            cursor = trie.advance(cursor, piece.chars());
            if !cursor.is_alive() {
                break;
            }
            if let Some(freq) = trie.freq_at(cursor) {
                let score = (f64::from(freq.max(1)).ln() - log_total) + best_at(&best, m + 1);
                if score > best_score || (has_dict_hit && score == best_score) {
                    best_score = score;
                    best_j = m + 1;
                    has_dict_hit = true;
                }
            }
            if !trie.has_longer(cursor) {
                break;
            }
        }

        if let Some(slot) = best.get_mut(k) {
            *slot = best_score;
        }
        if let Some(slot) = next.get_mut(k) {
            *slot = if has_dict_hit { best_j } else { 0 };
        }
    }

    // Backtrack; a `next` that does not advance is the OOV edge.
    let mut out = Vec::with_capacity(n);
    let mut misses = Vec::new();
    let mut k = 0;
    while k < n {
        let word_end = next.get(k).copied().filter(|&j| j > k);
        let j = word_end.unwrap_or(k + 1);
        let Some(range) = cl.span(k, j) else {
            break;
        };
        if word_end.is_none() {
            misses.push(out.len());
        }
        out.push(range);
        k = j;
    }
    join_unknown(text, out, &misses)
}

#[cfg(test)]
mod tests {
    use std::ops::Range;

    use super::{OOV_PENALTY, bimm, bimm_view, viterbi, viterbi_view};
    use crate::cluster::clusters;
    use crate::dictionary::{DEFAULT_FREQ, DictView, Dictionary, DictionaryOverlay};

    fn spans<'a>(text: &'a str, ranges: &[Range<usize>]) -> Vec<&'a str> {
        ranges.iter().map(|r| &text[r.clone()]).collect()
    }

    /// Asserts the ranges are non-empty, contiguous, cover the whole input,
    /// and that slicing them reproduces `text` exactly.
    fn assert_lossless(text: &str, ranges: &[Range<usize>]) {
        let mut cursor = 0;
        for r in ranges {
            assert_eq!(r.start, cursor, "ranges must be contiguous: {ranges:?}");
            assert!(r.start < r.end, "empty range in {ranges:?}");
            assert!(r.end <= text.len(), "range past input end in {ranges:?}");
            cursor = r.end;
        }
        assert_eq!(cursor, text.len(), "ranges must cover the whole input");
        let flat: String = ranges.iter().map(|r| &text[r.clone()]).collect();
        assert_eq!(flat, text, "ranges must reproduce the input");
    }

    #[test]
    fn khanhont_sentence_is_two_to_four_tokens_in_both_modes() {
        let text = "ខ្ញុំស្រលាញ់ភ្នំពេញ";
        let dict = Dictionary::embedded();
        for ranges in [bimm(dict, text), viterbi(dict, text)] {
            assert!(
                (2..=4).contains(&ranges.len()),
                "expected 2-4 tokens, got {} ({:?})",
                ranges.len(),
                spans(text, &ranges)
            );
            assert_eq!(spans(text, &ranges), vec!["ខ្ញុំ", "ស្រលាញ់", "ភ្នំពេញ"]);
            assert_lossless(text, &ranges);
        }
    }

    #[test]
    fn oov_string_is_lossless_under_both_matchers() {
        // No multi-cluster dictionary word covers this string and `គ` is
        // itself a dictionary word, so both matchers emit cluster-sized
        // tokens (not one joined unknown token) without dropping anything.
        let text = "គគគគគ";
        let dict = Dictionary::embedded();
        let cluster_count = clusters(text).count();
        for ranges in [bimm(dict, text), viterbi(dict, text)] {
            assert_eq!(ranges.len(), cluster_count);
            assert_lossless(text, &ranges);
        }
    }

    #[test]
    fn mixed_scripts_emoji_and_trailing_coeng_are_lossless() {
        let dict = Dictionary::embedded();
        // Digits, ZWSP, emoji, a full Khmer word and a dangling coeng.
        let text = "a\u{200B}ខ្ញុំ🙂123ក្";
        for ranges in [bimm(dict, text), viterbi(dict, text)] {
            assert_lossless(text, &ranges);
        }
    }

    #[test]
    fn welcome_sentence_both_matchers_agree_on_dictionary_compounds() {
        // All three outputs are dictionary words: សូមស្វាគមន៍ (46),
        // មកកាន់ (69), ប្រទេសកម្ពុជា (577). Three tokens is the correct
        // segmentation here — do not force a higher count.
        let text = "សូមស្វាគមន៍មកកាន់ប្រទេសកម្ពុជា";
        let dict = Dictionary::embedded();
        let viterbi_ranges = viterbi(dict, text);
        let bimm_ranges = bimm(dict, text);
        let expected = ["សូមស្វាគមន៍", "មកកាន់", "ប្រទេសកម្ពុជា"];
        assert_eq!(spans(text, &viterbi_ranges), expected);
        assert_eq!(bimm_ranges, viterbi_ranges);
        assert_lossless(text, &viterbi_ranges);
    }

    #[test]
    fn both_matchers_are_deterministic() {
        let dict = Dictionary::embedded();
        for text in ["ខ្ញុំស្រលាញ់ភ្នំពេញ", "សូមស្វាគមន៍មកកាន់ប្រទេសកម្ពុជា", "គគគគគ", "abc ខ្ញុំ 123"]
        {
            assert_eq!(bimm(dict, text), bimm(dict, text));
            assert_eq!(viterbi(dict, text), viterbi(dict, text));
        }
    }

    #[test]
    fn empty_input_yields_no_ranges() {
        let dict = Dictionary::embedded();
        assert!(bimm(dict, "").is_empty());
        assert!(viterbi(dict, "").is_empty());
    }

    #[test]
    fn ranges_align_to_cluster_boundaries() {
        // Every range must coincide with a cluster offset pair.
        let text = "abcខ្ញុំស្រលាញ់ភ្នំពេញx";
        let dict = Dictionary::embedded();
        let edges: Vec<usize> = clusters(text)
            .flat_map(|c| [c.byte_start, c.byte_end])
            .collect();
        for mode in [bimm(dict, text), viterbi(dict, text)] {
            assert_lossless(text, &mode);
            for r in mode {
                assert!(r.start < r.end);
                assert!(
                    edges.contains(&r.start),
                    "start {} not a cluster edge",
                    r.start
                );
                assert!(edges.contains(&r.end), "end {} not a cluster edge", r.end);
            }
        }
    }

    /// Brute-force reference: every cluster span is looked up whole.
    fn reference(
        lookup: &dyn Fn(&str) -> Option<u32>,
        total: f64,
        text: &str,
    ) -> (Vec<Range<usize>>, Vec<Range<usize>>) {
        let cl: Vec<Range<usize>> = clusters(text).map(|c| c.byte_start..c.byte_end).collect();
        let n = cl.len();
        let span = |a: usize, b: usize| cl[a].start..cl[b - 1].end;

        let mut forward = Vec::new();
        let mut k = 0;
        while k < n {
            let end = (k + 1..=n)
                .rev()
                .find(|&j| lookup(&text[span(k, j)]).is_some())
                .unwrap_or(k + 1);
            forward.push(span(k, end));
            k = end;
        }
        let mut backward = Vec::new();
        let mut j = n;
        while j > 0 {
            let start = (0..j)
                .find(|&i| lookup(&text[span(i, j)]).is_some())
                .unwrap_or(j - 1);
            backward.push(span(start, j));
            j = start;
        }
        backward.reverse();
        let bimm = if backward.len() < forward.len() {
            backward
        } else {
            forward
        };

        let log_total = total.max(1.0).ln();
        let mut best = vec![f64::NEG_INFINITY; n + 1];
        let mut next = vec![0; n + 1];
        best[n] = 0.0;
        for k in (0..n).rev() {
            let mut best_score = -log_total - OOV_PENALTY + best[k + 1];
            let mut best_j = k + 1;
            for j in (k + 1..=n).rev() {
                if let Some(freq) = lookup(&text[span(k, j)]) {
                    let score = f64::from(freq.max(1)).ln() - log_total + best[j];
                    if score > best_score {
                        best_score = score;
                        best_j = j;
                    }
                }
            }
            best[k] = best_score;
            next[k] = best_j;
        }
        let mut vit = Vec::new();
        let mut k = 0;
        while k < n {
            vit.push(span(k, next[k]));
            k = next[k];
        }
        // Join adjacent non-dictionary tokens that start with a Khmer letter.
        let join = |tokens: Vec<Range<usize>>| {
            let unknown = |r: &Range<usize>| {
                lookup(&text[r.clone()]).is_none()
                    && ('\u{1780}'..='\u{17B3}').contains(&text[r.clone()].chars().next().unwrap())
            };
            let mut out: Vec<Range<usize>> = Vec::new();
            let mut previous_unknown = false;
            for r in tokens {
                let is_unknown = unknown(&r);
                match out.last_mut() {
                    Some(last) if previous_unknown && is_unknown => last.end = r.end,
                    _ => out.push(r),
                }
                previous_unknown = is_unknown;
            }
            out
        };
        (join(bimm), join(vit))
    }

    const CASES: &[&str] = &[
        "",
        "ក",
        "កខគ",
        "កខគឃងច",
        "ខគឃកខគឃ",
        "កកកកកក",
        "ចឆជកខ",
        "ក្ខគាខ",
        "ឝឞឣ",
        "ឝឞឝឞ",
        "ខ្ញុំស្រលាញ់ភ្នំពេញ",
        "សូមស្វាគមន៍មកកាន់ប្រទេសកម្ពុជា",
    ];

    #[test]
    fn prefix_pruned_matchers_equal_brute_force() {
        let dicts = [
            Dictionary::new(),
            Dictionary::from_text("ក\t5\nកខ\t1\nកខគ\t2\nខគ\t9\nខគឃ\t3\nឃង\t4\nគឃងច\t1\n"),
            // Ties: "កខ" == "ក"+"ខ" in score; zero frequencies count as 1.
            Dictionary::from_text("ក\t2\nខ\t2\nកខ\t4\nគ\t0\nខគ\t0\nកកក\t1\n"),
            // Exact viterbi ties: 10*10/100 == 1 and 70*70/2450 == 2.
            Dictionary::from_text("ក\t10\nខ\t10\nកខ\t1\nឃ\t79\n"),
            Dictionary::from_text("ឝ\t70\nឞ\t70\nឝឞ\t2\nឤ\t2308\n"),
            // Backward wins on "កខគឃងច" ([ក, ខគឃ, ង, ច]) with adjacent misses.
            Dictionary::from_text("កខ\t1\nខគឃ\t1\n"),
        ];
        for dict in dicts.iter().chain(std::iter::once(Dictionary::embedded())) {
            for &text in CASES {
                let (b, v) = reference(&|w| dict.freq(w), dict.total_freq(), text);
                assert_eq!(bimm(dict, text), b, "bimm {text}");
                assert_eq!(viterbi(dict, text), v, "viterbi {text}");
            }
        }
    }

    #[test]
    fn overlay_matchers_equal_brute_force_on_merged_dictionary() {
        let base = Dictionary::embedded();
        let words: &[(&str, u32)] = &[
            ("ខ្ញុំស្រ", 90_000),      // extends an embedded prefix
            ("ខ្ញុំស្រលាញ់ភ្នំ", 5),       // extends past an embedded word
            ("ភ្នំពេញ", 1),          // overrides an embedded word down
            ("ស្រលាញ់", 1_000_000), // overrides an embedded word up
            ("ស្រលាញ់", 3),         // ...then again
            ("កខគ", 0),
            ("ខគឃ", 7),
        ];
        let mut overlay = DictionaryOverlay::default();
        let mut merged = base.clone();
        for &(word, freq) in words {
            overlay.insert(base, word, freq);
            merged.insert(word, freq);
            let view = overlay.view(base);
            assert_eq!(view.total_freq(), merged.total_freq());
            for &text in CASES {
                let (b, v) = reference(&|w| merged.freq(w), merged.total_freq(), text);
                assert_eq!(bimm_view(view, text), b, "bimm {text} after {word}");
                assert_eq!(viterbi_view(view, text), v, "viterbi {text} after {word}");
            }
        }
    }

    #[test]
    #[allow(
        clippy::single_range_in_vec_init,
        reason = "a one-token result is a Vec holding one range"
    )]
    fn bimm_jumps_past_long_words_in_both_directions() {
        let long = "ក".repeat(16_000);
        let mut custom = Dictionary::new();
        custom.add(&long);
        let mut overlay = DictionaryOverlay::default();
        overlay.insert(Dictionary::embedded(), &long, DEFAULT_FREQ);
        let mut merged = Dictionary::embedded().clone();
        merged.add(&long);
        // Backward takes "គ" then "កខ", then re-walks the long suffix at
        // every boundary; forward finishes in three tokens.
        let mut reverse_trap = custom.clone();
        reverse_trap.add("កខ");

        let tail = format!("{long}ខគ");
        let head = format!("ខគ{long}");
        let n = long.len();
        let views = [
            ("custom", DictView::single(&custom)),
            ("overlay", overlay.view(Dictionary::embedded())),
            ("merged", DictView::single(&merged)),
        ];
        let mut cases = Vec::new();
        for (name, view) in views {
            cases.push((name, "long", view, long.as_str(), vec![0..n]));
            let three_tail = vec![0..n, n..n + 3, n + 3..n + 6];
            cases.push((name, "tail", view, tail.as_str(), three_tail));
            let three_head = vec![0..3, 3..6, 6..n + 6];
            cases.push((name, "head", view, head.as_str(), three_head));
        }
        let trap = DictView::single(&reverse_trap);
        cases.push((
            "custom",
            "reverse trap",
            trap,
            tail.as_str(),
            vec![0..n, n..n + 3, n + 3..n + 6],
        ));

        for (name, label, view, text, expected) in cases {
            let clusters = clusters(text).count();
            let (ranges, _, steps) = super::bimm_with_steps(view, text);
            assert_eq!(ranges, expected, "{name} {label}");
            assert!(steps <= 4 * clusters, "{name} {label}: {steps} steps");
        }
    }
}
