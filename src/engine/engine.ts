import { getLanguage, promptLanguageName } from '../shared/languages';
import type { Settings } from '../shared/settings';
import type {
  EngineProgress,
  EngineStatus,
  TranslateOptions,
  TranslateRequest,
  TranslationEvent,
} from '../shared/types';
import {
  assembleTranslation,
  cleanTranslation,
  detectLanguage,
  estimateTokens,
  initCore,
  isTranslatable,
  makeCacheKey,
  prepareTranslation,
} from '../shared/wasm';
import { BackendError, toErrorMessage, type LlmBackend } from './backend';
import { TranslationCache } from './cache';
import { backendSignature, createBackend } from './factory';
import type { ServerBackend } from './server-backend';

export interface EngineHooks {
  onStatus: (status: EngineStatus) => void;
  onEvent: (tabId: number | undefined, event: TranslationEvent) => void;
}

interface Job {
  request: TranslateRequest;
  settings: Settings;
  tabId?: number;
  cancelled: boolean;
  controller: AbortController;
}

interface ProgressState {
  received: number;
  total: number;
  at: number;
  speed: number;
}

export class TranslationEngine {
  private readonly hooks: EngineHooks;
  private readonly cache = new TranslationCache();
  private backend: LlmBackend | null = null;
  private signature = '';
  private status: EngineStatus = {
    phase: 'unloaded',
    backend: 'local',
    downloaded: false,
  };
  private downloaded = false;
  private lastStatusAt = 0;
  private loading: Promise<EngineStatus> | null = null;
  private queue: Job[] = [];
  private running = false;
  private activeJob: Job | null = null;
  private initialized = false;
  private progress: ProgressState = { received: 0, total: 0, at: 0, speed: 0 };

  constructor(hooks: EngineHooks) {
    this.hooks = hooks;
  }

  async initialize(): Promise<EngineStatus> {
    if (!this.initialized) {
      await initCore();
      this.initialized = true;
    }
    return this.getStatus();
  }

  getStatus(): EngineStatus {
    return { ...this.status, progress: this.status.progress ? { ...this.status.progress } : undefined };
  }

  hydrateStatus(status: EngineStatus): void {
    if (status.downloaded || status.phase === 'ready') {
      this.downloaded = true;
    }
    this.setStatus(
      {
        phase: 'unloaded',
        backend: status.backend ?? 'local',
        downloaded: this.downloaded,
        modelLabel: status.modelLabel,
        message: this.downloaded ? 'Model is cached locally.' : undefined,
      },
      true,
    );
  }

  async load(settings: Settings): Promise<EngineStatus> {
    if (this.loading) return this.loading;

    this.loading = (async () => {
      const backend = await this.ensureBackend(settings);
      if (backend.isLoaded) return this.getStatus();
      this.setStatus(
        {
          phase: 'loading',
          backend: settings.backend,
          downloaded: this.downloaded,
          modelLabel: backend.label,
          message:
            settings.backend === 'local'
              ? this.downloaded
                ? 'Loading model from the local cache…'
                : 'Preparing the local model…'
              : 'Connecting to the translation server…',
          device: settings.backend === 'server' ? 'HTTP server' : 'WASM · CPU',
          contextSize: settings.local.contextSize,
        },
        true,
      );

      try {
        this.progress = { received: 0, total: 0, at: Date.now(), speed: 0 };
        await backend.load((progress) => this.onProgress(progress, settings));
        this.downloaded = true;
        this.setStatus(
          {
            phase: 'ready',
            backend: settings.backend,
            downloaded: true,
            modelLabel: backend.label,
            loadedAt: Date.now(),
            device: settings.backend === 'server' ? 'HTTP server' : 'WASM · CPU',
            contextSize: settings.local.contextSize,
            message:
              settings.backend === 'server'
                ? 'Connected. Translation runs on your server.'
                : 'Ready. Translation runs entirely on this device.',
          },
          true,
        );
        return this.getStatus();
      } catch (error) {
        this.setStatus(
          {
            phase: 'error',
            backend: settings.backend,
            downloaded: this.downloaded,
            modelLabel: backend.label,
            message: toErrorMessage(error),
            device: settings.backend === 'server' ? 'HTTP server' : 'WASM · CPU',
          },
          true,
        );
        throw error;
      } finally {
        this.loading = null;
      }
    })();

    return this.loading;
  }

