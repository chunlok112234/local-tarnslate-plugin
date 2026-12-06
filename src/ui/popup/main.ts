import { formatBytes, formatPercent, formatSpeed } from '../../shared/format';
import {
  LANGUAGE_GROUPS,
  getLanguage,
  languageName,
  sortLanguagesForSelect,
} from '../../shared/languages';
import { newRequestId, sendToBackground, type TabResponse } from '../../shared/protocol';
import { getSettings, saveSettings, type Settings } from '../../shared/settings';
import {
  isTranslationEvent,
  type EngineStatus,
  type TranslationEvent,
} from '../../shared/types';
import { icon } from '../icons';

const app = document.getElementById('app');
if (!app) throw new Error('Popup root missing');

app.innerHTML = `
  <div class="hy-popup">
    <header class="hy-top">
      <div class="hy-logo" aria-hidden="true">文</div>
      <div class="hy-top-copy">
        <h1 class="hy-title">Hy Translate <span class="hy-pill" id="header-badge">Local</span></h1>
        <p class="hy-subtitle" id="header-subtitle">Tencent Hy-MT3 · private, on-device</p>
      </div>
      <button class="hy-icon-btn" id="open-options" title="Settings" aria-label="Settings">
        ${icon('settings')}
      </button>
    </header>

    <div class="hy-scroll">
      <section class="hy-card">
        <div class="hy-card-head">
          <h2 class="hy-card-title">Language</h2>
          <span class="hy-hint" id="lang-hint">Auto-detect</span>
        </div>
        <div class="hy-lang-grid">
          <div class="hy-field">
            <label for="source-lang">From</label>
            <select class="hy-select" id="source-lang"></select>
          </div>
          <button class="hy-swap" id="swap-lang" title="Swap languages" aria-label="Swap languages">⇄</button>
          <div class="hy-field">
            <label for="target-lang">To</label>
            <select class="hy-select" id="target-lang"></select>
          </div>
        </div>
        <p class="hy-lang-note" id="lang-note"></p>
      </section>

      <section class="hy-card" id="model-card" aria-live="polite"></section>

      <section class="hy-card">
        <div class="hy-card-head">
          <h2 class="hy-card-title">Quick translate</h2>
          <span class="hy-kbd">⌘ ↵</span>
        </div>
        <textarea class="hy-textarea" id="quick-input" rows="3" placeholder="Paste or type text to translate…"></textarea>
        <div class="hy-quick-foot">
          <span class="hy-hint" id="quick-hint">Nothing leaves this browser.</span>
          <button class="hy-btn hy-btn-primary" id="quick-translate">
            Translate ${icon('arrow')}
          </button>
        </div>
        <div class="hy-result" id="quick-result" hidden>
          <div class="hy-result-head">
            <span id="quick-result-label">Translation</span>
            <button class="hy-link-button" id="copy-result" type="button">Copy</button>
          </div>
          <div class="hy-result-text" id="quick-result-text"></div>
        </div>
        <div class="hy-error-box" id="quick-error" hidden>
          ${icon('alert')}<span id="quick-error-text"></span>
        </div>
      </section>

      <section class="hy-card">
        <div class="hy-card-head">
          <h2 class="hy-card-title">This page</h2>
          <span class="hy-hint" id="page-hint"></span>
        </div>
        <div class="hy-page-actions">
          <button class="hy-btn" id="translate-page" type="button">${icon('page')} Translate page</button>
          <button class="hy-btn" id="restore-page" type="button">${icon('restore')} Show original</button>
        </div>
      </section>
    </div>

    <footer class="hy-footer">
      <span class="hy-footer-left">${icon('check')}<span>Private · on-device</span></span>
      <button id="footer-settings" type="button">Model &amp; settings</button>
    </footer>
  </div>
  <div class="hy-toast" id="toast" role="status"></div>
`;

