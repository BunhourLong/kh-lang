//! Lossless sentence splitting.
//!
//! [`split_sentences`] cuts text after sentence terminators:
//!
//! - A terminator run is a maximal run of `។` (`U+17D4`, khan), `៕`
//!   (`U+17D5`, bariyoosan), `.`, `!` and `?`.
//! - Closing quotes and brackets (`"` `'` `)` `]` `”` `’` `»`) directly after
//!   the run stay with the sentence.
//! - A run containing `។` or `៕` always ends a sentence. A run of only ASCII
//!   `.` `!` `?` ends one only when it (plus any closers) is followed by
//!   whitespace, `U+200B` ZWSP, the end of the text, or a Khmer character
//!   (`U+1780..=U+17FF`, `U+19E0..=U+19FF`) other than a Khmer digit
//!   `U+17E0..=U+17E9`. So `អ្វី?ខ្ញុំ` splits, while `3.14`, `១២.៥០`, `U.S.A`
//!   and `example.com` stay intact.
//! - Whitespace ([`char::is_whitespace`]) and ZWSP after the end attach to the
//!   preceding sentence.
//!
//! Text after the last terminator (or text with none) is the final sentence.
//!
//! Limitation: `។` always ends a sentence, so the abbreviation `ល។` ("etc.")
//! splits mid-sentence. It is not special-cased because ordinary words such as
//! `ពេល` also end in `ល` before a real sentence end.

/// Whether `c` belongs to a terminator run.
fn is_terminator(c: char) -> bool {
    matches!(c, '។' | '៕' | '.' | '!' | '?')
}

/// Whether `c` attaches to the preceding sentence after its terminators.
fn is_space(c: char) -> bool {
    c.is_whitespace() || c == '\u{200B}'
}

/// Whether `c`, directly after an ASCII terminator run, starts a new Khmer
/// sentence: Khmer and Khmer Symbols blocks, except Khmer digits (`១២.៥០`).
fn starts_khmer_sentence(c: char) -> bool {
    matches!(c, '\u{1780}'..='\u{17DF}' | '\u{17EA}'..='\u{17FF}' | '\u{19E0}'..='\u{19FF}')
}

/// Whether `c` closes a quotation or bracket after a terminator run.
fn is_closer(c: char) -> bool {
    matches!(c, '"' | '\'' | ')' | ']' | '”' | '’' | '»')
}

/// Splits `text` into sentences; see the [module documentation](self) for the
/// exact rules.
///
/// The sentences concatenate back to exactly `text`, none is empty, and empty
/// input yields no sentences. Never panics.
///
/// # Examples
///
/// ```
/// use kh_lang_core::split_sentences;
///
/// assert_eq!(
///     split_sentences("ខ្ញុំទៅផ្សារ។ គាត់នៅផ្ទះ។ Pi is 3.14! Yes"),
///     ["ខ្ញុំទៅផ្សារ។ ", "គាត់នៅផ្ទះ។ ", "Pi is 3.14! ", "Yes"],
/// );
/// ```
#[must_use]
pub fn split_sentences(text: &str) -> Vec<&str> {
    let mut sentences = Vec::new();
    let mut start = 0;
    let mut chars = text.char_indices().peekable();
    while let Some((_, c)) = chars.next() {
        if !is_terminator(c) {
            continue;
        }
        let mut khmer = matches!(c, '។' | '៕');
        while let Some((_, c)) = chars.next_if(|&(_, c)| is_terminator(c)) {
            khmer |= matches!(c, '។' | '៕');
        }
        while chars.next_if(|&(_, c)| is_closer(c)).is_some() {}
        if !khmer
            && !chars
                .peek()
                .is_none_or(|&(_, c)| is_space(c) || starts_khmer_sentence(c))
        {
            continue;
        }
        while chars.next_if(|&(_, c)| is_space(c)).is_some() {}
        let end = chars.peek().map_or(text.len(), |&(i, _)| i);
        sentences.extend(text.get(start..end));
        start = end;
    }
    sentences.extend(text.get(start..).filter(|rest| !rest.is_empty()));
    sentences
}

#[cfg(test)]
mod tests {
    use super::split_sentences;

    fn check(text: &str, expected: &[&str]) {
        let sentences = split_sentences(text);
        assert_eq!(sentences, expected, "{text:?}");
        assert_eq!(sentences.concat(), text);
        assert!(sentences.iter().all(|s| !s.is_empty()));
    }

    #[test]
    fn empty_input_yields_nothing() {
        check("", &[]);
    }

    #[test]
    fn khmer_terminators_always_split() {
        check("ខ្ញុំទៅផ្សារ។គាត់នៅផ្ទះ៕", &["ខ្ញុំទៅផ្សារ។", "គាត់នៅផ្ទះ៕"]);
        check("ក។ ខ", &["ក។ ", "ខ"]);
    }

    #[test]
    fn adjacent_terminators_form_one_run() {
        check("ក។៕ខ", &["ក។៕", "ខ"]);
        check("Wait... What?! Ok.", &["Wait... ", "What?! ", "Ok."]);
        check("។៕", &["។៕"]);
        check("...", &["..."]);
    }

    #[test]
    fn ascii_terminators_need_whitespace_or_end() {
        check("Pi is 3.14 today.", &["Pi is 3.14 today."]);
        check(
            "U.S.A and example.com rock",
            &["U.S.A and example.com rock"],
        );
        check("Hi!there", &["Hi!there"]);
        check("Hi.\nNext", &["Hi.\n", "Next"]);
    }

    #[test]
    fn whitespace_attaches_to_preceding_sentence() {
        check("  Hi.  There.  ", &["  Hi.  ", "There.  "]);
        check("   ", &["   "]);
        check("no terminator", &["no terminator"]);
    }

    #[test]
    fn closers_stay_with_the_sentence() {
        check(
            "He said \"hi.\" Then (left.) ok",
            &["He said \"hi.\" ", "Then (left.) ", "ok"],
        );
        check("គាត់ថា «ទៅ។» ហើយ", &["គាត់ថា «ទៅ។» ", "ហើយ"]);
        check("“Yes!”", &["“Yes!”"]);
    }

    #[test]
    fn mixed_scripts_emoji_and_zwsp_are_lossless() {
        check(
            "ខ្ញុំ😀។\u{200B}abc 123. ៥។",
            &["ខ្ញុំ😀។\u{200B}", "abc 123. ", "៥។"],
        );
    }

    #[test]
    fn ascii_terminators_split_before_khmer() {
        check("អ្វី?ខ្ញុំ", &["អ្វី?", "ខ្ញុំ"]);
        check("Hi!\"ក", &["Hi!\"", "ក"]);
        check("Ok.\u{19E0}", &["Ok.", "\u{19E0}"]);
        check("តម្លៃ ១២.៥០ ដុល្លារ", &["តម្លៃ ១២.៥០ ដុល្លារ"]);
        check("Pi 3.14 U.S.A example.com", &["Pi 3.14 U.S.A example.com"]);
    }

    #[test]
    fn zwsp_attaches_like_whitespace() {
        check("ក។\u{200B} \u{200B}ខ។", &["ក។\u{200B} \u{200B}", "ខ។"]);
        check("Hi.\u{200B}there", &["Hi.\u{200B}", "there"]);
    }

    #[test]
    fn etc_abbreviation_splits() {
        // Documented limitation: `ល។` ("etc.") is not special-cased.
        check("ផ្លែឈើ ល។ ទៀត", &["ផ្លែឈើ ល។ ", "ទៀត"]);
    }
}
