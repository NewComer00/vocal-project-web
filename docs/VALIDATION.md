# 验证记录

[返回 README](../README.md)

验证环境：本地 `tools/serve.mjs`（COOP/COEP，4 线程 WASM）+ Edge/Playwright；ONNX 模型运行时下载/缓存，测试时使用本地 Range 测试源提供相同模型文件；保留 4 段古诗词合成 demo（MP3 VBR，`web/demo/` 共约 0.26 MB）。

## 自动化与浏览器验证

- **Node 测试**：`node --test` 共 32 项，覆盖对齐/工程构建、四类导出器、GAME 音符过滤、局部调参预算/取消（fake inference）及 Range 下载解析/探测/并发组装/错误拒绝。
- **并发 Range 下载**：5 个 ≥2 MB 远程模型（PinyinASR / RMVPE / GAME 三模型）各 1 次 `Range: bytes=0-1023` 探测 + 6 段连续并发下载，峰值并发 6；SwiftF0 走单流；真实 hf-mirror 探测返回 `206`、可读 `Content-Range`/`Content-Length`，且 `no-referrer` 下无 CORS 错误。所有模型大小/SHA-256 校验通过并写入 Cache Storage。
- **统一缓存**：开启 `Disable cache` 刷新后 10 个资源全部缓存命中、无模型/WASM 网络请求；模拟 Cache Storage 不可用时 10 个资源从 IndexedDB 命中；旧版缓存不兼容，首次加载会重新下载 ONNX。
- **HF 镜像**：自动模式模拟中国大陆选 `hf-mirror.com`、美国选 Hugging Face；开启/关闭模式不查询 IP，首选失败可回退另一源；模式持久化，缓存命中时不触发 IP 查询；桌面与 390 px 移动端布局无溢出。
- **GAME 与 demo**：四首古诗词 demo 均成功解码、分析、无页面错误，各识别 20 个拼音音节且全部填入；漏检局部调参可恢复弱音节并拆分重叠音符。GAME INT8 DQ 与 FP32 的小型基准对比保留 117/117 音符、8/8 clip 音符数一致（详见 [GAME-quant](https://huggingface.co/NewComer00/GAME-quant)）。
- **文本修正与 TTS**：5 个中文 Edge TTS 音色可合成；参考文本修正（如 `绿 lv←lu`、`女 nv←lu`、`旅 lv←lu`、`略 lve←yue`）与试听复用正常，无后端请求。
- **Canvas**：桌面端 X/Y 独立缩放、滚轮/轴悬停、`Shift`/`Alt`、拖拽、重置、全屏；移动端单指平移、双指捏合、`pointercancel` 清理、触控按钮 ≥32 px、无横向溢出；缩放上限约 X 256× / Y 64×。
- **PWA / 离线**：无头 Edge 在不发送 COOP/COEP 的普通静态服务上验证：Service Worker 预缓存全部外壳与 4 段 demo 并接管页面；断网重载后 10 个模型/WASM 缓存全部命中（`crossOriginIsolated === true`），demo 正常分析 20 个音符无错误；`tests/pwa.test.js` 校验 manifest、PNG 图标尺寸和 `SHELL_FILES` 文件完整性。
- **许可证与媒体清理**：项目代码许可证改为 LGPL-3.0-or-later（与 edge-tts LGPLv3 衍生代码一致），补齐 UtaFormatix3 Apache-2.0 全文；移除全部商业歌曲/视频裁剪 demo，仅保留 4 段公版古诗 TTS demo；`tests/license.test.js` 覆盖。
- **导出器**：`.ustx`（YAML/字段与 `pitd` 模拟）、`.svip3`（LibreSVIP schema 反序列化、短音符 ≥60 ms）、`.svp`（SVProject 模型/解析器与音高曲线）、`.ufdata`（UtaFormatix Data JSON）均通过校验。

## 说明

耗时与 GAME 局部调参次数随设备、网络和 D3PM 随机性略有变化；本页记录的是功能验收结果，不代表所有浏览器/声库的实际渲染效果。
