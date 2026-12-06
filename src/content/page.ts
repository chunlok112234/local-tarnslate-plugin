import { isRtl } from '../shared/languages';
import { getSettings, type Settings } from '../shared/settings';
import type { TranslateItem, TranslationEvent } from '../shared/types';
import { el, ensureRoot, showToast } from './ui';

interface TextPart {
  node: Text;
  original: string;
  leading: string;
  trailing: string;
  core: string;
}

interface BlockState {
  id: string;
  block: HTMLElement;
  parts: TextPart[];
  text: string;
  status: 'pending' | 'sent' | 'done' | 'error';
  translationEl?: HTMLElement;
}

export interface PageDeps {
  startTranslation: (items: TranslateItem[]) => { requestId: string; cancel: () => void };
  cancelTranslation: (requestId: string) => void;
}

const BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'CAPTION',
  'DD',
  'DETAILS',
  'DIV',
  'DL',
  'DT',
  'FIELDSET',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'SECTION',
  'SUMMARY',
  'TABLE',
  'TBODY',
  'TD',
  'TFOOT',
  'TH',
  'THEAD',
  'TR',
  'UL',
]);

const SKIP_SELECTOR = [
  '#hy-translate-root',
  '.hy-translation',
  '[data-hy-translation]',
  '[translate="no"]',
  '.notranslate',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  'script',
  'style',
  'noscript',
  'textarea',
  'input',
  'select',
  'option',
  'optgroup',
  'button',
  'code',
  'pre',
  'kbd',
  'samp',
  'svg',
  'canvas',
  'iframe',
  'video',
  'audio',
  'object',
  'embed',
  'math',
  'template',
].join(',');

const LETTER = /\p{L}/u;
const MARKER = /\[\[\s*\d+\s*\]\]/g;

export class PageTranslator {
  private readonly deps: PageDeps;
  private settings: Settings | null = null;
  private active = false;
  private requestId: string | null = null;
  private cancel: (() => void) | null = null;
  private states = new Map<HTMLElement, BlockState>();
  private blocks: BlockState[] = [];
  private pending: BlockState[] = [];
  private doneCount = 0;
  private counter = 0;
  private progressEl: HTMLElement | null = null;
  private progressText: HTMLElement | null = null;
  private progressSpinner: HTMLElement | null = null;
  private observer: MutationObserver | null = null;
  private dynamicTimer: number | null = null;
  private hideTimer: number | null = null;

  constructor(deps: PageDeps) {
    this.deps = deps;
  }

  get isActive(): boolean {
    return this.active;
  }

  get isRunning(): boolean {
    return this.requestId !== null;
  }

  async start(): Promise<void> {
    if (this.active) {
      showToast('This page is already translated. Use “Show original” to revert it.');
      return;
    }
    this.settings = await getSettings();
    const pageLangFull = document.documentElement.lang.toLowerCase();
    const pageLang = pageLangFull.split('-')[0] ?? '';
    const targetFull = this.settings.targetLang.toLowerCase();
    const targetBase = targetFull.split('-')[0] ?? '';
    if (
      pageLangFull &&
      (pageLangFull === targetFull || (targetFull !== 'zh-tr' && pageLang === targetBase))
    ) {
      showToast('This page already appears to be in the target language.');
      return;
    }
    if (
      this.settings.sourceLang !== 'auto' &&
      this.settings.sourceLang === this.settings.targetLang
    ) {
      showToast('Source and target languages are the same.');
      return;
    }

    this.active = true;
    this.states.clear();
    this.blocks = [];
    this.pending = [];
    this.doneCount = 0;
    this.collect(this.settings.maxPageBlocks);

    if (this.blocks.length === 0) {
      this.active = false;
      showToast('No translatable text was found on this page.');
      return;
    }

    this.createProgress();
    this.updateProgress();
    this.sendPending();

    if (this.settings.translateDynamicContent) this.observe();
  }

