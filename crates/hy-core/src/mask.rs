use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaskToken {
    pub marker: String,
    pub value: String,
}

static SENSITIVE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"(?x)
        (https?://[^\s<>"']+)
        | (www\.[^\s<>"']+)
        | ([A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})
        | (\{\{[^{}\n]+\}\})
        | (\$\{[^{}\n]+\})
        | (\{[A-Za-z_][A-Za-z0-9_.\-]*\})
        | (%(?:\d+\$)?[sdif])
        "#,
    )
    .expect("valid sensitive token regex")
});

static STRUCTURAL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\[\[\s*\d+\s*\]\]").expect("valid marker regex"));

static ANY_MARKER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\[\s*\[\s*([0-9]+|[Tt]\s*[0-9]+)\s*\]\s*\]").expect("valid marker regex")
});

/// Replace URLs, emails, template variables and printf tokens with stable
/// markers so the model cannot translate or delete them.
pub fn mask_sensitive(text: &str) -> (String, Vec<MaskToken>) {
    let mut masked = String::with_capacity(text.len());
    let mut tokens = Vec::new();
    let mut cursor = 0usize;

    for found in SENSITIVE.find_iter(text) {
        let mut start = found.start();
        let mut end = found.end();

        // Do not touch a structural marker such as [[0]].
        if text[start..end].contains("[[") {
            continue;
        }

        while end > start {
            let last = text[start..end].chars().next_back().unwrap_or(' ');
            if matches!(last, '.' | ',' | ';' | ':' | '!' | '?' | '"' | '\'') {
                end -= last.len_utf8();
            } else {
                break;
            }
        }
        if end <= start {
            continue;
        }

        let value = text[start..end].to_string();
        let marker = format!("[[T{}]]", tokens.len());
        tokens.push(MaskToken {
            marker: marker.clone(),
            value,
        });
        masked.push_str(&text[cursor..start]);
        masked.push_str(&marker);
        cursor = end;
    }

    masked.push_str(&text[cursor..]);
    (masked, tokens)
}

/// Restore masked token values. Returns the missing markers, if the model
/// dropped or renumbered one.
pub fn restore_tokens(text: &str, tokens: &[MaskToken]) -> (String, Vec<String>) {
    let mut result = text.to_string();
    let mut missing = Vec::new();

    for token in tokens {
        let index = token
            .marker
            .trim_start_matches("[[T")
            .trim_end_matches("]]");
        let pattern = Regex::new(&format!(r"\[\s*\[\s*T\s*{}\s*\]\s*\]", regex::escape(index)))
            .expect("valid per-token regex");
        if pattern.is_match(&result) {
            result = pattern
                .replace_all(&result, token.value.as_str())
                .to_string();
        } else {
            missing.push(token.marker.clone());
        }
    }

    (result, missing)
}

pub fn normalize_markers(text: &str) -> String {
    ANY_MARKER
        .replace_all(text, |caps: &regex::Captures<'_>| {
            let raw = caps.get(1).map(|m| m.as_str()).unwrap_or("0");
            let compact: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
            format!("[[{compact}]]")
        })
        .to_string()
}

pub fn has_structural_markers(text: &str) -> bool {
    STRUCTURAL.is_match(text)
}

pub fn structural_marker_count(text: &str) -> usize {
    STRUCTURAL.find_iter(text).count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_and_restores_urls_and_variables() {
        let source = "Open https://example.com/a?b=1 and email me@example.com about {count} items (%s).";
        let (masked, tokens) = mask_sensitive(source);
        assert!(!masked.contains("example.com"));
        assert!(masked.contains("[[T0]]"));
        assert!(masked.contains("[[T1]]"));
        assert!(masked.contains("[[T2]]"));
        assert_eq!(tokens.len(), 4);

        let translated = format!("打开 {}，给 {} 发邮件，关于 {} 个项目（{}）。", tokens[0].marker, tokens[1].marker, tokens[2].marker, tokens[3].marker);
        let (restored, missing) = restore_tokens(&translated, &tokens);
        assert!(missing.is_empty());
        assert!(restored.contains("https://example.com/a?b=1"));
        assert!(restored.contains("me@example.com"));
        assert!(restored.contains("{count}"));
        assert!(restored.contains("%s"));
    }

    #[test]
    fn leaves_structural_markers_alone() {
        let source = "Click [[0]]here[[1]] to continue.";
        let (masked, tokens) = mask_sensitive(source);
        assert_eq!(masked, source);
        assert!(tokens.is_empty());
        assert!(has_structural_markers(source));
    }

    #[test]
    fn normalizes_spacing_inside_markers() {
        assert_eq!(
            normalize_markers("a [[ 0 ]] b [[ T 12 ]] c"),
            "a [[0]] b [[T12]] c"
        );
    }

    #[test]
    fn reports_missing_tokens() {
        let tokens = vec![MaskToken {
            marker: "[[T0]]".into(),
            value: "https://example.com".into(),
        }];
        let (restored, missing) = restore_tokens("no marker here", &tokens);
        assert_eq!(restored, "no marker here");
        assert_eq!(missing, vec!["[[T0]]".to_string()]);
    }
}
