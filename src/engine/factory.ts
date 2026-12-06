import type { Settings } from '../shared/settings';
import type { LlmBackend } from './backend';
import { LocalBackend } from './local-backend';
import { ServerBackend } from './server-backend';

export function createBackend(settings: Settings): LlmBackend {
  if (settings.backend === 'server') {
    return new ServerBackend(settings.server);
  }
  return new LocalBackend(settings.local);
}

export function backendSignature(settings: Settings): string {
  return JSON.stringify({
    backend: settings.backend,
    local: {
      modelRepo: settings.local.modelRepo,
      modelFile: settings.local.modelFile,
      useCustomModelUrl: settings.local.useCustomModelUrl,
      modelUrl: settings.local.modelUrl,
      contextSize: settings.local.contextSize,
      threads: settings.local.threads,
      batchSize: settings.local.batchSize,
      nGpuLayers: settings.local.nGpuLayers,
    },
    server: {
      baseUrl: settings.server.baseUrl,
      model: settings.server.model,
      apiKey: settings.server.apiKey,
    },
  });
}
