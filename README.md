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

## 安全拨档表

除原有探针校准工作流外，仓库提供零依赖的安全拨档调度与实收表复核工具，不改动原探针检测、插值、极性和校准流程：

```sh
npm run safe-check
node tools/safe-switch.js acceptance
node tools/safe-switch.js solve <work-order.json> --out deliverables/solve
node tools/safe-switch.js verify <work-order.json> <switch-table.json>
```

领域实现位于 `domain/safe-switch.js`，验收场景和断言位于 `tools/safe-switch-scenarios.js`、`tools/safe-switch-check.js`。样点坐标为零基；事件样点 `s` 在输出样点 `s` 立即读取新延时，小数延时沿用线性插值和缺样点补零规则。

内置验收使用两台等幅反相六样点录音：最优表为 `P1@3 → P2@4`，右声道序列为 `[0,0,0,-0.25,-0.25,0,0.1875]`，PCM16 右声道整数为 `[0,0,0,-8192,-8192,0,6144]`。调换为 `P2@3 → P1@4` 后，复核在样点 4 报告相邻差 `0.375 > 0.3125`。截止刻改为 3 时无安全表，工具输出旧档立体声试听。生成的可执行表、WAV 和证据报告在 `deliverables/acceptance/`。
