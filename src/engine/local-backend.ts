import { LoggerWithoutDebug, Wllama, WllamaAbortError } from '@wllama/wllama';
import type { ChatCompletionChunk, RawCompletionChunk } from '@wllama/wllama';
import type { LocalModelSettings } from '../shared/settings';
import type { EngineProgress } from '../shared/types';
import {
  BackendError,
  toErrorMessage,
  type GenerateParams,
  type LlmBackend,
} from './backend';

/**
 * Hy-MT3's chat template. It is also present in the GGUF metadata, but passing
 * it explicitly keeps the extension working if a custom quant drops it.
 */
export const HY_MT3_CHAT_TEMPLATE =
  "{% if messages[0]['role'] == 'system' %}{% set loop_messages = messages[1:] %}{% set system_message = messages[0]['content'] %}<｜hy_begin▁of▁sentence｜>{{ system_message }}<｜hy_place▁holder▁no▁3｜>{% else %}{% set loop_messages = messages %}<｜hy_begin▁of▁sentence｜>{% endif %}{% for message in loop_messages %}{% if message['role'] == 'user' %}<｜hy_User｜>{{ message['content'] }}{% elif message['role'] == 'assistant' %}<｜hy_Assistant｜>{{ message['content'] }}<｜hy_place▁holder▁no▁2｜>{% endif %}{% endfor %}{% if add_generation_prompt %}<｜hy_Assistant｜>{% else %}<｜hy_place▁holder▁no▁8｜>{% endif %}";

export class LocalBackend implements LlmBackend {
  readonly kind = 'local' as const;
  readonly label: string;

  private readonly settings: LocalModelSettings;
  private wllama: Wllama | null = null;
  private loaded = false;
  private loading: Promise<void> | null = null;

  constructor(settings: LocalModelSettings) {
    this.settings = settings;
    this.label = settings.useCustomModelUrl
      ? settings.modelUrl || 'Custom GGUF'
      : `${settings.modelRepo} / ${settings.modelFile}`;
  }

  get isLoaded(): boolean {
    return this.loaded;
  }

  async load(onProgress?: (progress: EngineProgress) => void): Promise<void> {
    if (this.loaded) return;
    if (this.loading) return this.loading;

    this.loading = (async () => {
      const wllama = new Wllama(
        { default: chrome.runtime.getURL('wasm/wllama.wasm') },
        {
          allowOffline: true,
          skipVersionCheck: true,
          suppressNativeLog: true,
          parallelDownloads: 4,
          logger: LoggerWithoutDebug,
        },
      );
      this.wllama = wllama;

      const loadParams: Parameters<Wllama['loadModelFromHF']>[1] = {
        n_ctx: this.settings.contextSize,
        n_batch: this.settings.batchSize,
        n_gpu_layers: this.settings.nGpuLayers,
        jinja: true,
        chat_template: HY_MT3_CHAT_TEMPLATE,
        warmup: true,
        useCache: true,
        connections: 4,
        progressCallback: ({ loaded, total }) => {
          onProgress?.({ received: loaded, total });
        },
      };
      if (this.settings.threads > 0) {
        loadParams.n_threads = this.settings.threads;
      }

      try {
        if (this.settings.useCustomModelUrl && this.settings.modelUrl.trim()) {
          await wllama.loadModelFromUrl(this.settings.modelUrl.trim(), loadParams);
        } else {
          await wllama.loadModelFromHF(
            {
              repo: this.settings.modelRepo.trim(),
              file: this.settings.modelFile.trim(),
            },
            loadParams,
          );
        }
        this.loaded = true;
      } catch (error) {
        try {
          await wllama.exit();
        } catch {
          // Best effort; the worker may already be gone.
        }
        this.wllama = null;
        this.loaded = false;
        throw new BackendError(
          'load_error',
          `Could not load the local model: ${toErrorMessage(error)}`,
          { cause: error },
        );
      }
    })();

    try {
      await this.loading;
    } finally {
      this.loading = null;
    }
  }

