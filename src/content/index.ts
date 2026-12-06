import {
  newRequestId,
  sendToBackground,
  type TabRequest,
  type TabResponse,
} from '../shared/protocol';
import { defaultSettings, getSettings, watchSettings, type Settings } from '../shared/settings';
import {
  isTranslationEvent,
  type TranslateItem,
  type TranslateOptions,
  type TranslationEvent,
} from '../shared/types';
import { SelectionBubble } from './bubble';
import { PageTranslator } from './page';
import { showToast } from './ui';

const INSTALL_FLAG = 'hyTranslateInstalled';
const LETTER = /\p{L}/u;
let settings: Settings = defaultSettings();

function optionsFromSettings(settings: Settings): TranslateOptions {
  return {
    sourceLang: settings.sourceLang,
    targetLang: settings.targetLang,
    glossary: settings.glossary,
    maxChunkChars: settings.maxBlockChars,
    maxTokens: settings.local.maxTokens,
    temperature: settings.local.temperature,
    topP: settings.local.topP,
    topK: settings.local.topK,
    repetitionPenalty: settings.local.repetitionPenalty,
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function selectionInfo(): { text: string; rect: DOMRect; range: Range } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const text = selection.toString().trim();
  if (!text) return null;

  const range = selection.getRangeAt(0);
  const ancestor = range.commonAncestorContainer;
  const element =
    ancestor.nodeType === Node.ELEMENT_NODE
      ? (ancestor as Element)
      : ancestor.parentElement;
  if (
    element?.closest(
      '#hy-translate-root, input, textarea, select, [contenteditable="true"], [contenteditable=""]',
    )
  ) {
    return null;
  }
  if (text.length > (settings?.selectionMaxChars ?? 8000)) {
    showToast('The selection is too long. Translate a smaller part of the page.');
    return null;
  }
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  return { text, rect, range };
}

function init(): void {
  if (document.documentElement.dataset[INSTALL_FLAG]) return;
  document.documentElement.dataset[INSTALL_FLAG] = '1';

  let bubble: SelectionBubble;
  let page: PageTranslator;

  const dispatch = (event: TranslationEvent): void => {
    bubble.handleEvent(event);
    page.handleEvent(event);
  };

  const cancelTranslation = (requestId: string): void => {
    void sendToBackground({ type: 'translate:cancel', requestId }).catch(() => undefined);
  };

  const startTranslation = (items: TranslateItem[]): { requestId: string; cancel: () => void } => {
    const requestId = newRequestId('tab');
    const options = optionsFromSettings(settings);
    void sendToBackground({
      type: 'translate',
      requestId,
      items,
      options,
    }).catch((error) => {
      dispatch({
        type: 'translation:error',
        requestId,
        error: messageOf(error),
      });
    });
    return {
      requestId,
      cancel: () => cancelTranslation(requestId),
    };
  };

  const replaceSelection = (text: string, range: Range, sourceText: string): boolean => {
    try {
      if (!range.commonAncestorContainer.isConnected) return false;
      if (range.toString().trim() !== sourceText.trim()) return false;
      range.deleteContents();
      range.insertNode(document.createTextNode(text));
      window.getSelection()?.removeAllRanges();
      return true;
    } catch {
      return false;
    }
  };

  void (async () => {
    settings = await getSettings();

    bubble = new SelectionBubble({
      startTranslation: (text) =>
        startTranslation([{ id: newRequestId('sel'), text }]),
      cancelTranslation,
      replaceSelection,
      openSettings: () => {
        void sendToBackground({ type: 'ui:open-options' }).catch(() => undefined);
      },
      getPair: () => ({
        sourceLang: settings.sourceLang,
        targetLang: settings.targetLang,
        backend: settings.backend,
      }),
    });

    page = new PageTranslator({
      startTranslation,
      cancelTranslation,
    });

    watchSettings((next) => {
      settings = next;
    });

    const handleSelection = (): void => {
      const info = selectionInfo();
      if (!info) {
        bubble.hideTrigger();
        return;
      }
      if (settings.autoTranslateSelection) {
        bubble.open(info.rect, info.text, info.range, true);
      } else {
        bubble.showTrigger(info.rect, info.text, info.range);
      }
    };

    document.addEventListener(
      'mouseup',
      (event) => {
        const target = event.target;
        if (target instanceof Node && bubble.containsTarget(target)) return;
        window.setTimeout(handleSelection, 10);
      },
      true,
    );

    document.addEventListener('keyup', (event) => {
      if (!event.shiftKey && !event.key.startsWith('Arrow')) return;
      window.setTimeout(handleSelection, 10);
    });

    document.addEventListener('selectionchange', () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) bubble.hideTrigger();
    });

    document.addEventListener(
      'mousedown',
      (event) => {
        if (event.target instanceof Node && bubble.containsTarget(event.target)) return;
        bubble.hideTrigger();
        if (bubble.isOpen) bubble.close();
      },
      true,
    );

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        bubble.hideTrigger();
        bubble.close();
      }
    });

    chrome.runtime.onMessage.addListener(
      (
        message: TabRequest | TranslationEvent,
        _sender,
        sendResponse: (response: TabResponse) => void,
      ) => {
        if (!message || typeof message !== 'object') return false;
        if (isTranslationEvent(message)) {
          dispatch(message);
          return false;
        }

        switch (message.type) {
          case 'content:translate-page': {
            void page.start().catch((error) => showToast(messageOf(error)));
            sendResponse({ ok: true, active: page.isActive });
            return false;
          }
          case 'content:restore-page': {
            page.restore();
            sendResponse({ ok: true, active: page.isActive });
            return false;
          }
          case 'content:translate-selection': {
            const info = selectionInfo();
            const text = (message.text ?? info?.text ?? '').trim();
            if (!text || !LETTER.test(text)) {
              showToast('Select some text to translate.');
              sendResponse({ ok: false, error: 'No selection' });
              return false;
            }
            const rect =
              info?.rect ??
              new DOMRect(window.innerWidth / 2 - 1, Math.min(140, window.innerHeight / 3), 2, 20);
            bubble.open(rect, text, info?.range ?? null, true);
            sendResponse({ ok: true });
            return false;
          }
          case 'content:get-selection': {
            const info = selectionInfo();
            sendResponse({ ok: true, text: info?.text ?? '' });
            return false;
          }
          default:
            return false;
        }
      },
    );
  })().catch((error) => {
    showToast(`Hy Translate could not start: ${messageOf(error)}`);
  });
}

init();
