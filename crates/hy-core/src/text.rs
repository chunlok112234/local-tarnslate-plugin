use std::sync::LazyLock;

use regex::Regex;
use sha2::{Digest, Sha256};

static SPECIAL_TOKEN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"<[｜|][^<>]{0,100}[｜|]>").expect("valid special token regex")
});

static LEADING_LABEL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"(?ix)
        ^(?:here(?:'s| is)\s+(?:the\s+)?(?:translation|translated\s+text)
          |translation
          |translated\s+text
          |译文
          |翻译
          |以下是(?:翻译|译文)?
        )[^\n:：]{0,24}[:：]\s*
        "#,
    )
    .expect("valid label regex")
});

static MULTI_NEWLINE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\n{3,}").expect("valid newline regex"));

/// Remove common model chatter while keeping the translation itself intact.
pub fn clean_translation(raw: &str, source: &str) -> String {
    let mut text = raw.replace('\u{feff}', "");
    text = SPECIAL_TOKEN.replace_all(&text, "").to_string();
    text = text.trim().to_string();

    if text.starts_with("<translation>") && text.ends_with("</translation>") {
        text = text
            .trim_start_matches("<translation>")
            .trim_end_matches("</translation>")
            .trim()
            .to_string();
    }

    if (text.starts_with("```") && text.ends_with("```")) && text.len() >= 6 {
        let inner = &text[3..text.len() - 3];
        text = inner.trim().to_string();
    }

    text = LEADING_LABEL.replace(&text, "").trim().to_string();

    if text.len() >= 2 {
        let first = text.chars().next().unwrap_or(' ');
        let last = text.chars().next_back().unwrap_or(' ');
        let wrapped = matches!(
            (first, last),
            ('"', '"') | ('“', '”') | ('「', '」') | ('『', '』')
        );
        if wrapped {
            let inner_len = text.chars().count().saturating_sub(2);
            let mut inner = text.chars();
            inner.next();
            inner.next_back();
            let inner: String = inner.collect();
            if !inner.is_empty() && inner_len > 0 {
                text = inner;
            }
        }
    }

    text = MULTI_NEWLINE.replace_all(&text, "\n\n").to_string();
    let text = text.trim().to_string();

    // If the model just echoed the source, keep the source. The caller can
    // still decide to show it; this avoids an empty result in the UI.
    if text.is_empty() {
        source.trim().to_string()
    } else {
        text
    }
}

/// Stable cache key. The first 32 hex characters are plenty for a local cache.
pub fn cache_key(text: &str, source: &str, target: &str, extra: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(text.as_bytes());
    hasher.update(b"\x1f");
    hasher.update(source.as_bytes());
    hasher.update(b"\x1f");
    hasher.update(target.as_bytes());
    hasher.update(b"\x1f");
    hasher.update(extra.as_bytes());
    let digest = hasher.finalize();
    let hex = format!("{digest:x}");
    hex[..32].to_string()
}

/// Rough token estimate used to choose max_tokens. CJK characters are roughly
/// one token; Latin text is roughly four characters per token.
pub fn estimate_tokens(text: &str) -> u32 {
    let mut score = 0.0f64;
    for ch in text.chars() {
        let cp = ch as u32;
        if matches!(
            cp,
            0x3040..=0x30FF
                | 0x3400..=0x4DBF
                | 0x4E00..=0x9FFF
                | 0xAC00..=0xD7AF
                | 0xF900..=0xFAFF
        ) {
            score += 1.0;
        } else if ch.is_ascii() {
            score += 0.27;
        } else {
            score += 0.55;
        }
    }
    (score.ceil() as u32).max(1)
}

pub fn is_translatable(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.chars().count() < 2 {
        return false;
    }
    let mut letters = 0usize;
    for ch in trimmed.chars() {
        if ch.is_alphabetic() {
            letters += 1;
            if letters >= 2 {
                return true;
            }
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_labels_quotes_and_special_tokens() {
        assert_eq!(
            clean_translation("Translation: \"你好。\"", "Hello."),
            "你好。"
        );
        assert_eq!(
            clean_translation("译文：今天天气很好。", "The weather is nice."),
            "今天天气很好。"
        );
        assert_eq!(
            clean_translation("<｜hy_Assistant｜>Bonjour<｜hy_place▁holder▁no▁2｜>", "Hello"),
            "Bonjour"
        );
    }

    #[test]
    fn keeps_plain_translation() {
        let text = "This is already clean.";
        assert_eq!(clean_translation(text, "source"), text);
    }

    #[test]
    fn cache_key_is_stable_and_scoped() {
        let a = cache_key("hello", "en", "fr", "model");
        let b = cache_key("hello", "en", "fr", "model");
        let c = cache_key("hello", "en", "de", "model");
        assert_eq!(a, b);
        assert_ne!(a, c);
        assert_eq!(a.len(), 32);
    }

    #[test]
    fn estimates_tokens() {
        assert!(estimate_tokens("hello world") >= 3);
        assert!(estimate_tokens("你好世界") >= 4);
        assert_eq!(estimate_tokens(""), 1);
    }

    #[test]
    fn rejects_untranslatable_text() {
        assert!(is_translatable("Hello"));
        assert!(is_translatable("你好"));
        assert!(!is_translatable("123"));
        assert!(!is_translatable("..."));
        assert!(!is_translatable(" "));
    }
}
