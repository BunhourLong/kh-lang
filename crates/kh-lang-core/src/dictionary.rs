//! A frequency-annotated word dictionary for Khmer segmentation.
//!
//! [`Dictionary`] maps a word (`&str`) to its frequency (`u32`). The embedded
//! dictionary ([`Dictionary::embedded`]) is built from `data/khmer.lbdict.txt`
//! (SIL Khmer dictionary data, MIT — see `licenses/`), embedded with
//! `include_str!` and parsed lazily into a process-wide singleton guarded by a
//! [`std::sync::OnceLock`] so repeated calls never re-parse 33k lines.
//!
//! # Parsing (`word\tfreq` lines)
//!
//! [`Dictionary::from_text`] is deliberately lenient — malformed input never
//! aborts, it just contributes fewer entries:
//!
//! - a line is `word`, optionally followed by a tab and a decimal frequency;
//! - a line with **no** frequency column, or with a column that does not parse
//!   as `u32`, receives the default frequency [`DEFAULT_FREQ`] (`10_000`) —
//!   e.g. trailing build-tool marker lines in pre-filtered dictionaries;
//! - only completely blank (or tab-only) lines are skipped;
//! - the upstream build pipeline strips entries containing ASCII or spaces, so
//!   such words are not filtered here (the parser stays lenient: a stray
//!   purely-ASCII line would simply be inserted as-is).
//!
//! Lookups ignore the joiners ZWNJ `U+200C` and ZWJ `U+200D`: they only
//! shape rendering and attach to the preceding cluster, so `ស្រលាញ់` also
//! matches `ស្រលាញ់` followed by a joiner, and words differing only in
//! joiners are one entry.
//!
//! Frequencies feed only the viterbi scorer, which compares log-probabilities
//! scaled by the total corpus size; see [`crate::matcher`].

use std::sync::OnceLock;

use crate::cluster::is_joiner;

/// Frequency assigned to dictionary lines that carry no usable frequency.
pub const DEFAULT_FREQ: u32 = 10_000;

/// One trie node: the frequency of the word ending here (if any) and its
/// children sorted by `char` for binary search.
#[derive(Debug, Clone, Default)]
struct TrieNode {
    freq: Option<u32>,
    children: Vec<(char, usize)>,
}

/// A `char`-keyed arena trie; node `0` is the root.
#[derive(Debug, Clone)]
struct Trie {
    nodes: Vec<TrieNode>,
}

impl Trie {
    fn new() -> Self {
        Self {
            nodes: vec![TrieNode::default()],
        }
    }

    /// Sets the frequency of the key spelled by `chars` (joiners skipped),
    /// returning the previous one.
    fn insert(&mut self, chars: impl Iterator<Item = char>, freq: u32) -> Option<u32> {
        if self.nodes.is_empty() {
            self.nodes.push(TrieNode::default());
        }
        let mut node = 0;
        for c in chars.filter(|&c| !is_joiner(c)) {
            let fresh = self.nodes.len();
            let current = self.nodes.get_mut(node)?;
            node = match current.children.binary_search_by_key(&c, |&(ch, _)| ch) {
                Ok(i) => current.children.get(i)?.1,
                Err(i) => {
                    current.children.insert(i, (c, fresh));
                    self.nodes.push(TrieNode::default());
                    fresh
                }
            };
        }
        self.nodes.get_mut(node)?.freq.replace(freq)
    }

    /// Walks `chars` (joiners skipped) from `node`; `None` when `node` is
    /// invalid or no key continues that way.
    fn advance(&self, mut node: usize, chars: impl Iterator<Item = char>) -> Option<usize> {
        self.nodes.get(node)?;
        for c in chars.filter(|&c| !is_joiner(c)) {
            let children = &self.nodes.get(node)?.children;
            let i = children.binary_search_by_key(&c, |&(ch, _)| ch).ok()?;
            node = children.get(i)?.1;
        }
        Some(node)
    }

    fn node_freq(&self, node: usize) -> Option<u32> {
        self.nodes.get(node).and_then(|n| n.freq)
    }

    fn node_has_children(&self, node: usize) -> bool {
        self.nodes.get(node).is_some_and(|n| !n.children.is_empty())
    }

