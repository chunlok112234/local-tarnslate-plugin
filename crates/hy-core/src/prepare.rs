use serde::{Deserialize, Serialize};

use crate::mask::{mask_sensitive, normalize_markers, restore_tokens, MaskToken};
use crate::prompt::build_prompt;
use crate::segment::segment;
use crate::text::clean_translation;

fn default_max_chars() -> usize {
    1800
}

fn default_mask() -> bool {
    true
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareOptions {
    #[serde(default)]
    pub source_name: String,
    #[serde(default)]
    pub target_name: String,
    #[serde(default)]
    pub glossary: String,
    #[serde(default = "default_max_chars")]
    pub max_chars: usize,
    #[serde(default = "default_mask")]
    pub mask: bool,
}

impl Default for PrepareOptions {
    fn default() -> Self {
        Self {
            source_name: String::new(),
            target_name: "English".to_string(),
            glossary: String::new(),
            max_chars: default_max_chars(),
            mask: true,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedChunk {
    pub id: usize,
    /// Original source with surrounding whitespace removed.
    pub source: String,
    pub prompt: String,
    pub leading: String,
    pub trailing: String,
    pub token_markers: Vec<String>,
    pub token_values: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssembleResult {
    pub text: String,
    pub warnings: Vec<String>,
}

/// Turn a text into ready-to-run inference chunks. Each chunk carries the
/// original around it so assembly is lossless.
pub fn prepare(text: &str, options: &PrepareOptions) -> Vec<PreparedChunk> {
    if text.trim().is_empty() {
        return Vec::new();
    }
    let max_chars = options.max_chars.clamp(200, 8000);
    let pieces = segment(text, max_chars);
    let mut chunks = Vec::new();
    let mut pending_leading = String::new();

    for piece in pieces {
        if piece.trim().is_empty() {
            pending_leading.push_str(&piece);
            continue;
        }
        let (leading, source, trailing) = split_whitespace(&piece);
        if source.is_empty() {
            pending_leading.push_str(&piece);
            continue;
        }
        let leading = format!("{pending_leading}{leading}");
        pending_leading.clear();

        let (masked, tokens) = if options.mask {
            mask_sensitive(&source)
        } else {
            (source.clone(), Vec::new())
        };
        let prompt = build_prompt(
            &masked,
            &options.source_name,
            &options.target_name,
            &options.glossary,
        );
        chunks.push(PreparedChunk {
            id: chunks.len(),
            source,
            prompt,
            leading,
            trailing,
            token_markers: tokens.iter().map(|t| t.marker.clone()).collect(),
            token_values: tokens.iter().map(|t| t.value.clone()).collect(),
        });
    }

    if !pending_leading.is_empty() {
        if let Some(last) = chunks.last_mut() {
            last.trailing.push_str(&pending_leading);
        }
    }

    chunks
}

/// Restore placeholders, clean model chatter and join the chunks back with the
/// original whitespace.
pub fn assemble(chunks: &[PreparedChunk], translations: &[String]) -> AssembleResult {
    let mut out = String::new();
    let mut warnings = Vec::new();

    for (index, chunk) in chunks.iter().enumerate() {
        let mut translated = translations.get(index).cloned().unwrap_or_default();
        if translated.trim().is_empty() {
            translated = chunk.source.clone();
        }

        if !chunk.token_markers.is_empty() {
            let tokens: Vec<MaskToken> = chunk
                .token_markers
                .iter()
                .zip(chunk.token_values.iter())
                .map(|(marker, value)| MaskToken {
                    marker: marker.clone(),
                    value: value.clone(),
                })
                .collect();
            let (restored, missing) = restore_tokens(&translated, &tokens);
            if missing.is_empty() {
                translated = restored;
            } else {
                warnings.push(format!(
                    "Chunk {} lost a placeholder; kept the original text for safety.",
                    chunk.id
                ));
                translated = chunk.source.clone();
            }
        }

        let mut cleaned = clean_translation(&translated, &chunk.source);
        cleaned = normalize_markers(&cleaned);
        if cleaned.trim().is_empty() {
            cleaned = chunk.source.clone();
        }

        out.push_str(&chunk.leading);
        out.push_str(&cleaned);
        out.push_str(&chunk.trailing);
    }

    AssembleResult {
        text: out,
        warnings,
    }
}

fn split_whitespace(text: &str) -> (String, String, String) {
    let start = text.len() - text.trim_start().len();
    let end = text.trim_end().len();
    if end <= start {
        return (text.to_string(), String::new(), String::new());
    }
    (
        text[..start].to_string(),
        text[start..end].to_string(),
        text[end..].to_string(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn options() -> PrepareOptions {
        PrepareOptions {
            source_name: "English".into(),
            target_name: "French".into(),
            glossary: String::new(),
            max_chars: 1800,
            mask: true,
        }
    }

    #[test]
    fn prepares_and_assembles_losslessly() {
        let text = "  Hello. This is a test.\n";
        let chunks = prepare(text, &options());
        assert_eq!(chunks.len(), 1);
        assert_eq!(chunks[0].leading, "  ");
        assert_eq!(chunks[0].trailing, "\n");
        assert!(chunks[0].prompt.contains("Translate the following text into French."));

        let result = assemble(&chunks, &["Bonjour. Ceci est un test.".into()]);
        assert_eq!(result.text, "  Bonjour. Ceci est un test.\n");
        assert!(result.warnings.is_empty());
    }

    #[test]
    fn restores_masked_placeholders() {
        let text = "You have {count} new messages.";
        let chunks = prepare(text, &options());
        assert_eq!(chunks[0].token_markers.len(), 1);
        let marker = &chunks[0].token_markers[0];
        let result = assemble(
            &chunks,
            &[format!("Vous avez {} nouveaux messages.", marker)],
        );
        assert!(result.text.contains("{count}"));
        assert!(!result.text.contains("[[T"));
    }

    #[test]
    fn falls_back_when_placeholder_is_missing() {
        let text = "Open https://example.com now.";
        let chunks = prepare(text, &options());
        let result = assemble(&chunks, &["Ouvrez maintenant.".into()]);
        assert_eq!(result.text, text);
        assert_eq!(result.warnings.len(), 1);
    }

    #[test]
    fn empty_text_returns_no_chunks() {
        assert!(prepare("   \n ", &options()).is_empty());
    }
}