  async unload(): Promise<EngineStatus> {
    for (const job of this.queue) {
      job.cancelled = true;
      job.controller.abort();
    }
    this.queue = [];
    if (this.activeJob) {
      this.activeJob.cancelled = true;
      this.activeJob.controller.abort();
    }
    if (this.backend) {
      await this.backend.unload();
    }
    this.backend = null;
    this.signature = '';
    this.setStatus(
      {
        phase: 'unloaded',
        backend: this.status.backend,
        downloaded: this.downloaded,
        modelLabel: this.status.modelLabel,
        message: this.downloaded ? 'Model unloaded. It stays cached on disk.' : undefined,
      },
      true,
    );
    return this.getStatus();
  }

  enqueue(request: TranslateRequest, settings: Settings, tabId?: number): void {
    const job: Job = {
      request,
      settings,
      tabId,
      cancelled: false,
      controller: new AbortController(),
    };
    this.queue.push(job);
    void this.drain();
  }

  cancel(requestId: string): void {
    for (const job of this.queue) {
      if (job.request.requestId === requestId) {
        job.cancelled = true;
        job.controller.abort();
      }
    }
    if (this.activeJob?.request.requestId === requestId) {
      this.activeJob.cancelled = true;
      this.activeJob.controller.abort();
    }
  }

  cancelTab(tabId: number): void {
    for (const job of this.queue) {
      if (job.tabId === tabId) {
        job.cancelled = true;
        job.controller.abort();
      }
    }
    if (this.activeJob?.tabId === tabId) {
      this.activeJob.cancelled = true;
      this.activeJob.controller.abort();
    }
  }

  async clearCache(): Promise<{ count: number; chars: number }> {
    await this.cache.clear();
    return this.cache.stats();
  }

  async cacheStats(): Promise<{ count: number; chars: number }> {
    return this.cache.stats();
  }

  async testServer(settings: Settings): Promise<{ ok: boolean; message: string }> {
    const { ServerBackend: Server } = await import('./server-backend');
    const backend: ServerBackend = new Server(settings.server);
    try {
      const message = await backend.test();
      return { ok: true, message };
    } catch (error) {
      return { ok: false, message: toErrorMessage(error) };
    }
  }

  private async ensureBackend(settings: Settings): Promise<LlmBackend> {
    const signature = backendSignature(settings);
    if (!this.backend || signature !== this.signature) {
      if (this.backend) {
        try {
          await this.backend.unload();
        } catch {
          // Replacing a broken backend should still be possible.
        }
      }
      this.backend = createBackend(settings);
      this.signature = signature;
      this.downloaded = false;
      this.setStatus(
        {
          phase: 'unloaded',
          backend: settings.backend,
          downloaded: false,
          modelLabel: this.backend.label,
          device: settings.backend === 'server' ? 'HTTP server' : 'WASM · CPU',
        },
        true,
      );
    }
    return this.backend;
  }

  private onProgress(progress: EngineProgress, settings: Settings): void {
    const now = Date.now();
    const elapsed = Math.max(1, now - this.progress.at) / 1000;
    const delta = progress.received - this.progress.received;
    let speed = this.progress.speed;
    if (delta > 0) {
      const instant = delta / elapsed;
      speed = speed > 0 ? speed * 0.75 + instant * 0.25 : instant;
    }
    this.progress = {
      received: progress.received,
      total: progress.total,
      at: now,
      speed,
    };

    if (progress.total > 0 && progress.received < progress.total) {
      this.setStatus({
        phase: 'downloading',
        backend: settings.backend,
        downloaded: false,
        modelLabel: this.backend?.label ?? this.status.modelLabel,
        progress: {
          received: progress.received,
          total: progress.total,
          speed: speed > 0 ? speed : undefined,
        },
        message: 'Downloading the local model. It is cached after the first run.',
        device: 'WASM · CPU',
        contextSize: settings.local.contextSize,
      });
    }
  }

