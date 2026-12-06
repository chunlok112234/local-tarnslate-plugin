//! Hy Translate core.
//!
//! Everything that can be deterministic about a translation request lives here:
//! language detection, sentence segmentation, Hy-MT3 prompt construction,
//! placeholder masking, output cleanup and cache keys.
//!
//! The crate is compiled to WebAssembly for the extension and also compiles
//! natively so the pipeline can be tested with `cargo test`.

pub mod glossary;
pub mod lang;
pub mod mask;
pub mod prepare;
pub mod prompt;
pub mod segment;
pub mod text;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(target_arch = "wasm32")]
mod wasm {
    use js_sys::Array;
    use serde::Serialize;
    use wasm_bindgen::prelude::*;

    use crate::glossary::{parse_glossary, GlossaryPair};
    use crate::mask::{mask_sensitive, restore_tokens, MaskToken};
    use crate::prepare::{
        assemble, prepare, AssembleResult, PrepareOptions, PreparedChunk,
    };
    use crate::prompt::build_prompt;

    fn js_err(message: impl Into<String>) -> JsValue {
        JsValue::from_str(&message.into())
    }

    #[wasm_bindgen(js_name = version)]
    pub fn version() -> String {
        crate::VERSION.to_string()
    }

    #[wasm_bindgen(js_name = detectLanguage)]
    pub fn detect_language(text: &str) -> String {
        crate::lang::detect(text).0
    }

    #[wasm_bindgen(js_name = detectLanguageConfidence)]
    pub fn detect_language_confidence(text: &str) -> f64 {
        crate::lang::detect(text).1
    }

    #[wasm_bindgen(js_name = segmentText)]
    pub fn segment_text(text: &str, max_chars: usize) -> Array {
        let result = Array::new();
        for part in crate::segment::segment(text, max_chars) {
            result.push(&JsValue::from_str(&part));
        }
        result
    }

    #[wasm_bindgen(js_name = buildPrompt)]
    pub fn build_prompt_js(
        text: &str,
        source_name: &str,
        target_name: &str,
        glossary: &str,
    ) -> String {
        build_prompt(text, source_name, target_name, glossary)
    }

    #[wasm_bindgen(js_name = cleanTranslation)]
    pub fn clean_translation_js(raw: &str, source: &str) -> String {
        crate::text::clean_translation(raw, source)
    }

    #[wasm_bindgen(js_name = makeCacheKey)]
    pub fn make_cache_key(text: &str, source: &str, target: &str, extra: &str) -> String {
        crate::text::cache_key(text, source, target, extra)
    }

    #[wasm_bindgen(js_name = estimateTokens)]
    pub fn estimate_tokens(text: &str) -> u32 {
        crate::text::estimate_tokens(text)
    }

    #[wasm_bindgen(js_name = isTranslatable)]
    pub fn is_translatable(text: &str) -> bool {
        crate::text::is_translatable(text)
    }

    #[wasm_bindgen(js_name = hasStructuralMarkers)]
    pub fn has_structural_markers(text: &str) -> bool {
        crate::mask::has_structural_markers(text)
    }

    #[wasm_bindgen(js_name = normalizeMarkers)]
    pub fn normalize_markers(text: &str) -> String {
        crate::mask::normalize_markers(text)
    }

    #[wasm_bindgen(js_name = parseGlossary)]
    pub fn parse_glossary_js(raw: &str) -> Result<JsValue, JsValue> {
        let pairs: Vec<GlossaryPair> = parse_glossary(raw)
            .into_iter()
            .map(|(source, target)| GlossaryPair { source, target })
            .collect();
        serde_wasm_bindgen::to_value(&pairs).map_err(|e| js_err(e.to_string()))
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct MaskResult {
        text: String,
        tokens: Vec<MaskToken>,
    }

    #[wasm_bindgen(js_name = maskSensitive)]
    pub fn mask_sensitive_js(text: &str) -> Result<JsValue, JsValue> {
        let (masked, tokens) = mask_sensitive(text);
        serde_wasm_bindgen::to_value(&MaskResult {
            text: masked,
            tokens,
        })
        .map_err(|e| js_err(e.to_string()))
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct RestoreResult {
        text: String,
        missing: Vec<String>,
    }

    #[wasm_bindgen(js_name = restoreTokens)]
    pub fn restore_tokens_js(text: &str, tokens: JsValue) -> Result<JsValue, JsValue> {
        let tokens: Vec<MaskToken> =
            serde_wasm_bindgen::from_value(tokens).map_err(|e| js_err(e.to_string()))?;
        let (restored, missing) = restore_tokens(text, &tokens);
        serde_wasm_bindgen::to_value(&RestoreResult {
            text: restored,
            missing,
        })
        .map_err(|e| js_err(e.to_string()))
    }

    #[wasm_bindgen(js_name = prepareTranslation)]
    pub fn prepare_translation_js(
        text: &str,
        options: JsValue,
    ) -> Result<JsValue, JsValue> {
        let options: PrepareOptions =
            serde_wasm_bindgen::from_value(options).map_err(|e| js_err(e.to_string()))?;
        let chunks: Vec<PreparedChunk> = prepare(text, &options);
        serde_wasm_bindgen::to_value(&chunks).map_err(|e| js_err(e.to_string()))
    }

    #[wasm_bindgen(js_name = assembleTranslation)]
    pub fn assemble_translation_js(
        chunks: JsValue,
        translations: JsValue,
    ) -> Result<JsValue, JsValue> {
        let chunks: Vec<PreparedChunk> =
            serde_wasm_bindgen::from_value(chunks).map_err(|e| js_err(e.to_string()))?;
        let translations: Vec<String> =
            serde_wasm_bindgen::from_value(translations).map_err(|e| js_err(e.to_string()))?;
        let result: AssembleResult = assemble(&chunks, &translations);
        serde_wasm_bindgen::to_value(&result).map_err(|e| js_err(e.to_string()))
    }
}