    fn has_entries(&self) -> bool {
        self.nodes
            .first()
            .is_some_and(|root| root.freq.is_some() || !root.children.is_empty())
    }

    /// Structural equality via an explicit stack, so arbitrarily long keys
    /// cannot overflow the call stack. Children are sorted and keys are never
    /// deleted, so equal maps have identical shapes.
    fn eq_structure(&self, other: &Self) -> bool {
        let mut stack = vec![(0usize, 0usize)];
        while let Some((a, b)) = stack.pop() {
            let (a, b) = match (self.nodes.get(a), other.nodes.get(b)) {
                (Some(a), Some(b)) => (a, b),
                (None, None) => continue,
                _ => return false,
            };
            if a.freq != b.freq || a.children.len() != b.children.len() {
                return false;
            }
            for (&(ca, ia), &(cb, ib)) in a.children.iter().zip(&b.children) {
                if ca != cb {
                    return false;
                }
                stack.push((ia, ib));
            }
        }
        true
    }
}

/// A word → frequency map for segmentation.
///
/// Words live in two `char`-keyed tries — one spelled forwards, one
/// backwards — so matchers can extend a candidate span cluster by cluster in
/// either direction and stop as soon as no stored word fits. Lookups take
/// `&str` slices and never allocate.
#[derive(Debug, Clone)]
pub struct Dictionary {
    forward: Trie,
    backward: Trie,
    len: usize,
    total: u64,
}

impl Default for Dictionary {
    fn default() -> Self {
        Self::new()
    }
}

impl PartialEq for Dictionary {
    /// Two dictionaries are equal when they store the same words with the
    /// same frequencies, regardless of insertion order.
    fn eq(&self, other: &Self) -> bool {
        self.len == other.len
            && self.total == other.total
            && self.forward.eq_structure(&other.forward)
    }
}

impl Eq for Dictionary {}

impl Dictionary {
    /// A fresh, empty dictionary.
    #[must_use]
    pub fn new() -> Self {
        Self {
            forward: Trie::new(),
            backward: Trie::new(),
            len: 0,
            total: 0,
        }
    }

