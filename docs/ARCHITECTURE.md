# 架构与文件结构

[返回 README](../README.md)

## 处理流程

1. **输入与参考文本**
   - **录音 / 上传**：wav、mp3、m4a、flac、ogg、webm，解码为 16 kHz（PinyinASR / hybrid 音高）与 44.1 kHz（GAME）单声道，上限 60 秒。
   - **内置 demo**：四首公版古诗词（静夜思 / 春晓 / 相思 / 登鹳雀楼）、五段抽象梗音频（我tm莱纳 / 好果汁 / 你就是歌姬吧 / 哦齁齁齁 / 飞起来）与三首人声曲（明天会更好 / 茉莉花 / 送别），位于输入卡片顶部，一键载入并填入参考文本；音频来源与归属详见 [THIRD_PARTY.md](../THIRD_PARTY.md)。
   - **在线 TTS**：浏览器通过 WebSocket 直连 Microsoft Edge TTS（`web/js/tts.js`，含 Sec-MS-GEC 生成），支持女声/男声、语速/音调/音量、试听与复用试听音频，最多 500 字；合成后自动填入参考文本并分析。
   - **可选参考文本**：`web/js/align.js` 对齐参考文本与拼音音节并修正识别读音（u/v 等效）；优先用 `pinyin-pro` 的上下文短语消歧决定多音字读音（如“夕阳”读 xi、“长亭”读 chang；首次使用时从 jsDelivr / npmmirror / unpkg 下载并校验 SHA-256 后缓存到统一资源缓存），`pinyin_dict.js` 保留为回退词典；另对常见结构助词短语（如“孤独地转”）按语法修正为轻声 `de`，而“地上”仍读 `di`。最终歌词仍为拼音，未匹配音节保留并提示。

2. **PinyinASR 识别**（`worker.js` + `refine.js`）
   - INT8 量化 CTC 模型输出无调拼音；20 ms CTC 峰值先由 10 ms RMS 能量包络估计音节区间。
   - GAME 推理完成后，`refineSyllableBoundaries` 将单调音符分组作为发声音核参考；仅当原边界是浅包络回退中点、且下一音符核明显更晚时，才用 10 ms/25 ms log-mel MFCC 速度峰或紧邻音核的能量谷修正。真实静音间隔和明确 RMS 谷不动；无强转折证据时保持旧边界。该做法把辅音起始的声学变化和元音/音符核区分开，不把 CTC 单帧峰或 GAME 起音直接当作完整音节范围。

3. **hybrid 音高提取**（Rust/WASM：`web/vendor/wasm/`）
   - RMVPE（W4/W8，9 MB）+ SwiftF0（390 KB）分别推理，按 RMVPE 置信度 <0.80、SwiftF0 ≥0.95、RMS Otsu 有声区域融合。
   - `createPitchSampler` 对有声音高帧做 ±45 ms（稀疏 ±150 ms）Hampel 离群清理，保留正常滑音/颤音；超过 `maxGap` 的无声间隙回落到当前音符音高。

4. **GAME 音符提取与对齐**（`worker.js` + `game.js` + `project.js`）
   - GAME v1.0.3 small ONNX 的 INT8 per-channel DQ 量化版（encoder / segmenter / estimator，共 14.85 MB），纯前端 ONNX Runtime Web 推理。
   - 按静音切段（-40 dB、最短 1000 ms、最小间隔 200 ms、最多保留 100 ms 静音、20 ms hop），逐段 encoder；segmenter 8 步 D3PM、**强制中文模式** `zh` / `language_id=4`（配置缺少 zh 直接报错）、边界阈值 0.2；estimator 阈值 0.2。
   - 音符时序按 BPM 转为 480 tick/拍（整数 tick + 防重叠，不按网格或音高线移动边界）；音高取整为 MIDI 键，±12 半音移调同时移动音符键与目标音高曲线，无需重新推理。
   - **拼音对齐**：token 与 GAME 音符做单调动态规划对齐；一个 token 可拥有多个连续音符（后续为连音 `+` / `-`），无音符 token 计入“跳过 n 个无音符音节”。边界融合使用相邻已分配音符的首音起点作为软锚点，并用邻近已对齐边界估计辅音提前量；只校正有明显 MFCC/能量转折的歧义中点，不强行把拼音时间拉到音符起点。
   - **漏检自动调参**：对未对齐 token 截取约 ≤1.6 s 的局部 44.1 kHz 音频重跑 GAME，优先 known boundaries，再逐级降低 boundary/presence 阈值及调整 radius/steps；预算为最多 24 次尝试 / 30 s，支持取消（调参中取消保留已有部分结果）。恢复的音符会拆分/裁剪重叠旧音符；仅全部候选失败才跳过。
   - 音符键来自 GAME；Canvas 与导出的绝对音高曲线来自 RMVPE+SwiftF0 融合结果（5 tick 网格，UtaFormatix Data 中 `isAbsolute: true`）。

