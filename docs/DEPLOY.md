# 部署

[返回 README](../README.md)

项目无构建步骤，唯一静态发布目录为 `web/`；`tools/serve.mjs` 仅用于本地开发（提供 COOP/COEP，启用 4 线程 WASM）。

## GitHub Pages

[`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml) 在推送 `main` 或手动 `workflow_dispatch` 时先运行 `node --test`，通过后将 `web/` 发布到 GitHub Pages（<https://newcomer00.github.io/vocal-project-web/>）。首次使用需在仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。

GitHub Pages 无法在平台层设置自定义 COOP/COEP：首次未受 Service Worker 接管的访问会回退为单线程 WASM；Service Worker 激活并接管后的刷新/安装本地应用由 `sw.js` 注入 COOP/COEP，可启用多线程 WASM。所有 ONNX/WASM 模型不随仓库部署，运行时从远端下载并缓存；离线与 PWA 安装见 [架构文档](ARCHITECTURE.md#离线与本地应用)。

## Cloudflare Pages

`web/_headers` 已对 `/*` 设置 `Cross-Origin-Opener-Policy: same-origin` 与 `Cross-Origin-Embedder-Policy: require-corp`。连接仓库时配置：

| 配置项 | 值 |
|---|---|
| Framework preset | `None` |
| Build command | 留空 |
| Build output directory | `web` |
| Root directory | `/` |

部署后可通过响应头或浏览器 Console 的 `crossOriginIsolated === true` 验证 4 线程 WASM 已启用；Cloudflare Pages 与 GitHub Pages 可同时部署。
