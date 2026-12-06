import { isRtl, languageName } from '../shared/languages';
import type { TranslationEvent } from '../shared/types';
import { clamp, el, ensureRoot, icon, showToast } from './ui';

export interface BubblePair {
  sourceLang: string;
  targetLang: string;
  backend: 'local' | 'server';
}

export interface BubbleDeps {
  startTranslation: (text: string) => { requestId: string; cancel: () => void };
  cancelTranslation: (requestId: string) => void;
  replaceSelection: (text: string, range: Range, sourceText: string) => boolean;
  openSettings: () => void;
  getPair: () => BubblePair;
}

type BubbleState = 'idle' | 'loading' | 'streaming' | 'done' | 'error';

export class SelectionBubble {
  private readonly deps: BubbleDeps;
  private readonly trigger: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly sourceNameEl: HTMLElement;
  private readonly targetNameEl: HTMLElement;
  private readonly badgeEl: HTMLElement;
  private readonly sourceEl: HTMLElement;
  private readonly resultEl: HTMLElement;
  private readonly errorEl: HTMLElement;
  private readonly errorTextEl: HTMLElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly replaceBtn: HTMLButtonElement;
  private readonly retryBtn: HTMLButtonElement;

  private pendingText = '';
  private pendingRect: DOMRect | null = null;
  private pendingRange: Range | null = null;
  private sourceText = '';
  private range: Range | null = null;
  private requestId: string | null = null;
  private cancel: (() => void) | null = null;
  private state: BubbleState = 'idle';
  private streaming = '';
  private finalText = '';

  constructor(deps: BubbleDeps) {
    this.deps = deps;
    const root = ensureRoot();

    this.trigger = el('button', 'hy-trigger');
    this.trigger.type = 'button';
    this.trigger.setAttribute('aria-label', 'Translate selection with Hy Translate');
    this.trigger.append(el('span', 'hy-mark', '文'), el('span', 'hy-trigger-label', 'Translate'));
    this.trigger.dataset.visible = 'false';
    root.appendChild(this.trigger);

    this.panel = el('div', 'hy-bubble');
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', 'Hy Translate translation');
    this.panel.style.display = 'none';

    const head = el('div', 'hy-bubble-head');
    const title = el('div', 'hy-bubble-title');
    const mark = el('span', 'hy-mark', '文');
    const wordmark = el('span', 'hy-wordmark', 'Hy Translate');
    this.badgeEl = el('span', 'hy-badge', 'Local');
    title.append(mark, wordmark, this.badgeEl);
    const close = el('button', 'hy-icon-button');
    close.type = 'button';
    close.title = 'Close';
    close.setAttribute('aria-label', 'Close translator');
    close.appendChild(icon('close'));
    close.addEventListener('click', () => this.close());
    head.append(title, close);

    const pair = el('div', 'hy-pair');
    this.sourceNameEl = el('strong', undefined, 'Auto-detect');
    this.targetNameEl = el('strong', undefined, 'English');
    const arrow = el('span', 'hy-pair-arrow', '→');
    pair.append(this.sourceNameEl, arrow, this.targetNameEl, el('span', 'hy-spacer'));

    const body = el('div', 'hy-bubble-body');
    const sourceSection = el('div');
    const sourceLabel = el('div', 'hy-section-label', 'Source');
    this.sourceEl = el('p', 'hy-source-text');
    sourceSection.append(sourceLabel, this.sourceEl);

    const resultSection = el('div');
    const resultLabel = el('div', 'hy-section-label', 'Translation');
    this.resultEl = el('div', 'hy-result');
    this.resultEl.dataset.empty = 'true';
    this.errorEl = el('div', 'hy-error');
    this.errorEl.style.display = 'none';
    const errorIcon = icon('alert');
    this.errorTextEl = el('span', 'hy-error-text');
    this.errorEl.append(errorIcon, this.errorTextEl);
    resultSection.append(resultLabel, this.resultEl, this.errorEl);
    body.append(sourceSection, resultSection);

    const foot = el('div', 'hy-bubble-foot');
    this.copyBtn = this.makeButton('Copy', 'copy');
    this.replaceBtn = this.makeButton('Replace', 'replace');
    this.retryBtn = this.makeButton('Retry', 'spark');
    this.retryBtn.style.display = 'none';
    const settingsBtn = el('button', 'hy-link', 'Settings');
    settingsBtn.type = 'button';
    settingsBtn.addEventListener('click', () => this.deps.openSettings());
    foot.append(this.copyBtn, this.replaceBtn, this.retryBtn, el('span', 'hy-spacer'), settingsBtn);

    this.copyBtn.addEventListener('click', () => void this.copy());
    this.replaceBtn.addEventListener('click', () => this.replace());
    this.retryBtn.addEventListener('click', () => this.begin());

    this.panel.append(head, pair, body, foot);
    root.appendChild(this.panel);

    this.updatePair();
    this.renderIdle();
  }

