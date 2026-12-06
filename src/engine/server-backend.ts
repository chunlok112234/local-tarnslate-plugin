import type { ServerSettings } from '../shared/settings';
import {
  BackendError,
  toErrorMessage,
  type GenerateParams,
  type LlmBackend,
} from './backend';

interface ChatCompletionResponse {
  choices?: Array<{
    message?: { content?: string | null };
    text?: string;
  }>;
}

function chatEndpoint(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  if (/\/v1$/i.test(base)) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

export class ServerBackend implements LlmBackend {
  readonly kind = 'server' as const;
  readonly label: string;

  private readonly settings: ServerSettings;
  private loaded = false;

  constructor(settings: ServerSettings) {
    this.settings = settings;
    this.label = `${settings.baseUrl} / ${settings.model}`;
  }

  get isLoaded(): boolean {
    return this.loaded;
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    await this.test();
    this.loaded = true;
  }

  async unload(): Promise<void> {
    this.loaded = false;
  }

  async generate(params: GenerateParams): Promise<string> {
    if (!this.loaded) {
      throw new BackendError('model_not_loaded', 'The translation server is not connected.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.settings.timeoutMs);
    const abort = () => controller.abort();
    params.signal?.addEventListener('abort', abort, { once: true });

    try {
      const response = await fetch(chatEndpoint(this.settings.baseUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.settings.apiKey
            ? { Authorization: `Bearer ${this.settings.apiKey}` }
            : {}),
        },
        body: JSON.stringify({
          model: this.settings.model || 'Hy-MT3-1.8B',
          messages: [{ role: 'user', content: params.prompt }],
          stream: true,
          max_tokens: params.maxTokens,
          temperature: params.temperature,
          top_p: params.topP,
          top_k: params.topK,
          repeat_penalty: params.repetitionPenalty,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new BackendError(
          'server_error',
          `Server returned ${response.status} ${response.statusText}${body ? `: ${body.slice(0, 300)}` : ''}`,
        );
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('application/json') || !response.body) {
        const json = (await response.json()) as ChatCompletionResponse;
        const text =
          json.choices?.[0]?.message?.content ?? json.choices?.[0]?.text ?? '';
        if (text) params.onDelta?.(text);
        return text;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let output = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newline = buffer.indexOf('\n');
        while (newline >= 0) {
          const rawLine = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf('\n');
          if (!rawLine || rawLine.startsWith(':')) continue;
          if (!rawLine.startsWith('data:')) continue;
          const data = rawLine.slice(5).trim();
          if (data === '[DONE]') continue;
          try {
            const json = JSON.parse(data) as {
              choices?: Array<{
                delta?: { content?: string | null };
                text?: string;
              }>;
            };
            const delta =
              json.choices?.[0]?.delta?.content ?? json.choices?.[0]?.text ?? '';
            if (delta) {
              output += delta;
              params.onDelta?.(delta);
            }
          } catch {
            // Ignore keepalive or non-JSON SSE frames.
          }
        }
      }

      output += decoder.decode();
      return output;
    } catch (error) {
      if (params.signal?.aborted) {
        throw new BackendError('aborted', 'Translation cancelled.', { cause: error });
      }
      if (controller.signal.aborted) {
        throw new BackendError(
          'server_error',
          `The translation server did not respond within ${Math.round(this.settings.timeoutMs / 1000)}s.`,
          { cause: error },
        );
      }
      throw new BackendError(
        'server_error',
        `Could not reach the translation server: ${toErrorMessage(error)}`,
        { cause: error },
      );
    } finally {
      clearTimeout(timeout);
      params.signal?.removeEventListener('abort', abort);
    }
  }

  async test(): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const base = this.settings.baseUrl.replace(/\/+$/, '');
    const candidates = [`${base}/health`, `${base}/v1/models`, base];
    let lastError = '';

    try {
      for (const url of candidates) {
        try {
          const response = await fetch(url, {
            headers: this.settings.apiKey
              ? { Authorization: `Bearer ${this.settings.apiKey}` }
              : undefined,
            signal: controller.signal,
          });
          if (response.ok) {
            this.loaded = true;
            return `Connected to ${this.settings.baseUrl}`;
          }
          lastError = `${response.status} ${response.statusText}`;
        } catch (error) {
          lastError = toErrorMessage(error);
        }
      }
      throw new BackendError(
        'server_error',
        `No llama.cpp-compatible server at ${this.settings.baseUrl}. ${lastError}`,
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