5. **导出**

| 目标 | 文件 | 要点 |
|---|---|---|
| OpenUtau | `.ustx` | USTX 0.6 YAML；480 tick/拍；`pitd` 为相对基础音高的 cents（每 5 tick）；使用 Standard portamento（`x: -40/+40 ms`、`io`、`snap_first`）并先修正音符长度（最短 15 tick）再模拟连音生成 `pitd`；歌词为拼音，连音 `+`。 |
| X Studio 3 | `.svip3` | `xstudio.proto.Svip3Project` protobuf；音符含 `lyric`/`pronouncing` 拼音与连音 `-`，音高写入 `edited_pitch_line`；短于 60 ms 的音符自动借长度/补足，超过 6 s 标 `TOO_LONG`；不改动其它导出格式的时序。 |
| Synthesizer V Studio 2 | `.svp` | `version: 182` JSON；1,470,000 blick / 480 PPQN；`mainGroup.notes` 保留 GAME 时序与拼音歌词；`pitchControls` 按 5 tick 写入绝对音高曲线；`mainRef.database` 强制 Mandarin/xsampa；44.1 kHz / 16-bit 单声道。 |
| VOCALOID | `.vsqx` | VSQX4 XML（`vsq4` 命名空间）；480 tick/拍、preMeasure=1；拼音歌词写入 `<y>`，连音 `-`；默认声库为中文 `XinhuaV4CHN`（`bs=4, pc=0`），使 Vocaloid 以中文（zho）音素体系解析 `<p>`；`<p>` 由 `web/js/vocaloid_phonemes.js` 按 VOCALOID5 Reference Manual 第 74–76 页中文音素表映射并写入 `lock="1"`（未覆盖音节保持未锁定回退）；不写入 `Portamento Timing` 控制，note/part style 固定为 `bendDep=0`、`bendLen=0`、`fallPort=0`、`risePort=0`、`vibLen=0`、`vibType=0`；绝对音高曲线先按 VOCALOID 自动 portamento 模型（0.15 倍音符时长 / 最大 60 tick、`sin` 前半段插值、间隔 ≥480 tick 断开）扣除基础音高，再通过分段的 `PBS`（≥2，按最大偏差自动选择，段末复位为 2）与 `PIT` 控制点写入 `vsPart`；在音频范围内按 5 tick 铺满 `PIT`，有音高值的点写入补偿后的偏差，缺失/无值点（IR pitch `valid=false`）写 0，避免 VOCALOID 在未标注区间回退到自动音高。 |
| VOCALOID 5/6 | `.vpr` | ZIP 内 `Project\sequence.json`；VPR 5.0；使用中文声库 `XinhuaV4CHN`（`langID=4`）和拼音 X-SAMPA 音素；每个音符按 VOCALOID direct-pitch 窗口（音符前最多 960 tick 至音符后最多 960 tick，按连续音符组切分并以 `ZeroPitch` 标记段落/窗口边界）写入相对音符 key 的 `directPitches` 绝对音高曲线，采样点与工程/OpenUtau 的全局 5 tick 网格对齐（全局检测所有 `directPitches` 点：VOCALOID 按分段常值展开该曲线，且 `ZeroPitch` 是缺失音高标记而非复位；因此保留完整 5 tick 采样点，并把绝对值低于 0.5 音分的偏差改写为 ±2 音分显式数值锚点；JSON 序列化时强制把所有 `directPitches` 音分写成带小数点的浮点 token（如 `2.0`），避免 VOCALOID 把整数 token 当作无效点而沿用前值），实现锁定音高；`pitchBendSens`/`pitchBend` 仅保留默认零偏移（2/0），避免与 VOCALOID 的 directPitches 叠加造成双重音高偏移。 |
| 中间格式 | `.ufdata` | UtaFormatix Data v1 JSON：音符与 `pitch{ticks,values,isAbsolute:true}` 曲线，可直接用 UtaFormatix3 转换。 |

