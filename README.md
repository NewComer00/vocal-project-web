# 虚拟歌姬中文调教小助手

> 仓库：<https://github.com/NewComer00/vocal-project-web>  
> 在线页面：<https://newcomer00.github.io/vocal-project-web/>

浏览器本地运行的虚拟歌姬中文调教工具：录音 / 上传 / TTS → 拼音歌词 + 音高曲线 + MIDI 音符 → 多格式工程。除在线 TTS 外，音频均在浏览器本地处理。

![Vocal Project Web screenshot](docs/screenshot.png)

## 功能

- 输入：录音、上传音频（≤60 秒）、在线 Edge TTS。
- 拼音：PinyinASR 识别，可选参考文本修正，输出歌词为拼音。
- 音高与音符：RMVPE + SwiftF0 混合音高曲线，GAME 音符提取。
- 预览与导出：Canvas 音高/音符可视化；支持 OpenUtau / X Studio / Synthesizer V Studio 2 / VOCALOID / UtaFormatix。
- 离线：可安装为本地应用；首次在线加载并缓存模型后可断网使用（在线 TTS 仍需联网）；也支持全量纯静态包离线运行，见[离线模式](#离线模式)。
- 内置示例：古诗词、抽象梗音频与人声曲（明天会更好、茉莉花、送别）。

### 导出格式

| 目标 | 格式 |
|---|---|
| OpenUtau | `.ustx` |
| X Studio 3 | `.svip3` |
| Synthesizer V Studio 2 | `.svp` |
| VOCALOID 5/6 (VPR，锁定音高) | `.vpr` |
| VOCALOID (VSQX4) | `.vsqx` |
| UtaFormatix Data | `.ufdata` |

## 快速开始

### 在线模式

```bash
git clone https://github.com/NewComer00/vocal-project-web.git --depth 1
cd vocal-project-web
node tools/serve.mjs
```

打开 <http://127.0.0.1:8790/>。模型将在首次使用时下载并缓存。

### 离线模式

下载并解压纯静态 Release 包：

```bash
wget https://github.com/NewComer00/vocal-project-web/releases/latest/download/vocal-project-web-static.zip
unzip vocal-project-web-static.zip -d vocal-project-web-static
```

启动本地静态服务（含全部模型/WASM，仅在线 TTS 需联网）：

```bash
npx serve -l 8790 vocal-project-web-static

# 或者使用 Python 3 内置 HTTP 服务器：
# python -m http.server 8790 --directory vocal-project-web-static
```

打开 <http://127.0.0.1:8790/>。模型首次使用时从本地加载，无需联网。

## 参考

| 类别 | 项目 |
|---|---|
| 工程格式 | [LibreSVIP](https://github.com/SoulMelody/LibreSVIP) · [UtaFormatix3](https://github.com/sdercolin/utaformatix3) · [Synthesizer V Studio 2](https://dreamtonics.com/synthesizer-v-studio-2/) |
| 拼音识别 | [PinyinASR](https://github.com/Xiantaidu/PinyinASR) · [PinyinASR 量化模型](https://huggingface.co/NewComer00/PinyinASR-quant) · [pinyin-pro](https://github.com/zh-lx/pinyin-pro) |
| 音高提取 | [RMVPE 量化模型](https://huggingface.co/NewComer00/rmvpe-quant) · [SwiftF0](https://github.com/lars76/swift-f0) · [expressive-web](https://github.com/NewComer00/expressive) |
| 音符提取 | [GAME](https://github.com/openvpi/GAME) · [GAME 量化模型](https://huggingface.co/NewComer00/GAME-quant) |

## 文档与许可证

- [架构与文件结构](docs/ARCHITECTURE.md)
- [部署指南](docs/DEPLOY.md)
- [验证记录](docs/VALIDATION.md)
- [第三方归属与许可证](THIRD_PARTY.md)

项目代码采用 **GNU LGPL v3.0 或更高版本**（`LGPL-3.0-or-later`），见 [`LICENSE`](LICENSE)；第三方组件归属与许可见 [`THIRD_PARTY.md`](THIRD_PARTY.md) 与 `web/licenses/`。
