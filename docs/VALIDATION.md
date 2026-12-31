# 验证记录

[返回 README](../README.md)

验证环境：本地 `tools/serve.mjs`（COOP/COEP，4 线程 WASM）+ Edge/Playwright；ONNX 模型运行时下载/缓存，测试时使用本地 Range 测试源提供相同模型文件；保留 4 段古诗词合成音频、5 段抽象梗示例音频与 3 段人声曲音频（22.05 kHz 单声道 MP3 CBR，40–56 kbps，`web/demo/` 共约 0.65 MB）。

## 自动化与浏览器验证

- **Node 测试**：`node --test tests/*.test.js` 共 92 项，覆盖拼音与 GAME 对齐、工程构建、五类导出器、VOCALOID 中文拼音→X-SAMPA 映射、音节 MFCC 边界融合（连续音转折、强 RMS 谷优先、静音间隔保留）、七首示例的 golden 回归、GAME 音符过滤、局部调参预算/取消（fake inference）、Range 下载解析/探测/并发组装/错误拒绝、播放移调 Worker 接入、纯静态构建配置（`ASSET_MODE` 远程/本地切换、资源清单哈希、发布工作流与 Service Worker 跳过规则），以及版本单一来源注入（`VERSION`、`app-version`/`app-build-time`/`app-build-url` meta、`SHELL_VERSION` 在 tag/branch/dev 下的生成与幂等刷新，页脚版本链接与帮助面板构建时间展示）。
- **七首示例 golden**：`tests/demo-alignment.test.js` 覆盖四首古诗及三首人声曲；逐字拼音真值由歌词语义校订（“孤独地转”的“地”读轻声 `de`，“地上”读 `di`）；fixture 特别锁定 pinyin-pro 在前者误给 `di`、应用层结构助词规则纠正为 `de`。每段 MP3 另以 SHA-256 绑定样本。压缩 fixture 固定实际 PinyinASR/GAME 输出、音频导出的 MFCC/RMS 曲线及模型 SHA；Node 测试不下载/运行模型，并检查 fixture 模型哈希仍与 `worker.js` 配置相符。测试逐个校验读音纠正、CTC 峰/区间边界、标点停顿和 GAME 音符歌词归属。fixture 记录的未调参 GAME 快照中，《春晓》缺 `shao`、《相思》缺 `ji`、《登鹳雀楼》缺 `ri/lou`，供局部调参/跳过回归使用。
- **并发 Range 下载**：5 个 ≥2 MB 远程模型（PinyinASR / RMVPE / GAME 三模型）各 1 次 `Range: bytes=0-1023` 探测 + 6 段连续并发下载，峰值并发 6；SwiftF0 走单流；真实 hf-mirror 探测返回 `206`、可读 `Content-Range`/`Content-Length`，且 `no-referrer` 下无 CORS 错误。所有模型大小/SHA-256 校验通过并写入 Cache Storage。
- **统一缓存**：开启 `Disable cache` 刷新后 10 个资源全部缓存命中、无模型/WASM 网络请求；模拟 Cache Storage 不可用时 10 个资源从 IndexedDB 命中；旧版缓存不兼容，首次加载会重新下载 ONNX。
- **HF 镜像**：自动模式模拟中国大陆或 IP 查询失败时优先 `hf-mirror.com`，美国等非中国大陆地区优先 Hugging Face；开启/关闭模式不查询 IP，首选失败可回退另一源；模式持久化，缓存命中时不触发 IP 查询；桌面与 390 px 移动端布局无溢出。
- **GAME 与 demo**：四首古诗词均成功解码、分析、无页面错误，各识别 20 个拼音音节且全部填入；新增 3 段人声曲音频（明天会更好 / 茉莉花 / 送别）已完成裁剪与 MP3 转码；漏检局部调参可恢复弱音节并拆分重叠音符。GAME INT8 DQ 与 FP32 的小型基准对比保留 117/117 音符、8/8 clip 音符数一致（详见 [GAME-quant](https://huggingface.co/NewComer00/GAME-quant)）。
- **茉莉花音节边界**：用仓库对应 PinyinASR / GAME / RMVPE / SwiftF0 权重离线重跑；识别 32/32 个拼音音节，GAME 得 42 个音符（32 主 + 10 连音），无漏配。初版 10 ms RMS 细化的 4 个浅中点，改用 MFCC 变化或紧邻的 RMS 谷，并结合下一音符核作软证据后修正；保留真静音间隔与非中点 RMS 谷。修正前后仍为 32 个主音节、42 个音符、0 个跳过；对齐图见 [`docs/molihua-pitch-notes-pinyin.png`](molihua-pitch-notes-pinyin.png)。
- **文本修正与 TTS**：5 个中文 Edge TTS 音色可合成；参考文本修正（如 `绿 lv←lu`、`女 nv←lu`、`旅 lv←lu`、`略 lve←yue`）与试听复用正常，无后端请求。
- **Canvas**：桌面端 X/Y 独立缩放、滚轮/轴悬停、`Shift`/`Alt`、拖拽、重置、全屏；移动端单指平移、双指捏合、`pointercancel` 清理、触控按钮 ≥32 px、无横向溢出；缩放上限约 X 256× / Y 64×。
- **PWA / 离线**：无头 Edge 在不发送 COOP/COEP 的普通静态服务上验证：Service Worker 预缓存全部外壳与全部 demo 并接管页面；断网重载后 10 个模型/WASM 缓存全部命中（`crossOriginIsolated === true`），demo 正常分析 20 个音符无错误；`tests/pinyin-pro.test.js` 校验 pinyin-pro 动态下载配置（CDN 候选、大小、SHA-256、不随仓库打包）与许可证；上下文读音由页面实测验证（夕阳→xi）；`tests/pwa.test.js` 校验 manifest、PNG 图标尺寸、`SHELL_FILES` 文件完整性、帮助窗口 3 个标签页及清除缓存确认窗口（安装页合并 Windows Edge / Android Firefox）及页面底部「这是什么？」入口与八幅 SVG 重绘示意图（Windows Edge 3 幅、Android Firefox 4 步 + 完成后结果共 5 幅）；桌面/移动端 Playwright 检查点击后帮助面板打开并定位高亮 Windows Edge 安装案例。
- **纯静态 Release 包**：`node tools/build-static.mjs --out dist --cache <assets>` 校验 9 个运行时资源大小与 SHA-256 后生成 All-in-one 静态目录，`dist/js/asset_config.js` 切换为 `ASSET_MODE = "local"`，并由 `tools/stamp-version.mjs` 写入 `VERSION`、页面版本 meta 与 `SHELL_VERSION`，总大小约 135 MB；该模式下 Worker 只请求本地 `models/`/`vendor/` 文件，不访问远程源；Release 工作流在 `v*` tag 时上传固定文件名 `vocal-project-web-static.zip` 与 `SHA256SUMS`。
- **许可证与媒体清理**：项目代码许可证改为 LGPL-3.0-or-later（与 edge-tts LGPLv3 衍生代码一致），补齐 UtaFormatix3 Apache-2.0 全文；移除旧商业歌曲 demo，保留 4 段公版古诗 TTS 音频与 5 段抽象梗示例，并加入 3 段人声曲示例（明天会更好 / 茉莉花 / 送别）；`tests/license.test.js` 覆盖。
- **导出器**：`.ustx`（YAML/字段与 `pitd` 模拟）、`.svip3`（LibreSVIP schema 反序列化、短音符 ≥60 ms）、`.svp`（SVProject 模型/解析器与音高曲线）、`.vsqx`（VSQX4 XML 结构、拼音歌词、官方手册第 74–76 页中文音素表映射的 59 音素 / `<p lock="1">`、PBS/PIT 音高控制点，并通过 XML 解析器校验；与真实中文 VSQX 样本中 160 个唯一拼音→音素对完全一致）、`.vpr`（VOCALOID 5/6 sequence.json、directPitches 锁定音高、ZIP 容器）、`.ufdata`（UtaFormatix Data JSON）均通过校验。

## 说明

耗时与 GAME 局部调参次数随设备、网络和 D3PM 随机性略有变化；本页记录的是功能验收结果，不代表所有浏览器/声库的实际渲染效果。