const sourceSelect = document.getElementById('source-lang') as HTMLSelectElement;
const targetSelect = document.getElementById('target-lang') as HTMLSelectElement;
const swapButton = document.getElementById('swap-lang') as HTMLButtonElement;
const langHint = document.getElementById('lang-hint') as HTMLElement;
const langNote = document.getElementById('lang-note') as HTMLElement;
const modelCard = document.getElementById('model-card') as HTMLElement;
const quickInput = document.getElementById('quick-input') as HTMLTextAreaElement;
const quickButton = document.getElementById('quick-translate') as HTMLButtonElement;
const quickHint = document.getElementById('quick-hint') as HTMLElement;
const quickResult = document.getElementById('quick-result') as HTMLElement;
const quickResultLabel = document.getElementById('quick-result-label') as HTMLElement;
const quickResultText = document.getElementById('quick-result-text') as HTMLElement;
const quickError = document.getElementById('quick-error') as HTMLElement;
const quickErrorText = document.getElementById('quick-error-text') as HTMLElement;
const copyResult = document.getElementById('copy-result') as HTMLButtonElement;
const pageHint = document.getElementById('page-hint') as HTMLElement;
const toastElement = document.getElementById('toast') as HTMLElement;

let settings: Settings;
let status: EngineStatus = { phase: 'unloaded', backend: 'local', downloaded: false };
let loadingModel = false;
let quickRequestId: string | null = null;
let quickCancel: (() => void) | null = null;
let quickStreaming = '';
let quickFinal = '';
let toastTimer: number | null = null;

function showToast(message: string): void {
  toastElement.textContent = message;
  toastElement.dataset.visible = 'true';
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastElement.dataset.visible = 'false';
  }, 3600);
}

function showQuickError(message: string): void {
  quickErrorText.textContent = message;
  quickError.hidden = false;
}

function clearQuickError(): void {
  quickError.hidden = true;
  quickErrorText.textContent = '';
}

function fillLanguageSelects(): void {
  const languages = sortLanguagesForSelect();
  const buildOptions = (select: HTMLSelectElement, includeAuto: boolean): void => {
    select.innerHTML = '';
    if (includeAuto) {
      const auto = document.createElement('option');
      auto.value = 'auto';
      auto.textContent = 'Auto-detect';
      select.appendChild(auto);
    }
    for (const group of LANGUAGE_GROUPS) {
      const inGroup = languages.filter((language) => language.group === group.id);
      if (inGroup.length === 0) continue;
      const optgroup = document.createElement('optgroup');
      optgroup.label = group.label;
      for (const language of inGroup) {
        const option = document.createElement('option');
        option.value = language.code;
        option.textContent = language.name;
        option.title = language.zh;
        optgroup.appendChild(option);
      }
      select.appendChild(optgroup);
    }
  };
  buildOptions(sourceSelect, true);
  buildOptions(targetSelect, false);
}

function updateLanguageUI(): void {
  sourceSelect.value = settings.sourceLang;
  targetSelect.value = settings.targetLang;
  swapButton.disabled = settings.sourceLang === 'auto' || settings.sourceLang === settings.targetLang;
  langHint.textContent =
    settings.sourceLang === 'auto' ? 'Auto-detect' : languageName(settings.sourceLang);

  if (settings.sourceLang !== 'auto' && settings.sourceLang === settings.targetLang) {
    langNote.textContent = 'Source and target languages are the same.';
    langNote.style.color = 'var(--hy-danger)';
  } else {
    const target = getLanguage(settings.targetLang);
    const targetLabel = target ? `${target.name} · ${target.zh}` : languageName(settings.targetLang);
    langNote.style.color = '';
    langNote.textContent =
      settings.sourceLang === 'auto'
        ? `Detects the source automatically → ${targetLabel}`
        : `${languageName(settings.sourceLang)} → ${targetLabel}`;
  }
  quickResultLabel.textContent = `${settings.sourceLang === 'auto' ? 'Auto' : languageName(settings.sourceLang)} → ${languageName(settings.targetLang)}`;
}

