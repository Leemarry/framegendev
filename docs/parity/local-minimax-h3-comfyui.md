# 本地 MiniMax H3 · ToonFlow 接入记录

## 2026-10-21：framegendev 模型能力配置

本节为当前用法。下方 2026-10-20 的固定文生预设和「仅 ToonFlow 支持参数」描述是历史记录，已由本节替代。

已更新本机保存的 `local-minimax-h3` 供应商，路由 ID 保持不变。刷新 framegendev 后选择「MiniMax H3 FL2VA · 文生 / 首尾帧」。无需密钥，ComfyUI 地址仍为 `http://127.0.0.1:8188`。

- 生成模式：文生视频、尾帧可选、首帧可选、首尾帧必填。连接一张图片默认作为首帧；选「首帧可选」时，这一张作为尾帧；首尾帧必填要求两张，按连线顺序对应。
- 目标时长：4、5、6、7、8、9、10 秒；按 `17k+5` 帧网格向上取整，实际时长略长。
- 分辨率：0.2MP、768p；比例：16:9、9:16、1:1。默认 4 秒、0.2MP、16:9。当前工作流始终输出音轨，因此没有可切换的音轨开关。
- 不接受普通多图参考、视频参考、音频参考。两张图片是视频端点条件，不是角色素材参考。

维护入口为「设置 → 模型接入 → 自定义供应商 → 编辑/导入配置」。可移植定义是 [local-minimax-h3.provider.json](local-minimax-h3.provider.json)：`videoModes` 保存模式，`durations` 保存秒数，`pixels` 保存分辨率与比例对应的尺寸（菜单从键派生），`frameGrid` 保存秒数转帧数规则。工作流用 `{{width}}`、`{{height}}`、`{{length}}`、`{{fps}}` 和命名首尾帧槽位绑定这些选择。修改仓库里的 JSON 后需要重新导入保存；运行时读取数据库中已保存的定义，并非监视此文件。

