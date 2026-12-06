# Hy Translate — Chrome 本地 AI 翻译

[English](README.md) | 简体中文

基于 **Tencent Hy-MT3 1.8B** 和 **llama.cpp WebAssembly** 的 Chrome 本地划词与整页翻译扩展。模型在浏览器内运行，本地模式下页面文本不会离开你的设备。

![Hy Translate 弹窗](docs/popup.png)

## 功能

- **划词翻译** — 选中文字后点击悬浮的「Translate」按钮，译文会流式显示在气泡中，支持复制和替换原文。
- **整页翻译** — 支持双语模式（保留原文，在下方追加译文）和替换模式（直接替换原文）。替换模式通过编号占位符保留行内链接和格式。
- **动态页面** — 可选监听无限滚动和单页应用的新内容，在加载后继续翻译。
- **102 种语言** — 完整覆盖 Hy-MT3 语言列表，支持自动检测源语言或手动指定。
- **术语表** — 按行添加 `原文=译文`，术语会注入提示词。
- **本地 GGUF 模型** — 首次下载 `tencent/Hy-MT3-1.8B-GGUF` 的 Q4_K_M（1.35 GB），之后缓存在浏览器的源私有文件系统（OPFS）中。
- **Rust 翻译核心** — 语言检测、句子切分、Hy-MT3 提示词构建、占位符保护、输出清理和缓存键均由 Rust 编译为 WebAssembly。
- **llama.cpp/WASM 推理** — 使用带 `hunyuan-dense` 支持的自定义 wllama 构建，包含扩展静态 Worker 和多线程 WASM。
- **服务器后端** — 如果你已经运行 llama.cpp 兼容服务，可切换到服务器模式。
- **还原页面** — 删除插入的译文，并恢复所有被替换的文本节点。

![划词气泡](docs/selection.png)

## 安装

### 环境要求

- Chrome 或 Chromium **137+**（WASM 引擎使用 JSPI）
- 支持 SIMD WebAssembly 的桌面环境
- 约 1.5 GB 可用磁盘空间（模型缓存），模型加载时约需 2.5 GB 内存

### 构建

```bash
npm install
npm run build
```

`npm run build` 会用 `wasm-pack` 编译 Rust 核心，并将扩展构建到 `dist/`。

构建依赖：

- Node.js 20+
- Rust，并安装 `wasm32-unknown-unknown` target
- `wasm-pack` 0.15+

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
```

### 在 Chrome 中加载

1. 打开 `chrome://extensions`。
2. 启用**开发者模式**。
3. 点击**加载已解压的扩展程序**，选择 `dist/` 目录。
4. 打开扩展弹窗，点击**加载模型**（Load model）。首次运行会从 Hugging Face 下载 1.35 GB 的 GGUF，之后从本地缓存加载。

## 使用方法

| 操作 | 方法 |
| --- | --- |
| 翻译选中文字 | 选中文字 → 点击 **Translate**（或 `Alt+T`） |
| 快速翻译 | 在弹窗中粘贴文本 → **Translate**（或 `⌘/Ctrl+Enter`） |
| 翻译整页 | 弹窗 → **Translate page**（或 `Alt+P`） |
| 显示原文 | 弹窗 → **Show original**，页面右下角进度条，或右键菜单 |
| 修改目标语言 | 弹窗语言卡片，或设置 → Translation |

扩展支持完整的 102 种 Hy-MT3 语言，包括繁体中文（`zh-TR`）、粤语、藏语、维吾尔语，以及 Hy-MT3 新增的 64 种语言。

## 工作原理

```text
content script（内容脚本）
   │  选区 / 页面文本块
   ▼
MV3 service worker（后台 Service Worker）── 消息路由、标签页事件、状态
   │
   ▼
offscreen document（离屏文档）
   ├─ Rust/WASM 核心
   │    语言检测 · 分句 · 提示词构建
   │    占位符遮蔽 · 术语表 · 清理 · 缓存键
   └─ wllama Worker ── llama.cpp/WASM ── Hy-MT3 Q4_K_M
          │
          └─ OPFS 模型缓存 · IndexedDB 翻译缓存
```

Chrome MV3 的 Service Worker 会被随时休眠，因此模型运行在**离屏文档（offscreen document）**中。Service Worker 只负责唤醒、路由请求，并把流式结果转发回页面。模型权重缓存在 OPFS，翻译结果缓存在 IndexedDB。

Rust crate（`crates/hy-core`）编译为 WebAssembly，负责翻译流程中确定性的部分：

- 使用 `whatlang` 和文字系统启发式进行源语言检测
- 无损句子/从句切分（所有分块拼接后与原文完全一致）
- 构建带源语言提示和术语引用的 Hy-MT3 指令
- 遮蔽 URL、邮箱、模板变量和 printf 占位符
- 占位符规范化与校验
- 输出清理和 SHA-256 缓存键

## 本地 WASM 与服务器后端

### 本地 WASM（默认）

