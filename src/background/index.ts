import type {
  BackgroundRequest,
  OffscreenMessage,
  OffscreenRequest,
  TabRequest,
  TabResponse,
} from '../shared/protocol';
import {
  defaultSettings,
  ENGINE_STATUS_KEY,
  getSettings,
  SETTINGS_KEY,
} from '../shared/settings';
import type { EngineStatus, TranslationEvent } from '../shared/types';

const OFFSCREEN_PATH = 'offscreen.html';
const OFFSCREEN_URL = chrome.runtime.getURL(OFFSCREEN_PATH);

let creatingOffscreen: Promise<void> | null = null;
let hydrated = false;
let lastStatusWrite = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return String(error);
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function hasOffscreen(): Promise<boolean> {
  try {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [OFFSCREEN_URL],
    });
    return contexts.length > 0;
  } catch {
    return false;
  }
}

async function ensureOffscreen(): Promise<void> {
  if (await hasOffscreen()) return;
  if (creatingOffscreen) return creatingOffscreen;

  creatingOffscreen = (async () => {
    hydrated = false;
    try {
      await chrome.offscreen.createDocument({
        url: OFFSCREEN_PATH,
        reasons: [chrome.offscreen.Reason.WORKERS],
        justification: 'Run the local Hy-MT3 translation model in a long-lived worker.',
      });
    } finally {
      creatingOffscreen = null;
    }
  })();

  return creatingOffscreen;
}

async function rawSend<T>(message: OffscreenRequest, timeoutMs: number): Promise<T> {
  const response = await withTimeout(
    chrome.runtime.sendMessage(message) as Promise<T>,
    timeoutMs,
    'The local translation engine did not respond.',
  );
  if (!response) throw new Error('The local translation engine returned no response.');
  return response;
}

async function sendOffscreen<T = unknown>(
  message: OffscreenRequest,
  timeoutMs = 10_000,
): Promise<T> {
  await ensureOffscreen();
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      return await rawSend<T>(message, timeoutMs);
    } catch (error) {
      lastError = error;
      await sleep(200 + attempt * 100);
    }
  }
  throw lastError ?? new Error('Could not reach the local translation engine.');
}

async function hydrateOffscreen(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  const stored = await getStoredStatus();
  if (!stored.downloaded) return;
  try {
    await sendOffscreen({ type: 'offscreen:hydrate', status: stored }, 3000);
  } catch {
    hydrated = false;
  }
}

async function getStoredStatus(): Promise<EngineStatus> {
  const stored = await chrome.storage.local.get(ENGINE_STATUS_KEY);
  const status = stored[ENGINE_STATUS_KEY] as EngineStatus | undefined;
  return (
    status ?? {
      phase: 'unloaded',
      backend: 'local',
      downloaded: false,
    }
  );
}

async function persistStatus(status: EngineStatus, force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastStatusWrite < 800) return;
  lastStatusWrite = now;
  await chrome.storage.local.set({ [ENGINE_STATUS_KEY]: status });
}

async function broadcastStatus(status: EngineStatus): Promise<void> {
  try {
    await chrome.runtime.sendMessage({ type: 'engine:status', status });
  } catch {
    // No popup or options page is open.
  }
}

async function handleStatus(status: EngineStatus): Promise<void> {
  await persistStatus(status, status.phase !== 'downloading');
  await broadcastStatus(status);
  if (status.phase === 'ready') hydrated = true;
}

async function sendEvent(tabId: number | undefined, event: TranslationEvent): Promise<void> {
  if (typeof tabId === 'number') {
    try {
      await chrome.tabs.sendMessage(tabId, event);
    } catch {
      // The tab may have navigated away.
    }
    return;
  }
  try {
    await chrome.runtime.sendMessage(event);
  } catch {
    // No popup is open.
  }
}

async function handleTranslate(
  message: Extract<BackgroundRequest, { type: 'translate' }>,
  tabId: number | undefined,
): Promise<void> {
  try {
    const settings = await getSettings();
    await sendOffscreen(
      {
        type: 'offscreen:translate',
        requestId: message.requestId,
        tabId,
        items: message.items,
        options: message.options,
        settings,
      },
      20_000,
    );
  } catch (error) {
    await sendEvent(tabId, {
      type: 'translation:error',
      requestId: message.requestId,
      error: errorMessage(error),
    });
  }
}

