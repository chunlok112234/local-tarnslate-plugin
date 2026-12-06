use whatlang::detect as detect_whatlang;

/// Best-effort source language detection.
///
/// The model can translate without a source hint, so an uncertain result is
/// reported as `und` (undetermined) instead of guessing. The extension treats
/// `auto` and `und` the same way.
pub fn detect(text: &str) -> (String, f64) {
    let text = text.trim();
    if text.is_empty() {
        return ("und".to_string(), 0.0);
    }

    let info = detect_whatlang(text);
    if let Some(info) = info.as_ref() {
        let code = map_iso3(info.lang().code());
        if code != "und" && info.confidence() >= 0.25 {
            return (code.to_string(), info.confidence());
        }
    }

    if let Some((code, confidence)) = script_hint(text) {
        return (code.to_string(), confidence);
    }

    if let Some(info) = info.as_ref() {
        let code = map_iso3(info.lang().code());
        if code != "und" && info.confidence() >= 0.12 {
            return (code.to_string(), info.confidence());
        }
    }

    ("und".to_string(), 0.0)
}

fn map_iso3(code: &str) -> &'static str {
    match code {
        "cmn" => "zh",
        "eng" => "en",
        "jpn" => "ja",
        "kor" => "ko",
        "rus" => "ru",
        "spa" => "es",
        "por" => "pt",
        "fra" => "fr",
        "deu" => "de",
        "ita" => "it",
        "tur" => "tr",
        "ara" => "ar",
        "hin" => "hi",
        "ben" => "bn",
        "urd" => "ur",
        "tam" => "ta",
        "tel" => "te",
        "mar" => "mr",
        "guj" => "gu",
        "pan" => "pa",
        "tha" => "th",
        "vie" => "vi",
        "ind" => "id",
        "msa" => "ms",
        "tgl" => "tl",
        "nld" => "nl",
        "pol" => "pl",
        "ces" => "cs",
        "ukr" => "uk",
        "ron" => "ro",
        "hun" => "hu",
        "bul" => "bg",
        "ell" => "el",
        "heb" => "he",
        "fas" => "fa",
        "kat" => "ka",
        "hye" => "hy",
        "aze" => "az",
        "uzb" => "uz",
        "kaz" => "kk",
        "kir" => "ky",
        "tgk" => "tg",
        "tuk" => "tk",
        "tat" => "tt",
        "bak" => "ba",
        "mon" => "mn",
        "bod" => "bo",
        "uig" => "ug",
        "yue" => "yue",
        "mya" => "my",
        "khm" => "km",
        "lao" => "lo",
        "sin" => "si",
        "nep" => "ne",
        "mal" => "ml",
        "kan" => "kn",
        "ori" => "or",
        "asm" => "as",
        "san" => "sa",
        "snd" => "sd",
        "pus" => "ps",
        "kur" => "ku",
        "ckb" => "ckb",
        "sqi" => "sq",
        "mkd" => "mk",
        "srp" => "sr",
        "hrv" => "hr",
        "slv" => "sl",
        "slk" => "sk",
        "lit" => "lt",
        "lav" => "lv",
        "est" => "et",
        "fin" => "fi",
        "swe" => "sv",
        "dan" => "da",
        "nob" => "nb",
        "nno" => "nn",
        "isl" => "is",
        "gle" => "ga",
        "gla" => "gd",
        "cym" => "cy",
        "eus" => "eu",
        "cat" => "ca",
        "glg" => "gl",
        "afr" => "af",
        "epo" => "eo",
        "yid" => "yi",
        "mlt" => "mt",
        "ltz" => "lb",
        "jav" => "jv",
        "sun" => "su",
        "ceb" => "ceb",
        "war" => "war",
        "swa" => "sw",
        "amh" => "am",
        "som" => "so",
        "mlg" => "mg",
        "hat" => "ht",
        _ => "und",
    }
}

