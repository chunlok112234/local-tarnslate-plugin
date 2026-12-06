use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlossaryPair {
    pub source: String,
    pub target: String,
}

/// Parse a small user glossary. Accepted forms, one pair per line:
/// `source=target`, `source => target`, `source<TAB>target`, `source|target`.
/// Lines starting with `#` are ignored.
pub fn parse_glossary(raw: &str) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    for line in raw.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let pair = if let Some((a, b)) = line.split_once("=>") {
            Some((a, b))
        } else if let Some((a, b)) = line.split_once('=') {
            Some((a, b))
        } else if let Some((a, b)) = line.split_once('|') {
            Some((a, b))
        } else if line.contains('\t') {
            line.split_once('\t')
        } else {
            None
        };
        let Some((source, target)) = pair else {
            continue;
        };
        let source = source.trim().trim_matches('"').trim();
        let target = target.trim().trim_matches('"').trim();
        if source.is_empty() || target.is_empty() || source.eq_ignore_ascii_case(target) {
            continue;
        }
        if out.iter().any(|(s, _)| s == source) {
            continue;
        }
        out.push((source.to_string(), target.to_string()));
        if out.len() >= 100 {
            break;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_common_glossary_forms() {
        let raw = "# comment\nAPI=接口\nlarge language model => 大语言模型\nprompt\t提示词\nbad line\n";
        let pairs = parse_glossary(raw);
        assert_eq!(
            pairs,
            vec![
                ("API".into(), "接口".into()),
                ("large language model".into(), "大语言模型".into()),
                ("prompt".into(), "提示词".into())
            ]
        );
    }
}