function statusMark(state: 'ready' | 'busy' | 'error' | 'idle'): string {
  if (state === 'ready') return icon('check');
  if (state === 'busy') return icon('settings');
  if (state === 'error') return icon('alert');
  return icon('download');
}

function shortModelLabel(label: string | undefined): string {
  if (!label) return '';
  const trimmed = label.replace(/\/+$/, '');
  return trimmed.split('/').pop() || trimmed;
}

function renderModelCard(): void {
  const backend = settings?.backend ?? 'local';
  const phase = status.phase;
  const downloaded = status.downloaded ?? false;
  const isServer = backend === 'server';
  const busy = loadingModel || phase === 'downloading' || phase === 'loading';
  const state =
    phase === 'ready'
      ? 'ready'
      : phase === 'error'
        ? 'error'
        : busy
          ? 'busy'
          : 'idle';

  let name = 'Local model';
  let meta = '';
  let note = '';
  let noteClass = 'hy-note';

  if (isServer) {
    name = phase === 'ready' ? 'Translation server connected' : 'Translation server';
    meta = status.modelLabel ?? `${settings.server.baseUrl} · ${settings.server.model}`;
    note =
      phase === 'ready'
        ? 'Translations are generated by your llama.cpp-compatible server.'
        : 'Start llama-server and connect. The model runs outside the browser.';
    if (phase === 'ready') noteClass = 'hy-note hy-note-ok';
  } else if (phase === 'ready') {
    name = 'Local model ready';
    meta = shortModelLabel(status.modelLabel) || settings.local.modelFile;
    note = 'Runs entirely on this device. Page text never leaves your browser.';
    noteClass = 'hy-note hy-note-ok';
  } else if (phase === 'downloading') {
    name = 'Downloading the model';
    const received = status.progress?.received ?? 0;
    const total = status.progress?.total ?? 0;
    meta = total > 0 ? `${formatBytes(received)} of ${formatBytes(total)}` : 'Starting download…';
    note = 'One-time download from Hugging Face. The file is cached in this browser.';
  } else if (phase === 'loading') {
    name = 'Loading the model';
    meta = status.message ?? 'Reading the cached model…';
    note = 'The first load can take a few seconds while the weights are mapped.';
  } else if (phase === 'error') {
    name = 'The model could not start';
    meta = shortModelLabel(status.modelLabel) || settings.local.modelFile;
    note = status.message ?? 'Try again, or open settings to check the model configuration.';
    noteClass = 'hy-note hy-note-warn';
  } else if (downloaded) {
    name = 'Model cached locally';
    meta = shortModelLabel(status.modelLabel) || settings.local.modelFile;
    note = 'Load it from the local cache. No download is needed.';
  } else {
    name = 'Hy-MT3 1.8B · Q4_K_M';
    meta = '1.35 GB · 102 languages · llama.cpp/WASM';
    note = 'Loads from the browser cache. The first time, it downloads 1.35 GB from Hugging Face.';
  }

  const inProgress = phase === 'downloading';
  const percent = inProgress && status.progress?.total
    ? (status.progress.received / status.progress.total) * 100
    : 0;
  const speed = inProgress ? formatSpeed(status.progress?.speed) : '';

  modelCard.innerHTML = `
    <div class="hy-card-head">
      <h2 class="hy-card-title">Model</h2>
      <span class="hy-pill">${isServer ? 'Server' : 'Local'}</span>
    </div>
    <div class="hy-model">
      <div class="hy-status-mark" data-state="${state}">${statusMark(state)}</div>
      <div class="hy-model-copy">
        <p class="hy-model-name" id="model-name"></p>
        <p class="hy-model-meta" id="model-meta"></p>
      </div>
    </div>
    ${
      inProgress
        ? `<div class="hy-progress"><div class="hy-progress-bar" id="progress-bar"></div></div>
           <div class="hy-progress-meta"><span id="progress-percent"></span><span id="progress-speed"></span></div>`
        : ''
    }
    <div class="hy-model-actions" id="model-actions"></div>
    <p class="${noteClass}" id="model-note"></p>
  `;

  (document.getElementById('model-name') as HTMLElement).textContent = name;
  (document.getElementById('model-meta') as HTMLElement).textContent = meta;
  (document.getElementById('model-note') as HTMLElement).textContent = note;
  if (inProgress) {
    (document.getElementById('progress-bar') as HTMLElement).style.width = `${percent}%`;
    (document.getElementById('progress-percent') as HTMLElement).textContent = formatPercent(percent);
    (document.getElementById('progress-speed') as HTMLElement).textContent = speed;
  }

  const actions = document.getElementById('model-actions') as HTMLElement;
  const addButton = (
    label: string,
    kind: 'primary' | 'soft' | 'ghost' = 'soft',
    onClick?: () => void,
  ): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `hy-btn hy-btn-sm${kind === 'primary' ? ' hy-btn-primary' : kind === 'ghost' ? ' hy-btn-ghost' : ''}`;
    if (kind === 'primary') button.innerHTML = `${icon('download')} ${label}`;
    else button.textContent = label;
    button.disabled = loadingModel;
    if (onClick) button.addEventListener('click', onClick);
    actions.appendChild(button);
    return button;
  };

  if (isServer) {
    if (phase !== 'ready') {
      addButton(phase === 'error' ? 'Retry connection' : 'Connect', 'primary', () => void loadModel());
    } else {
      addButton('Disconnect', 'ghost', () => void unloadModel());
    }
    addButton('Settings', 'ghost', openOptions);
  } else if (phase === 'ready') {
    addButton('Unload', 'ghost', () => void unloadModel());
    addButton('Settings', 'ghost', openOptions);
  } else if (phase === 'unloaded' && downloaded && !loadingModel) {
    addButton('Load model', 'primary', () => void loadModel());
    addButton('Settings', 'ghost', openOptions);
  } else if (!busy) {
    addButton('Load model', 'primary', () => void loadModel());
    addButton('Details', 'ghost', openOptions);
  } else {
    addButton('Working…', 'ghost');
  }

  if (loadingModel) {
    const working = actions.querySelector('button') as HTMLButtonElement | null;
    if (working) {
      working.disabled = true;
      if (working.textContent?.includes('Working')) working.textContent = 'Starting…';
    }
  }
}