  private setStatus(status: EngineStatus, force = false): void {
    this.status = status;
    const now = Date.now();
    if (!force && now - this.lastStatusAt < 250) return;
    this.lastStatusAt = now;
    this.hooks.onStatus(this.getStatus());
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift();
        if (!job || job.cancelled) continue;
        this.activeJob = job;
        try {
          await this.process(job);
        } finally {
          this.activeJob = null;
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async process(job: Job): Promise<void> {
    const { request, settings, tabId } = job;
    const emit = (event: TranslationEvent) => this.hooks.onEvent(tabId, event);
    const requestId = request.requestId;
    const warnings = new Set<string>();

    emit({ type: 'translation:start', requestId, total: request.items.length });

    try {
      if (settings.backend === 'local' && !this.downloaded && !this.backend?.isLoaded) {
        const backend = await this.ensureBackend(settings);
        if (!(await backend.isCached?.())) {
          throw new BackendError(
            'model_not_loaded',
            'The local model is not downloaded yet. Open Hy Translate settings and download it once.',
          );
        }
        this.downloaded = true;
      }
      await this.load(settings);
      const backend = this.backend;
      if (!backend) {
        throw new BackendError('model_not_loaded', 'The translation engine is not ready.');
      }

      const seen = new Map<string, string>();

      for (const item of request.items) {
        this.throwIfCancelled(job);
        const original = item.text;
        if (!original.trim() || !isTranslatable(original)) {
          emit({
            type: 'translation:item',
            requestId,
            itemId: item.id,
            text: original,
            done: true,
          });
          continue;
        }

        const sourceCode = this.resolveSource(original, request.options);
        if (sourceCode !== 'auto' && sourceCode === request.options.targetLang) {
          emit({
            type: 'translation:item',
            requestId,
            itemId: item.id,
            text: original,
            done: true,
          });
          continue;
        }

        const dedupeKey = `${sourceCode}\u0000${request.options.targetLang}\u0000${original}`;
        const seenText = seen.get(dedupeKey);
        if (seenText) {
          emit({
            type: 'translation:item',
            requestId,
            itemId: item.id,
            text: seenText,
            done: true,
            cached: true,
          });
          continue;
        }

        const sourceName =
          sourceCode === 'auto' ? 'Auto' : promptLanguageName(sourceCode);
        const targetName = promptLanguageName(request.options.targetLang);
        const extra = `${backend.label}|${request.options.glossary}|prompt-v2`;
        const cacheKey = makeCacheKey(
          original,
          sourceCode,
          request.options.targetLang,
          extra,
        );
        const cached = await this.cache.get(cacheKey);
        if (cached) {
          seen.set(dedupeKey, cached);
          emit({
            type: 'translation:item',
            requestId,
            itemId: item.id,
            text: cached,
            done: true,
            cached: true,
          });
          continue;
        }

        const chunks = prepareTranslation(original, {
          sourceName,
          targetName,
          glossary: request.options.glossary,
          maxChars: request.options.maxChunkChars,
          mask: true,
        });

        if (chunks.length === 0) {
          emit({
            type: 'translation:item',
            requestId,
            itemId: item.id,
            text: original,
            done: true,
          });
          continue;
        }

        const translations: string[] = [];
        for (const chunk of chunks) {
          this.throwIfCancelled(job);
          const raw = await backend.generate({
            prompt: chunk.prompt,
            maxTokens: this.maxTokensFor(chunk.source, request.options),
            temperature: request.options.temperature,
            topP: request.options.topP,
            topK: request.options.topK,
            repetitionPenalty: request.options.repetitionPenalty,
            signal: job.controller.signal,
            onDelta: (delta) => {
              emit({
                type: 'translation:item',
                requestId,
                itemId: item.id,
                delta,
              });
            },
          });
          translations.push(raw);
        }

        const assembled = assembleTranslation(chunks, translations);
        const text =
          assembled.text ||
          cleanTranslation(translations.join(''), original) ||
          original;
        for (const warning of assembled.warnings) warnings.add(warning);
        seen.set(dedupeKey, text);
        await this.cache.set({
          key: cacheKey,
          text,
          source: sourceCode,
          target: request.options.targetLang,
          model: backend.label,
        });

        emit({
          type: 'translation:item',
          requestId,
          itemId: item.id,
          text,
          done: true,
        });
      }

      emit({
        type: 'translation:done',
        requestId,
        warnings: warnings.size > 0 ? [...warnings] : undefined,
      });
    } catch (error) {
      if (job.cancelled || isAbort(error)) {
        emit({
          type: 'translation:error',
          requestId,
          error: 'Translation cancelled.',
        });
        return;
      }
      emit({
        type: 'translation:error',
        requestId,
        error: toErrorMessage(error),
      });
    }
  }

  private resolveSource(text: string, options: TranslateOptions): string {
    if (options.sourceLang !== 'auto' && getLanguage(options.sourceLang)) {
      return options.sourceLang;
    }
    const detected = detectLanguage(text);
    return detected === 'und' ? 'auto' : detected;
  }

  private maxTokensFor(source: string, options: TranslateOptions): number {
    const estimated = estimateTokens(source);
    return Math.min(options.maxTokens, Math.max(64, Math.ceil(estimated * 2 + 64)));
  }

  private throwIfCancelled(job: Job): void {
    if (job.cancelled || job.controller.signal.aborted) {
      throw new BackendError('aborted', 'Translation cancelled.');
    }
  }
}

function isAbort(error: unknown): boolean {
  return (
    error instanceof BackendError &&
    (error.code === 'aborted' || error.name === 'AbortError')
  );
}