#[derive(Default)]
struct ScriptCounts {
    han: usize,
    kana: usize,
    hangul: usize,
    cyrillic: usize,
    arabic: usize,
    latin: usize,
    devanagari: usize,
    bengali: usize,
    gurmukhi: usize,
    gujarati: usize,
    tamil: usize,
    telugu: usize,
    kannada: usize,
    malayalam: usize,
    sinhala: usize,
    thai: usize,
    lao: usize,
    khmer: usize,
    myanmar: usize,
    hebrew: usize,
    greek: usize,
    georgian: usize,
    armenian: usize,
    ethiopic: usize,
    tibetan: usize,
    mongolian: usize,
}

impl ScriptCounts {
    fn total(&self) -> usize {
        self.han
            + self.kana
            + self.hangul
            + self.cyrillic
            + self.arabic
            + self.latin
            + self.devanagari
            + self.bengali
            + self.gurmukhi
            + self.gujarati
            + self.tamil
            + self.telugu
            + self.kannada
            + self.malayalam
            + self.sinhala
            + self.thai
            + self.lao
            + self.khmer
            + self.myanmar
            + self.hebrew
            + self.greek
            + self.georgian
            + self.armenian
            + self.ethiopic
            + self.tibetan
            + self.mongolian
    }
}

fn script_hint(text: &str) -> Option<(&'static str, f64)> {
    let mut counts = ScriptCounts::default();
    for ch in text.chars() {
        let cp = ch as u32;
        match cp {
            0x3040..=0x30FF | 0x31F0..=0x31FF => counts.kana += 1,
            0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xF900..=0xFAFF | 0x20000..=0x2FA1F => {
                counts.han += 1
            }
            0xAC00..=0xD7AF | 0x1100..=0x11FF => counts.hangul += 1,
            0x0400..=0x04FF | 0x0500..=0x052F => counts.cyrillic += 1,
            0x0600..=0x06FF | 0x0750..=0x077F | 0x08A0..=0x08FF | 0xFB50..=0xFDFF | 0xFE70..=0xFEFF => {
                counts.arabic += 1
            }
            0x0041..=0x005A | 0x0061..=0x007A | 0x00C0..=0x024F | 0x1E00..=0x1EFF => {
                counts.latin += 1
            }
            0x0900..=0x097F => counts.devanagari += 1,
            0x0980..=0x09FF => counts.bengali += 1,
            0x0A00..=0x0A7F => counts.gurmukhi += 1,
            0x0A80..=0x0AFF => counts.gujarati += 1,
            0x0B80..=0x0BFF => counts.tamil += 1,
            0x0C00..=0x0C7F => counts.telugu += 1,
            0x0C80..=0x0CFF => counts.kannada += 1,
            0x0D00..=0x0D7F => counts.malayalam += 1,
            0x0D80..=0x0DFF => counts.sinhala += 1,
            0x0E00..=0x0E7F => counts.thai += 1,
            0x0E80..=0x0EFF => counts.lao += 1,
            0x1780..=0x17FF => counts.khmer += 1,
            0x1000..=0x109F | 0xA9E0..=0xA9FF | 0xAA60..=0xAA7F => counts.myanmar += 1,
            0x0590..=0x05FF | 0xFB1D..=0xFB4F => counts.hebrew += 1,
            0x0370..=0x03FF | 0x1F00..=0x1FFF => counts.greek += 1,
            0x10A0..=0x10FF | 0x2D00..=0x2D2F => counts.georgian += 1,
            0x0530..=0x058F => counts.armenian += 1,
            0x1200..=0x137F | 0x1380..=0x139F | 0x2D80..=0x2DDF => counts.ethiopic += 1,
            0x0F00..=0x0FFF => counts.tibetan += 1,
            0x1800..=0x18AF => counts.mongolian += 1,
            _ => {}
        }
    }

    let total = counts.total();
    if total < 2 {
        return None;
    }

    if counts.kana > 0 {
        return Some(("ja", 0.9));
    }
    if counts.hangul * 2 >= total {
        return Some(("ko", 0.9));
    }
    if counts.han * 2 >= total {
        return Some(("zh", 0.85));
    }
    if counts.cyrillic * 2 >= total {
        return Some((cyrillic_language(text), 0.75));
    }
    if counts.arabic * 2 >= total {
        return Some((arabic_language(text), 0.75));
    }
    if counts.hebrew * 2 >= total {
        let code = if text.chars().any(|c| matches!(c, 'װ' | 'ױ' | 'ײ')) {
            "yi"
        } else {
            "he"
        };
        return Some((code, 0.8));
    }
    if counts.devanagari * 2 >= total {
        return Some(("hi", 0.7));
    }
    if counts.bengali * 2 >= total {
        return Some(("bn", 0.8));
    }
    if counts.gurmukhi * 2 >= total {
        return Some(("pa", 0.85));
    }
    if counts.gujarati * 2 >= total {
        return Some(("gu", 0.85));
    }
    if counts.tamil * 2 >= total {
        return Some(("ta", 0.85));
    }
    if counts.telugu * 2 >= total {
        return Some(("te", 0.85));
    }
    if counts.kannada * 2 >= total {
        return Some(("kn", 0.85));
    }
    if counts.malayalam * 2 >= total {
        return Some(("ml", 0.85));
    }
    if counts.sinhala * 2 >= total {
        return Some(("si", 0.85));
    }
    if counts.thai * 2 >= total {
        return Some(("th", 0.85));
    }
    if counts.lao * 2 >= total {
        return Some(("lo", 0.85));
    }
    if counts.khmer * 2 >= total {
        return Some(("km", 0.85));
    }
    if counts.myanmar * 2 >= total {
        return Some(("my", 0.85));
    }
    if counts.greek * 2 >= total {
        return Some(("el", 0.85));
    }
    if counts.georgian * 2 >= total {
        return Some(("ka", 0.85));
    }
    if counts.armenian * 2 >= total {
        return Some(("hy", 0.85));
    }
    if counts.ethiopic * 2 >= total {
        return Some(("am", 0.8));
    }
    if counts.tibetan * 2 >= total {
        return Some(("bo", 0.8));
    }
    if counts.mongolian * 2 >= total {
        return Some(("mn", 0.75));
    }

    None
}