## 界面

- 顶部：GitHub 仓库、帮助面板（分页布局：工作流程 / 安装为本地应用 / 参考与许可证）；右上角 **HF 镜像三态开关**（自动 / 开启 / 关闭，保存在 `localStorage` `vocal-hf-mirror-mode-v1`，影响 HF 托管的 ONNX 下载，失效自动回退另一源）。
- 输入：示例 demo 面板与录音 / 上传 / TTS 三个 Tab；参考文本、BPM、网格、工程名、升降调设置；右上角「复位全部」。
  - 工程名：demo 用预设名、上传取文件名、录音/TTS 自动生成时间戳或文本名；手动修改后当前音频内保留，切换音频或复位后重新自动填写。
- 状态与进度：状态卡片显示模型/分析进度、音节数、音符数、时长、音高帧、耗时、BPM/网格；下载阶段按字节显示确定性进度，初始化/校验/会话创建显示不确定进度；状态卡片滚出视口时顶部显示悬浮进度条。
- 预览：音频播放、当前音节字幕、Canvas 音高/音符可视化；工具栏支持 X/Y 独立缩放、重置、页面内全屏。
  - 桌面：普通滚轮等比缩放，`Shift` 只缩放 X、`Alt` 只缩放 Y；时间轴/音高轴悬停滚轮仅缩放对应轴；拖拽平移，双击重置。
  - 移动端：单指平移、双指横向/纵向/斜向捏合；缩放上限 X 约 256×、Y 约 64×，仅影响视图。
- 结果：音符表（Tick、时间、音高、拼音歌词、置信度；局部调参找回的音符带「调参」标记）与四种导出按钮；日志卡片记录加载、缓存、分析、导出。
- 页面底部：「安装为本地应用」按钮及其旁边带下划线的「这是什么？」帮助链接（点击后打开帮助面板的「安装为本地应用」分页并定位、高亮 Windows Edge 示例）、PWA/离线状态提示、「清除模型缓存」按钮（点击先弹出确认窗口，确认后清除）与当前模型缓存大小；清除 Cache Storage / IndexedDB 中的模型缓存（当前页面已加载的模型仍可用，刷新后需重新下载）。

## 模型下载与缓存

仓库只托管小型运行 JS 与配置（ONNX Runtime Web JS、wasm-bindgen glue JS、拼音词表、GAME `config.json`、许可证与说明），**不托管任何 ONNX 模型、ONNX Runtime WASM 或 Rust/WASM 二进制**：

