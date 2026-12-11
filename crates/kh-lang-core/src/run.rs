//! Script classification for Khmer vs. everything else.
//!
//! [`runs`] splits any input into maximal, contiguous, single-`[RunKind]`
//! byte ranges. Later tasks apply Khmer segmentation only to Khmer runs and
//! keep every other run (whitespace, punctuation, Latin, digits, emoji) as a
//! single token, which guarantees lossless tokenization.
//!
//! Khmer decimal digits `U+17E0..U+17E9` form their own [`RunKind::KhmerDigit`]
//! runs so a number stays one token; a single `:`, `,`, `.` or `/` between two
//! Khmer digits stays inside that run (`៧:៣០`, `៥,៥០០`), as it does for ASCII
//! numbers in an [`RunKind::Other`] run. Otherwise a character is Khmer when it
//! belongs to the Khmer block `U+1780..U+17FF` (consonants, vowels, signs,
//! Khmer punctuation and currency), the supplementary Khmer Symbols block
//! `U+19E0..U+19FF` (lunar dates), or is the zero-width non-joiner `U+200C`, which Khmer
//! spelling uses to prevent ligatures. A joiner (ZWNJ `U+200C` or ZWJ
//! `U+200D`) shapes the character before it, so [`runs`] keeps it in the run
//! it follows, whatever that run's kind; only a joiner at the very start of
//! the text is classified by [`RunKind::of`]. `U+200B` (ZWSP) is intentionally
//! *not* Khmer and not special-cased here — callers strip it with
//! [`normalize`](crate::normalize) first.

use std::ops::Range;

use crate::cluster::is_joiner;

/// The script class of a [`Run`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunKind {
    /// Khmer script: `U+1780..U+17FF` except the digits, Khmer symbols
    /// `U+19E0..U+19FF`, and the zero-width non-joiner `U+200C`.
    Khmer,
    /// Khmer decimal digits `U+17E0..U+17E9`, plus any single `:`, `,`, `.`
    /// or `/` between two of them.
    KhmerDigit,
    /// Anything else: whitespace, punctuation, Latin letters, ASCII digits, emoji,
    /// other scripts.
    Other,
}

impl RunKind {
    /// Classifies a single character.
    #[must_use]
    pub fn of(c: char) -> Self {
        if is_khmer_digit(c) {
            Self::KhmerDigit
        } else if ('\u{1780}'..='\u{17FF}').contains(&c)
            || ('\u{19E0}'..='\u{19FF}').contains(&c)
            || c == '\u{200C}'
        {
            Self::Khmer
        } else {
            Self::Other
        }
    }
}

/// Whether `c` is a Khmer decimal digit (`U+17E0..=U+17E9`).
pub(crate) fn is_khmer_digit(c: char) -> bool {
    ('\u{17E0}'..='\u{17E9}').contains(&c)
}

/// A maximal contiguous stretch of characters sharing one [`RunKind`].
///
/// `byte_range` addresses the input string in UTF-8 byte offsets;
/// `input[byte_range]` reproduces exactly the characters of this run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Run {
    /// The script class shared by every character in the run.
    pub kind: RunKind,
    /// Byte range of the run within the input string.
    pub byte_range: Range<usize>,
}

