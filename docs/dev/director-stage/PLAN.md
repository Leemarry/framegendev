# 3D 导演台移植计划（AiInfiniteCanvas → FrameGenDev）

**状态**：S0 进行中 ｜ **最后更新**：2026-10-22

## 1. 目标与用户决定（不可回退的前提）

把 `E:\Amireux\Music\AiInfiniteCanvas\infinite-canvas\web\public\director`（AiInfiniteCanvas 的 3D 导演台）
的功能集合，重写成我们自己可读可改的 React + three.js 模块，替换现有 `WorkflowDirector3D`。

用户 2026-10-22 明确的四个决定：

| # | 决定 | 后果 |
| --- | --- | --- |
| 1 | **不引入上游预构建产物**（1.44MB minified JS 不入库） | 从"贴皮换肤"改为"复建"；工作量约 15–18 个开发日 |
| 2 | **只跟 chrome**：面板/按钮/边框/文字/强调色随亮暗切换 | 3D 内容色（天空、地面、人偶配色）属用户场景数据，不做 token 映射 |
| 3 | **点节点内容即全屏**，工具栏按钮保留 | 走能力表 `openOnClick`，不写 `node.type` 分支 |
| 4 | **全量顺序做完再切换**，最后一次性删旧 | 旧引擎在位直到 S9；不做灰度双开 |

## 2. 为什么不能"拷产物"又要求"可改"

上游仓库（tigerowo/infinite-canvas）自始至终**只提交 `web/public/director/` 的构建产物**，
git 历史里从未出现过导演台源码（`git log --all --diff-filter=A --name-only` 只有
`index.html`、`assets/*.js`、`assets/*.css`、`models/*.glb`）。因此"可改"只有一条路：自己重写。

产物仍有一个正当用途：**作为规格出处**。素体是按参数程序化生成的、姿势预设带精确关节值，
这些数字是行为契约，S0 把它们抄成我们仓库里的纯数据表；产物本身不进运行时、不进仓库。

## 3. 可复用的既有地基

| 能力 | 现状 |
| --- | --- |
| 3D 渲染 | `three@0.186` + `@types/three` 已是依赖；`OrbitControls`、`Sky`、FBX/OBJ Loader 在 `three/addons` |
| 程序化骨架 | `lib/workflow-director-render.ts`：16 关节球形拼接人偶 |
| 截图 | `canvas.toBlob` 链路已跑通 |
| MP4 编码 | `MediaRecorder`、宽 1280、`videoBitsPerSecond: 6_000_000`——与上游导出参数一致 |
| 媒体入库 | `uploadMediaAsset` + `insertAssets(assets, pos, { outputOf })` + `workflowSpinoffPosition` |
| 全屏弹窗 | `GenerationModalShell` 已内置全屏切换，只需加 `initialFullscreen` 入参 |

## 4. 目标架构

```
apps/workspace/src/domains/generation/director-stage/
  spec/        素体比例表、关节定义、姿势预设、画幅/几何/上下限 —— 纯数据，唯一事实源
  model/       directorStage 文档类型 + 校验 + v1 信封（只增不改）
  rig/         程序化人偶骨架（8 素体 × 关节层级 × 姿势求值）
  stage/       three 场景：网格吸附、地面/天空、全景球、几何体、群众阵列、变换控制
  cameras/     机位 CRUD、注视目标、FOV、导演/机位视角、四·十二方位截图
  models/      FBX/OBJ 导入 + IndexedDB + 缺失标记与重新导入继承
  timeline/    多轨关键帧引擎（30fps 吸附、60fps 预览、循环、轨迹、撤销）
  export/      PNG 截图 → 素材库 → 图片节点；MP4 → 视频节点
  ui/          全部面板/工具条，shadcn + tokens，亮暗主题
  DirectorStage.tsx  index.ts
```

### 数据契约

- 新键：`node.data.config.params.directorStage = { version: 1, project, updatedAt }`。
- 旧键 `config.params.director`（`DirectorDocument version:1`）**一个字节不动**，新导演台不读不写。
- 解析失败：保留原始 JSON + 显式报错，**禁止**回落到空场景覆盖数据。
- 截图/视频只走上传入库，**禁止**把 base64 写进节点 JSON。

## 5. 阶段与验收门

| 阶段 | 内容 | 估时 | 验收 |
| --- | --- | --- | --- |
| S0 | 规格提取：素体比例、关节映射、姿势预设、几何/画幅/上下限 → `spec/*.ts` + 本文档 | 1d | 数据表可与对照截图逐项核对 |
| S1 | 角色系统：8 素体、19 姿势预设、逐关节调节、颜色 | 3d | 8 体型并排 + 19 姿势逐项对照 |
| S2 | 场景：树/可见锁定/变换/网格吸附/地面/天空/6 几何/分组 | 2d | 场景树、属性面板、选中态三处同步 |
| S3 | 群众阵列（行/列/间距/体型，组轨道） | 0.5d | 3×3 默认与自定义行列间距正确 |
| S4 | 机位：多机位/注视目标/FOV/视角切换/四·十二方位截图/查看器 | 2.5d | 截图落素材库并自动建节点连线 |
| S5 | 模型导入：FBX/OBJ + IndexedDB + 缺失继承 + 模型库 | 1.5d | 换环境缺失标记；重新导入继承布置 |
| S6 | 多轨时间轴：关键帧/自动帧/30fps 吸附/60fps 预览/循环/轨迹/撤销 | 3d | 单帧拖动不污染其它属性；松手才落库 |
| S7 | 导出：MP4 1280×720@30 → 视频节点 | 1d | 复用现有编码链路，产物真实入库 |
| S8 | UI 收口：全 token 化 + 亮暗 + 点节点即全屏（能力表） | 1.5d | 视图层零 `node.type` 分支；亮暗对照截图 |
| S9 | 回归 + 一次性删旧引擎 + GAP.md 更新 | 1.5d | 旧 `director` 零改写；lint/format/build/测试全绿 |

## 6. 功能不丢失的三重保证

1. `docs/dev/director-stage/ACCEPTANCE.md` 逐项对照清单，15 个子系统打勾才算完成。
2. 旧数据回归：S9 用改造前真实 `config.params.director` 样本加载，逐字段比对确认零改写。
3. 截图对比：`.cache/parity/director-stage/` 存亮/暗双份对照图，比例或布局偏离当场修正。

## 7. 已知边界

- 重写后行为由我们维护：上游后续改动不会自动继承。
- 3D 内容色不跟随 token（决定 #2）。
- Electron 构建下 `file://` 的 IndexedDB 可能不可用 → 模型导入在桌面版需单独验证。
- 上游产物内的第三方外链（`github.com/tigerowo/infinite-canvas`）不进入我们的 UI。