async function loadModel(): Promise<void> {
  if (loadingModel) return;
  loadingModel = true;
  clearQuickError();
  renderModelCard();
  try {
    const response = await sendToBackground<{
      ok: boolean;
      status?: EngineStatus;
      error?: string;
    }>({ type: 'engine:load' });
    if (response?.status) status = response.status;
    if (!response?.ok) showToast(response?.error ?? 'The model could not be loaded.');
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
  } finally {
    loadingModel = false;
    renderModelCard();
  }
}

async function unloadModel(): Promise<void> {
  try {
    const response = await sendToBackground<{ ok: boolean; status?: EngineStatus }>({
      type: 'engine:unload',
    });
    if (response?.status) status = response.status;
    renderModelCard();
    showToast('Model unloaded. It stays cached on disk.');
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
  }
}

function optionsFromSettings(): {
  sourceLang: string;
  targetLang: string;
  glossary: string;
  maxChunkChars: number;
  maxTokens: number;
  temperature: number;
  topP: number;
  topK: number;
  repetitionPenalty: number;
} {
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

function setQuickRunning(running: boolean): void {
  quickButton.disabled = false;
  quickButton.innerHTML = running ? 'Stop' : `Translate ${icon('arrow')}`;
  quickButton.classList.toggle('hy-btn-primary', !running);
  quickButton.classList.toggle('hy-btn-soft', running);
}

async function startQuickTranslation(): Promise<void> {
  if (quickRequestId) {
    quickCancel?.();
    void sendToBackground({ type: 'translate:cancel', requestId: quickRequestId }).catch(
      () => undefined,
    );
    quickRequestId = null;
    quickCancel = null;
    setQuickRunning(false);
    quickResultText.classList.remove('hy-cursor');
    quickHint.textContent = 'Stopped.';
    return;
  }

  const text = quickInput.value.trim();
  if (!text) {
    showToast('Type or paste some text first.');
    quickInput.focus();
    return;
  }
  if (settings.sourceLang !== 'auto' && settings.sourceLang === settings.targetLang) {
    showQuickError('Choose different source and target languages.');
    return;
  }
  if (status.phase === 'downloading') {
    showQuickError('The model is still downloading. Try again when it is ready.');
    return;
  }

  clearQuickError();
  const requestId = newRequestId('popup');
  quickRequestId = requestId;
  quickStreaming = '';
  quickFinal = '';
  quickResult.hidden = false;
  quickResult.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  quickResultText.dataset.empty = 'false';
  quickResultText.textContent = '';
  quickResultText.classList.add('hy-cursor');
  quickHint.textContent =
    status.phase === 'ready' ? 'Translating locally…' : 'Loading the cached model…';
  setQuickRunning(true);
  quickCancel = () =>
    void sendToBackground({ type: 'translate:cancel', requestId }).catch(() => undefined);

  try {
    await sendToBackground({
      type: 'translate',
      requestId,
      items: [{ id: 'popup-text', text }],
      options: optionsFromSettings(),
    });
  } catch (error) {
    quickRequestId = null;
    setQuickRunning(false);
    showQuickError(error instanceof Error ? error.message : String(error));
  }
}

function handleTranslationEvent(event: TranslationEvent): void {
  if (!quickRequestId || event.requestId !== quickRequestId) return;
  switch (event.type) {
    case 'translation:start':
      quickResultText.textContent = '';
      quickResultText.classList.add('hy-cursor');
      break;
    case 'translation:item':
      if (event.delta) {
        quickStreaming += event.delta;
        quickResultText.textContent = quickStreaming;
        quickResultText.classList.add('hy-cursor');
      }
      if (event.done && event.text !== undefined) {
        quickFinal = event.text;
        quickResult.scrollIntoView({ block: 'nearest' });
        quickResultText.textContent = event.text;
        quickResultText.classList.remove('hy-cursor');
        quickHint.textContent = event.cached
          ? 'Loaded from the local cache.'
          : 'Translated locally. Nothing was uploaded.';
        quickRequestId = null;
        quickCancel = null;
        setQuickRunning(false);
      }
      break;
    case 'translation:done':
      if (quickRequestId && !quickFinal) {
        quickFinal = quickStreaming.trim();
        quickResultText.textContent = quickFinal || 'No translation returned.';
        quickResultText.classList.remove('hy-cursor');
        quickRequestId = null;
        setQuickRunning(false);
      }
      break;
    case 'translation:error':
      quickRequestId = null;
      quickCancel = null;
      setQuickRunning(false);
      quickResultText.classList.remove('hy-cursor');
      showQuickError(event.error);
      quickHint.textContent = 'Translation failed.';
      break;
  }
}

async function copyQuickResult(): Promise<void> {
  const text = quickFinal || quickStreaming.trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    copyResult.textContent = 'Copied';
    window.setTimeout(() => {
      copyResult.textContent = 'Copy';
    }, 1200);
  } catch {
    showToast('Could not copy to the clipboard.');
  }
}

