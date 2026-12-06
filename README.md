# Hy Translate — Local AI translation for Chrome

English | [简体中文](README.zh.md)

Private, on-device page and selection translation powered by **Tencent Hy-MT3 1.8B** and **llama.cpp compiled to WebAssembly**. The model runs inside the extension; page text never leaves the browser in local mode.

![Hy Translate popup](docs/popup.png)

## Features

- **Selection translation** — select text and click the floating Translate button. Results stream into a compact bubble with Copy and Replace actions.
- **Full-page translation** — translate a page in *bilingual* mode (original + translation below each block) or *replace* mode (text swapped in place). Inline links and formatting survive replace mode by using numbered markers.
- **Dynamic pages** — optionally watch for infinite-scroll and SPA content and translate new blocks as they appear.
- **102 languages** — the complete Hy-MT3 language list, with automatic source detection or a manual source language.
- **Glossary** — add `source=target` terms that are injected into the prompt.
- **Local GGUF model** — downloads `tencent/Hy-MT3-1.8B-GGUF` Q4_K_M (1.35 GB) once and caches it in the browser's origin-private file system.
- **Rust translation core** — language detection, sentence segmentation, Hy-MT3 prompt construction, placeholder protection, output cleanup and cache keys are compiled to WebAssembly from Rust.
- **llama.cpp/WASM inference** — a custom wllama build with `hunyuan-dense` support, static extension workers and multi-threaded WASM.
- **Server fallback** — connect to a llama.cpp-compatible OpenAI server if you already run one.
- **Restore** — remove inserted translations and restore every modified text node.

![Selection bubble](docs/selection.png)

## Install

### Requirements

- Chrome or Chromium **137+** (the WASM engine uses JSPI)
- Desktop with SIMD WebAssembly support
- ~1.5 GB free disk space for the model cache and ~2.5 GB RAM while the model is loaded

### Build

```bash
npm install
npm run build
```

`npm run build` compiles the Rust core with `wasm-pack` and builds the extension into `dist/`.

Build prerequisites:

- Node.js 20+
- Rust with the `wasm32-unknown-unknown` target
- `wasm-pack` 0.15+

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
```

### Load in Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select the `dist/` folder.
4. Open the extension popup and click **Load model**. The first run downloads the 1.35 GB GGUF from Hugging Face. Later loads come from the local cache.

## Usage

| Action | How |
| --- | --- |
| Translate selection | Select text → click **Translate** (or `Alt+T`) |
| Quick translate | Paste text into the popup → **Translate** (or `⌘/Ctrl+Enter`) |
| Translate page | Popup → **Translate page** (or `Alt+P`) |
| Show original | Popup → **Show original**, the page progress pill, or the context menu |
| Change target language | Popup language card, or Settings → Translation |

The extension supports the full 102-language Hy-MT3 list, including Traditional Chinese (`zh-TR`), Cantonese, Tibetan, Uyghur, and the 64 languages added in Hy-MT3.

## How it works

```text
content script
   │  selection / page blocks
   ▼
MV3 service worker ── routes messages, tab events, status
   │
   ▼
offscreen document
   ├─ Rust/WASM core
   │    language detection · segmentation · prompt building
   │    placeholder masking · glossary · cleanup · cache keys
   └─ wllama worker ── llama.cpp/WASM ── Hy-MT3 Q4_K_M
          │
          └─ OPFS model cache · IndexedDB translation cache
```

Chrome MV3 service workers are short-lived, so the model lives in an **offscreen document**. The service worker only wakes to route requests and stream results back to the page. Model weights are cached in OPFS; translated blocks are cached in IndexedDB.

A Rust crate (`crates/hy-core`) is compiled to WebAssembly and owns the deterministic part of the pipeline:

- `whatlang` + script heuristics for source detection
- sentence/clause segmentation that is lossless (chunks concatenate back to the input)
- Hy-MT3 instruction construction with source hints and glossary references
- URL, email, template-variable and printf placeholder masking
- marker normalization and validation
- output cleanup and SHA-256 cache keys

## Local vs. server backend

### Local WASM (default)

- Runs entirely in the browser.
- First load downloads the GGUF from Hugging Face.
- Uses the model card's recommended sampling values (`temperature 0.7`, `top_p 0.6`, `top_k 20`, `repetition_penalty 1.05`).
- Supports multi-threaded WASM with packaged pthread workers.

### llama.cpp server

Start a compatible server:

```bash
llama-server -hf tencent/Hy-MT3-1.8B-GGUF:Q4_K_M --jinja
```

Then in Settings → Backend choose **llama.cpp server**, set `http://127.0.0.1:8080`, and click **Test connection**. The extension calls the OpenAI-compatible `/v1/chat/completions` streaming endpoint.