/// Splits `s` into maximal contiguous [`Run`]s of single-`[RunKind]` class.
///
/// A ZWNJ or ZWJ joins the run it follows, so it never starts a run except
/// at the start of `s`. A single `:`, `,`, `.` or `/` between two Khmer digits
/// joins their [`RunKind::KhmerDigit`] run.
///
/// Runs appear in source order, cover the whole input, and concatenate back
/// to exactly `s`. Empty input yields no runs; the function never panics.
///
/// # Examples
///
/// ```
/// use kh_lang_core::{RunKind, runs};
///
/// let runs = runs("ខ្ញុំabc 1");
/// assert_eq!(runs.len(), 2);
/// assert_eq!(runs[0].kind, RunKind::Khmer);
/// assert_eq!(runs[1].kind, RunKind::Other);
/// ```
#[must_use]
pub fn runs(s: &str) -> Vec<Run> {
    let mut out = Vec::new();
    let mut kind: Option<RunKind> = None;
    let mut start = 0;
    let mut end = 0;
    for (i, c) in s.char_indices() {
        let next_end = i + c.len_utf8();
        let next_kind = match kind {
            Some(this_kind) if is_joiner(c) => this_kind,
            // Like ASCII `7:30` or `5,500`, a single separator between two
            // Khmer digits stays inside the number.
            Some(RunKind::KhmerDigit)
                if matches!(c, ':' | ',' | '.' | '/')
                    && s.get(next_end..)
                        .and_then(|rest| rest.chars().next())
                        .is_some_and(is_khmer_digit) =>
            {
                RunKind::KhmerDigit
            }
            _ => RunKind::of(c),
        };
        match kind {
            Some(this_kind) if this_kind == next_kind => end = next_end,
            Some(this_kind) => {
                out.push(Run {
                    kind: this_kind,
                    byte_range: start..end,
                });
                start = i;
                end = next_end;
                kind = Some(next_kind);
            }
            None => {
                start = i;
                end = next_end;
                kind = Some(next_kind);
            }
        }
    }
    if let Some(kind) = kind {
        out.push(Run {
            kind,
            byte_range: start..end,
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::{Run, RunKind, runs};

    #[test]
    fn mixed_khmer_and_latin() {
        // "ខ្ញុំ" = 5 chars × 3 bytes = 15 bytes; "abc 12" = 6 bytes.
        let out = runs("ខ្ញុំabc 12");
        assert_eq!(
            out,
            vec![
                Run {
                    kind: RunKind::Khmer,
                    byte_range: 0..15
                },
                Run {
                    kind: RunKind::Other,
                    byte_range: 15..21
                },
            ]
        );
    }

    #[test]
    fn zwnj_counts_as_khmer() {
        let out = runs("ក\u{200C}x");
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].kind, RunKind::Khmer);
        assert_eq!(out[0].byte_range, 0..6); // ក = 3 bytes, ZWNJ = 3 bytes
    }

    #[test]
    fn joiners_extend_the_run_they_follow() {
        use RunKind::{Khmer, KhmerDigit, Other};
        assert_eq!(kinds_and_texts("ក\u{200D}ខ"), vec![(Khmer, "ក\u{200D}ខ")]);
        assert_eq!(
            kinds_and_texts("ក\u{200D}x"),
            vec![(Khmer, "ក\u{200D}"), (Other, "x")]
        );
        assert_eq!(
            kinds_and_texts("១\u{200D}ក"),
            vec![(KhmerDigit, "១\u{200D}"), (Khmer, "ក")]
        );
        // Emoji ZWJ sequences and Persian ZWNJ stay inside their non-Khmer run.
        assert_eq!(
            kinds_and_texts("\u{1F468}\u{200D}\u{1F469}"),
            vec![(Other, "\u{1F468}\u{200D}\u{1F469}")]
        );
        assert_eq!(
            kinds_and_texts("می\u{200C}خواهم"),
            vec![(Other, "می\u{200C}خواهم")]
        );
    }

    #[test]
    fn leading_joiner_keeps_its_own_kind() {
        use RunKind::{Khmer, Other};
        assert_eq!(
            kinds_and_texts("\u{200D}ពូជ"),
            vec![(Other, "\u{200D}"), (Khmer, "ពូជ")]
        );
        assert_eq!(kinds_and_texts("\u{200C}ក"), vec![(Khmer, "\u{200C}ក")]);
    }

    #[test]
    fn lunar_date_symbols_count_as_khmer() {
        let out = runs("\u{19E0}");
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RunKind::Khmer);
    }

    #[test]
    fn zwsp_is_other() {
        let out = runs("ក\u{200B}");
        assert_eq!(out.len(), 2);
        assert_eq!(out[1].kind, RunKind::Other);
    }

    #[test]
    fn khmer_runs_merge_and_alternate() {
        // ក(3) + ា(3) Khmer; a Other; ខ Khmer.
        let out = runs("កាaខ");
        let kinds: Vec<RunKind> = out.iter().map(|r| r.kind).collect();
        assert_eq!(kinds, vec![RunKind::Khmer, RunKind::Other, RunKind::Khmer]);
        assert_eq!(out[0].byte_range, 0..6);
        assert_eq!(out[1].byte_range, 6..7);
        assert_eq!(out[2].byte_range, 7..10);
    }

    fn kinds_and_texts(s: &str) -> Vec<(RunKind, &str)> {
        runs(s)
            .into_iter()
            .map(|r| (r.kind, &s[r.byte_range]))
            .collect()
    }

    #[test]
    fn khmer_digits_form_their_own_runs() {
        use RunKind::{Khmer, KhmerDigit, Other};
        assert_eq!(
            kinds_and_texts("ឆ្នាំ២០២៦"),
            vec![(Khmer, "ឆ្នាំ"), (KhmerDigit, "២០២៦")]
        );
        assert_eq!(
            kinds_and_texts("តម្លៃ១០០០៛"),
            vec![(Khmer, "តម្លៃ"), (KhmerDigit, "១០០០"), (Khmer, "៛")]
        );
        assert_eq!(
            kinds_and_texts("២០២៦ abc"),
            vec![(KhmerDigit, "២០២៦"), (Other, " abc")]
        );
    }

    #[test]
    fn single_separators_between_khmer_digits_stay_in_the_number() {
        use RunKind::{Khmer, KhmerDigit, Other};
        for number in ["៧:៣០", "៥,៥០០", "២.៥", "១៨/០២/២០២៦"] {
            assert_eq!(kinds_and_texts(number), vec![(KhmerDigit, number)]);
        }
        assert_eq!(
            kinds_and_texts("៥,,៥"),
            vec![(KhmerDigit, "៥"), (Other, ",,"), (KhmerDigit, "៥")]
        );
        assert_eq!(
            kinds_and_texts("៥. ក:៥"),
            vec![
                (KhmerDigit, "៥"),
                (Other, ". "),
                (Khmer, "ក"),
                (Other, ":"),
                (KhmerDigit, "៥")
            ]
        );
        assert_eq!(
            kinds_and_texts("៥:5"),
            vec![(KhmerDigit, "៥"), (Other, ":5")]
        );
    }

    #[test]
    fn empty_input_yields_no_runs() {
        assert!(runs("").is_empty());
    }

    #[test]
    fn non_khmer_scripts_are_other() {
        let out = runs("ไทย \u{1F600}.");
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, RunKind::Other);
    }
}