function openOptions(): void {
  void chrome.runtime.openOptionsPage();
}

async function pageAction(type: 'tab:translate-page' | 'tab:restore-page'): Promise<void> {
  pageHint.textContent = type === 'tab:translate-page' ? 'Starting…' : 'Restoring…';
  try {
    const response = await sendToBackground<TabResponse>({ type });
    if (!response?.ok) {
      pageHint.textContent = '';
      showToast(response?.error ?? 'This page cannot be translated.');
      return;
    }
    pageHint.textContent =
      type === 'tab:translate-page' ? 'Translation started on the page.' : 'Original restored.';
    window.setTimeout(() => {
      pageHint.textContent = '';
    }, 4000);
  } catch (error) {
    pageHint.textContent = '';
    showToast(error instanceof Error ? error.message : String(error));
  }
}

async function init(): Promise<void> {
  settings = await getSettings();
  const headerBadge = document.getElementById('header-badge');
  const headerSubtitle = document.getElementById('header-subtitle');
  if (headerBadge) headerBadge.textContent = settings.backend === 'server' ? 'Server' : 'Local';
  if (headerSubtitle) {
    headerSubtitle.textContent =
      settings.backend === 'server'
        ? 'Tencent Hy-MT3 · your translation server'
        : 'Tencent Hy-MT3 · private, on-device';
  }
  fillLanguageSelects();
  updateLanguageUI();
  renderModelCard();

  sourceSelect.addEventListener('change', () => {
    settings = { ...settings, sourceLang: sourceSelect.value };
    updateLanguageUI();
    void saveSettings({ sourceLang: sourceSelect.value }).then((next) => {
      settings = next;
      updateLanguageUI();
    });
  });

  targetSelect.addEventListener('change', () => {
    settings = { ...settings, targetLang: targetSelect.value };
    updateLanguageUI();
    void saveSettings({ targetLang: targetSelect.value }).then((next) => {
      settings = next;
      updateLanguageUI();
    });
  });

  swapButton.addEventListener('click', () => {
    if (settings.sourceLang === 'auto' || settings.sourceLang === settings.targetLang) return;
    const sourceLang = settings.targetLang;
    const targetLang = settings.sourceLang;
    settings = { ...settings, sourceLang, targetLang };
    updateLanguageUI();
    void saveSettings({ sourceLang, targetLang }).then((next) => {
      settings = next;
      updateLanguageUI();
    });
  });

  document.getElementById('open-options')?.addEventListener('click', openOptions);
  document.getElementById('footer-settings')?.addEventListener('click', openOptions);
  quickButton.addEventListener('click', () => void startQuickTranslation());
  copyResult.addEventListener('click', () => void copyQuickResult());
  document.getElementById('translate-page')?.addEventListener('click', () => {
    void pageAction('tab:translate-page');
  });
  document.getElementById('restore-page')?.addEventListener('click', () => {
    void pageAction('tab:restore-page');
  });

  quickInput.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      void startQuickTranslation();
    }
  });

  chrome.runtime.onMessage.addListener(
    (message: { type?: string; status?: EngineStatus } | TranslationEvent) => {
      if (!message || typeof message !== 'object') return false;
      if (isTranslationEvent(message)) {
        handleTranslationEvent(message);
        return false;
      }
      if (message.type === 'engine:status' && message.status) {
        status = message.status;
        if (status.phase === 'ready' || status.phase === 'error') loadingModel = false;
        renderModelCard();
        if (quickRequestId && status.phase === 'ready') quickHint.textContent = 'Translating locally…';
        return false;
      }
      return false;
    },
  );

  const response = await sendToBackground<{ ok: boolean; status: EngineStatus }>({
    type: 'engine:get-status',
  });
  if (response?.status) {
    status = response.status;
    renderModelCard();
  }

  const selection = await sendToBackground<TabResponse>({ type: 'tab:get-selection' }).catch(
    () => ({ ok: false }) as TabResponse,
  );
  if (selection?.ok && selection.text && selection.text.length <= settings.selectionMaxChars) {
    quickInput.value = selection.text;
    quickHint.textContent = 'Selection loaded. Press Translate or ⌘↵.';
  }
}

void init().catch((error) => {
  showToast(error instanceof Error ? error.message : String(error));
});