    /// The embedded `data/khmer.lbdict.txt` dictionary, parsed once lazily
    /// and shared process-wide.
    ///
    /// # Examples
    ///
    /// ```
    /// use kh_lang_core::dictionary::Dictionary;
    ///
    /// assert!(Dictionary::embedded().len() > 30_000);
    /// assert!(Dictionary::embedded().contains("ខ្ញុំ"));
    /// ```
    #[must_use]
    pub fn embedded() -> &'static Dictionary {
        static EMBEDDED: OnceLock<Dictionary> = OnceLock::new();
        EMBEDDED.get_or_init(|| Dictionary::from_text(include_str!("../data/khmer.lbdict.txt")))
    }

    /// Parses `word\tfreq` lines (see the [module docs](self) for the exact,
    /// lenient rules) into a new [`Dictionary`].
    #[must_use]
    pub fn from_text(text: &str) -> Dictionary {
        let mut dict = Dictionary::new();
        for line in text.lines() {
            // Trim only the end: a leading tab means "empty word column" and
            // must survive until `split_once` so the line can be skipped.
            let line = line.trim_end();
            if line.trim().is_empty() {
                continue;
            }
            let (word, freq) = match line.split_once('\t') {
                Some((word, freq)) => (word, freq.trim().parse::<u32>().ok()),
                None => (line, None),
            };
            let word = word.trim();
            if word.is_empty() {
                continue;
            }
            dict.insert(word, freq.unwrap_or(DEFAULT_FREQ));
        }
        dict
    }

    /// Inserts (or replaces) one word with the given frequency.
    ///
    /// Joiners (ZWNJ `U+200C`, ZWJ `U+200D`) are dropped from the key, so a
    /// joiner-only word stores the empty word and a joiner-spelled duplicate
    /// replaces the plain word. The frequency total used by the viterbi
    /// scorer is kept up to date automatically.
    pub fn insert(&mut self, word: &str, freq: u32) {
        self.backward.insert(word.chars().rev(), freq);
        match self.forward.insert(word.chars(), freq) {
            Some(prev) => {
                self.total = self
                    .total
                    .saturating_sub(u64::from(prev))
                    .saturating_add(u64::from(freq));
            }
            None => {
                self.len += 1;
                self.total = self.total.saturating_add(u64::from(freq));
            }
        }
    }

    /// Adds a word with the default frequency [`DEFAULT_FREQ`].
    pub fn add(&mut self, word: &str) {
        self.insert(word, DEFAULT_FREQ);
    }

    /// Adds every word with the default frequency.
    pub fn add_words(&mut self, words: &[&str]) {
        for &word in words {
            self.add(word);
        }
    }

    /// Returns `true` when `word` is in the dictionary.
    #[must_use]
    pub fn contains(&self, word: &str) -> bool {
        self.freq(word).is_some()
    }

    /// The frequency of `word`, or `None` when it is absent.
    #[must_use]
    pub fn freq(&self, word: &str) -> Option<u32> {
        self.forward
            .advance(0, word.chars())
            .and_then(|node| self.forward.node_freq(node))
    }

    /// Returns `true` when some stored word starts with `prefix` (including
    /// `prefix` itself), ignoring joiners. The empty (or joiner-only) prefix
    /// matches any non-empty dictionary.
    ///
    /// # Examples
    ///
    /// ```
    /// use kh_lang_core::dictionary::Dictionary;
    ///
    /// let mut dict = Dictionary::new();
    /// dict.add("ខ្ញុំ");
    /// assert!(dict.has_prefix("ខ្"));
    /// assert!(!dict.has_prefix("ក"));
    /// ```
    #[must_use]
    pub fn has_prefix(&self, prefix: &str) -> bool {
        !self.is_empty() && self.forward.advance(0, prefix.chars()).is_some()
    }

    /// Number of distinct words.
    #[must_use]
    pub fn len(&self) -> usize {
        self.len
    }

    /// Whether the dictionary has no words.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    /// Sum of all stored frequencies as `f64`, the corpus size used to turn
    /// frequencies into log-probabilities in [`crate::matcher`].
    ///
    /// The sum is saturating (it can never overflow) and clamped to at least
    /// `1.0`, so callers may take its logarithm unconditionally. An empty
    /// dictionary therefore reports `1.0`, not `0.0`.
    #[must_use]
    pub fn total_freq(&self) -> f64 {
        self.total.max(1) as f64
    }

    /// Raw saturating frequency sum (not clamped).
    pub(crate) fn total_raw(&self) -> u64 {
        self.total
    }
}

/// Custom words layered over a shared base [`Dictionary`] without copying it.
///
/// Overlay entries win over base entries; `replaced_base_total` tracks the
/// base frequencies they shadow so the combined total stays exact.
#[derive(Debug, Clone, Default)]
pub(crate) struct DictionaryOverlay {
    words: Dictionary,
    replaced_base_total: u64,
}

impl DictionaryOverlay {
    /// Inserts (or replaces) `word` on top of `base`.
    pub(crate) fn insert(&mut self, base: &Dictionary, word: &str, freq: u32) {
        if !self.words.contains(word)
            && let Some(base_freq) = base.freq(word)
        {
            self.replaced_base_total = self
                .replaced_base_total
                .saturating_add(u64::from(base_freq));
        }
        self.words.insert(word, freq);
    }

    /// A combined lookup view over `base` plus this overlay.
    pub(crate) fn view<'a>(&'a self, base: &'a Dictionary) -> DictView<'a> {
        let total = base
            .total_raw()
            .saturating_sub(self.replaced_base_total)
            .saturating_add(self.words.total_raw())
            .max(1) as f64;
        DictView {
            base,
            overlay: Some(&self.words),
            total_freq: total,
        }
    }
}

/// Read-only lookup over a base dictionary and an optional overlay.
#[derive(Clone, Copy)]
pub(crate) struct DictView<'a> {
    base: &'a Dictionary,
    overlay: Option<&'a Dictionary>,
    total_freq: f64,
}

impl<'a> DictView<'a> {
    /// A view over one dictionary.
    pub(crate) fn single(dict: &'a Dictionary) -> Self {
        Self {
            base: dict,
            overlay: None,
            total_freq: dict.total_freq(),
        }
    }

