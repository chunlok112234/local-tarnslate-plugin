# AGENTS.md

Guidance for AI coding agents and maintainers working on this repository.

## Project summary

Hy Translate is a Chrome Manifest V3 extension for private, on-device translation. It runs **Tencent Hy-MT3 1.8B Q4_K_M** through **llama.cpp compiled to WebAssembly** (vendored wllama), with a **Rust → WASM** translation core.

There is no application framework. UI is vanilla TypeScript + CSS.

## Quick commands

```bash
npm install
npm run build              # Rust core + extension
npm run build:core         # wasm-pack build of crates/hy-core
npm run build:extension    # patch/generate workers, Vite builds, copy assets
npm run typecheck
npm test                   # Vitest
npm run test:rust          # cargo test (23 tests)
npm run test:all           # Rust + Vitest + typecheck
npx playwright install chromium   # once
npm run e2e                # Playwright, mock llama.cpp server
npm run build:wllama       # maintainers only; needs Emscripten 4.0.20
```

Load `dist/` through `chrome://extensions` → Developer mode → Load unpacked.

## Repository map

| Path | Responsibility |
| --- | --- |
| `src/background/` | MV3 service worker: message routing, tab/context-menu/commands, offscreen lifecycle, status persistence |
| `src/engine/` | Offscreen engine host, local/server backends, queueing, translation cache, model status |
| `src/content/` | Selection bubble, DOM block collection, bilingual/replace page translation, restore |
| `src/ui/` | Popup and options pages, shared theme/icons |
| `src/shared/` | 102-language table, settings, protocol/types, Rust-WASM wrapper |
| `crates/hy-core/` | Rust core: detection, segmentation, prompts, masking, cleanup, cache keys |
| `vendor/wllama/` | Pinned llama.cpp/WASM build plus patched bundle and static workers |
| `public/` | Manifest, page/bubble CSS, extension icons |
| `tests/e2e/` | Playwright extension tests and mock OpenAI-compatible server |
| `scripts/` | Build, wllama patching, worker generation, screenshots |

## Non-negotiable constraints

### Chrome MV3 and CSP

- Extension pages cannot create `blob:` workers under this manifest CSP. Do not restore wllama's upstream Blob-worker path.
- `public/manifest.json` must keep:
  - `script-src 'self' 'wasm-unsafe-eval'`
  - `worker-src 'self'` (no `blob:` — Chrome rejects the manifest)
  - COOP/COEP so multi-threaded WASM is available
- The extension currently requires **Chrome 137+** for JSPI.
- Static worker files must remain at `dist/` root:
  - `wllama-worker.js`
  - `wllama-pthread-worker.js`
  - `wllama-opfs-worker.js`
- `wasm/wllama.wasm` must remain at `dist/wasm/wllama.wasm` because the generated worker resolves it relative to its own URL.

### wllama is vendored and patched

- Do **not** replace `vendor/wllama` with the published `@wllama/wllama@4.0.0`: that build predates llama.cpp's `hunyuan-dense` architecture and will not load Hy-MT3.
- `scripts/patch-wllama-bundle.mjs` points wllama at packaged workers and the static pthread worker. It is idempotent.
- `scripts/generate-wllama-workers.mjs` extracts Emscripten glue from the WASM custom section and writes the three static workers.
- `npm run build:extension` must run both scripts before Vite. If changing this pipeline, verify the extension still loads and can load a model.

### Offscreen document limitations

- Offscreen documents only rely on `chrome.runtime`; do not read `chrome.storage` there.
- Settings must be passed from the service worker with `offscreen:translate`, `offscreen:load`, or `offscreen:test-server`.
- The offscreen page owns the model and must remain alive while loaded.
- Service-worker status is persisted separately in `chrome.storage.local`.

### Lazy model loading

- Never auto-download the 1.35 GB model from a translation request.
- `TranslationEngine` checks `LocalBackend.isCached()` first. If the GGUF is not cached, it must throw `model_not_loaded` and tell the user to download it from Settings/Popup.
- Explicit `engine:load` / **Load model** may download.
- Once loaded, `downloaded` stays true until the backend is replaced/unloaded (cache remains on disk).