fn cyrillic_language(text: &str) -> &'static str {
    if text.chars().any(|c| matches!(c, 'і' | 'ї' | 'є' | 'ґ' | 'І' | 'Ї' | 'Є' | 'Ґ')) {
        "uk"
    } else if text.chars().any(|c| matches!(c, 'ђ' | 'ћ' | 'љ' | 'њ' | 'џ' | 'Ђ' | 'Ћ' | 'Љ' | 'Њ' | 'Џ')) {
        "sr"
    } else if text.chars().any(|c| matches!(c, 'ѓ' | 'ќ' | 'ѕ' | 'Ѓ' | 'Ќ' | 'Ѕ')) {
        "mk"
    } else if text.chars().any(|c| matches!(c, 'ў' | 'Ў')) {
        "be"
    } else {
        "ru"
    }
}

fn arabic_language(text: &str) -> &'static str {
    if text.chars().any(|c| matches!(c, 'پ' | 'چ' | 'ژ' | 'گ' | 'ک' | 'ی')) {
        "fa"
    } else if text.chars().any(|c| matches!(c, 'ٹ' | 'ڈ' | 'ڑ' | 'ں' | 'ے')) {
        "ur"
    } else if text.chars().any(|c| matches!(c, 'ە' | 'ۆ' | 'ۈ' | 'ۋ')) {
        "ug"
    } else if text.chars().any(|c| matches!(c, 'ڪ' | 'ڳ' | 'ڻ')) {
        "sd"
    } else if text.chars().any(|c| matches!(c, 'ڕ' | 'ڵ' | 'ێ')) {
        "ckb"
    } else {
        "ar"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_major_scripts() {
        assert_eq!(detect("Hello, this is a simple English sentence.").0, "en");
        assert_eq!(detect("今天天气真好，我们出去走走吧。").0, "zh");
        assert_eq!(detect("今日はとても良い天気ですね。").0, "ja");
        assert_eq!(detect("오늘 날씨가 정말 좋네요.").0, "ko");
        assert_eq!(detect("Сегодня прекрасная погода.").0, "ru");
        assert_eq!(detect("यह एक सरल वाक्य है।").0, "hi");
        assert_eq!(detect("นี่คือประโยคง่ายๆ").0, "th");
    }

    #[test]
    fn empty_and_symbols_are_undetermined() {
        assert_eq!(detect("").0, "und");
        assert_eq!(detect("1234 !!!").0, "und");
    }
}