    /// Combined frequency total, clamped to at least `1.0`.
    pub(crate) fn total_freq(&self) -> f64 {
        self.total_freq
    }

    /// Words spelled forwards.
    pub(crate) fn forward(&self) -> TrieView<'a> {
        TrieView {
            base: &self.base.forward,
            overlay: self.overlay.map(|d| &d.forward),
        }
    }

    /// Words spelled backwards (walk with reversed `chars()`).
    pub(crate) fn backward(&self) -> TrieView<'a> {
        TrieView {
            base: &self.base.backward,
            overlay: self.overlay.map(|d| &d.backward),
        }
    }
}

/// One direction of a [`DictView`]: a base trie plus an optional overlay.
#[derive(Clone, Copy)]
pub(crate) struct TrieView<'a> {
    base: &'a Trie,
    overlay: Option<&'a Trie>,
}

impl TrieView<'_> {
    /// A cursor positioned at the empty prefix.
    pub(crate) fn cursor(&self) -> PrefixCursor {
        PrefixCursor {
            base: self.base.has_entries().then_some(0),
            overlay: self.overlay.filter(|t| t.has_entries()).map(|_| 0),
        }
    }

    /// Extends `cursor` by one cluster's `chars`. A joiner-only cluster (a
    /// joiner with nothing before it) is never part of a word.
    pub(crate) fn advance(
        &self,
        cursor: PrefixCursor,
        chars: impl Iterator<Item = char> + Clone,
    ) -> PrefixCursor {
        if chars.clone().all(is_joiner) {
            return PrefixCursor {
                base: None,
                overlay: None,
            };
        }
        PrefixCursor {
            base: cursor
                .base
                .and_then(|n| self.base.advance(n, chars.clone())),
            overlay: cursor
                .overlay
                .and_then(|n| self.overlay.and_then(|t| t.advance(n, chars))),
        }
    }

    /// Frequency of the word spelled by `cursor`; the overlay wins.
    pub(crate) fn freq_at(&self, cursor: PrefixCursor) -> Option<u32> {
        cursor
            .overlay
            .and_then(|n| self.overlay.and_then(|t| t.node_freq(n)))
            .or_else(|| cursor.base.and_then(|n| self.base.node_freq(n)))
    }

    /// Whether some word is strictly longer than the prefix at `cursor`.
    pub(crate) fn has_longer(&self, cursor: PrefixCursor) -> bool {
        cursor.base.is_some_and(|n| self.base.node_has_children(n))
            || cursor
                .overlay
                .is_some_and(|n| self.overlay.is_some_and(|t| t.node_has_children(n)))
    }
}

/// Position of a prefix walk in the base and overlay tries.
#[derive(Clone, Copy)]
pub(crate) struct PrefixCursor {
    base: Option<usize>,
    overlay: Option<usize>,
}