| 模型 | 运行时来源 | 大小 |
|---|---|---:|
| PinyinASR | [NewComer00/PinyinASR-quant](https://huggingface.co/NewComer00/PinyinASR-quant) `models/model_int8_dq.onnx` | 97.9 MB |
| RMVPE | [NewComer00/rmvpe-quant](https://huggingface.co/NewComer00/rmvpe-quant) `models/rmvpe-w4-w8-gru8.onnx` | 9 MB |
| GAME | [NewComer00/GAME-quant](https://huggingface.co/NewComer00/GAME-quant) `models/int8_dq/{encoder,segmenter,estimator}.onnx` | 14.85 MB |
| SwiftF0 | [lars76/swift-f0](https://github.com/lars76/swift-f0) v0.1.2 `swift_f0/model.onnx`（jsDelivr 优先，GitHub Raw 回退） | 390 KB |
| Rust/WASM 音频模块 | [NewComer00/expressive-web](https://huggingface.co/NewComer00/expressive-web) `wasm_bg.wasm`（遵循 HF 镜像三态） | 854 KB |

- 所有模型/WASM/词表/config 统一走 `loadCachedAsset()`：优先 Cache Storage（`vocal-model-assets-v1`，命中后校验大小与 SHA-256），失败时回退 IndexedDB（`vocal-model-assets-idb-v1`）；下载后校验并写入缓存。旧版缓存不兼容。
- 资源加载模式由构建期 `web/js/asset_config.js` 的 `ASSET_MODE` 控制：主分支默认 `remote`，只尝试远程候选，不做本地 404 探测；纯静态 Release 包构建时覆盖为 `local`，只读取同源 `models/` 与 `vendor/` 本地路径，不回退远程、不触发 HF 镜像地理查询。
- PinyinASR / RMVPE / GAME 按 HF 镜像三态从 Hugging Face / hf-mirror.com 下载并自动回退；SwiftF0 优先 jsDelivr（失败回退 GitHub Raw）；本地运行库/词表/config 从同源静态路径获取。模型请求使用 `credentials: omit` + `referrerPolicy: no-referrer`。
- ONNX Runtime WASM 不随仓库托管，运行时按 `cdn.jsdelivr.net` → `registry.npmmirror.com`（中国镜像）→ `fastly.jsdelivr.net` → `gcore.jsdelivr.net` → `unpkg.com` 顺序下载（8 s 连接超时 / 15 s 停滞超时），校验大小与 SHA-256 后写入 Cache Storage。
- Rust/WASM 音频模块不随仓库托管，运行时从 `NewComer00/expressive-web` 下载（遵循 HF 镜像三态），校验大小与 SHA-256 后写入 Cache Storage。
- ≥2 MB 的远程模型由 `web/js/range_download.js` 以 `Range: bytes=0-1023` 探测；支持时按 6 路并发 Range 下载并校验每段 `206`、`Content-Range` 与 `Content-Length`，否则自动回退单流下载并汇总进度。

## 离线与本地应用

- **Service Worker**（`web/sw.js`，缓存名 `vocal-shell-v22`）在安装时预缓存应用外壳（HTML/CSS/JS、`vendor` JS、词表/config、4 段古诗词音频、5 段抽象梗音频、3 段人声曲音频、manifest 与图标），并在 `activate` 时清理旧版外壳缓存、接管页面。
- **安装为本地应用**：`web/manifest.webmanifest` + `web/icons/` 提供 PWA 安装信息，支持桌面/移动端独立窗口启动；页面底部按钮在支持 `beforeinstallprompt` 的浏览器中直接拉起安装提示，否则提示通过浏览器菜单安装/添加到主屏幕。帮助面板以 3 个标签页组织内容（工作流程 / 安装为本地应用 / 参考与许可证），「安装为本地应用」页合并展示 Windows Edge 与 Android Firefox 案例，包含工作流程图、Windows Edge 案例（三幅纯 HTML/SVG/CSS 重绘示意图：地址栏安装确认、已安装应用固定选项、开始菜单/任务栏启动）与 Android Firefox 案例（四个步骤的重绘示意图：三个点菜单、更多、添加应用到主屏幕、长按然后拖动图标，以及完成后桌面图标结果图），并标注为示意重绘而非系统截图。
- **离线可用**：首次在线加载完成且模型就绪后，ONNX / Rust WASM / ORT WASM / 词表/config 均在 Cache Storage 或 IndexedDB 中，应用外壳在 Service Worker 缓存中；断网刷新、打开已安装应用、选择内置 demo 并分析均可正常工作。在线 TTS 仍需网络。
- **COOP/COEP**：Service Worker 为同源响应补充 `Cross-Origin-Opener-Policy: same-origin`、`Cross-Origin-Embedder-Policy: require-corp` 与 `Cross-Origin-Resource-Policy: same-origin`，在 GitHub Pages 上被接管后的页面（刷新或安装启动）同样可进入 `crossOriginIsolated` 状态以启用多线程 WASM；首次未被接管的访问仍按平台原始响应运行。
- **注意**：Service Worker 只缓存同源外壳；跨域模型由 Worker 的统一模型缓存在 Cache Storage 中管理。更新外壳文件时需递增 `web/sw.js` 中的 `SHELL_VERSION`。

## 文件结构

```text
vocal-project-web/
├── README.md
├── LICENSE
├── THIRD_PARTY.md
├── .gitignore
├── .github/workflows/deploy-pages.yml
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DEPLOY.md
│   ├── VALIDATION.md
│   └── screenshot.png
├── tests/                       # Node 原生测试（node --test）
├── tools/
│   └── serve.mjs                # 本地静态服务器（COOP/COEP）
├── package.json
└── web/                         # 唯一部署目录
    ├── index.html
    ├── styles.css
    ├── _headers
    ├── .nojekyll
    ├── js/
    │   ├── app.js               # 界面、录音/上传、预览、Canvas、导出交互
    │   ├── worker.js            # 模型加载、PinyinASR、hybrid 音高、GAME 推理
    │   ├── align.js             # 参考文本汉字→拼音对齐与读音选择
    │   ├── game.js              # GAME Slicer 静音切段
    │   ├── game_notes.js        # GAME 音符过滤/边界修正
    │   ├── game_retune.js       # 漏检音节局部调参（预算/取消）
    │   ├── range_download.js    # 远程大模型 Range 探测与并发下载
    │   ├── project.js           # 音符→拼音对齐、连音填充、IR 与音高曲线
    │   ├── refine.js            # RMS + MFCC/音符核的拼音边界细化
    │   ├── exporters.js         # USTX / SVIP3 / SVP / UFDATA 导出器
    │   ├── tts.js               # 纯前端 Edge TTS 客户端
    │   └── pinyin_dict.js       # 汉字→拼音词典（pinyin-data）
    ├── models/
    │   ├── game/                # config.json / SOURCE.md（ONNX 运行时下载）
    │   ├── swift-f0/            # LICENSE / SOURCE.md（ONNX 运行时下载）
    │   └── pinyin/pinyin_vocab.json
    ├── vendor/
    │   ├── ort/                 # ONNX Runtime Web 1.31.1 JS（WASM 运行时 CDN 下载）
    │   └── wasm/                # wasm.js（wasm_bg.wasm 从 HF 下载缓存）
    ├── demo/                    # 古诗词、抽象梗与人声曲音频示例（单声道 MP3 CBR，40–56 kbps）
    └── licenses/                # 第三方许可证文本
```

## 限制与说明

- BPM 需手动指定（默认 120）；不支持变拍号、自定义调式或颤音参数编辑；升降调范围 ±12 半音。
- GAME 音符边界与音高相对 FP32 量化保留良好（详见 [GAME-quant](https://huggingface.co/NewComer00/GAME-quant)），但 D3PM 带轻微随机性，重复分析边界约有 10–20 ms 抖动。
- GAME 按静音切段推理；长音频/连续无停顿会显著增加耗时与内存，建议控制在 60 秒内。GAME 提取旋律音符，与纯朗读的首尾/辅音位置可能有偏差。
- 一个 token 可对应一个主音符加若干连音，多个 token 不共享同一音符；漏检音节先尝试局部调参，全部失败才跳过。
- Canvas/导出的连续音高曲线来自 hybrid RMVPE+SwiftF0，音符键来自 GAME；二者可能有少量偏差。
- X Studio 3、Synthesizer V Studio 2 与 VOCALOID `.vsqx`/`.vpr` 工程已通过对应格式/XML/ZIP 结构校验；导入时请选择可用中文声库，实际渲染以软件为准。
- OpenUtau `.ustx` 已通过 YAML/字段校验；实际渲染取决于所选声库与 phonemizer；`pitd` 限幅 ±1200 cents，单音符内超过 ±12 半音的滑音会被截断。
- 参考文本只用于对齐和修正拼音，不改歌词文字、不增删时序；“文本匹配：x/y 字”不代表每个音节都有音符。
- PinyinASR 为无调模型，存在同音/近音误差；词表用 `v` 表示 lü/nü（`lv`/`lve`/`nv`/`nve`），j/q/x/y 后的 ü 写为 `u`。
- 项目代码许可证为 GNU LGPL v3.0 或更高版本（`LGPL-3.0-or-later`，见根目录 `LICENSE`）；第三方组件保留各自许可，归属与文本见 [THIRD_PARTY.md](../THIRD_PARTY.md) 与 `web/licenses/`。
