use crate::glossary::parse_glossary;
use crate::mask::has_structural_markers;

/// Build the Hy-MT3 instruction. The model was trained on short, direct
/// translation instructions and has no default system prompt, so this stays
/// close to the model card's single-paragraph format.
pub fn build_prompt(text: &str, source_name: &str, target_name: &str, glossary: &str) -> String {
    let target_name = if target_name.trim().is_empty() {
        "English"
    } else {
        target_name.trim()
    };

    let mut instruction = format!(
        "Translate the following text into {target_name}. Note that you should only output the translated result without any additional explanation."
    );

    let source_name = source_name.trim();
    if !source_name.is_empty()
        && !source_name.eq_ignore_ascii_case("auto")
        && !source_name.eq_ignore_ascii_case("automatic")
        && !source_name.eq_ignore_ascii_case("detect")
    {
        instruction.push_str(&format!(" The source language is {source_name}."));
    }

    let glossary = parse_glossary(glossary);
    if !glossary.is_empty() {
        let mut refs = String::from(" Reference the following translations: ");
        for (index, (source, target)) in glossary.iter().take(20).enumerate() {
            if index > 0 {
                refs.push_str("; ");
            }
            refs.push('"');
            refs.push_str(source);
            refs.push_str("\" translates to \"");
            refs.push_str(target);
            refs.push('"');
        }
        refs.push('.');
        instruction.push_str(&refs);
    }

    if has_structural_markers(text) {
        instruction.push_str(
            " Preserve every marker of the form [[0]] exactly as it appears; do not translate, remove, reorder or renumber these markers.",
        );
    }
    if text.contains("[[T") {
        instruction.push_str(
            " Preserve every placeholder of the form [[T0]] exactly as it appears; do not translate, remove or renumber placeholders.",
        );
    }

    format!("{instruction}\n\n{text}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn includes_target_and_glossary() {
        let prompt = build_prompt(
            "Hello",
            "English",
            "Simplified Chinese",
            "API=接口\nprompt => 提示词",
        );
        assert!(prompt.contains("Translate the following text into Simplified Chinese."));
        assert!(prompt.contains("The source language is English."));
        assert!(prompt.contains("\"API\" translates to \"接口\""));
        assert!(prompt.ends_with("\n\nHello"));
        assert!(!prompt.contains("Preserve the original line breaks"));
    }

    #[test]
    fn auto_source_is_omitted() {
        let prompt = build_prompt("Bonjour", "Auto", "English", "");
        assert!(!prompt.contains("The source language"));
        assert!(prompt.contains("Translate the following text into English."));
    }

    #[test]
    fn marker_rule_is_added_when_needed() {
        let prompt = build_prompt("Click [[0]]here[[1]]", "", "German", "");
        assert!(prompt.contains("Preserve every marker of the form [[0]]"));
        assert!(prompt.contains("Translate the following text into German."));
    }
}
