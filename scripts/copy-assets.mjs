import { copyFile, mkdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const root = process.cwd();
const wllamaDir = resolve(root, 'vendor/wllama/esm');
const destinationDir = resolve(root, 'dist');

const files = [
  ['wasm/wllama.wasm', 'wasm/wllama.wasm'],
  ['wllama-worker.js', 'wllama-worker.js'],
  ['wllama-pthread-worker.js', 'wllama-pthread-worker.js'],
  ['wllama-opfs-worker.js', 'wllama-opfs-worker.js'],
];

for (const [from, to] of files) {
  const source = resolve(wllamaDir, from);
  const destination = resolve(destinationDir, to);
  if (!existsSync(source)) {
    console.error(`Missing llama.cpp WebAssembly asset: ${source}`);
    console.error('Run `npm run build:wllama` or reinstall the vendored wllama package.');
    process.exit(1);
  }
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(source, destination);
  const info = await stat(destination);
  console.log(`Copied ${to} (${(info.size / 1024 / 1024).toFixed(2)} MB)`);
}
