export type LanguageGroup = 'common' | 'asia' | 'europe' | 'middle-east' | 'africa';

export interface Language {
  code: string;
  name: string;
  zh: string;
  group: LanguageGroup;
  rtl?: boolean;
}

/**
 * The 102 languages supported by Hy-MT3 (38 inherited from Hy-MT2 + 64 new).
 * Codes follow the model card so they can be sent to the model unchanged.
 */
export const LANGUAGES: Language[] = [
  // Common targets first. The UI still groups the full list.
  { code: 'en', name: 'English', zh: '英语', group: 'common' },
  { code: 'zh', name: 'Chinese', zh: '中文', group: 'common' },
  { code: 'zh-TR', name: 'Traditional Chinese', zh: '繁体中文', group: 'common' },
  { code: 'ja', name: 'Japanese', zh: '日语', group: 'common' },
  { code: 'ko', name: 'Korean', zh: '韩语', group: 'common' },
  { code: 'es', name: 'Spanish', zh: '西班牙语', group: 'common' },
  { code: 'fr', name: 'French', zh: '法语', group: 'common' },
  { code: 'de', name: 'German', zh: '德语', group: 'common' },
  { code: 'pt', name: 'Portuguese', zh: '葡萄牙语', group: 'common' },
  { code: 'ru', name: 'Russian', zh: '俄语', group: 'common' },
  { code: 'ar', name: 'Arabic', zh: '阿拉伯语', group: 'common', rtl: true },
  { code: 'hi', name: 'Hindi', zh: '印地语', group: 'common' },

  // Asia & Pacific
  { code: 'th', name: 'Thai', zh: '泰语', group: 'asia' },
  { code: 'vi', name: 'Vietnamese', zh: '越南语', group: 'asia' },
  { code: 'ms', name: 'Malay', zh: '马来语', group: 'asia' },
  { code: 'id', name: 'Indonesian', zh: '印尼语', group: 'asia' },
  { code: 'tl', name: 'Filipino', zh: '菲律宾语', group: 'asia' },
  { code: 'km', name: 'Khmer', zh: '高棉语', group: 'asia' },
  { code: 'my', name: 'Burmese', zh: '缅甸语', group: 'asia' },
  { code: 'bn', name: 'Bengali', zh: '孟加拉语', group: 'asia' },
  { code: 'ta', name: 'Tamil', zh: '泰米尔语', group: 'asia' },
  { code: 'te', name: 'Telugu', zh: '泰卢固语', group: 'asia' },
  { code: 'mr', name: 'Marathi', zh: '马拉地语', group: 'asia' },
  { code: 'gu', name: 'Gujarati', zh: '古吉拉特语', group: 'asia' },
  { code: 'ur', name: 'Urdu', zh: '乌尔都语', group: 'asia', rtl: true },
  { code: 'bo', name: 'Tibetan', zh: '藏语', group: 'asia' },
  { code: 'yue', name: 'Cantonese', zh: '粤语', group: 'asia' },
  { code: 'mn', name: 'Traditional Mongolian', zh: '传统蒙古语', group: 'asia' },
  { code: 'kk', name: 'Arabic Kazakh', zh: '阿拉伯字母哈萨克语', group: 'asia' },
  { code: 'ug', name: 'Uyghur', zh: '维吾尔语', group: 'asia', rtl: true },
  { code: 'si', name: 'Sinhala', zh: '僧伽罗语', group: 'asia' },
  { code: 'pa', name: 'Punjabi', zh: '旁遮普语', group: 'asia' },
  { code: 'as', name: 'Assamese', zh: '阿萨姆语', group: 'asia' },
  { code: 'or', name: 'Odia', zh: '奥里亚语', group: 'asia' },
  { code: 'kn', name: 'Kannada', zh: '卡纳达语', group: 'asia' },
  { code: 'ml', name: 'Malayalam', zh: '马拉雅拉姆语', group: 'asia' },
  { code: 'ne', name: 'Nepali', zh: '尼泊尔语', group: 'asia' },
  { code: 'sd', name: 'Sindhi', zh: '信德语', group: 'asia', rtl: true },
  { code: 'sa', name: 'Sanskrit', zh: '梵语', group: 'asia' },
  { code: 'ceb', name: 'Cebuano', zh: '宿务语', group: 'asia' },
  { code: 'war', name: 'Waray', zh: '瓦瑞语', group: 'asia' },
  { code: 'jv', name: 'Javanese', zh: '爪哇语', group: 'asia' },
  { code: 'su', name: 'Sundanese', zh: '巽他语', group: 'asia' },
  { code: 'lo', name: 'Lao', zh: '老挝语', group: 'asia' },
  { code: 'kk-Cyrl', name: 'Cyrillic Kazakh', zh: '西里尔哈萨克语', group: 'asia' },
  { code: 'mn-Cyrl', name: 'Cyrillic Mongolian', zh: '西里尔蒙古语', group: 'asia' },

  // Europe
  { code: 'it', name: 'Italian', zh: '意大利语', group: 'europe' },
  { code: 'pl', name: 'Polish', zh: '波兰语', group: 'europe' },
  { code: 'cs', name: 'Czech', zh: '捷克语', group: 'europe' },
  { code: 'nl', name: 'Dutch', zh: '荷兰语', group: 'europe' },
  { code: 'uk', name: 'Ukrainian', zh: '乌克兰语', group: 'europe' },
  { code: 'tr', name: 'Turkish', zh: '土耳其语', group: 'europe' },
  { code: 'el', name: 'Greek', zh: '希腊语', group: 'europe' },
  { code: 'ro', name: 'Romanian', zh: '罗马尼亚语', group: 'europe' },
  { code: 'ca', name: 'Catalan', zh: '加泰罗尼亚语', group: 'europe' },
  { code: 'hu', name: 'Hungarian', zh: '匈牙利语', group: 'europe' },
  { code: 'gl', name: 'Galician', zh: '加利西亚语', group: 'europe' },
  { code: 'bg', name: 'Bulgarian', zh: '保加利亚语', group: 'europe' },
  { code: 'eu', name: 'Basque', zh: '巴斯克语', group: 'europe' },
  { code: 'sr', name: 'Serbian', zh: '塞尔维亚语', group: 'europe' },
  { code: 'hr', name: 'Croatian', zh: '克罗地亚语', group: 'europe' },
  { code: 'lb', name: 'Luxembourgish', zh: '卢森堡语', group: 'europe' },
  { code: 'sk', name: 'Slovak', zh: '斯洛伐克语', group: 'europe' },
  { code: 'mt', name: 'Maltese', zh: '马耳他语', group: 'europe' },
  { code: 'sl', name: 'Slovenian', zh: '斯洛文尼亚语', group: 'europe' },
  { code: 'eo', name: 'Esperanto', zh: '世界语', group: 'europe' },
  { code: 'sq', name: 'Albanian', zh: '阿尔巴尼亚语', group: 'europe' },
  { code: 'yi', name: 'Yiddish', zh: '意第绪语', group: 'europe', rtl: true },
  { code: 'mk', name: 'Macedonian', zh: '马其顿语', group: 'europe' },
  { code: 'hy', name: 'Armenian', zh: '亚美尼亚语', group: 'europe' },
  { code: 'be', name: 'Belarusian', zh: '白俄罗斯语', group: 'europe' },
  { code: 'ka', name: 'Georgian', zh: '格鲁吉亚语', group: 'europe' },
  { code: 'lt', name: 'Lithuanian', zh: '立陶宛语', group: 'europe' },
  { code: 'az', name: 'Azerbaijani', zh: '阿塞拜疆语', group: 'europe' },
  { code: 'lv', name: 'Latvian', zh: '拉脱维亚语', group: 'europe' },
  { code: 'uz', name: 'Uzbek', zh: '乌兹别克语', group: 'europe' },
  { code: 'et', name: 'Estonian', zh: '爱沙尼亚语', group: 'europe' },
  { code: 'ky', name: 'Kyrgyz', zh: '吉尔吉斯语', group: 'europe' },
  { code: 'fi', name: 'Finnish', zh: '芬兰语', group: 'europe' },
  { code: 'sv', name: 'Swedish', zh: '瑞典语', group: 'europe' },
  { code: 'tg', name: 'Tajik', zh: '塔吉克语', group: 'europe' },
  { code: 'tk', name: 'Turkmen', zh: '土库曼语', group: 'europe' },
  { code: 'da', name: 'Danish', zh: '丹麦语', group: 'europe' },
  { code: 'tt', name: 'Tatar', zh: '鞑靼语', group: 'europe' },
  { code: 'nb', name: 'Norwegian', zh: '挪威语', group: 'europe' },
  { code: 'ba', name: 'Bashkir', zh: '巴什基尔语', group: 'europe' },
  { code: 'nn', name: 'Norwegian Nynorsk', zh: '新挪威语', group: 'europe' },
  { code: 'is', name: 'Icelandic', zh: '冰岛语', group: 'europe' },
  { code: 'cy', name: 'Welsh', zh: '威尔士语', group: 'europe' },
  { code: 'ga', name: 'Irish', zh: '爱尔兰语', group: 'europe' },
  { code: 'gd', name: 'Scottish Gaelic', zh: '苏格兰盖尔语', group: 'europe' },

  // Middle East & Central Asia
  { code: 'fa', name: 'Persian', zh: '波斯语', group: 'middle-east', rtl: true },
  { code: 'he', name: 'Hebrew', zh: '希伯来语', group: 'middle-east', rtl: true },
  { code: 'ps', name: 'Pashto', zh: '普什图语', group: 'middle-east', rtl: true },
  { code: 'ckb', name: 'Central Kurdish', zh: '中库尔德语', group: 'middle-east', rtl: true },
  { code: 'ku', name: 'Kurdish', zh: '库尔德语', group: 'middle-east' },

  // Africa & Caribbean
  { code: 'af', name: 'Afrikaans', zh: '南非荷兰语', group: 'africa' },
  { code: 'sw', name: 'Swahili', zh: '斯瓦希里语', group: 'africa' },
  { code: 'am', name: 'Amharic', zh: '阿姆哈拉语', group: 'africa' },
  { code: 'so', name: 'Somali', zh: '索马里语', group: 'africa' },
  { code: 'mg', name: 'Malagasy', zh: '马达加斯加语', group: 'africa' },
  { code: 'ht', name: 'Haitian Creole', zh: '海地克里奥尔语', group: 'africa' },
];

