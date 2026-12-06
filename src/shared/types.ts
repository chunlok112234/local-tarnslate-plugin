export type EnginePhase = 'unloaded' | 'downloading' | 'loading' | 'ready' | 'error';

export interface EngineProgress {
  received: number;
  total: number;
  speed?: number;
}

export interface EngineStatus {
  phase: EnginePhase;
  backend: 'local' | 'server';
  progress?: EngineProgress;
  message?: string;
  modelLabel?: string;
  downloaded?: boolean;
  loadedAt?: number;
  contextSize?: number;
  device?: string;
}

export interface TranslateItem {
  id: string;
  text: string;
}

export interface TranslateOptions {
  sourceLang: string;
  targetLang: string;
  glossary: string;
  maxChunkChars: number;
  maxTokens: number;
  temperature: number;
  topP: number;
  topK: number;
  repetitionPenalty: number;
}

export interface PreparedChunk {
  id: number;
  source: string;
  prompt: string;
  leading: string;
  trailing: string;
  tokenMarkers: string[];
  tokenValues: string[];
}

export interface AssembleResult {
  text: string;
  warnings: string[];
}

export interface TranslateRequest {
  requestId: string;
  items: TranslateItem[];
  options: TranslateOptions;
}

export type TranslationEvent =
  | { type: 'translation:start'; requestId: string; total: number }
  | {
      type: 'translation:item';
      requestId: string;
      itemId: string;
      delta?: string;
      text?: string;
      done?: boolean;
      cached?: boolean;
      error?: string;
    }
  | { type: 'translation:done'; requestId: string; warnings?: string[] }
  | { type: 'translation:error'; requestId: string; error: string };

export function isTranslationEvent(value: unknown): value is TranslationEvent {
  if (!value || typeof value !== 'object') return false;
  const type = (value as { type?: unknown }).type;
  return typeof type === 'string' && type.startsWith('translation:');
}
