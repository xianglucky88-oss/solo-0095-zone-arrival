# 到声校准台

对多个扬声器区域的参考脉冲和现场单声道录音，在给定采样窗口估计直达声的有符号到达时刻。结合总线预算安排数字延时及相位翻转，渲染对齐试听和可加载的校准表。

## 运行

使用 Node.js 20 或以上版本及现代浏览器。项目使用原生 JavaScript ES Modules，构建和静态服务只调用 Node.js 自带模块。可在 Linux 上离线运行。

```sh
npm run build
npm run check
npm start
```

打开 `http://127.0.0.1:4173`。端口可用 `PORT=4180 npm start` 调整。首页会自动载入完整示例，素材 JSON 可直接编辑，或者从本地导入。

查看首达检测、细化采样和极性，再检查延时预算和残差。切换校准试听后可下载左右声道分别为处理前后的 WAV。校准表记录各分区到达及补偿。

- 输入为 `version: 1` 的 JSON，包含探针与各分区的归一化 PCM 数组、共同采样率、搜索窗、相关和增益门槛、样点延时预算。
- 输出包括相关证据、分区校准表 JSON 与立体声对照 WAV。
- `domain/` 负责领域运算和领域结果，`ui/` 负责页面交互及展示，`tools/` 用于构建、本地静态服务和生产工作流检查。

`npm run check` 使用仓库自带素材运行全部工作流。独立测试套件留待后续维护。单项检查命令和输入边界见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。

## 返送试音签约

新增独立的返送链路，不影响原有首达校准：

```sh
npm run check:return
node tools/return-cli.js examples/return-work-order.json out/return-audition
```

浏览器页面在构建后由 `npm start` 提供：打开 `http://127.0.0.1:4173/return.html`，原首页也有“返送签约试音”入口。

领域输入的核心约定：

- 最多 8 对扬声器/话筒；`responses[s][m][k]` 是第 `s` 只箱发单位脉冲后，第 `m` 支话筒从该箱发声样点开始的共同回响窗，保留有符号单位响应。
- 每条路线必须存在且窗长完整；窗内削顶、发声样点（窗内第 0 点）非零都会返回 `MISSING_ROUTE`、`WINDOW_INCOMPLETE`、`CLIPPED_WINDOW` 或 `EMISSION_SAMPLE_NONZERO`，并锁定 `gains: null`。
- 每支话筒只返送到同序号配对箱；每路最多 6 个非负增益档。对任意各路峰值不超过 1 的输入，话筒 `m` 的一圈最坏峰值为 `Σ_s g_s Σ_k |responses[s][m][k]|`，所有话筒都必须 ≤ `peakLimit`。
- 在可行档位组合中最大化 `Σ_m weights[m] * gains[m]`；加权和平手时按话筒次序选择更高档。无可行组合时 `signed:false` 并停签。
- 试听从静音开始，逐话筒生成一个 16-bit 立体声 WAV：左声道为断开版，右声道为获签档闭环返送版；节目停止后仍递推到 `throughSample`（含该样点）。所有声道统一乘 `protectionGain`。

题给两对设备向量已固化在 `examples/return-work-order.json` 和 `tools/return-check.js`：甲获签 `0.5`、乙获签 `0.25`，最坏峰值分别为 `0.5`、`0.25`；甲话筒第 3 样点断开版为 `0`、返送版 WAV 量化前为 `-19/256`，乙话筒该时刻两版均为 `0`。缺少乙箱到甲话筒记录时，即使其余三路完整也会拒签。