### Hy-MT3 prompt and cache compatibility

- The prompt builder is in `crates/hy-core/src/prompt.rs`. Keep the model card's single-paragraph instruction style; separate instruction lines were observed to be translated as content.
- If prompt construction changes, bump the cache namespace in `src/engine/engine.ts` (`prompt-v2` today). Otherwise old translations are reused.
- The chat template is passed explicitly in `src/engine/local-backend.ts`; keep it in sync with the GGUF template.
- Placeholder tokens (`[[0]]`, `[[T0]]`) must be preserved. Missing placeholders must fall back to source text rather than corrupting output.

### Language table

- `src/shared/languages.ts` must contain exactly the **102** Hy-MT3 language codes.
- `tests/languages.test.ts` has the canonical expected set. Update both together.
- Codes use the model card spelling, including `zh-TR`, `kk-Cyrl`, `mn-Cyrl`, `yue`, and `ckb`.

### Content script safety

- Page/bubble CSS lives in `public/content.css` (manifest-injected) so page CSP cannot block it. Do not import a separate content stylesheet.
- All UI is namespaced under `#hy-translate-root` or `.hy-*` classes.
- Use `textContent` for untrusted text. Static SVG strings are the only trusted `innerHTML`.
- Selection/translation UI must not translate itself; page collection skips `#hy-translate-root`, `.hy-translation`, editable areas, code blocks, hidden nodes, and buttons.
- In bilingual mode, page blocks are sent without structural markers (better quality). In replace mode, numbered markers preserve inline markup; if markers are lost, fall back to bilingual insertion.

## Backend notes

- `LocalBackend` uses wllama's `createChatCompletion` with streaming; raw completion is only a fallback when the chat template fails.
- Sampling defaults: temperature `0.7`, top-p `0.6`, top-k `20`, repetition penalty `1.05`, max tokens `1024`.
- `n_threads = 0` means wllama auto-selects. The static main worker reads the requested thread count from a `?threads=N` query parameter and uses the packaged pthread worker.
- `ServerBackend` targets an OpenAI-compatible `/v1/chat/completions` SSE endpoint. Localhost/127.0.0.1 host permissions are in the manifest.
- `backendSignature()` intentionally includes only model-load parameters. Changing sampling values must not force a model reload.

## Testing expectations

Before finishing a change:

```bash
npm run build
npm run typecheck
npm run test:rust
npm test
npx playwright test
```

Minimum checks by change type:

- Rust core: `cargo test` plus `npm run build:core` (WASM must still compile).
- Prompt: Rust prompt tests + a real/cached-model translation if available.
- Page translation: verify bilingual, replace, inline links, and restore.
- Workers/CSP: load the extension in Chromium and verify model load; a manifest CSP mistake prevents the extension from loading entirely.
- Settings/backends: verify `engine:load`, cached auto-load, and server connection.

E2E uses a mock server and does **not** download the real model. Real-model smoke testing is manual and needs ~1.5 GB disk plus several GB RAM.

## Change recipes

- **Add a language**: update `LANGUAGES` and `EXPECTED_CODES`; confirm count remains 102.
- **Change settings**: update `Settings`, defaults, normalization clamps, UI fields, and any backend signature fields.
- **Change model config**: update `LocalModelSettings`, options UI, `backendSignature`, and docs.
- **Change prompt**: update Rust tests and `prompt-vN` in `engine.ts`.
- **Change wllama**: pin a commit, rebuild with `npm run build:wllama`, regenerate workers, and test load + generation.
- **Change page translation**: keep original text for restore and test both display modes.

## Known limitations

- Chrome desktop only; CPU-only WASM (no WebGPU build).
- Sequential page translation; default cap is 400 blocks.
- No iframe/shadow-DOM/image translation.
- Model download is 1.35 GB; first load is slow.
- Server backend requires a llama.cpp-compatible endpoint.