async function activeTabId(): Promise<number | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? null;
}

async function injectContent(tabId: number): Promise<void> {
  await chrome.scripting.insertCSS({ target: { tabId }, files: ['content.css'] }).catch(() => undefined);
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
}

async function sendTabRequest(tabId: number, message: TabRequest): Promise<TabResponse> {
  try {
    const response = (await chrome.tabs.sendMessage(tabId, message)) as TabResponse | undefined;
    if (response) return response;
  } catch {
    // Content scripts do not exist on pages that were open before install.
  }
  try {
    await injectContent(tabId);
    await sleep(120);
    const response = (await chrome.tabs.sendMessage(tabId, message)) as TabResponse | undefined;
    return response ?? { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: `This page cannot be translated (${errorMessage(error)}).`,
    };
  }
}

async function handleTabMessage(message: BackgroundRequest): Promise<TabResponse> {
  const tabId = await activeTabId();
  if (tabId === null) return { ok: false, error: 'No active tab.' };

  switch (message.type) {
    case 'tab:translate-page':
      return sendTabRequest(tabId, { type: 'content:translate-page' });
    case 'tab:restore-page':
      return sendTabRequest(tabId, { type: 'content:restore-page' });
    case 'tab:translate-selection':
      return sendTabRequest(tabId, { type: 'content:translate-selection' });
    case 'tab:get-selection':
      return sendTabRequest(tabId, { type: 'content:get-selection' });
    default:
      return { ok: false, error: 'Unknown tab request.' };
  }
}

async function resetForStartup(): Promise<void> {
  const stored = await getStoredStatus();
  if (stored.phase === 'unloaded' && !stored.downloaded) return;
  const next: EngineStatus = {
    phase: 'unloaded',
    backend: stored.backend ?? 'local',
    downloaded: stored.downloaded ?? stored.phase === 'ready',
    modelLabel: stored.modelLabel,
    message: stored.downloaded ? 'Model is cached locally.' : undefined,
  };
  await persistStatus(next, true);
}

function createContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'hy-translate-selection',
      title: 'Translate selection with Hy Translate',
      contexts: ['selection'],
    });
    chrome.contextMenus.create({
      id: 'hy-translate-page',
      title: 'Translate this page with Hy Translate',
      contexts: ['page'],
    });
    chrome.contextMenus.create({
      id: 'hy-restore-page',
      title: 'Show original page',
      contexts: ['page'],
    });
  });
}

chrome.runtime.onInstalled.addListener((details) => {
  void (async () => {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    if (!stored[SETTINGS_KEY]) {
      await chrome.storage.local.set({ [SETTINGS_KEY]: defaultSettings() });
    }
    createContextMenus();
    if (details.reason === 'install') {
      await chrome.storage.local.set({
        [ENGINE_STATUS_KEY]: {
          phase: 'unloaded',
          backend: 'local',
          downloaded: false,
        } satisfies EngineStatus,
      });
    }
  })();
});

chrome.runtime.onStartup.addListener(() => {
  void resetForStartup();
});