export const LANGUAGE_GROUPS: Array<{ id: LanguageGroup; label: string }> = [
  { id: 'common', label: 'Common' },
  { id: 'asia', label: 'Asia & Pacific' },
  { id: 'europe', label: 'Europe' },
  { id: 'middle-east', label: 'Middle East & Central Asia' },
  { id: 'africa', label: 'Africa & Caribbean' },
];

const BY_CODE = new Map(LANGUAGES.map((language) => [language.code, language]));

export const AUTO_LANGUAGE = 'auto';

export function getLanguage(code: string): Language | undefined {
  return BY_CODE.get(code);
}

export function languageName(code: string): string {
  return getLanguage(code)?.name ?? code;
}

export function languageOptionLabel(code: string): string {
  const language = getLanguage(code);
  return language ? `${language.name} · ${language.zh}` : code;
}

export function isRtl(code: string): boolean {
  return getLanguage(code)?.rtl ?? false;
}

export function promptLanguageName(code: string): string {
  if (code === AUTO_LANGUAGE) return 'Auto';
  return getLanguage(code)?.name ?? code;
}

export function isValidLanguage(code: string): boolean {
  return code === AUTO_LANGUAGE || BY_CODE.has(code);
}

export function sortLanguagesForSelect(): Language[] {
  const groupOrder = new Map(LANGUAGE_GROUPS.map((group, index) => [group.id, index]));
  return [...LANGUAGES].sort((a, b) => {
    const groupDelta = (groupOrder.get(a.group) ?? 99) - (groupOrder.get(b.group) ?? 99);
    return groupDelta !== 0 ? groupDelta : a.name.localeCompare(b.name);
  });
}

