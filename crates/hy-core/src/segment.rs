/// Split text into sentence-ish chunks without changing a single byte.
///
/// The returned chunks concatenate back to the input. This matters for page
/// translation: whitespace and line breaks are part of the page's layout.
pub fn segment(text: &str, max_chars: usize) -> Vec<String> {
    if text.is_empty() {
        return Vec::new();
    }
    let max_chars = max_chars.max(80);
    let sentences = split_sentences(text);
    let mut out: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut current_len = 0usize;

    for sentence in sentences {
        let sentence_len = sentence.chars().count();
        if current_len > 0 && current_len + sentence_len > max_chars {
            out.push(std::mem::take(&mut current));
            current_len = 0;
        }

        if sentence_len > max_chars {
            if current_len > 0 {
                out.push(std::mem::take(&mut current));
                current_len = 0;
            }
            let parts = split_long(&sentence, max_chars);
            let part_count = parts.len();
            for (index, part) in parts.into_iter().enumerate() {
                let len = part.chars().count();
                if index + 1 == part_count && len < max_chars {
                    current = part;
                    current_len = len;
                } else {
                    out.push(part);
                }
            }
        } else {
            current.push_str(&sentence);
            current_len += sentence_len;
        }
    }

    if !current.is_empty() {
        out.push(current);
    }
    out
}

fn split_sentences(text: &str) -> Vec<String> {
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let mut out = Vec::new();
    let mut start = 0usize;
    let mut i = 0usize;

    while i < chars.len() {
        let (_, ch) = chars[i];
        if is_terminator(ch) {
            let mut lookahead = i + 1;
            while lookahead < chars.len() && is_closer(chars[lookahead].1) {
                lookahead += 1;
            }
            let next = chars.get(lookahead).map(|(_, c)| *c);
            let prev = if i > 0 { Some(chars[i - 1].1) } else { None };
            let boundary = match ch {
                '.' => {
                    let next_ok = next.is_none_or(char::is_whitespace);
                    let prev_digit = prev.is_some_and(|c| c.is_ascii_digit());
                    let next_digit = next.is_some_and(|c| c.is_ascii_digit());
                    next_ok && !(prev_digit && next_digit)
                }
                '!' | '?' | ';' => next.is_none_or(char::is_whitespace),
                // CJK sentence punctuation does not need a following space.
                _ => true,
            };

            if boundary {
                let mut end_index = lookahead;
                while end_index < chars.len() && chars[end_index].1.is_whitespace() {
                    end_index += 1;
                }
                let end_byte = if end_index < chars.len() {
                    chars[end_index].0
                } else {
                    text.len()
                };
                out.push(text[start..end_byte].to_string());
                start = end_byte;
                i = end_index;
                continue;
            }
        } else if ch == '\n' {
            let mut end_index = i + 1;
            while end_index < chars.len() && chars[end_index].1.is_whitespace() {
                end_index += 1;
            }
            let end_byte = if end_index < chars.len() {
                chars[end_index].0
            } else {
                text.len()
            };
            out.push(text[start..end_byte].to_string());
            start = end_byte;
            i = end_index;
            continue;
        }

        i += 1;
    }

    if start < text.len() {
        out.push(text[start..].to_string());
    }
    out
}

fn is_terminator(ch: char) -> bool {
    matches!(
        ch,
        '.' | '!' | '?' | ';' | '。' | '！' | '？' | '；' | '…'
    )
}

fn is_closer(ch: char) -> bool {
    matches!(
        ch,
        '"' | '\'' | '”' | '’' | '」' | '』' | '）' | ')' | ']' | '】' | '》'
    )
}

fn split_long(text: &str, max_chars: usize) -> Vec<String> {
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let mut out = Vec::new();
    let mut start = 0usize;
    let mut start_byte = 0usize;

    while start < chars.len() {
        let mut end = (start + max_chars).min(chars.len());
        if end < chars.len() {
            let search_from = start + max_chars / 2;
            for candidate in (search_from..end).rev() {
                if chars[candidate].1.is_whitespace() {
                    end = candidate + 1;
                    break;
                }
            }
        }
        let end_byte = if end < chars.len() {
            chars[end].0
        } else {
            text.len()
        };
        out.push(text[start_byte..end_byte].to_string());
        start = end;
        start_byte = end_byte;
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_lossless(text: &str, max: usize) {
        let parts = segment(text, max);
        assert_eq!(parts.concat(), text);
        for part in &parts {
            assert!(part.chars().count() <= max, "chunk too long: {part:?}");
        }
    }

    #[test]
    fn keeps_text_identical() {
        let text = "Hello world. This is a second sentence! And a third?\n\nNew paragraph here.";
        let parts = segment(text, 80);
        assert_eq!(parts.concat(), text);
    }

    #[test]
    fn splits_cjk_without_spaces() {
        let text = "今天天气真好。我们出去走走吧！顺便买点东西；然后回家。".repeat(12);
        assert_lossless(&text, 100);
    }

    #[test]
    fn splits_long_latin_text() {
        let text = "The quick brown fox jumps over the lazy dog. ".repeat(40);
        assert_lossless(&text, 120);
    }

    #[test]
    fn does_not_split_decimals_or_urls() {
        let parts = segment("Pi is 3.14. Visit https://example.com/docs. Done.", 200);
        assert_eq!(parts.len(), 1);
    }
}