chrome.runtime.onMessage.addListener(
  (
    message:
      | BackgroundRequest
      | OffscreenMessage
      | { type: 'engine:status'; status: EngineStatus },
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void,
  ) => {
    if (!message || typeof message.type !== 'string') return false;

    if (message.type === 'offscreen:status') {
      void handleStatus(message.status);
      return false;
    }
    if (message.type === 'offscreen:event') {
      void sendEvent(message.tabId, message.event);
      return false;
    }
    if (message.type === 'offscreen:ready') {
      void hydrateOffscreen();
      return false;
    }
    if (message.type === 'engine:status') return false;

    const request = message as BackgroundRequest;

    if (request.type === 'translate') {
      const tabId = sender.tab?.id;
      void handleTranslate(request, tabId);
      sendResponse({ ok: true });
      return false;
    }

    if (request.type === 'translate:cancel') {
      void (async () => {
        if (!(await hasOffscreen())) {
          sendResponse({ ok: true });
          return;
        }
        await sendOffscreen(
          { type: 'offscreen:cancel', requestId: request.requestId },
          5000,
        ).catch(() => undefined);
        sendResponse({ ok: true });
      })();
      return true;
    }

    if (request.type === 'engine:get-status') {
      void (async () => {
        const stored = await getStoredStatus();
        if (!(await hasOffscreen())) {
          sendResponse({ ok: true, status: stored });
          return;
        }
        try {
          const live = await rawSend<{ ok: boolean; status: EngineStatus }>(
            { type: 'offscreen:status' },
            2000,
          );
          const status = live.status ?? stored;
          sendResponse({
            ok: true,
            status: {
              ...status,
              downloaded: status.downloaded || stored.downloaded,
            },
          });
        } catch {
          sendResponse({ ok: true, status: stored });
        }
      })();
      return true;
    }

    if (request.type === 'engine:load') {
      void (async () => {
        try {
          const settings = await getSettings();
          const response = await sendOffscreen<{ ok: boolean; status: EngineStatus }>(
            { type: 'offscreen:load', settings },
            20 * 60 * 1000,
          );
          sendResponse(response);
        } catch (error) {
          sendResponse({ ok: false, error: errorMessage(error) });
        }
      })();
      return true;
    }

    if (request.type === 'engine:unload') {
      void (async () => {
        try {
          const response = await sendOffscreen<{ ok: boolean; status: EngineStatus }>(
            { type: 'offscreen:unload' },
            30_000,
          );
          sendResponse(response);
        } catch (error) {
          sendResponse({ ok: false, error: errorMessage(error) });
        }
      })();
      return true;
    }

    if (request.type === 'engine:clear-cache') {
      void (async () => {
        try {
          const response = await sendOffscreen<{ ok: boolean }>(
            { type: 'offscreen:clear-cache' },
            20_000,
          );
          sendResponse(response);
        } catch (error) {
          sendResponse({ ok: false, error: errorMessage(error) });
        }
      })();
      return true;
    }

    if (request.type === 'cache:stats') {
      void (async () => {
        try {
          const response = await sendOffscreen<{ ok: boolean; stats: unknown }>(
            { type: 'offscreen:cache-stats' },
            20_000,
          );
          sendResponse(response);
        } catch {
          sendResponse({ ok: true, stats: { count: 0, chars: 0 } });
        }
      })();
      return true;
    }

    if (request.type === 'engine:test-server') {
      void (async () => {
        try {
          const settings = await getSettings();
          const response = await sendOffscreen<{ ok: boolean; message: string }>(
            { type: 'offscreen:test-server', settings },
            30_000,
          );
          sendResponse(response);
        } catch (error) {
          sendResponse({ ok: false, message: errorMessage(error) });
        }
      })();
      return true;
    }

    if (request.type === 'ui:open-options') {
      void chrome.runtime.openOptionsPage();
      sendResponse({ ok: true });
      return false;
    }

    if (request.type.startsWith('tab:')) {
      void handleTabMessage(request).then(sendResponse);
      return true;
    }

    return false;
  },
);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  void (async () => {
    if (info.menuItemId === 'hy-translate-selection') {
      await sendTabRequest(tab.id!, {
        type: 'content:translate-selection',
        text: info.selectionText,
      });
    } else if (info.menuItemId === 'hy-translate-page') {
      await sendTabRequest(tab.id!, { type: 'content:translate-page' });
    } else if (info.menuItemId === 'hy-restore-page') {
      await sendTabRequest(tab.id!, { type: 'content:restore-page' });
    }
  })();
});

chrome.commands.onCommand.addListener((command) => {
  void (async () => {
    const tabId = await activeTabId();
    if (tabId === null) return;
    if (command === 'translate-selection') {
      await sendTabRequest(tabId, { type: 'content:translate-selection' });
    } else if (command === 'translate-page') {
      await sendTabRequest(tabId, { type: 'content:translate-page' });
    }
  })();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void (async () => {
    if (!(await hasOffscreen())) return;
    await sendOffscreen({ type: 'offscreen:cancel-tab', tabId }, 3000).catch(() => undefined);
  })();
});
