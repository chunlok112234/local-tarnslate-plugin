import { describe, expect, it } from 'vitest';
import { getLanguage } from '../src/shared/languages';
import { defaultSettings, normalizeSettings } from '../src/shared/settings';

describe('settings normalization', () => {
  it('deep merges nested settings and keeps the language pair', () => {
    const settings = normalizeSettings({
      backend: 'server',
      sourceLang: 'fr',
      targetLang: 'de',
      local: { contextSize: 2048, temperature: 0.2 },
      server: { baseUrl: 'http://127.0.0.1:8080/', model: 'Hy-MT3' },
    });
    expect(settings.backend).toBe('server');
    expect(settings.sourceLang).toBe('fr');
    expect(settings.targetLang).toBe('de');
    expect(settings.local.contextSize).toBe(2048);
    expect(settings.local.temperature).toBe(0.2);
    expect(settings.local.modelFile).toBe('Hy-MT3-1.8B-Q4_K_M.gguf');
    expect(settings.server.baseUrl).toBe('http://127.0.0.1:8080');
  });

  it('clamps unsafe numeric values', () => {
    const defaults = defaultSettings();
    const settings = normalizeSettings({
      maxPageBlocks: 1,
      maxBlockChars: 99,
      local: {
        contextSize: 999999,
        threads: 200,
        temperature: 9,
        topP: -2,
        maxTokens: 1,
      },
      server: { timeoutMs: 1 },
    });
    expect(settings.maxPageBlocks).toBe(20);
    expect(settings.maxBlockChars).toBe(200);
    expect(settings.local.contextSize).toBe(8192);
    expect(settings.local.threads).toBe(32);
    expect(settings.local.temperature).toBe(2);
    expect(settings.local.topP).toBe(0);
    expect(settings.local.maxTokens).toBe(64);
    expect(settings.server.timeoutMs).toBe(10_000);
    expect(defaults.local.modelRepo).toBe('tencent/Hy-MT3-1.8B-GGUF');
  });

  it('repairs invalid language and display values', () => {
    const defaults = defaultSettings();
    const settings = normalizeSettings({
      sourceLang: 'xx',
      targetLang: 'auto',
      pageDisplayMode: 'sideways',
      backend: 'magic',
    });
    expect(settings.sourceLang).toBe('auto');
    expect(settings.targetLang).toBe(defaults.targetLang);
    expect(getLanguage(settings.targetLang)).toBeTruthy();
    expect(settings.pageDisplayMode).toBe('bilingual');
    expect(settings.backend).toBe('local');
  });
});