公共机制与可配置的参数组合限制见 [ComfyUI 协议说明](custom-provider-comfyui-workflow.md#2026-10-21模型能力与工作流绑定)。内置模型仍采用结构化 Go 目录定义；自定义模型采用可导入导出的 JSON。上游 `/models` 发现接口只提供 ID/名称，不能据此宣称已经获得完整能力表。

本次验证：浏览器挂载实际设置组件并读取本机模型目录，检查四种模式、时长/分辨率/比例选项、单图自动首帧及手动尾帧，选择 10 秒/768p/9:16 后摘要与参数一致。后端测试覆盖四种模式的实际提交图、尺寸帧数映射、非法参数拦截、组合限制及自定义路由轮询恢复。真实文生任务 `generation-9babf71a8632dbd5` 经 framegendev 提交、ComfyUI 完成并回收入库：448×448、5.1667 秒、24fps，含视频和音轨（目标 5 秒）。单张尾帧任务 `generation-efc0d27a9fc7a6dc` 也已完成并自动入库，使用「首帧可选」模式，仅绑定尾帧，输出 352×608、约 4.46 秒，含音轨。

实测同时修复了后台轮询只查内置目录的问题；自定义任务轮询、查询与提交现在共用动态供应商解析入口。768p 与 10 秒的硬件实测仍以此前部署记录为准，本轮未重复覆盖全部组合；这些菜单是适配器开放的预设范围，并非硬件保证或模型理论极限。


2026-10-20 补充：`framegendev` 配置入口与可导入文件见下一节。后面的 ToonFlow 部分保留为此前部署记录。

## framegendev 连接配置（2026-10-20）

已通过正在运行的 `http://127.0.0.1:8080/api/v1/settings/custom-providers` 保存供应商 `local-minimax-h3`，名称为「本地 MiniMax H3 · ComfyUI」。保存后回读为 enabled/configured，生成模型目录返回 available。ComfyUI 的 `/system_stats` 和 `/object_info` 确认本机 8188 实例在线，工作流需要的五份权重均在可选列表中。本次未提交视频生成任务；这些检查证明配置与服务可达，不代表 framegendev 到成片入库的端到端验证。

日常使用：

1. 启动 `E:/AI/ComfyUI/startComfyUi.cmd`，确认 <http://127.0.0.1:8188> 可打开；已经运行时无需重复启动。
2. 刷新 framegendev，进入「设置 → 模型接入 → 自定义供应商」，找到「本地 MiniMax H3 · ComfyUI」。地址为 `http://127.0.0.1:8188`，API Key 留空。
3. 在视频生成模型选择器中选择「MiniMax H3 · 文生视频 · 608×352 · 约4.46秒」，输入提示词并生成。

如换工作区或配置丢失：进入「添加自定义供应商 → 导入配置」，选择同目录的 [local-minimax-h3.provider.json](local-minimax-h3.provider.json)，校验载入后点击保存。文件不含密钥，复用了 `E:/AI/ComfyUI/tools/h3Api.json` 的节点图；提示词改为 `{{prompt}}`，种子改为数字槽位 `{{seed}}`，输出前缀改为 `video/framegendevH3`。不要点击「获取模型列表」：这份连接由导入工作流定义模型。

这份导入配置固定为 608×352、107 帧、24 fps、4 步 Turbo，并生成音轨，仅支持文生视频。通用面板可能仍显示宽度/高度/帧数默认值；由于这三个值在工作流内固定，面板数值不会改变成片。改变尺寸或时长需在供应商配置的工作流节点 `5.inputs` 中修改 width/height/length，例如 768p 横屏使用 1344×768；H3 帧数必须遵守 `17k+5`。本次未给该配置添加首尾帧工作流或时长/分辨率下拉预设。

本机 H3 已通过 `toonflowLocal` 的 ComfyUI provider 接入 ToonFlow。适配器位于 `E:\Amireux\Music\AI漫剧\toonflowLocal\data\providers\toonflowH3.ts`，ComfyUI 安装与模型说明见 `E:\AI\ComfyUI\localH3.md`。这里记录日常启动和使用入口；模型工作流及实测细节以这两处为准。

## 启动 ComfyUI

双击 `E:\AI\ComfyUI\startComfyUi.cmd`。脚本进入 ComfyUI 目录，并以 `127.0.0.1:8188` 启动服务，使用 `--lowvram --reserve-vram 1 --cache-none --preview-method none`。服务启动后可打开 <http://127.0.0.1:8188>；该实例只监听本机回环地址，不对局域网或公网开放。

ComfyUI 当前没有常驻运行。需要生成时先手动启动，生成结束后可关闭服务窗口。ToonFlow 和 ComfyUI 必须运行在同一台 Windows 主机上。

## ToonFlow 中选择模型

在 ToonFlow 打开「设置 → 媒体模型」，点「刷新」，选择「本地 MiniMax H3 · ComfyUI」。地址默认是 `http://127.0.0.1:8188`，无需 API Key。若配置卡不可见，先确认 provider 文件仍在上述路径，再刷新媒体模型列表。

可选生成模式为文生视频、首帧可选、尾帧可选、首尾帧必填。目标时长为 4–10 秒；帧数按 24 fps 的 `17k+5` 网格向上取整，实际成片可能比目标时长略长。分辨率可选低显存预设 `0.2MP` 或原生 `768p`；建议首次先用默认 `0.2MP`。

成片由 ComfyUI 保存到 `E:\AI\ComfyUI\output\video`，ToonFlow 也会返回生成结果。停止 ToonFlow 请求不会自动删除 ComfyUI 队列里的任务；需要停止时，到 ComfyUI 中处理对应任务。

## 已验证范围

部署记录来自 `E:\AI\ComfyUI\localH3.md` 与 `data/providers/toonflowH3.ts`：模型文件均通过 SHA-256 核验；RTX 4060 Laptop 8GB / 32GB 内存上，低显存文生视频、首帧生成、768p 文生视频和 10 秒请求均完成。典型记录如下：

- `608×352` 文生视频约 65 秒；首帧 `448×448` 约 65 秒。
- `1344×768`、4 秒目标的原生 768p 任务约 377 秒。
- 10 秒目标、`608×352` 完成约 155 秒，输出视频和音轨均为 10.125 秒。
- 1K 短边（`1824×1024`）测试因持续高显存占用、进展缓慢而中止；1.5K 未启动，2K 未运行且需要未开源的 H3 Regenerate 模块。不要把这些分辨率描述成已验证支持。

H3 专用适配器原生提供时长、比例、分辨率和首尾帧模式。`framegendev` 的通用 ComfyUI 自定义供应商协议是另一条接入路径，只声明自由宽高/帧数并按顺序映射参考图，不能提供同样的 H3 交互预设；本地 ToonFlow 使用时应选择上面的 H3 provider。
