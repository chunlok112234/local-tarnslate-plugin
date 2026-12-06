import { defaultTargetLanguage, getLanguage } from './languages';

export type BackendKind = 'local' | 'server';
export type DisplayMode = 'bilingual' | 'replace';

export interface LocalModelSettings {
  modelRepo: string;
  modelFile: string;
  useCustomModelUrl: boolean;
  modelUrl: string;
  contextSize: number;
  threads: number;
  batchSize: number;
  nGpuLayers: number;
  temperature: number;
  topP: number;
  topK: number;
  repetitionPenalty: number;
  maxTokens: number;
}

export interface ServerSettings {
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
}

export interface Settings {
  version: number;
  backend: BackendKind;
  sourceLang: string;
  targetLang: string;
  autoTranslateSelection: boolean;
  pageDisplayMode: DisplayMode;
  translateDynamicContent: boolean;
  glossary: string;
  maxBlockChars: number;
  maxPageBlocks: number;
  selectionMaxChars: number;
  keepModelLoaded: boolean;
  local: LocalModelSettings;
  server: ServerSettings;
}

export const SETTINGS_KEY = 'hySettings';
export const ENGINE_STATUS_KEY = 'hyEngineStatus';

export function defaultSettings(): Settings {
  return {
    version: 1,
    backend: 'local',
    sourceLang: 'auto',
    targetLang: defaultTargetLanguage(),
    autoTranslateSelection: false,
    pageDisplayMode: 'bilingual',
    translateDynamicContent: false,
    glossary: '',
    maxBlockChars: 1800,
    maxPageBlocks: 400,
    selectionMaxChars: 8000,
    keepModelLoaded: true,
    local: {
      modelRepo: 'tencent/Hy-MT3-1.8B-GGUF',
      modelFile: 'Hy-MT3-1.8B-Q4_K_M.gguf',
      useCustomModelUrl: false,
      modelUrl: '',
      contextSize: 4096,
      threads: 0,
      batchSize: 256,
      nGpuLayers: 0,
      temperature: 0.7,
      topP: 0.6,
      topK: 20,
      repetitionPenalty: 1.05,
      maxTokens: 1024,
    },
    server: {
      baseUrl: 'http://127.0.0.1:8080',
      model: 'Hy-MT3-1.8B',
      apiKey: '',
      timeoutMs: 120_000,
    },
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function merge<T>(base: T, patch: unknown): T {
  if (!isObject(base) || !isObject(patch)) {
    return (patch === undefined ? base : (patch as T));
  }
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const current = result[key];
    result[key] = isObject(current) && isObject(value) ? merge(current, value) : value;
  }
  return result as T;
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

export function normalizeSettings(input: unknown): Settings {
  const defaults = defaultSettings();
  const merged = merge(defaults, input);

  if (merged.backend !== 'server') merged.backend = 'local';
  if (merged.sourceLang !== 'auto' && !getLanguage(merged.sourceLang)) {
    merged.sourceLang = 'auto';
  }
  if (!getLanguage(merged.targetLang) || merged.targetLang === 'auto') {
    merged.targetLang = defaults.targetLang;
  }
  if (merged.pageDisplayMode !== 'replace') merged.pageDisplayMode = 'bilingual';

  merged.maxBlockChars = clamp(merged.maxBlockChars, 200, 6000, defaults.maxBlockChars);
  merged.maxPageBlocks = clamp(merged.maxPageBlocks, 20, 2000, defaults.maxPageBlocks);
  merged.selectionMaxChars = clamp(
    merged.selectionMaxChars,
    200,
    20_000,
    defaults.selectionMaxChars,
  );

  merged.local.contextSize = clamp(merged.local.contextSize, 1024, 8192, defaults.local.contextSize);
  merged.local.threads = clamp(merged.local.threads, 0, 32, 0);
  merged.local.batchSize = clamp(merged.local.batchSize, 32, 1024, defaults.local.batchSize);
  merged.local.nGpuLayers = clamp(merged.local.nGpuLayers, 0, 200, 0);
  merged.local.temperature = clamp(merged.local.temperature, 0, 2, defaults.local.temperature);
  merged.local.topP = clamp(merged.local.topP, 0, 1, defaults.local.topP);
  merged.local.topK = clamp(merged.local.topK, 1, 200, defaults.local.topK);
  merged.local.repetitionPenalty = clamp(
    merged.local.repetitionPenalty,
    0.8,
    2,
    defaults.local.repetitionPenalty,
  );
  merged.local.maxTokens = clamp(merged.local.maxTokens, 64, 4096, defaults.local.maxTokens);
  merged.server.timeoutMs = clamp(
    merged.server.timeoutMs,
    10_000,
    600_000,
    defaults.server.timeoutMs,
  );
  merged.server.baseUrl = String(merged.server.baseUrl || defaults.server.baseUrl).replace(
    /\/+$/,
    '',
  );

  return merged;
}

export async function getSettings(): Promise<Settings> {
  try {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    return normalizeSettings(stored[SETTINGS_KEY]);
  } catch {
    return defaultSettings();
  }
}

export async function saveSettings(patch: unknown): Promise<Settings> {
  const current = await getSettings();
  const next = normalizeSettings(merge(current, patch));
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function resetSettings(): Promise<Settings> {
  const next = defaultSettings();
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export function watchSettings(callback: (settings: Settings) => void): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string,
  ) => {
    if (area !== 'local' || !changes[SETTINGS_KEY]) return;
    callback(normalizeSettings(changes[SETTINGS_KEY].newValue));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
