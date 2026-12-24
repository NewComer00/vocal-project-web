# 虚拟歌姬中文调教小助手

> 仓库：<https://github.com/NewComer00/vocal-project-web>  
> 在线页面：<https://newcomer00.github.io/vocal-project-web/>

浏览器本地运行的虚拟歌姬中文调教工具：

**录音 / 上传 / TTS → 拼音歌词 + 音高曲线 + MIDI 音符 → 多格式工程**

除在线 TTS 外，所有数据都在浏览器本地处理。

![Vocal Project Web screenshot](docs/screenshot.png)

## 功能

- **输入**：录音、上传音频（≤60 秒）、在线 Edge TTS（含试听与多音色）。
- **拼音与参考文本**：PinyinASR 识别无调拼音；可选中文参考文本修正读音，歌词输出始终为拼音。
- **音高与音符**：RMVPE + SwiftF0 hybrid 音高曲线；GAME INT8 DQ 提取音符并支持漏检局部调参。
- **预览**：Canvas 音高/音符可视化，支持 X/Y 独立缩放、平移与全屏（桌面滚轮 / 移动端手势）。
- **内置示例**：四首古诗词合成 demo，一键载入并分析（诗文为公有领域）。
- **纯静态**：无构建、无后端 API，`web/` 为唯一部署目录。
- **本地应用 / 离线**：可安装为 PWA 本地应用；首次在线加载并模型就绪后可断网使用（在线 TTS 仍需网络）。

### 导出格式

| 目标 | 格式 |
|---|---|
| OpenUtau | `.ustx` |
| X Studio 3 | `.svip3` |
| Synthesizer V Studio 2 | `.svp` |
| UtaFormatix Data | `.ufdata` |

## 快速开始

```bash
node tools/serve.mjs
```

打开 <http://127.0.0.1:8790/>。

- 页面无需构建。
- `tools/serve.mjs` 提供静态文件与 COOP/COEP 响应头，启用 4 线程 WASM。
- 部署方式见 [部署指南](docs/DEPLOY.md)。
- ONNX 模型不随仓库托管，首次使用时下载、校验并缓存；详情见 [模型下载与缓存](docs/ARCHITECTURE.md#模型下载与缓存)。
- 首次加载完成后页面底部可“安装为本地应用”，离线缓存与安装说明见 [离线与本地应用](docs/ARCHITECTURE.md#离线与本地应用)。

## 参考

| 类别 | 项目 |
|---|---|
| 工程格式 | [LibreSVIP](https://github.com/SoulMelody/LibreSVIP) · [UtaFormatix3](https://github.com/sdercolin/utaformatix3) · [Synthesizer V Studio 2](https://dreamtonics.com/synthesizer-v-studio-2/) |
| 拼音识别 | [PinyinASR](https://github.com/Xiantaidu/PinyinASR) · [PinyinASR 量化模型](https://huggingface.co/NewComer00/PinyinASR-quant) |
| 音高提取 | [RMVPE 量化模型](https://huggingface.co/NewComer00/rmvpe-quant) · [SwiftF0](https://github.com/lars76/swift-f0) · [expressive-web](https://github.com/NewComer00/expressive) |
| 音符提取 | [GAME](https://github.com/openvpi/GAME) · [GAME 量化模型](https://huggingface.co/NewComer00/GAME-quant) |

## 文档

- [架构与文件结构](docs/ARCHITECTURE.md)
- [部署指南](docs/DEPLOY.md)
- [验证记录](docs/VALIDATION.md)
- [第三方归属与许可证](THIRD_PARTY.md)

## 许可证

项目代码采用 **GNU LGPL v3.0 或更高版本**（`LGPL-3.0-or-later`），见 [`LICENSE`](LICENSE)。该许可证与项目内使用的 MIT、Apache-2.0 及 LGPLv3 第三方组件兼容；第三方组件保留各自许可，归属与完整文本见 [`THIRD_PARTY.md`](THIRD_PARTY.md) 与 `web/licenses/`。
