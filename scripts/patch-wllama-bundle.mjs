// Make wllama's workers compatible with the Chrome extension CSP.
//
// The upstream bundle creates workers from Blob URLs. MV3 extension pages
// reject that, so the bundled code is pointed at packaged worker files. The
// static worker files themselves are produced by generate-wllama-workers.mjs.

import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const bundlePath = resolve(process.cwd(), 'vendor/wllama/esm/index.js');
let source = await readFile(bundlePath, 'utf8');

const originalCreateWorker = `var createWorker = (workerCode) => {
  const workerURL = URL.createObjectURL(
    isString(workerCode) ? new Blob([workerCode], { type: "text/javascript" }) : workerCode
  );
  return new Worker(workerURL, { type: "module" });
};`;

const patchedCreateWorker = `var createWorker = (workerCode) => {
  // Hy Translate patch: Chrome extension pages reject blob: workers under the
  // MV3 CSP, so use the workers packaged alongside the extension instead.
  try {
    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL) {
      const isOpfs = isString(workerCode) && workerCode.includes("OPFS Worker:");
      const file = isOpfs ? "wllama-opfs-worker.js" : "wllama-worker.js";
      let url = chrome.runtime.getURL(file);
      if (!isOpfs) {
        const match = isString(workerCode) ? workerCode.match(/"nbThread":(\\d+)/) : null;
        const threads = match ? Number(match[1]) : 0;
        if (threads > 0) url += "?threads=" + threads;
      }
      return new Worker(url, { type: "module" });
    }
  } catch (e) {
    // Fall through to the upstream blob worker for non-extension use.
  }
  const workerURL = URL.createObjectURL(
    isString(workerCode) ? new Blob([workerCode], { type: "text/javascript" }) : workerCode
  );
  return new Worker(workerURL, { type: "module" });
};`;

if (!source.includes('Hy Translate patch')) {
  if (!source.includes(originalCreateWorker)) {
    throw new Error('Could not find the wllama createWorker block to patch');
  }
  source = source.replace(originalCreateWorker, patchedCreateWorker);
}

const originalPthreadBlob = `          new Blob([RPC_TRANSPORT_WORKER_CODE, ";\\n", moduleCode], {
            type: "text/javascript"
          }),`;

const patchedPthreadBlob = `          (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL)
            ? chrome.runtime.getURL("wllama-pthread-worker.js")
            : new Blob([RPC_TRANSPORT_WORKER_CODE, ";\\n", moduleCode], {
                type: "text/javascript"
              }),`;

if (!source.includes('wllama-pthread-worker.js')) {
  if (!source.includes(originalPthreadBlob)) {
    throw new Error('Could not find the wllama pthread worker block to patch');
  }
  source = source.replace(originalPthreadBlob, patchedPthreadBlob);
}

await writeFile(bundlePath, source);
console.log('wllama bundle is patched for extension workers');
