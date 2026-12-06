#!/usr/bin/env bash
# Rebuild the vendored wllama/llama.cpp WebAssembly package.
#
# This is only needed when upgrading llama.cpp or wllama. The prebuilt
# vendor/wllama package is included so `npm run build` works out of the box.
#
# Prerequisites:
#   - Emscripten 4.0.20+ activated (`source ../emsdk/emsdk_env.sh`)
#   - cmake, ninja/make, git, node/npm
#
# Usage: npm run build:wllama

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD_DIR="${WLLAMA_BUILD_DIR:-$ROOT/.wllama-build}"
WLLAMA_REPO="${WLLAMA_REPO:-https://github.com/ngxson/wllama.git}"
# Last upstream sync known to include the hunyuan-dense architecture used by
# Hy-MT3. Pin this so a wllama refactor cannot silently break the engine.
WLLAMA_COMMIT="${WLLAMA_COMMIT:-eab61b0383f6d1995d4948e4f66e9059bc184af7}"
JOBS="${JOBS:-8}"

if ! command -v emcmake >/dev/null 2>&1 || ! command -v emmake >/dev/null 2>&1; then
  echo "Emscripten is not active. Install emsdk 4.0.20 and run: source emsdk_env.sh" >&2
  exit 1
fi

if [ ! -d "$BUILD_DIR/.git" ]; then
  rm -rf "$BUILD_DIR"
  git clone "$WLLAMA_REPO" "$BUILD_DIR"
fi

cd "$BUILD_DIR"
git fetch --depth 1 origin "$WLLAMA_COMMIT"
git checkout --detach FETCH_HEAD
git submodule update --init --depth 1 llama.cpp

npm install --no-audit --no-fund

rm -rf build
mkdir -p build
(
  cd build
  emcmake cmake .. \
    -DCMAKE_BUILD_TYPE=Release \
    -DEMSCRIPTEN_SYSTEM_PROCESSOR=wasm \
    -DLLAMA_WASM_MEM64=OFF \
    -DGGML_RPC=ON \
    -DGGML_WEBGPU=OFF \
    -DLLAMA_CURL=OFF
  emmake make wllama -j"$JOBS"
)

node scripts/pack_wasm.js build/wllama.wasm src/wasm/wllama.wasm
npm run build:glue
npm run build:worker
npm run build:tsup
npm run build:typedef

mkdir -p esm/wasm
cp src/wasm/wllama.wasm esm/wasm/wllama.wasm

mkdir -p "$ROOT/vendor/wllama"
rm -rf "$ROOT/vendor/wllama/esm"
cp -R esm "$ROOT/vendor/wllama/esm"
cp package.json "$ROOT/vendor/wllama/package.json"
if [ -f LICENCE ]; then cp LICENCE "$ROOT/vendor/wllama/LICENCE"; fi

cd "$ROOT"
node scripts/patch-wllama-bundle.mjs
node scripts/generate-wllama-workers.mjs
npm install --no-audit --no-fund

echo "Rebuilt vendor/wllama. Run npm run build to rebuild the extension."