impl PrefixCursor {
    /// Whether any stored word still has the walked prefix.
    pub(crate) fn is_alive(&self) -> bool {
        self.base.is_some() || self.overlay.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::{DEFAULT_FREQ, Dictionary, DictionaryOverlay, Trie};

    #[test]
    fn new_is_empty() {
        let d = Dictionary::new();
        assert!(d.is_empty());
        assert_eq!(d.len(), 0);
        assert_eq!(d.total_freq(), 1.0);
    }

    #[test]
    fn inserts_and_lookups() {
        let mut d = Dictionary::new();
        d.insert("ខ្ញុំ", 30_168);
        assert!(d.contains("ខ្ញុំ"));
        assert_eq!(d.freq("ខ្ញុំ"), Some(30_168));
        assert!(!d.contains("យើង"));
        assert_eq!(d.freq("យើង"), None);
        // Replacing the frequency keeps totals consistent.
        d.insert("ខ្ញុំ", 10);
        assert_eq!(d.total_freq(), 10.0);
        d.add("យើង");
        assert_eq!(d.freq("យើង"), Some(DEFAULT_FREQ));
        assert_eq!(d.total_freq(), 10.0 + f64::from(DEFAULT_FREQ));
    }

    #[test]
    fn add_words_bulk() {
        let mut d = Dictionary::new();
        d.add_words(&["ក", "ខ្ញុំ", "abc"]);
        assert_eq!(d.len(), 3);
        assert!(d.contains("abc"));
    }

    #[test]
    fn parses_word_freq_lines() {
        let d = Dictionary::from_text("កា\t100\nខៃ\t2");
        assert_eq!(d.freq("កា"), Some(100));
        assert_eq!(d.freq("ខៃ"), Some(2));
        assert_eq!(d.total_freq(), 102.0);
    }

    #[test]
    fn lines_without_number_get_default_freq() {
        // No tab at all, and a tab with a non-numeric column: both get the
        // default frequency instead of aborting.
        let d = Dictionary::from_text("កំណត់\nខ្ញុំ\tnot-a-number\n");
        assert_eq!(d.freq("កំណត់"), Some(DEFAULT_FREQ));
        assert_eq!(d.freq("ខ្ញុំ"), Some(DEFAULT_FREQ));
        assert_eq!(d.len(), 2);
    }

    #[test]
    fn malformed_and_blank_lines_are_skipped() {
        let d = Dictionary::from_text("\n\t\t  \nកា\t7\n\trest\n  \n");
        assert_eq!(d.freq("កា"), Some(7));
        // A line whose word column is empty or blank never yields an entry.
        assert!(!d.contains("rest"));
        assert!(!d.contains("  "));
        assert_eq!(d.len(), 1);
    }

    #[test]
    fn crlf_is_handled() {
        let d = Dictionary::from_text("កា\t7\r\nខៃ\t3\r\n");
        assert_eq!(d.freq("កា"), Some(7));
        assert_eq!(d.freq("ខៃ"), Some(3));
        assert_eq!(d.len(), 2);
    }

    #[test]
    fn embedded_dictionary_is_loaded() {
        let d = Dictionary::embedded();
        assert!(d.len() > 30_000);
        for word in ["ខ្ញុំ", "ស្រលាញ់", "ភ្នំពេញ", "កម្ពុជា"]
        {
            assert!(d.contains(word), "missing {word}");
            assert!(d.freq(word).is_some_and(|f| f > 0));
        }
        assert_eq!(d.freq("ខ្ញុំ"), Some(30_168));
        assert_eq!(d.freq("ស្រលាញ់"), Some(557));
    }

    #[test]
    fn embedded_entries_have_no_joiners() {
        // Lookups skip joiners, so a joiner-spelled duplicate would silently
        // override the plain word's frequency. build-dict.mjs strips them.
        for line in include_str!("../data/khmer.lbdict.txt").lines() {
            assert!(!line.contains(['\u{200C}', '\u{200D}']), "{line:?}");
        }
        assert_eq!(Dictionary::embedded().freq("ពូជ"), Some(782));
    }

    #[test]
    fn lookups_ignore_joiners() {
        let mut d = Dictionary::new();
        d.insert("ក\u{200C}ខ", 5);
        assert_eq!(d.freq("កខ"), Some(5));
        assert_eq!(d.freq("ក\u{200D}ខ\u{200C}"), Some(5));
        d.insert("កខ", 7);
        assert_eq!((d.len(), d.freq("ក\u{200C}ខ")), (1, Some(7)));
        assert!(!d.contains("\u{200C}"));
    }

    #[test]
    fn embedded_returns_same_instance() {
        assert!(std::ptr::eq(Dictionary::embedded(), Dictionary::embedded()));
    }

    #[test]
    fn has_prefix_walks_the_trie() {
        let empty = Dictionary::new();
        assert!(!empty.has_prefix(""));
        assert!(!empty.has_prefix("ក"));

        let mut d = Dictionary::new();
        d.add("ខ្ញុំ");
        assert!(d.has_prefix(""));
        assert!(d.has_prefix("ខ"));
        assert!(d.has_prefix("ខ្ញ"));
        assert!(d.has_prefix("ខ្ញុំ"));
        assert!(!d.has_prefix("ខ្ញុំា"));
        assert!(!d.has_prefix("ក"));
    }

    #[test]
    fn empty_word_and_zero_freq_are_distinct_from_absent() {
        let mut d = Dictionary::new();
        assert_eq!(d.freq(""), None);
        d.insert("", 3);
        assert_eq!(d.freq(""), Some(3));
        d.insert("ក", 0);
        assert!(d.contains("ក"));
        assert_eq!(d.freq("ក"), Some(0));
        assert_eq!(d.len(), 2);
        assert_eq!(d.total_freq(), 3.0);
    }

    #[test]
    fn repeated_overrides_keep_totals_and_len() {
        let mut d = Dictionary::new();
        for freq in [5, 100, 1, 0, 42] {
            d.insert("កា", freq);
        }
        d.insert("ក", 8);
        assert_eq!(d.len(), 2);
        assert_eq!(d.freq("កា"), Some(42));
        assert_eq!(d.total_freq(), 50.0);
    }

    #[test]
    fn equality_is_order_independent_and_value_sensitive() {
        let a = Dictionary::from_text("ក\t1\nកា\t2\nខ\t3\n");
        let b = Dictionary::from_text("ខ\t3\nកា\t2\nក\t1\n");
        assert_eq!(a, b);
        assert_eq!(a, a.clone());
        assert_ne!(a, Dictionary::from_text("ក\t1\nកា\t3\nខ\t2\n"));
        assert_ne!(a, Dictionary::from_text("ក\t1\nកិ\t2\nខ\t3\n"));
        assert_ne!(a, Dictionary::from_text("ក\t1\nកា\t2\n"));
        assert_eq!(Dictionary::new(), Dictionary::default());
        // Deep words compare without recursion.
        let long = "ក".repeat(100_000);
        let mut x = Dictionary::new();
        let mut y = Dictionary::new();
        x.add(&long);
        y.add(&long);
        assert_eq!(x, y);
    }

    #[test]
    fn overlay_total_matches_a_merged_copy() {
        let base = Dictionary::from_text("ក\t10\nកា\t20\nខ\t30\n");
        let mut overlay = DictionaryOverlay::default();
        let mut merged = base.clone();
        for (word, freq) in [
            ("គ", 7),
            ("កា", 1),
            ("កា", 500),
            ("ក", 10),
            ("គ", 2),
            ("ខ", 0),
        ] {
            overlay.insert(&base, word, freq);
            merged.insert(word, freq);
            let view = overlay.view(&base);
            assert_eq!(
                view.total_freq(),
                merged.total_freq(),
                "after {word}={freq}"
            );
            for w in ["ក", "កា", "ខ", "គ", "ឃ", ""] {
                let fwd = view.forward();
                let bwd = view.backward();
                let at_fwd = fwd.freq_at(fwd.advance(fwd.cursor(), w.chars()));
                let at_bwd = bwd.freq_at(bwd.advance(bwd.cursor(), w.chars().rev()));
                assert_eq!(at_fwd, merged.freq(w), "{w}");
                assert_eq!(at_bwd, merged.freq(w), "{w} backward");
            }
        }
    }

    #[test]
    fn trie_advance_rejects_invalid_start_nodes() {
        let trie = Trie::new();
        assert_eq!(trie.advance(0, std::iter::empty()), Some(0));
        assert_eq!(trie.advance(1, std::iter::empty()), None);
        assert_eq!(trie.advance(usize::MAX, "ក".chars()), None);
        let empty = Trie { nodes: Vec::new() };
        assert_eq!(empty.advance(0, std::iter::empty()), None);
        assert!(!empty.has_entries());
        assert!(!Trie::new().has_entries());
    }

    #[test]
    fn backward_trie_stores_reversed_chars() {
        let words = ["ខ្ញុំ", "ស្រលាញ់", "ភ្នំពេញ", "កម្ពុជា"];
        let mut d = Dictionary::new();
        for (freq, word) in (1..).zip(words) {
            d.insert(word, freq);
        }
        for (freq, word) in (1..).zip(words) {
            let node = d.backward.advance(0, word.chars().rev());
            assert_eq!(
                node.and_then(|n| d.backward.node_freq(n)),
                Some(freq),
                "{word}"
            );
            // Forward spelling is not a key of the backward trie.
            let wrong = d.backward.advance(0, word.chars());
            assert_eq!(wrong.and_then(|n| d.backward.node_freq(n)), None, "{word}");
        }
    }
}