  async unload(): Promise<void> {
    if (this.wllama) {
      try {
        await this.wllama.exit();
      } finally {
        this.wllama = null;
        this.loaded = false;
      }
    }
  }

  async generate(params: GenerateParams): Promise<string> {
    const wllama = this.wllama;
    if (!wllama || !this.loaded) {
      throw new BackendError('model_not_loaded', 'The local model is not loaded yet.');
    }

    let output = '';
    const onData = (chunk: ChatCompletionChunk) => {
      const delta = chunk.choices?.[0]?.delta?.content ?? '';
      if (delta) {
        output += delta;
        params.onDelta?.(delta);
      }
    };

    try {
      await wllama.createChatCompletion({
        messages: [{ role: 'user', content: params.prompt }],
        stream: true,
        max_tokens: params.maxTokens,
        temp: params.temperature,
        top_p: params.topP,
        top_k: params.topK,
        penalty_repeat: params.repetitionPenalty,
        seed: -1,
        abortSignal: params.signal,
        onData,
      });
      return output;
    } catch (error) {
      if (error instanceof WllamaAbortError || params.signal?.aborted) {
        throw new BackendError('aborted', 'Translation cancelled.', { cause: error });
      }
      // Some GGUF builds do not expose a usable Jinja template. Retry with the
      // raw Hy-MT3 prompt format before giving up.
      if (/chat template|jinja|template/i.test(toErrorMessage(error))) {
        return this.generateRaw(wllama, params);
      }
      throw new BackendError(
        'inference_error',
        `Local inference failed: ${toErrorMessage(error)}`,
        { cause: error },
      );
    }
  }

  private async generateRaw(wllama: Wllama, params: GenerateParams): Promise<string> {
    const prompt = `<｜hy_begin▁of▁sentence｜><｜hy_User｜>${params.prompt}<｜hy_Assistant｜>`;
    let output = '';
    try {
      await wllama.createCompletion({
        prompt,
        stream: true,
        max_tokens: params.maxTokens,
        temp: params.temperature,
        top_p: params.topP,
        top_k: params.topK,
        penalty_repeat: params.repetitionPenalty,
        seed: -1,
        abortSignal: params.signal,
        onData: (chunk: RawCompletionChunk) => {
          const delta = chunk.choices?.[0]?.text ?? '';
          if (delta) {
            output += delta;
            params.onDelta?.(delta);
          }
        },
      });
      return output;
    } catch (error) {
      if (error instanceof WllamaAbortError || params.signal?.aborted) {
        throw new BackendError('aborted', 'Translation cancelled.', { cause: error });
      }
      throw new BackendError(
        'inference_error',
        `Local inference failed: ${toErrorMessage(error)}`,
        { cause: error },
      );
    }
  }

  async isCached(): Promise<boolean> {
    try {
      const wllama =
        this.wllama ??
        new Wllama(
          { default: chrome.runtime.getURL('wasm/wllama.wasm') },
          {
            allowOffline: true,
            skipVersionCheck: true,
            suppressNativeLog: true,
            logger: LoggerWithoutDebug,
          },
        );
      const entries = await wllama.cacheManager.list();
      let fileName = this.settings.modelFile.split('/').pop() ?? '';
      if (this.settings.useCustomModelUrl && this.settings.modelUrl.trim()) {
        try {
          fileName =
            decodeURIComponent(
              new URL(this.settings.modelUrl.trim()).pathname.split('/').pop() ?? '',
            ) || fileName;
        } catch {
          // Keep the configured file name.
        }
      }
      return entries.some(
        (entry) => entry.size > 1024 * 1024 && (!fileName || entry.name.includes(fileName)),
      );
    } catch {
      return false;
    }
  }

  async test(): Promise<string> {
    await this.load();
    return 'Local model loaded';
  }
}