  get isOpen(): boolean {
    return this.panel.style.display !== 'none';
  }

  containsTarget(target: Node | null): boolean {
    return !!target && (this.panel.contains(target) || this.trigger.contains(target));
  }

  showTrigger(rect: DOMRect, text: string, range: Range | null = null): void {
    this.pendingRect = rect;
    this.pendingText = text;
    this.pendingRange = range?.cloneRange() ?? null;
    const width = 96;
    const left = clamp(rect.left + rect.width / 2 - width / 2, 10, window.innerWidth - width - 10);
    const top =
      rect.bottom + 7 + 34 <= window.innerHeight
        ? rect.bottom + 7
        : Math.max(10, rect.top - 34);
    this.trigger.style.left = `${left}px`;
    this.trigger.style.top = `${top}px`;
    this.trigger.dataset.visible = 'true';
    this.trigger.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.open(rect, text, this.pendingRange);
    };
  }

  hideTrigger(): void {
    this.trigger.dataset.visible = 'false';
    this.trigger.onclick = null;
  }

  open(rect: DOMRect | null, text: string, range: Range | null = null, autoStart = true): void {
    if (this.requestId) this.cancelActive();
    this.hideTrigger();
    this.sourceText = text;
    this.range = range?.cloneRange() ?? null;
    this.pendingRect = rect;
    this.panel.style.display = 'flex';
    this.updatePair();
    this.sourceEl.textContent = text.length > 1200 ? `${text.slice(0, 1200)}…` : text;
    this.sourceEl.setAttribute('dir', 'auto');
    this.errorEl.style.display = 'none';
    this.retryBtn.style.display = 'none';
    this.resultEl.removeAttribute('dir');
    this.position(rect);
    this.renderIdle();
    if (autoStart) this.begin();
  }

  close(): void {
    this.cancelActive();
    this.panel.style.display = 'none';
    this.requestId = null;
    this.range = null;
    this.state = 'idle';
  }

  handleEvent(event: TranslationEvent): void {
    if (!this.requestId || event.requestId !== this.requestId) return;
    switch (event.type) {
      case 'translation:start':
        this.state = 'loading';
        this.streaming = '';
        this.finalText = '';
        this.renderLoading();
        break;
      case 'translation:item':
        if (event.error) {
          this.showError(event.error);
          return;
        }
        if (event.delta) {
          this.state = 'streaming';
          this.streaming += event.delta;
          this.renderStreaming();
        }
        if (event.done && event.text !== undefined) {
          this.finalText = event.text;
          this.state = 'done';
          this.renderDone(event.cached ?? false);
        }
        break;
      case 'translation:done':
        if (this.state !== 'done' && this.state !== 'error') {
          if (this.streaming.trim()) {
            this.finalText = this.streaming.trim();
            this.state = 'done';
            this.renderDone(false);
          } else {
            this.showError('The model returned an empty translation.');
          }
        }
        if (event.warnings?.length) showToast(event.warnings.join(' '), 4200);
        break;
      case 'translation:error':
        this.showError(event.error);
        break;
    }
  }

  private begin(): void {
    if (!this.sourceText.trim()) return;
    this.cancelActive();
    this.errorEl.style.display = 'none';
    this.retryBtn.style.display = 'none';
    this.state = 'loading';
    this.streaming = '';
    this.finalText = '';
    this.renderLoading();
    try {
      const started = this.deps.startTranslation(this.sourceText);
      this.requestId = started.requestId;
      this.cancel = started.cancel;
    } catch (error) {
      this.showError(error instanceof Error ? error.message : String(error));
    }
  }

  private cancelActive(): void {
    if (this.requestId && this.cancel) {
      this.cancel();
      this.deps.cancelTranslation(this.requestId);
    }
    this.requestId = null;
    this.cancel = null;
  }

  private makeButton(label: string, iconName: 'copy' | 'replace' | 'spark'): HTMLButtonElement {
    const button = el('button', 'hy-button');
    button.type = 'button';
    button.append(icon(iconName), document.createTextNode(label));
    button.disabled = true;
    return button;
  }

  private updatePair(): void {
    const pair = this.deps.getPair();
    this.sourceNameEl.textContent =
      pair.sourceLang === 'auto' ? 'Auto-detect' : languageName(pair.sourceLang);
    this.targetNameEl.textContent = languageName(pair.targetLang);
    this.badgeEl.textContent = pair.backend === 'server' ? 'Server' : 'Local';
    this.resultEl.setAttribute('dir', isRtl(pair.targetLang) ? 'rtl' : 'auto');
  }

  private renderIdle(): void {
    this.state = 'idle';
    this.resultEl.dataset.empty = 'true';
    this.resultEl.textContent = 'Select text, then translate.';
    this.errorEl.style.display = 'none';
    this.copyBtn.disabled = true;
    this.replaceBtn.disabled = true;
    this.retryBtn.style.display = 'none';
  }

  private renderLoading(): void {
    this.resultEl.dataset.empty = 'false';
    this.resultEl.textContent = '';
    const skeleton = el('div', 'hy-skeleton');
    skeleton.append(el('span'), el('span'), el('span'));
    this.resultEl.appendChild(skeleton);
    this.copyBtn.disabled = true;
    this.replaceBtn.disabled = true;
    this.retryBtn.style.display = 'none';
    this.errorEl.style.display = 'none';
  }

  private renderStreaming(): void {
    this.resultEl.dataset.empty = 'false';
    this.resultEl.textContent = this.streaming;
    this.resultEl.classList.add('hy-cursor');
    this.copyBtn.disabled = true;
    this.replaceBtn.disabled = true;
  }

  private renderDone(cached: boolean): void {
    this.resultEl.classList.remove('hy-cursor');
    this.resultEl.dataset.empty = 'false';
    this.resultEl.textContent = this.finalText || this.streaming.trim();
    this.copyBtn.disabled = false;
    this.replaceBtn.disabled = !this.range;
    this.retryBtn.style.display = 'none';
    if (cached) this.resultEl.title = 'Loaded from the local translation cache';
  }

  private showError(message: string): void {
    this.state = 'error';
    this.resultEl.classList.remove('hy-cursor');
    this.resultEl.dataset.empty = 'true';
    this.resultEl.textContent = '';
    this.errorTextEl.textContent = message;
    this.errorEl.style.display = 'flex';
    this.copyBtn.disabled = true;
    this.replaceBtn.disabled = true;
    this.retryBtn.style.display = 'inline-flex';
  }

  private async copy(): Promise<void> {
    const text = this.finalText || this.streaming.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      this.copyBtn.lastChild!.textContent = 'Copied';
      window.setTimeout(() => {
        if (this.copyBtn.lastChild) this.copyBtn.lastChild.textContent = 'Copy';
      }, 1200);
    } catch {
      const area = el('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
      showToast('Translation copied.');
    }
  }

  private replace(): void {
    if (!this.range) return;
    const text = this.finalText || this.streaming.trim();
    if (!text) return;
    const replaced = this.deps.replaceSelection(text, this.range, this.sourceText);
    if (replaced) {
      showToast('Selection replaced.');
      this.close();
    } else {
      showToast('The selection changed. Copy the translation instead.');
    }
  }

  private position(rect: DOMRect | null): void {
    const margin = 12;
    const width = Math.min(388, window.innerWidth - margin * 2);
    this.panel.style.width = `${width}px`;
    const height = this.panel.offsetHeight || 320;
    let left = rect ? rect.left : (window.innerWidth - width) / 2;
    left = clamp(left, margin, window.innerWidth - width - margin);
    let top = rect ? rect.bottom + 8 : 92;
    if (top + height > window.innerHeight - margin) {
      top = Math.max(margin, (rect?.top ?? 220) - height - 8);
    }
    this.panel.style.left = `${left}px`;
    this.panel.style.top = `${top}px`;
  }
}