- 完全在浏览器内运行。
- 首次加载从 Hugging Face 下载 GGUF。
- 使用模型卡推荐的采样参数（`temperature 0.7`、`top_p 0.6`、`top_k 20`、`repetition_penalty 1.05`）。
- 通过打包的 pthread Worker 支持多线程 WASM。

### llama.cpp 服务器

启动兼容服务：

```bash
llama-server -hf tencent/Hy-MT3-1.8B-GGUF:Q4_K_M --jinja
```

然后在设置 → Backend 中选择 **llama.cpp server**，填入 `http://127.0.0.1:8080`，点击 **Test connection**。扩展会调用 OpenAI 兼容的 `/v1/chat/completions` 流式接口。

> 主机权限目前仅限 Hugging Face 与 localhost/127.0.0.1。如果服务器在其他主机上，需要额外添加主机权限。

## 自定义 llama.cpp/WASM 构建

已发布的 `@wllama/wllama` WASM 早于 Hy-MT3 使用的 `hunyuan-dense` 架构，因此本仓库内置了基于 wllama 提交 `eab61b0383f6d1995d4948e4f66e9059bc184af7`（llama.cpp `63e22e6`，包含 Hy-MT3 支持）的构建。

对 wllama bundle 做了两处 Chrome 专用修改：

1. **静态 Worker。** Chrome MV3 的扩展 CSP 不允许 `blob:` Worker。`scripts/generate-wllama-workers.mjs` 会从 `wllama.wasm` 的自定义段中提取 Emscripten glue，并生成：
   - `wllama-worker.js` — 主推理 Worker
   - `wllama-pthread-worker.js` — 多线程 WASM 的 Emscripten pthread Worker
   - `wllama-opfs-worker.js` — 模型缓存写入 Worker
2. **Worker 选择。** `scripts/patch-wllama-bundle.mjs` 会把 wllama 的 Worker 工厂指向这些打包文件，并把请求的线程数传给主 Worker。

重新构建引擎（仅维护者需要）：

```bash
# 先激活 Emscripten 4.0.20
source /path/to/emsdk/emsdk_env.sh
npm run build:wllama
```

该命令会在固定提交上克隆 wllama，使用 `GGML_WEBGPU=OFF` 构建 CPU WASM，把 JS glue 打包进 WASM 自定义段，并刷新 `vendor/wllama`。

## 开发

面向维护者和 AI Agent 的说明见 [AGENTS.md](AGENTS.md)。

```bash
npm run typecheck     # TypeScript 类型检查
npm run test:rust     # 23 个 Rust 单元测试
npm test              # Vitest（语言表 + 设置规范化）
npm run e2e           # Playwright + mock llama.cpp 服务器
npm run build         # Rust 核心 + 扩展
npx playwright install chromium  # 首次运行 e2e 前执行一次
```

Playwright 测试会加载构建后的扩展，并启动一个 mock OpenAI 兼容服务器，覆盖：

- 划词气泡与整页翻译
- 双语页面渲染与还原
- 替换模式与行内链接保留
- 弹窗快速翻译与设置持久化

真实模型也做过端到端冒烟测试：Q4_K_M 从 OPFS 加载，`Hello world` 划词翻译得到 `Hola mundo`，页面文本块翻译为西班牙语，**Show original** 可完整恢复 DOM。

## 项目结构

```text
crates/hy-core/          Rust 翻译核心 → WASM
src/background/          MV3 Service Worker 与消息路由
src/engine/              离屏引擎、本地/服务器后端、缓存
src/content/             划词气泡 + 整页翻译器
src/ui/                  弹窗与设置页面
src/shared/              102 语言表、设置、协议、Rust 包装层
vendor/wllama/           固定版本的 llama.cpp/WASM 构建与静态 Worker
scripts/                 构建、patch、Worker 生成、截图工具
tests/e2e/               Playwright 扩展测试 + mock 服务器
```

## 隐私

- 本地模式下，页面文本完全在浏览器内处理。
- 无统计分析、遥测或远程翻译 API 调用。
- 只有点击下载模型时才会访问 Hugging Face。
- 如果选择服务器后端，提示词会发送到你配置的服务器地址。
- 模型和翻译缓存可在设置中清理。

## 限制

- 目前仅支持 Chrome 桌面版（MV3 + JSPI）。
- 仅提供 CPU WASM 构建，暂无 WebGPU 加速。
- 1.8B 模型处理短文本较快，但整页翻译是顺序执行的，低端机器上会较慢。
- 不翻译图片、Canvas、iframe、Shadow DOM 和封闭 Shadow Root 中的内容。
- 替换模式下，如果模型丢失了占位符，该文本块会退回双语模式，避免破坏行内链接。
- 默认每页最多翻译 400 个文本块，可在设置中调整。

## 致谢与许可

- **Hy-MT3 1.8B**，腾讯混元，Apache-2.0：[tencent/Hy-MT3-1.8B-GGUF](https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF)
- **llama.cpp** 与 **wllama**（MIT）提供 WASM 推理引擎
- **whatlang**、**regex**、**sha2**、**wasm-bindgen** 及 Rust 生态

本仓库中的扩展源码使用 MIT 许可证。模型由腾讯以 Apache-2.0 许可证发布。
