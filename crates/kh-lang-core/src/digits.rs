//! Conversion between Khmer digits `U+17E0..=U+17E9` (`០`–`៩`) and ASCII
//! digits `'0'..='9'`.
//!
//! Every other character, including Khmer divination numerals
//! `U+17F0..=U+17F9` and non-ASCII digits from other scripts, is copied
//! unchanged, so the output always has the same number of characters as the
//! input.

const KHMER_ZERO: u32 = 0x17E0;

/// Replaces every Khmer digit `០`–`៩` (`U+17E0..=U+17E9`) with the matching
/// ASCII digit `'0'..='9'`; every other character is unchanged.
///
/// # Examples
///
/// ```
/// use kh_lang_core::khmer_digits_to_ascii;
///
/// assert_eq!(khmer_digits_to_ascii("ឆ្នាំ ២០២៦"), "ឆ្នាំ 2026");
/// ```
#[must_use]
pub fn khmer_digits_to_ascii(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '\u{17E0}'..='\u{17E9}' => char::from_digit(u32::from(c) - KHMER_ZERO, 10).unwrap_or(c),
            _ => c,
        })
        .collect()
}

/// Replaces every ASCII digit `'0'..='9'` with the matching Khmer digit
/// `០`–`៩` (`U+17E0..=U+17E9`); every other character is unchanged.
///
/// # Examples
///
/// ```
/// use kh_lang_core::ascii_digits_to_khmer;
///
/// assert_eq!(ascii_digits_to_khmer("ឆ្នាំ 2026"), "ឆ្នាំ ២០២៦");
/// ```
#[must_use]
pub fn ascii_digits_to_khmer(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '0'..='9' => char::from_u32(KHMER_ZERO + u32::from(c) - u32::from('0')).unwrap_or(c),
            _ => c,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{ascii_digits_to_khmer, khmer_digits_to_ascii};

    #[test]
    fn maps_all_ten_digits_both_ways() {
        assert_eq!(khmer_digits_to_ascii("០១២៣៤៥៦៧៨៩"), "0123456789");
        assert_eq!(ascii_digits_to_khmer("0123456789"), "០១២៣៤៥៦៧៨៩");
    }

    #[test]
    fn other_characters_are_unchanged() {
        // Divination numerals, Arabic-Indic and full-width digits, Latin,
        // emoji, ZWSP and Khmer text all pass through.
        let other = "៰៹ ٣ ３ abc 😀 \u{200B}ខ្ញុំ។";
        assert_eq!(khmer_digits_to_ascii(other), other);
        assert_eq!(ascii_digits_to_khmer(other), other);
        assert_eq!(khmer_digits_to_ascii(""), "");
    }

    #[test]
    fn round_trips_mixed_text() {
        let khmer = "តម្លៃ ១២.៥០ ដុល្លារ, ឆ្នាំ ២០២៦";
        let ascii = "តម្លៃ 12.50 ដុល្លារ, ឆ្នាំ 2026";
        assert_eq!(khmer_digits_to_ascii(khmer), ascii);
        assert_eq!(ascii_digits_to_khmer(ascii), khmer);
    }
}
