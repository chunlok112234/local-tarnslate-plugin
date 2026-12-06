import type { OffscreenMessage, OffscreenRequest } from '../shared/protocol';
import { toErrorMessage } from './backend';
import { TranslationEngine } from './engine';

const statusElement = document.getElementById('status');

function setPageStatus(text: string): void {
  if (statusElement) statusElement.textContent = text;
}

const engine = new TranslationEngine({
  onStatus: (status) => {
    setPageStatus(
      status.phase === 'ready'
        ? 'Local translation engine ready.'
        : status.message ?? status.phase,
    );
    const message: OffscreenMessage = { type: 'offscreen:status', status };
    void chrome.runtime.sendMessage(message).catch(() => undefined);
  },
  onEvent: (tabId, event) => {
    const message: OffscreenMessage = { type: 'offscreen:event', tabId, event };
    void chrome.runtime.sendMessage(message).catch(() => undefined);
  },
});

const ready = engine
  .initialize()
  .then(() => {
    setPageStatus('Local translation engine ready.');
    const message: OffscreenMessage = { type: 'offscreen:ready' };
    void chrome.runtime.sendMessage(message).catch(() => undefined);
  })
  .catch((error) => {
    const text = `Engine failed to start: ${toErrorMessage(error)}`;
    setPageStatus(text);
    const message: OffscreenMessage = {
      type: 'offscreen:status',
      status: {
        phase: 'error',
        backend: 'local',
        message: text,
      },
    };
    void chrome.runtime.sendMessage(message).catch(() => undefined);
  });

chrome.runtime.onMessage.addListener(
  (message: OffscreenRequest, _sender, sendResponse: (response: unknown) => void) => {
    if (!message || typeof message.type !== 'string') return false;
    if (!message.type.startsWith('offscreen:')) return false;
    if (message.type === 'offscreen:status') {
      sendResponse({ ok: true, status: engine.getStatus() });
      return false;
    }

    void ready.then(async () => {
      switch (message.type) {
        case 'offscreen:translate':
          engine.enqueue(
            {
              requestId: message.requestId,
              items: message.items,
              options: message.options,
            },
            message.settings,
            message.tabId,
          );
          sendResponse({ ok: true, accepted: true });
          break;
        case 'offscreen:load': {
          const status = await engine.load(message.settings);
          sendResponse({ ok: true, status });
          break;
        }
        case 'offscreen:unload': {
          const status = await engine.unload();
          sendResponse({ ok: true, status });
          break;
        }
        case 'offscreen:clear-cache': {
          const stats = await engine.clearCache();
          sendResponse({ ok: true, stats });
          break;
        }
        case 'offscreen:cache-stats': {
          const stats = await engine.cacheStats();
          sendResponse({ ok: true, stats });
          break;
        }
        case 'offscreen:test-server': {
          const result = await engine.testServer(message.settings);
          sendResponse(result);
          break;
        }
        case 'offscreen:cancel':
          engine.cancel(message.requestId);
          sendResponse({ ok: true });
          break;
        case 'offscreen:cancel-tab':
          engine.cancelTab(message.tabId);
          sendResponse({ ok: true });
          break;
        case 'offscreen:hydrate':
          engine.hydrateStatus(message.status);
          sendResponse({ ok: true, status: engine.getStatus() });
          break;
        default:
          sendResponse({ ok: false, error: 'Unknown offscreen request' });
      }
    }).catch((error) => {
      sendResponse({ ok: false, error: toErrorMessage(error) });
    });

    return true;
  },
);