/**
 * Pick a sensible default target from the browser UI language. The user can
 * change it at any time from the popup.
 */
export function defaultTargetLanguage(): string {
  let ui = 'en';
  try {
    ui = chrome.i18n.getUILanguage?.() ?? navigator.language ?? 'en';
  } catch {
    ui = typeof navigator !== 'undefined' ? navigator.language : 'en';
  }
  const lower = ui.toLowerCase();
  if (lower.startsWith('zh')) {
    return lower.includes('hant') || lower.includes('tw') || lower.includes('hk') || lower.includes('mo')
      ? 'zh-TR'
      : 'zh';
  }
  const base = lower.split('-')[0] ?? 'en';
  const aliases: Record<string, string> = {
    en: 'en',
    fr: 'fr',
    de: 'de',
    es: 'es',
    pt: 'pt',
    it: 'it',
    ja: 'ja',
    ko: 'ko',
    ru: 'ru',
    ar: 'ar',
    hi: 'hi',
    th: 'th',
    vi: 'vi',
    id: 'id',
    ms: 'ms',
    tr: 'tr',
    nl: 'nl',
    pl: 'pl',
    uk: 'uk',
    sv: 'sv',
    da: 'da',
    nb: 'nb',
    fi: 'fi',
    cs: 'cs',
    el: 'el',
    he: 'he',
    fa: 'fa',
    ur: 'ur',
    bn: 'bn',
    ta: 'ta',
    te: 'te',
    mr: 'mr',
    gu: 'gu',
    pa: 'pa',
    ro: 'ro',
    hu: 'hu',
    bg: 'bg',
    sk: 'sk',
    sl: 'sl',
    hr: 'hr',
    sr: 'sr',
    ca: 'ca',
    gl: 'gl',
    eu: 'eu',
    af: 'af',
    sw: 'sw',
    am: 'am',
    ne: 'ne',
    si: 'si',
    km: 'km',
    my: 'my',
    lo: 'lo',
    mn: 'mn',
    kk: 'kk',
    uz: 'uz',
    az: 'az',
    ka: 'ka',
    hy: 'hy',
    is: 'is',
    ga: 'ga',
    cy: 'cy',
    eo: 'eo',
  };
  return aliases[base] ?? 'en';
}
