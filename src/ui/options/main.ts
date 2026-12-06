import { formatBytes, formatPercent, formatSpeed } from '../../shared/format';
import {
  LANGUAGE_GROUPS,
  languageName,
  sortLanguagesForSelect,
} from '../../shared/languages';
import { sendToBackground } from '../../shared/protocol';
import {
  getSettings,
  resetSettings,
  saveSettings,
  type Settings,
} from '../../shared/settings';
import type { EngineStatus } from '../../shared/types';
import { icon } from '../icons';

const app = document.getElementById('app');
if (!app) throw new Error('Options root missing');

app.innerHTML = `
  <div class="hy-options">
    <header class="hy-options-header">
      <div class="hy-logo" aria-hidden="true">文</div>
      <div>
        <h1 class="hy-options-title">Hy Translate settings</h1>
        <p class="hy-options-sub">On-device translation with Tencent Hy-MT3 1.8B. Nothing is sent anywhere by default.</p>
      </div>
      <span class="hy-pill" style="margin-left:auto" id="version-pill">v0.1.0</span>
    </header>
    <div class="hy-save-state" id="save-state">${icon('check')} Saved</div>

    <div class="hy-options-grid">
      <section class="hy-card hy-span-2">
        <h2 class="hy-section-title">Translation</h2>
        <p class="hy-section-desc">Pick the language pair and decide how translated text appears on pages.</p>
        <div class="hy-form-grid">
          <div class="hy-field">
            <label class="hy-field-label" for="source-lang">Source language</label>
            <select class="hy-select" id="source-lang"></select>
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="target-lang">Target language</label>
            <select class="hy-select" id="target-lang"></select>
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="display-mode">Page translation style</label>
            <select class="hy-select" id="display-mode">
              <option value="bilingual">Bilingual — keep original, add translation</option>
              <option value="replace">Replace — swap text in place</option>
            </select>
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="max-page-blocks">Maximum blocks per page</label>
            <input class="hy-input" id="max-page-blocks" type="number" min="20" max="2000" step="10" />
          </div>
          <label class="hy-check hy-span-2">
            <input type="checkbox" id="auto-selection" />
            <span>
              <strong>Translate selections automatically</strong>
              <small>Open the translation bubble as soon as you select text. Leave off to use the small Translate button.</small>
            </span>
          </label>
          <label class="hy-check hy-span-2">
            <input type="checkbox" id="dynamic-content" />
            <span>
              <strong>Translate new content as it loads</strong>
              <small>Watch for infinite-scroll and single-page-app content after the first pass.</small>
            </span>
          </label>
          <div class="hy-field">
            <label class="hy-field-label" for="max-block-chars">Max characters per model chunk</label>
            <input class="hy-input" id="max-block-chars" type="number" min="200" max="6000" step="50" />
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="selection-max-chars">Max selection length</label>
            <input class="hy-input" id="selection-max-chars" type="number" min="200" max="20000" step="100" />
          </div>
        </div>
      </section>

      <section class="hy-card">
        <h2 class="hy-section-title">Local model</h2>
        <p class="hy-section-desc">The GGUF is downloaded once and cached in the browser's origin-private file system.</p>
        <div class="hy-form-grid">
          <div class="hy-field hy-span-2">
            <label class="hy-field-label" for="model-repo">Hugging Face repo</label>
            <input class="hy-input" id="model-repo" type="text" spellcheck="false" />
          </div>
          <div class="hy-field hy-span-2">
            <label class="hy-field-label" for="model-file">GGUF file</label>
            <input class="hy-input" id="model-file" type="text" spellcheck="false" />
          </div>
        </div>
        <label class="hy-check">
          <input type="checkbox" id="custom-url-enabled" />
          <span>
            <strong>Use a custom GGUF URL</strong>
            <small>For a self-hosted model or a local HTTP server.</small>
          </span>
        </label>
        <div class="hy-field" id="custom-url-field">
          <label class="hy-field-label" for="model-url">Model URL</label>
          <input class="hy-input" id="model-url" type="url" spellcheck="false" placeholder="https://…/model.gguf" />
        </div>
        <p class="hy-note">Default: <strong>Hy-MT3-1.8B-Q4_K_M.gguf</strong> · 1.35 GB. The quantized model fits comfortably in a 4 GB WebAssembly instance.</p>
      </section>

      <section class="hy-card">
        <h2 class="hy-section-title">Performance</h2>
        <p class="hy-section-desc">Hy-MT3's recommended sampling values are prefilled. Threads = 0 lets llama.cpp decide.</p>
        <div class="hy-form-grid">
          <div class="hy-field">
            <label class="hy-field-label" for="context-size">Context size</label>
            <input class="hy-input" id="context-size" type="number" min="1024" max="8192" step="256" />
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="threads">Threads (0 = auto)</label>
            <input class="hy-input" id="threads" type="number" min="0" max="32" step="1" />
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="batch-size">Batch size</label>
            <input class="hy-input" id="batch-size" type="number" min="32" max="1024" step="32" />
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="max-tokens">Max output tokens</label>
            <input class="hy-input" id="max-tokens" type="number" min="64" max="4096" step="32" />
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="temperature">Temperature</label>
            <input class="hy-input" id="temperature" type="number" min="0" max="2" step="0.05" />
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="top-p">Top-p</label>
            <input class="hy-input" id="top-p" type="number" min="0" max="1" step="0.05" />
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="top-k">Top-k</label>
            <input class="hy-input" id="top-k" type="number" min="1" max="200" step="1" />
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="repetition-penalty">Repetition penalty</label>
            <input class="hy-input" id="repetition-penalty" type="number" min="0.8" max="2" step="0.01" />
          </div>
        </div>
      </section>

      <section class="hy-card hy-span-2">
        <h2 class="hy-section-title">Backend</h2>
        <p class="hy-section-desc">Run the model in the browser with WebAssembly, or connect to a llama.cpp-compatible server if you already have one.</p>
        <div class="hy-inline" style="gap:16px;margin-bottom:10px">
          <label class="hy-inline" style="gap:6px;font-size:12px;cursor:pointer">
            <input type="radio" name="backend" value="local" id="backend-local" /> Local WASM
          </label>
          <label class="hy-inline" style="gap:6px;font-size:12px;cursor:pointer">
            <input type="radio" name="backend" value="server" id="backend-server" /> llama.cpp server
          </label>
        </div>
        <div class="hy-form-grid" id="server-fields">
          <div class="hy-field hy-span-2">
            <label class="hy-field-label" for="server-url">Server base URL</label>
            <input class="hy-input" id="server-url" type="url" spellcheck="false" placeholder="http://127.0.0.1:8080" />
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="server-model">Model name</label>
            <input class="hy-input" id="server-model" type="text" spellcheck="false" />
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="server-key">API key (optional)</label>
            <input class="hy-input" id="server-key" type="password" autocomplete="off" />
          </div>
          <div class="hy-field">
            <label class="hy-field-label" for="server-timeout">Timeout (ms)</label>
            <input class="hy-input" id="server-timeout" type="number" min="10000" max="600000" step="1000" />
          </div>
          <div class="hy-field" style="display:flex;align-items:flex-end">
            <button class="hy-btn" id="test-server" type="button">${icon('check')} Test connection</button>
          </div>
        </div>
        <p class="hy-note" id="server-result" hidden></p>
        <p class="hy-note">Start a server with <strong>llama-server -hf tencent/Hy-MT3-1.8B-GGUF:Q4_K_M --jinja</strong>. The extension calls the OpenAI-compatible endpoint.</p>
      </section>

      <section class="hy-card hy-span-2">
        <h2 class="hy-section-title">Glossary</h2>
        <p class="hy-section-desc">One pair per line: <strong>source=target</strong>. Terms are injected into the prompt before the translation instruction.</p>
        <textarea class="hy-textarea" id="glossary" rows="5" spellcheck="false" placeholder="API=接口&#10;large language model=大语言模型"></textarea>
        <p class="hy-note">Keep it short (up to 100 pairs). Glossaries are stored only in this browser.</p>
      </section>

      <section class="hy-card">
        <h2 class="hy-section-title">Model status</h2>
        <p class="hy-section-desc" id="status-copy">Checking…</p>
        <div class="hy-progress" id="status-progress" hidden>
          <div class="hy-progress-bar" id="status-progress-bar"></div>
        </div>
        <div class="hy-progress-meta" id="status-progress-meta" hidden></div>
        <div class="hy-inline" style="margin-top:10px">
          <button class="hy-btn hy-btn-primary" id="load-model" type="button">${icon('download')} Load model</button>
          <button class="hy-btn hy-btn-ghost" id="unload-model" type="button">Unload</button>
          <button class="hy-btn hy-btn-ghost" id="refresh-status" type="button">Refresh</button>
        </div>
        <p class="hy-note" id="status-note"></p>
      </section>

      <section class="hy-card">
        <h2 class="hy-section-title">Cache & privacy</h2>
        <p class="hy-section-desc">Translations are cached locally to avoid re-running the model on repeated blocks.</p>
        <div class="hy-stat"><strong id="cache-count">0</strong> cached translations <span id="cache-size"></span></div>
        <div class="hy-inline" style="margin-top:10px">
          <button class="hy-btn hy-btn-sm" id="clear-cache" type="button">Clear translation cache</button>
        </div>
        <p class="hy-note">No analytics, no telemetry. The model is fetched from Hugging Face only when you click download. Page text stays in your browser with the local backend.</p>
        <div class="hy-divider"></div>
        <button class="hy-link-button" id="reset-settings" type="button">Reset all settings to defaults</button>
      </section>
    </div>

    <footer class="hy-options-footer">
      <span>Changes save automatically. Model: tencent/Hy-MT3-1.8B-GGUF · Apache-2.0</span>
      <a href="https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF" target="_blank" rel="noreferrer">Model card ${icon('external')}</a>
    </footer>
  </div>
  <div class="hy-toast" id="toast" role="status"></div>
`;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const sourceSelect = $<HTMLSelectElement>('source-lang');
const targetSelect = $<HTMLSelectElement>('target-lang');
const displayMode = $<HTMLSelectElement>('display-mode');
const autoSelection = $<HTMLInputElement>('auto-selection');
const dynamicContent = $<HTMLInputElement>('dynamic-content');
const maxPageBlocks = $<HTMLInputElement>('max-page-blocks');
const maxBlockChars = $<HTMLInputElement>('max-block-chars');
const selectionMaxChars = $<HTMLInputElement>('selection-max-chars');
const modelRepo = $<HTMLInputElement>('model-repo');
const modelFile = $<HTMLInputElement>('model-file');
const customUrlEnabled = $<HTMLInputElement>('custom-url-enabled');
const customUrlField = $<HTMLElement>('custom-url-field');
const modelUrl = $<HTMLInputElement>('model-url');
const contextSize = $<HTMLInputElement>('context-size');
const threads = $<HTMLInputElement>('threads');
const batchSize = $<HTMLInputElement>('batch-size');
const maxTokens = $<HTMLInputElement>('max-tokens');
const temperature = $<HTMLInputElement>('temperature');
const topP = $<HTMLInputElement>('top-p');
const topK = $<HTMLInputElement>('top-k');
const repetitionPenalty = $<HTMLInputElement>('repetition-penalty');
const backendLocal = $<HTMLInputElement>('backend-local');
const backendServer = $<HTMLInputElement>('backend-server');
const serverFields = $<HTMLElement>('server-fields');
const serverUrl = $<HTMLInputElement>('server-url');
const serverModel = $<HTMLInputElement>('server-model');
const serverKey = $<HTMLInputElement>('server-key');
const serverTimeout = $<HTMLInputElement>('server-timeout');
const glossary = $<HTMLTextAreaElement>('glossary');
const toastElement = $<HTMLElement>('toast');
const saveState = $<HTMLElement>('save-state');
const statusCopy = $<HTMLElement>('status-copy');
const statusNote = $<HTMLElement>('status-note');
const statusProgress = $<HTMLElement>('status-progress');
const statusProgressBar = $<HTMLElement>('status-progress-bar');
const statusProgressMeta = $<HTMLElement>('status-progress-meta');
const loadModelButton = $<HTMLButtonElement>('load-model');
const unloadModelButton = $<HTMLButtonElement>('unload-model');
const cacheCount = $<HTMLElement>('cache-count');
const cacheSize = $<HTMLElement>('cache-size');

