# 部署

[返回 README](../README.md)

项目无构建步骤，唯一静态发布目录为 `web/`；`tools/serve.mjs` 仅用于本地开发（提供 COOP/COEP，启用 4 线程 WASM）。

## GitHub Pages

[`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml) 在推送 `main` 或手动 `workflow_dispatch` 时先运行 `node --test`，通过后将 `web/` 发布到 GitHub Pages（<https://newcomer00.github.io/vocal-project-web/>）。首次使用需在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。

GitHub Pages 无法在平台层设置自定义 COOP/COEP：首次未受 Service Worker 接管的访问会回退为单线程 WASM；Service Worker 激活并接管后的刷新/安装本地应用由 `sw.js` 注入 COOP/COEP，可启用多线程 WASM。所有 ONNX/WASM 模型不随仓库部署，运行时从远端下载并缓存；离线与 PWA 安装见 [架构文档](ARCHITECTURE.md#离线与本地应用)。

部署 job 会在上传前运行 `node tools/stamp-version.mjs web`，将 git 简短 commit（有 tag 时包含 tag）、构建时间与来源链接写入 `index.html` 的 `app-version`/`app-build-time`/`app-build-url` meta 与 `sw.js` 的 `SHELL_VERSION`，页面底部直接读取 meta 显示可点击版本（tag 链到对应 Release，branch 链到 commit），帮助面板底部显示构建时间，不增加网络请求。

## Cloudflare Pages

`web/_headers` 已对 `/*` 设置 `Cross-Origin-Opener-Policy: same-origin` 与 `Cross-Origin-Embedder-Policy: require-corp`。连接仓库时配置：

| 配置项 | 值 |
|---|---|
| Framework preset | `None` |
| Build command | 留空 |
| Build output directory | `web` |
| Root directory | `/` |

部署后可通过响应头或浏览器 Console 的 `crossOriginIsolated === true` 验证 4 线程 WASM 已启用；Cloudflare Pages 与 GitHub Pages 可同时部署。

## 纯静态 Release 包

源码树默认使用远程资源模式（`web/js/asset_config.js` 的 `ASSET_MODE = "remote"`），不会做本地 404 探测，不增加 GitHub Pages 加载延迟。

需要全量离线静态版本时，使用 [`.github/workflows/release-static.yml`](../.github/workflows/release-static.yml)（推送 `v*` tag 或手动 `workflow_dispatch`）：

1. 运行 `node --test`；
2. `node tools/build-static.mjs --out dist` 复制 `web/`，按 `tools/static-assets.json` 下载并校验 9 个模型/WASM/pinyin-pro 资源；
3. 在 staging 目录生成 `ASSET_MODE = "local"` 的 `js/asset_config.js`，此模式下只读取同源本地资源，不回退远程；
4. `tools/build-static.mjs` 调用 `tools/stamp-version.mjs`，从同一份 git/环境变量版本信息写入 `dist/VERSION`（version/tag/commit/built_at）、`dist/index.html` 的版本/构建时间/链接 meta 与 `dist/sw.js` 的 `SHELL_VERSION`，再打包为固定文件名 `vocal-project-web-static.zip`（附 `SHA256SUMS`）；不同版本通过 Release tag URL 区分：
5. 上传 Actions artifact；tag 触发时同时上传 GitHub Release asset。

本地也可以构建：

```bash
node tools/build-static.mjs --out dist
# 已有资源缓存目录时跳过下载：
node tools/build-static.mjs --out dist --cache /path/to/assets
```

解压后通过本地静态 HTTP 服务访问（如 `python -m http.server 8790` 或 `npx serve`），不要直接 `file://` 打开。除在线 Edge TTS 外，全部资源从一开始即可离线使用；Service Worker 跳过 `.onnx`/`.wasm`/Range 请求，并可预缓存本地 `vendor/pinyin-pro/index.js`。