  restore(): void {
    if (!this.active) {
      showToast('This page is not translated.');
      return;
    }
    this.cancelCurrent();
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.dynamicTimer !== null) window.clearTimeout(this.dynamicTimer);
    if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);

    for (const state of this.blocks) {
      if (state.translationEl) state.translationEl.remove();
      for (const part of state.parts) {
        if (part.node.isConnected) part.node.data = part.original;
      }
    }

    this.states.clear();
    this.blocks = [];
    this.pending = [];
    this.doneCount = 0;
    this.active = false;
    this.requestId = null;
    this.progressEl?.remove();
    this.progressEl = null;
    showToast('Original page restored.');
  }

  handleEvent(event: TranslationEvent): void {
    if (!this.requestId || event.requestId !== this.requestId) return;
    if (event.type === 'translation:item' && event.done && event.text !== undefined) {
      const state = this.blocks.find((candidate) => candidate.id === event.itemId);
      if (state && state.status !== 'done') {
        this.applyTranslation(state, event.text);
        this.doneCount += 1;
        this.updateProgress();
      }
      return;
    }
    if (event.type === 'translation:done') {
      this.requestId = null;
      this.cancel = null;
      if (this.pending.length > 0) {
        this.sendPending();
      } else {
        this.finish();
      }
      return;
    }
    if (event.type === 'translation:error') {
      this.requestId = null;
      this.cancel = null;
      this.showStopped(event.error);
    }
  }

  private collect(limit: number): void {
    if (!this.settings) return;
    const remaining = limit - this.blocks.length;
    if (remaining <= 0) return;

    const grouped = new Map<HTMLElement, Text[]>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const text = node as Text;
        const parent = text.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (!text.data.trim() || !LETTER.test(text.data)) return NodeFilter.FILTER_REJECT;
        if (parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
        if (isHidden(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const parent = node.parentElement;
      if (!parent) continue;
      const block = nearestBlock(parent);
      if (!block || block === document.body || block === document.documentElement) continue;
      if (this.states.has(block)) continue;
      const list = grouped.get(block);
      if (list) list.push(node);
      else grouped.set(block, [node]);
    }

    const candidates = [...grouped.entries()]
      .map(([block, nodes]) => ({
        block,
        nodes: nodes.sort((a, b) => {
          if (a === b) return 0;
          return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
        }),
        priority: visibilityPriority(block),
      }))
      .sort((a, b) => a.priority - b.priority)
      .slice(0, remaining);

    for (const candidate of candidates) {
      const parts: TextPart[] = [];
      for (const node of candidate.nodes) {
        const { leading, core, trailing } = splitWhitespace(node.data);
        if (!core || !LETTER.test(core)) continue;
        parts.push({ node, original: node.data, leading, trailing, core });
      }
      if (parts.length === 0) continue;
      const useMarkers = this.settings?.pageDisplayMode === 'replace' && parts.length > 1;
      const text = useMarkers
        ? parts
            .map((part, index) => {
              const body = `${part.leading}${part.core}${part.trailing}`;
              return index === 0 ? body : `[[${index}]]${body}`;
            })
            .join('')
        : parts.map((part) => `${part.leading}${part.core}${part.trailing}`).join('');
      if (!LETTER.test(text)) continue;

      const state: BlockState = {
        id: `b${++this.counter}`,
        block: candidate.block,
        parts,
        text,
        status: 'pending',
      };
      this.states.set(candidate.block, state);
      this.blocks.push(state);
      this.pending.push(state);
    }
  }

  private sendPending(): void {
    if (!this.active || this.requestId) return;
    const batch = this.pending.filter((state) => state.status === 'pending');
    if (batch.length === 0) {
      this.finish();
      return;
    }
    this.pending = this.pending.filter((state) => state.status !== 'pending');
    for (const state of batch) state.status = 'sent';
    this.resetProgressForRunning();
    this.updateProgress();
    try {
      const started = this.deps.startTranslation(
        batch.map((state) => ({ id: state.id, text: state.text })),
      );
      this.requestId = started.requestId;
      this.cancel = started.cancel;
    } catch (error) {
      this.showStopped(error instanceof Error ? error.message : String(error));
    }
  }

  private applyTranslation(state: BlockState, translated: string): void {
    if (!state.block.isConnected) {
      state.status = 'done';
      return;
    }
    const stripMarkers = cleanInlineText(translated);
    if (!stripMarkers) {
      state.status = 'done';
      return;
    }

    if (this.settings?.pageDisplayMode === 'replace' && state.parts.length > 0) {
      const pieces = translated.split(MARKER);
      if (pieces.length === state.parts.length) {
        state.parts.forEach((part, index) => {
          const chunk = (pieces[index] ?? '').trim();
          if (!chunk) return;
          if (part.node.isConnected) {
            part.node.data = `${part.leading}${chunk}${part.trailing}`;
          }
        });
        state.status = 'done';
        return;
      }
      // If the model dropped a marker, do not risk corrupting inline links.
      showToast('One block kept its original markup; showing the translation below it.', 3600);
    }

    const translation = el('div', 'hy-translation');
    translation.dataset.hyTranslation = 'true';
    translation.setAttribute('lang', this.settings?.targetLang ?? 'en');
    translation.setAttribute('dir', isRtl(this.settings?.targetLang ?? 'en') ? 'rtl' : 'auto');
    translation.textContent = stripMarkers;

    const tag = state.block.tagName;
    const inside =
      tag === 'LI' ||
      tag === 'TD' ||
      tag === 'TH' ||
      tag === 'FIGCAPTION' ||
      tag === 'BLOCKQUOTE' ||
      tag === 'DD' ||
      tag === 'DT';
    if (inside) {
      state.block.appendChild(translation);
    } else if (state.block.parentElement) {
      state.block.insertAdjacentElement('afterend', translation);
    } else {
      state.block.appendChild(translation);
    }
    state.translationEl = translation;
    state.status = 'done';
  }

  private createProgress(): void {
    const root = ensureRoot();
    this.progressEl?.remove();
    this.progressEl = el('div', 'hy-page-progress');
    this.progressSpinner = el('span', 'hy-spinner');
    this.progressText = el('span', 'hy-progress-text', 'Preparing translation…');
    const action = el('button');
    action.type = 'button';
    action.textContent = 'Stop';
    action.onclick = () => {
      if (this.requestId) {
        this.cancelCurrent();
        this.showStopped('Translation stopped.');
      } else {
        this.restore();
      }
    };
    this.progressEl.append(this.progressSpinner, this.progressText, action);
    root.appendChild(this.progressEl);
  }

  private updateProgress(): void {
    if (!this.progressText) return;
    const total = this.blocks.length;
    if (this.requestId) {
      this.progressText.textContent = `Translating ${this.doneCount} / ${total}`;
    }
  }

  private resetProgressForRunning(): void {
    if (this.progressSpinner) this.progressSpinner.style.display = '';
    if (this.progressText) {
      this.progressText.textContent = `Translating ${this.doneCount} / ${this.blocks.length}`;
    }
    const action = this.progressEl?.querySelector('button');
    if (action) {
      action.textContent = 'Stop';
      action.onclick = () => {
        if (this.requestId) {
          this.cancelCurrent();
          this.showStopped('Translation stopped.');
        } else {
          this.restore();
        }
      };
    }
  }

  private finish(): void {
    if (!this.active) return;
    this.requestId = null;
    this.cancel = null;
    if (this.progressText) {
      this.progressText.textContent = `Translated ${this.doneCount} block${this.doneCount === 1 ? '' : 's'}`;
    }
    if (this.progressSpinner) this.progressSpinner.style.display = 'none';
    const action = this.progressEl?.querySelector('button');
    if (action) {
      action.textContent = 'Show original';
      action.onclick = () => this.restore();
    }
    if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      this.progressEl?.remove();
      this.progressEl = null;
    }, 12_000);
  }

  private showStopped(message: string): void {
    this.requestId = null;
    this.cancel = null;
    if (this.progressText) {
      this.progressText.textContent =
        message.length > 90 ? `${message.slice(0, 87)}…` : message;
    }
    if (this.progressSpinner) this.progressSpinner.style.display = 'none';
    const action = this.progressEl?.querySelector('button');
    if (action) {
      action.textContent = this.active ? 'Show original' : 'Dismiss';
      action.onclick = () => {
        if (this.active) this.restore();
        else this.progressEl?.remove();
      };
    }
    showToast(message, 4500);
  }

  private cancelCurrent(): void {
    if (this.requestId && this.cancel) this.cancel();
    if (this.requestId) this.deps.cancelTranslation(this.requestId);
    this.requestId = null;
    this.cancel = null;
  }

  private observe(): void {
    if (this.observer) return;
    this.observer = new MutationObserver((mutations) => {
      let relevant = false;
      for (const mutation of mutations) {
        if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
          for (const node of mutation.addedNodes) {
            if (node instanceof HTMLElement && node.closest('#hy-translate-root, .hy-translation')) {
              continue;
            }
            relevant = true;
            break;
          }
        }
        if (relevant) break;
      }
      if (!relevant) return;
      if (this.dynamicTimer !== null) window.clearTimeout(this.dynamicTimer);
      this.dynamicTimer = window.setTimeout(() => {
        if (!this.active || !this.settings) return;
        this.collect(this.settings.maxPageBlocks);
        this.sendPending();
      }, 900);
    });
    this.observer.observe(document.body, { childList: true, subtree: true });
  }
}

function nearestBlock(element: HTMLElement): HTMLElement | null {
  let current: HTMLElement | null = element;
  while (current && current !== document.body) {
    if (BLOCK_TAGS.has(current.tagName)) return current;
    const display = getComputedStyle(current).display;
    if (/^(block|list-item|table|table-row|flex|grid|flow-root)$/.test(display)) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

function isHidden(element: HTMLElement): boolean {
  if (!element.isConnected) return true;
  if (element.closest('[hidden], [aria-hidden="true"]')) return true;
  const style = getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
    return true;
  }
  return false;
}

function visibilityPriority(block: HTMLElement): number {
  const rect = block.getBoundingClientRect();
  if (rect.bottom < 0) return Math.abs(rect.bottom) + 10_000;
  if (rect.top > window.innerHeight) return rect.top - window.innerHeight + 20_000;
  return Math.max(0, rect.top);
}

function cleanInlineText(text: string): string {
  return text
    .replace(MARKER, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

function splitWhitespace(text: string): { leading: string; core: string; trailing: string } {
  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  if (end <= start) return { leading: text, core: '', trailing: '' };
  return {
    leading: text.slice(0, start),
    core: text.slice(start, end),
    trailing: text.slice(end),
  };
}