let settings: Settings;
let status: EngineStatus = { phase: 'unloaded', backend: 'local', downloaded: false };
let saveTimer: number | null = null;
let pendingPatch: Record<string, unknown> = {};
let toastTimer: number | null = null;

function showToast(message: string): void {
  toastElement.textContent = message;
  toastElement.dataset.visible = 'true';
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastElement.dataset.visible = 'false';
  }, 3400);
}

function flashSaved(): void {
  saveState.dataset.visible = 'true';
  window.setTimeout(() => {
    saveState.dataset.visible = 'false';
  }, 1500);
}

function mergePatch(target: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      target[key] = mergePatch(
        (target[key] as Record<string, unknown> | undefined) ?? {},
        value as Record<string, unknown>,
      );
    } else {
      target[key] = value;
    }
  }
  return target;
}

function queueSave(patch: Record<string, unknown>): void {
  pendingPatch = mergePatch(pendingPatch, patch);
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const next = pendingPatch;
    pendingPatch = {};
    void saveSettings(next)
      .then((saved) => {
        settings = saved;
        flashSaved();
      })
      .catch((error) => showToast(error instanceof Error ? error.message : String(error)));
  }, 220);
}

function fillLanguageSelects(): void {
  const languages = sortLanguagesForSelect();
  const populate = (select: HTMLSelectElement, includeAuto: boolean): void => {
    select.innerHTML = '';
    if (includeAuto) {
      const auto = document.createElement('option');
      auto.value = 'auto';
      auto.textContent = 'Auto-detect';
      select.appendChild(auto);
    }
    for (const group of LANGUAGE_GROUPS) {
      const inGroup = languages.filter((language) => language.group === group.id);
      if (!inGroup.length) continue;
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
  populate(sourceSelect, true);
  populate(targetSelect, false);
}

function setValues(): void {
  sourceSelect.value = settings.sourceLang;
  targetSelect.value = settings.targetLang;
  displayMode.value = settings.pageDisplayMode;
  autoSelection.checked = settings.autoTranslateSelection;
  dynamicContent.checked = settings.translateDynamicContent;
  maxPageBlocks.value = String(settings.maxPageBlocks);
  maxBlockChars.value = String(settings.maxBlockChars);
  selectionMaxChars.value = String(settings.selectionMaxChars);

  modelRepo.value = settings.local.modelRepo;
  modelFile.value = settings.local.modelFile;
  customUrlEnabled.checked = settings.local.useCustomModelUrl;
  modelUrl.value = settings.local.modelUrl;
  customUrlField.style.display = settings.local.useCustomModelUrl ? '' : 'none';

  contextSize.value = String(settings.local.contextSize);
  threads.value = String(settings.local.threads);
  batchSize.value = String(settings.local.batchSize);
  maxTokens.value = String(settings.local.maxTokens);
  temperature.value = String(settings.local.temperature);
  topP.value = String(settings.local.topP);
  topK.value = String(settings.local.topK);
  repetitionPenalty.value = String(settings.local.repetitionPenalty);

  backendLocal.checked = settings.backend === 'local';
  backendServer.checked = settings.backend === 'server';
  serverFields.style.display = settings.backend === 'server' ? '' : 'none';
  serverUrl.value = settings.server.baseUrl;
  serverModel.value = settings.server.model;
  serverKey.value = settings.server.apiKey;
  serverTimeout.value = String(settings.server.timeoutMs);

  glossary.value = settings.glossary;
}

function renderStatus(): void {
  const phase = status.phase;
  const progress = status.progress;
  const backend = settings.backend === 'server' ? 'server' : 'local';
  const isServer = backend === 'server';

  if (phase === 'downloading') {
    const percent = progress?.total ? (progress.received / progress.total) * 100 : 0;
    statusCopy.textContent = 'Downloading the local model…';
    statusProgress.hidden = false;
    statusProgressMeta.hidden = false;
    statusProgressBar.style.width = `${percent}%`;
    statusProgressMeta.textContent = `${formatBytes(progress?.received ?? 0)} / ${formatBytes(progress?.total ?? 0)} · ${formatPercent(percent)} ${formatSpeed(progress?.speed)}`;
    statusNote.textContent = 'The download continues in the extension. The file is cached after this completes.';
    loadModelButton.disabled = true;
    unloadModelButton.disabled = true;
    return;
  }

  statusProgress.hidden = true;
  statusProgressMeta.hidden = true;
  statusNote.textContent = status.message ?? '';

  if (phase === 'ready') {
    statusCopy.textContent = isServer ? 'Connected to the translation server.' : 'Model ready. Translation runs on this device.';
    loadModelButton.disabled = true;
    unloadModelButton.disabled = false;
    loadModelButton.textContent = 'Loaded';
  } else if (phase === 'loading') {
    statusCopy.textContent = 'Loading the model…';
    loadModelButton.disabled = true;
    unloadModelButton.disabled = true;
  } else if (phase === 'error') {
    statusCopy.textContent = 'The model could not start.';
    loadModelButton.disabled = false;
    unloadModelButton.disabled = true;
    loadModelButton.innerHTML = `${icon('download')} Retry`;
  } else {
    statusCopy.textContent = status.downloaded
      ? 'Model cached locally. Load it when needed.'
      : 'Model not loaded. It downloads once, then stays in the browser cache.';
    loadModelButton.disabled = false;
    unloadModelButton.disabled = true;
    loadModelButton.innerHTML = `${icon('download')} ${isServer ? 'Connect' : 'Load model'}`;
  }
}

async function refreshStatus(): Promise<void> {
  try {
    const response = await sendToBackground<{ ok: boolean; status: EngineStatus }>({
      type: 'engine:get-status',
    });
    if (response?.status) {
      status = response.status;
      renderStatus();
    }
  } catch {
    // The service worker can be asleep; the stored status is still shown.
  }
}

async function loadModel(): Promise<void> {
  loadModelButton.disabled = true;
  loadModelButton.textContent = 'Working…';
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
    renderStatus();
  }
}

async function unloadModel(): Promise<void> {
  try {
    const response = await sendToBackground<{ ok: boolean; status?: EngineStatus }>({
      type: 'engine:unload',
    });
    if (response?.status) status = response.status;
    renderStatus();
    showToast('Model unloaded. It stays cached on disk.');
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error));
  }
}

