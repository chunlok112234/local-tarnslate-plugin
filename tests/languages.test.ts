import { describe, expect, it } from 'vitest';
import {
  LANGUAGES,
  defaultTargetLanguage,
  getLanguage,
  isRtl,
  languageName,
  promptLanguageName,
} from '../src/shared/languages';

const EXPECTED_CODES = [
  'zh',
  'en',
  'fr',
  'pt',
  'es',
  'ja',
  'tr',
  'ru',
  'ar',
  'ko',
  'th',
  'it',
  'de',
  'vi',
  'ms',
  'id',
  'tl',
  'hi',
  'zh-TR',
  'pl',
  'cs',
  'nl',
  'km',
  'my',
  'fa',
  'gu',
  'ur',
  'te',
  'mr',
  'he',
  'bn',
  'ta',
  'uk',
  'bo',
  'mn',
  'yue',
  'kk',
  'ug',
  'el',
  'cy',
  'si',
  'ro',
  'ca',
  'pa',
  'hu',
  'gl',
  'sd',
  'bg',
  'eu',
  'as',
  'sr',
  'af',
  'or',
  'hr',
  'lb',
  'kn',
  'sk',
  'mt',
  'ml',
  'sl',
  'eo',
  'sa',
  'sq',
  'yi',
  'lo',
  'mk',
  'hy',
  'jv',
  'be',
  'ka',
  'su',
  'lt',
  'az',
  'ceb',
  'lv',
  'uz',
  'war',
  'et',
  'ky',
  'sw',
  'fi',
  'tk',
  'am',
  'sv',
  'tg',
  'so',
  'da',
  'tt',
  'mg',
  'nb',
  'ba',
  'ht',
  'nn',
  'ku',
  'kk-Cyrl',
  'is',
  'ckb',
  'mn-Cyrl',
  'ga',
  'ps',
  'gd',
  'ne',
];

describe('language table', () => {
  it('contains the 102 unique Hy-MT3 languages', () => {
    const codes = LANGUAGES.map((language) => language.code);
    expect(codes).toHaveLength(102);
    expect(new Set(codes).size).toBe(102);
    expect([...codes].sort()).toEqual([...EXPECTED_CODES].sort());
  });

  it('maps display and prompt names', () => {
    expect(languageName('zh-TR')).toBe('Traditional Chinese');
    expect(promptLanguageName('zh-TR')).toBe('Traditional Chinese');
    expect(getLanguage('ceb')?.name).toBe('Cebuano');
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('en')).toBe(false);
  });

  it('picks a supported default target', () => {
    expect(getLanguage(defaultTargetLanguage())).toBeTruthy();
  });
});