> Host permissions are limited to Hugging Face and localhost/127.0.0.1. A server on another host needs an additional host permission.

## Custom llama.cpp/WASM build

The released `@wllama/wllama` WASM predates the `hunyuan-dense` architecture used by Hy-MT3, so this repository vendors a build from wllama commit `eab61b0383f6d1995d4948e4f66e9059bc184af7` (llama.cpp `63e22e6`, which includes Hy-MT3 support).

Two Chrome-specific changes are applied to the wllama bundle:

1. **Static workers.** Chrome MV3 rejects `blob:` workers under the extension CSP. `scripts/generate-wllama-workers.mjs` extracts the Emscripten glue embedded in `wllama.wasm` and writes:
   - `wllama-worker.js` — the main inference worker
   - `wllama-pthread-worker.js` — Emscripten pthread workers for multi-threaded WASM
   - `wllama-opfs-worker.js` — the model-cache writer
2. **Worker selection.** `scripts/patch-wllama-bundle.mjs` points wllama's worker factory at those packaged files and passes the requested thread count to the main worker.

To rebuild the engine (maintainers only):

```bash
# Activate Emscripten 4.0.20 first
source /path/to/emsdk/emsdk_env.sh
npm run build:wllama
```

This clones wllama at the pinned commit, builds llama.cpp with `GGML_WEBGPU=OFF` (CPU WASM only), packs the JS glue into the WASM custom section, and refreshes `vendor/wllama`.

## Development

Contributor and AI-agent notes are in [AGENTS.md](AGENTS.md).

```bash
npm run typecheck     # TypeScript checks
npm run test:rust     # 23 Rust unit tests
npm test              # Vitest (language table + settings normalization)
npm run e2e           # Playwright + mock llama.cpp server
npm run build         # Rust core + extension
npx playwright install chromium  # once, for e2e
```

The Playwright suite loads the built extension in Chromium with a mock OpenAI-compatible server. It covers:

- selection bubble and page translation
- bilingual page rendering and restore
- replace mode with inline links
- popup quick translation and options persistence

The real model was also smoke-tested end to end: Q4_K_M loaded from OPFS, selection translation produced `Hola mundo` for `Hello world`, page blocks translated to Spanish, and **Show original** restored the DOM.

## Project layout

```text
crates/hy-core/          Rust translation core → WASM
src/background/          MV3 service worker and message router
src/engine/              offscreen engine, local/server backends, cache
src/content/             selection bubble + page translator
src/ui/                  popup and options pages
src/shared/              102-language table, settings, protocol, Rust wrapper
vendor/wllama/           pinned llama.cpp/WASM build and static workers
scripts/                 build, patch, worker generation, screenshot tools
tests/e2e/               Playwright extension tests + mock server
```

## Privacy

- Local mode processes page text entirely in the browser.
- No analytics, telemetry, or remote translation API calls.
- Hugging Face is contacted only when you download the model.
- If you choose the server backend, prompts are sent to the server URL you configure.
- Model and translation caches can be cleared from Settings.

## Limitations

- Chrome desktop only for now (MV3 + JSPI).
- CPU-only WASM build; no WebGPU offload.
- The 1.8B model is fast for short selections but page-wide translation is sequential and slower on low-end machines.
- Images, canvas, iframes, shadow DOM and closed shadow roots are not translated.
- Replace mode falls back to bilingual mode for a block if the model drops a marker, to avoid corrupting inline links.
- The default page cap is 400 blocks; adjust it in Settings.

## Credits and license

- **Hy-MT3 1.8B** by Tencent Hunyuan, Apache-2.0: [tencent/Hy-MT3-1.8B-GGUF](https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF)
- **llama.cpp** and **wllama** (MIT) for the WASM inference engine
- **whatlang**, **regex**, **sha2**, **wasm-bindgen** and the Rust ecosystem

The extension source in this repository is provided under the MIT license. The model is distributed by Tencent under its own Apache-2.0 license.