async function refreshCacheStats(): Promise<void> {
  try {
    const response = await sendToBackground<{
      ok: boolean;
      stats?: { count: number; chars: number };
    }>({ type: 'cache:stats' });
    const stats = response?.stats ?? { count: 0, chars: 0 };
    cacheCount.textContent = String(stats.count);
    cacheSize.textContent = stats.chars ? `· ${stats.chars.toLocaleString()} characters` : '';
  } catch {
    cacheCount.textContent = '0';
  }
}

async function testServer(): Promise<void> {
  const result = $<HTMLElement>('server-result');
  result.hidden = false;
  result.className = 'hy-note';
  result.textContent = 'Testing…';
  try {
    const response = await sendToBackground<{ ok: boolean; message: string }>({
      type: 'engine:test-server',
    });
    result.className = `hy-note ${response?.ok ? 'hy-note-ok' : 'hy-note-warn'}`;
    result.textContent = response?.message ?? (response?.ok ? 'Connected.' : 'Could not connect.');
  } catch (error) {
    result.className = 'hy-note hy-note-warn';
    result.textContent = error instanceof Error ? error.message : String(error);
  }
}

function bindText(input: HTMLInputElement | HTMLTextAreaElement, patch: (value: string) => Record<string, unknown>): void {
  input.addEventListener('input', () => queueSave(patch(input.value)));
}

