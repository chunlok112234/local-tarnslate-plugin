import init, * as core from '../wasm/pkg/hy_core.js';
import wasmUrl from '../wasm/pkg/hy_core_bg.wasm?url';
import type { AssembleResult, PreparedChunk } from './types';

export interface PrepareOptions {
  sourceName: string;
  targetName: string;
  glossary: string;
  maxChars: number;
  mask: boolean;
}

export interface MaskToken {
  marker: string;
  value: string;
}

let ready: Promise<void> | null = null;

export function initCore(): Promise<void> {
  if (!ready) {
    ready = init({ module_or_path: wasmUrl })
      .then(() => undefined)
      .catch((error) => {
        ready = null;
        throw error;
      });
  }
  return ready;
}

export function detectLanguage(text: string): string {
  return core.detectLanguage(text);
}

export function detectLanguageConfidence(text: string): number {
  return core.detectLanguageConfidence(text);
}

export function segmentText(text: string, maxChars: number): string[] {
  return core.segmentText(text, maxChars) as string[];
}

export function buildPrompt(
  text: string,
  sourceName: string,
  targetName: string,
  glossary: string,
): string {
  return core.buildPrompt(text, sourceName, targetName, glossary);
}

export function cleanTranslation(raw: string, source: string): string {
  return core.cleanTranslation(raw, source);
}

export function makeCacheKey(
  text: string,
  source: string,
  target: string,
  extra: string,
): string {
  return core.makeCacheKey(text, source, target, extra);
}

export function estimateTokens(text: string): number {
  return core.estimateTokens(text);
}

export function isTranslatable(text: string): boolean {
  return core.isTranslatable(text);
}

export function prepareTranslation(text: string, options: PrepareOptions): PreparedChunk[] {
  return core.prepareTranslation(text, options) as PreparedChunk[];
}

export function assembleTranslation(
  chunks: PreparedChunk[],
  translations: string[],
): AssembleResult {
  return core.assembleTranslation(chunks, translations) as AssembleResult;
}

export function maskSensitive(text: string): { text: string; tokens: MaskToken[] } {
  return core.maskSensitive(text) as { text: string; tokens: MaskToken[] };
}

export function restoreTokens(
  text: string,
  tokens: MaskToken[],
): { text: string; missing: string[] } {
  return core.restoreTokens(text, tokens) as { text: string; missing: string[] };
}

export function normalizeMarkers(text: string): string {
  return core.normalizeMarkers(text);
}

export function parseGlossary(raw: string): Array<{ source: string; target: string }> {
  return core.parseGlossary(raw) as Array<{ source: string; target: string }>;
}

export function hasStructuralMarkers(text: string): boolean {
  return core.hasStructuralMarkers(text);
}

export function coreVersion(): string {
  return core.version();
}
