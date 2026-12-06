import type {
  EngineStatus,
  TranslateItem,
  TranslateOptions,
  TranslationEvent,
} from './types';
import type { Settings } from './settings';

export type BackgroundRequest =
  | { type: 'translate'; requestId: string; items: TranslateItem[]; options: TranslateOptions }
  | { type: 'translate:cancel'; requestId: string }
  | { type: 'engine:get-status' }
  | { type: 'engine:load' }
  | { type: 'engine:unload' }
  | { type: 'engine:clear-cache' }
  | { type: 'engine:test-server' }
  | { type: 'cache:stats' }
  | { type: 'ui:open-options' }
  | { type: 'tab:translate-page' }
  | { type: 'tab:restore-page' }
  | { type: 'tab:translate-selection' }
  | { type: 'tab:get-selection' };

export type TabRequest =
  | { type: 'content:translate-page' }
  | { type: 'content:restore-page' }
  | { type: 'content:translate-selection'; text?: string }
  | { type: 'content:get-selection' };

export type TabResponse = {
  ok: boolean;
  text?: string;
  error?: string;
  active?: boolean;
};

export type OffscreenRequest =
  | {
      type: 'offscreen:translate';
      requestId: string;
      tabId?: number;
      items: TranslateItem[];
      options: TranslateOptions;
      settings: Settings;
    }
  | { type: 'offscreen:load'; settings: Settings }
  | { type: 'offscreen:unload' }
  | { type: 'offscreen:status' }
  | { type: 'offscreen:clear-cache' }
  | { type: 'offscreen:cache-stats' }
  | { type: 'offscreen:test-server'; settings: Settings }
  | { type: 'offscreen:cancel'; requestId: string }
  | { type: 'offscreen:cancel-tab'; tabId: number }
  | { type: 'offscreen:hydrate'; status: EngineStatus };

export type OffscreenMessage =
  | { type: 'offscreen:status'; status: EngineStatus }
  | { type: 'offscreen:event'; tabId?: number; event: TranslationEvent }
  | { type: 'offscreen:ready' };

export interface EngineStatusReply {
  ok: boolean;
  status: EngineStatus;
}

export function sendToBackground<T = unknown>(message: BackgroundRequest): Promise<T> {
  return chrome.runtime.sendMessage(message) as Promise<T>;
}

export function sendToTab<T = TabResponse>(tabId: number, message: TabRequest): Promise<T> {
  return chrome.tabs.sendMessage(tabId, message) as Promise<T>;
}

export function newRequestId(prefix = 'req'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