function bindNumber(input: HTMLInputElement, patch: (value: number) => Record<string, unknown>): void {
  input.addEventListener('change', () => queueSave(patch(Number(input.value))));
}

function bindLocalNumber(input: HTMLInputElement, key: keyof Settings['local']): void {
  bindNumber(input, (value) => ({ local: { [key]: value } }));
}

async function init(): Promise<void> {
  const versionPill = document.getElementById('version-pill');
  if (versionPill) versionPill.textContent = `v${chrome.runtime.getManifest().version}`;
  settings = await getSettings();
  fillLanguageSelects();
  setValues();
  renderStatus();
  void refreshStatus();
  void refreshCacheStats();

  sourceSelect.addEventListener('change', () => queueSave({ sourceLang: sourceSelect.value }));
  targetSelect.addEventListener('change', () => queueSave({ targetLang: targetSelect.value }));
  displayMode.addEventListener('change', () =>
    queueSave({ pageDisplayMode: displayMode.value }),
  );
  autoSelection.addEventListener('change', () =>
    queueSave({ autoTranslateSelection: autoSelection.checked }),
  );
  dynamicContent.addEventListener('change', () =>
    queueSave({ translateDynamicContent: dynamicContent.checked }),
  );
  bindNumber(maxPageBlocks, (value) => ({ maxPageBlocks: value }));
  bindNumber(maxBlockChars, (value) => ({ maxBlockChars: value }));
  bindNumber(selectionMaxChars, (value) => ({ selectionMaxChars: value }));

  bindText(modelRepo, (value) => ({ local: { modelRepo: value.trim() } }));
  bindText(modelFile, (value) => ({ local: { modelFile: value.trim() } }));
  bindText(modelUrl, (value) => ({ local: { modelUrl: value.trim() } }));
  customUrlEnabled.addEventListener('change', () => {
    customUrlField.style.display = customUrlEnabled.checked ? '' : 'none';
    queueSave({ local: { useCustomModelUrl: customUrlEnabled.checked } });
  });
  bindLocalNumber(contextSize, 'contextSize');
  bindLocalNumber(threads, 'threads');
  bindLocalNumber(batchSize, 'batchSize');
  bindLocalNumber(maxTokens, 'maxTokens');
  bindLocalNumber(temperature, 'temperature');
  bindLocalNumber(topP, 'topP');
  bindLocalNumber(topK, 'topK');
  bindLocalNumber(repetitionPenalty, 'repetitionPenalty');

  const updateBackend = (): void => {
    const backend = backendServer.checked ? 'server' : 'local';
    serverFields.style.display = backend === 'server' ? '' : 'none';
    queueSave({ backend });
  };
  backendLocal.addEventListener('change', updateBackend);
  backendServer.addEventListener('change', updateBackend);

  bindText(serverUrl, (value) => ({ server: { baseUrl: value.trim() } }));
  bindText(serverModel, (value) => ({ server: { model: value.trim() } }));
  bindText(serverKey, (value) => ({ server: { apiKey: value } }));
  bindNumber(serverTimeout, (value) => ({ server: { timeoutMs: value } }));
  bindText(glossary, (value) => ({ glossary: value }));

  loadModelButton.addEventListener('click', () => void loadModel());
  unloadModelButton.addEventListener('click', () => void unloadModel());
  $<HTMLButtonElement>('refresh-status').addEventListener('click', () => void refreshStatus());
  $<HTMLButtonElement>('test-server').addEventListener('click', () => void testServer());
  $<HTMLButtonElement>('clear-cache').addEventListener('click', () => {
    void (async () => {
      try {
        await sendToBackground({ type: 'engine:clear-cache' });
        showToast('Translation cache cleared.');
        void refreshCacheStats();
      } catch (error) {
        showToast(error instanceof Error ? error.message : String(error));
      }
    })();
  });
  $<HTMLButtonElement>('reset-settings').addEventListener('click', () => {
    if (!window.confirm('Reset all Hy Translate settings to their defaults?')) return;
    void resetSettings().then(() => window.location.reload());
  });

  chrome.runtime.onMessage.addListener(
    (message: { type?: string; status?: EngineStatus }) => {
      if (message?.type === 'engine:status' && message.status) {
        status = message.status;
        renderStatus();
        if (status.phase === 'ready') void refreshCacheStats();
      }
      return false;
    },
  );
}

void init().catch((error) => {
  showToast(error instanceof Error ? error.message : String(error));
});
