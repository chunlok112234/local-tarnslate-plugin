import type { EngineProgress } from '../shared/types';

export type BackendKind = 'local' | 'server';

export interface GenerateParams {
  prompt: string;
  maxTokens: number;
  temperature: number;
  topP: number;
  topK: number;
  repetitionPenalty: number;
  signal?: AbortSignal;
  onDelta?: (delta: string) => void;
}

export interface LlmBackend {
  readonly kind: BackendKind;
  readonly label: string;
  readonly isLoaded: boolean;
  load(onProgress?: (progress: EngineProgress) => void): Promise<void>;
  unload(): Promise<void>;
  generate(params: GenerateParams): Promise<string>;
  test(): Promise<string>;
  /** Optional local-only check: is the model already in the browser cache? */
  isCached?(): Promise<boolean>;
}

export type BackendErrorCode =
  | 'model_not_loaded'
  | 'download_error'
  | 'load_error'
  | 'inference_error'
  | 'aborted'
  | 'server_error'
  | 'unsupported';

export class BackendError extends Error {
  readonly code: BackendErrorCode;

  constructor(code: BackendErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'BackendError';
    this.code = code;
  }
}

export function toErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}
