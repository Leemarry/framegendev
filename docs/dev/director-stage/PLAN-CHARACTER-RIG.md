# 角色模型重写方案（UE 人偶 GLB）

> 立项依据：用户 2026-10-23「现在角色模型明显不对」。本文件只写设计与实施计划，动手前请先确认末尾的决策点。
> 事实来源：上游产物 `infinite-canvas-unified/web/public/director/assets/index-C2rINwrZ.js`（已压缩，按函数名 grep 定位）+ 资产 `web/public/director/models/ue-mannequin-retopology.glb`。

## 一、根因（有代码证据）

**上游角色不是胶囊人偶，是真实的 UE4 人偶网格模型。**

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| `const Jk = Qk("/director/", "models/ue-mannequin-retopology.glb")` | bundle 945703 | 角色组件的模型地址，随包静态资源 |
| `fj({bodyType, color, onLabelAnchorYChange, rigState})` | bundle 1388294 | 角色组件：`Tm(E5, Jk)` 加载 GLB → `FR()` 克隆 → `sj()` 存 rest pose → `uj()` 上色 → `oj()` 套姿势+骨骼缩放 → `dj()` 落地 |
| GLB 实测 | `.cache/inspect-glb.cjs` | 73 节点 / 1 网格 / 1 蒙皮 / 1 材质 `UE_Mannequin_Text`，骨骼为 `Bip001 Pelvis_03`、`Bip001 Spine1_05`、`Bip001 Head_055`、`Bip001 L UpperArm_08` … |
| `oU(bodyType)` / `iU()` | bundle 946545 / 947573 | Biped 骨骼按体型做**逐骨骼缩放**（女性骨盆 `[1,1.04,1.04]`、纤细骨盆 `[.98,.75,.9]` 等） |
| `rU(bodyType)` | bundle 947079 | 整体缩放：teen `.88`、child `.72`、chibi `.56`、其余 `1` |
| `sU()` | bundle 947570 | 默认手臂姿势：上臂 ±25°、前臂 25°，**不是笔直下垂** |
| `procedural-${bodyType}` 组 | bundle 1337967 | 胶囊拼装是**另一条**渲染路径（fallback），上游同时保留 |

我们的现状（`rig/mannequin.ts`）只有胶囊拼装，且几何公式是自创的：

- `faceOffsetZ`（0.18）在 `spec/body-types.ts` 里定义了却**从未使用**，改成自创的 `faceZ = headRadius * headScale[2] * 0.86`；
- 鼻子/嘴用自创系数 `* 0.4` / `* 0.5`，上游是球体 + `noseScale`/`mouthScale` 直接作 scale；
- 缺上游的胸/腰接缝环（`torusGeometry`）、面部凸起（`face-muzzle`）、拇指与手指（`eT`）、脚趾帽与旋转胶囊脚（`tT`）；
- 结构差异：上游骨盆球在 `hipY`、肩球在 `[±shoulderWidth*.86, I, 0]`、手臂根在 `[±shoulderWidth, N, 0]`、髋球在 `[±legSpread, k, 0]`、腿根在 `[±legSpread, B, 0]`，我们挂在关节组的简化偏移上。

**结论**：不是「调几个数字」能修好的，需要按上游两条路径重写：主路径用 GLB 网格，胶囊路径按上游公式重写为 fallback。

## 二、目标结构（保持分层）

```
spec/rig-bones.ts      上游骨骼契约：Bip001 名单、控制通道→骨骼的映射表、
                       基线缩放 iU()、体型覆盖 oU()、整体缩放 rU()、默认姿势 sU()、身高 DS()
model/document.ts      已有 characterRig.rigType: "ue4-mannequin"（不变，只增 rigSource?）
stage/ue-mannequin.ts  GLB 加载/克隆/rest pose/上色/套姿势/落地（命令式 three）
rig/mannequin.ts       胶囊 fallback，按上游 procedural 公式重写
stage/scene-builder.ts 角色优先 GLB，未就绪时用 fallback，就绪后热替换
```

单一事实源：骨骼名与通道映射只在 `spec/rig-bones.ts` 写一份；`mannequin.ts` 与 `ue-mannequin.ts` 都从它派生。

## 三、公式表（实施依据，全部来自上游）

单位：上游模型是英寸，`eU = 1 / 0.0254`（米→英寸），位移通道乘它。

**控制通道 → 骨骼**

| 通道 | 骨骼 | 公式 |
| --- | --- | --- |
| `body.offsetY` | `Bip001_Pelvis_03` 位置 | `[0, 0, value * eU]` |
| `body.pitch/yaw/roll` | `Bip001_Pelvis_03` 旋转 | `[yaw, roll, -pitch]`（弧度） |
| `torso.*` | `Bip001_Spine1_05` | 同上 |
| `head.*` | `Bip001_Head_055` | 同上 |
| `leftShoulder.*` / `rightShoulder.*` | `Bip001_L/R_UpperArm_08/032` | `[twist, spread, pitch]` |
| `left/rightElbow.bend` | `Bip001_L/R_Forearm_09/033` | `[0, 0, -bend]` |
| `left/rightHand.*` | `Bip001_L/R_Hand_010/034` | `[twist, roll, pitch]` |
| `left/rightHip.*` | `Bip001_L/R_Thigh_057/061` | `[twist, -spread, pitch]` |
| `left/rightKnee.bend` | `Bip001_L/R_Calf_058/062` | `[0, 0, -bend]` |
| `left/rightFoot.*` | `Bip001_L/R_Foot_059/063` | `[twist, roll, pitch]` |

角度夹紧：chibi 58°、child 72°、其余 90°（`Dy()`，与我们现在 `jointAngleLimit()` 一致）。

**体型骨骼缩放基线 `iU()`**：除 `Bip001_Spine1_05 = [1, 1.02, 1.02]` 外全部 `[1,1,1]`；再按 `oU(bodyType)` 覆盖（女性、宽厚、健壮、纤细、少年、儿童、二头身各有 10–13 根骨骼的倍率，照抄上游）。

**整体缩放 `rU()`**：`teen .88`、`child .72`、`chibi .56`、默认 `1`。

**默认姿势 `sU()`**：`L_UpperArm [0, +25°, 0]`、`R_UpperArm [0, -25°, 0]`、`L/R_Forearm [0, 0, +25°]`。

**落地 `dj()`**：把包围盒 `min.y` 归零，最多迭代 5 次，阈值 `1e-5`。

**标签高度**：`labelAnchorY = 实测包围盒 max.y + 0.18`（`OR`）。GLB 路径用实测值，胶囊路径继续用 `bodyTypes[].labelAnchorY`。

**上色 `uj()`/`lj()`**：所有 SkinnedMesh 共用克隆后的材质，`color` 覆盖、`roughness = .68`、`metalness = .04`；名字为 `SK_Mannequin_M_UE4Man_ChestLogo` 的材质跳过（胸口 logo 保持原样）。

## 四、实施步骤

**S1 资产引入**
- 拷贝 `ue-mannequin-retopology.glb`（732.9KB）+ `ue-mannequin-retopology.license.txt` 到 `apps/workspace/public/director/models/`。
- license 是 Sketchfab Standard（允许商用与衍生），必须随文件一起保留。
- 验证：`node .cache/inspect-glb.cjs`（改路径后）能读到 73 节点。

**S2 骨骼契约 `spec/rig-bones.ts`**
- 常量：骨骼名表、`rigChannels`（通道 → 骨骼 + 公式 id）、`baselineBoneScale`、`bodyBoneScale(bodyType)`、`bodyRigScale(bodyType)`、`defaultArmPose`、`rigHeight(bodyType)`。
- 纯数据 + 纯函数，不依赖 three。
- 测试：`spec/rig-bones.test.ts` —— 八种体型的缩放表与上游一致、通道表覆盖 `spec/poses.ts` 里出现的所有通道。

**S3 渲染层 `stage/ue-mannequin.ts`**
- `loadUeMannequin(): Promise<THREE.Group>`：`GLTFLoader` 单例加载 + 缓存原始场景。
- `createUeMannequin({ bodyType, color, controls })` → `UeMannequin`（接口与现有 `Mannequin` 对齐：`root`/`applyPose`/`setColor`/`setVisible`/`dispose`），内部 `SkeletonUtils.clone`。
- 加载后立刻快照 rest pose（位置/四元数/缩放），套姿势时先复位再叠加，避免姿势叠加漂移。
- 落地、上色、骨骼缩放按第三节公式。
- 测试：纯逻辑部分（rest pose 快照/复位、骨骼缩放叠加、落地计算）用三的 `Object3D` 构造假骨架验证，不需要真的 GLB。

**S4 接入 `stage/scene-builder.ts`**
- `syncCharacter` 改为：GLB 可用 → `createUeMannequin`；未就绪 → 先用 `createMannequin`（胶囊），加载完成后热替换（`view.mannequin.dispose()` 后挂新的）。
- 保持现有 `view.mannequin` 字段语义不变，避免动到撤销/选中/可见性逻辑。
- 测试：`scene-builder.test.ts` 增加「GLB 未就绪时用胶囊、就绪后替换、dispose 不泄漏」。

**S5 胶囊 fallback 按上游公式重写 `rig/mannequin.ts`**
- 几何按第一节对照表补齐：胸/腰接缝环、面部凸起、球体鼻/嘴、手指+拇指、旋转胶囊脚+脚趾帽、骨盆球在 `hipY`、肩球/手臂根/髋球/腿根的准确位置。
- 头部五官用 `faceOffsetZ`（不再自创 `* 0.86`）。
- 根组应用 `rU(bodyType)` 整体缩放；默认手臂姿势 `sU()`。
- 测试：`mannequin.test.ts` 断言关键尺寸（骨盆在 `hipY`、头心、脚底贴地、接缝环数量）。

**S6 UI 审计（另开一轮，需要你指出具体页面）**
- 用户只说了「其次是 UI 问题」，没指位置。审计方法与之前一致：按 `UPSTREAM-UI.md` 逐屏对照，先出差异清单再改，不做猜测性调整。

## 五、风险与回退

| 风险 | 处理 |
| --- | --- |
| GLB 加载失败/离线 | 自动降级到胶囊人偶，界面给一次 toast，不阻塞导演台 |
| 首帧闪烁（先胶囊后网格） | 加载在同一帧内完成替换，期间胶囊不可见 |
| `characterRig` 数据结构变动 | **不动**：`rigType` 已经是 `"ue4-mannequin"`，与上游同名同义；如需标记来源再**只增**可选字段 |
| 老数据兼容 | 老角色（无 `controls` 中的新通道）按 0 处理，与现状一致 |
| 资产体积 | 732.9KB，按需加载（只在有角色时拉取），不进首屏包 |

## 六、验收

- `pnpm exec oxfmt --check`、`pnpm exec oxlint src/domains/generation`、`pnpm exec tsc -b`、`pnpm exec vitest run`、`pnpm exec vite build` 全绿。
- 八种体型逐个截图与上游对照（需要你在浏览器里看，我没有浏览器自动化）。
- 老数据回归：加载一份改造前的导演台 JSON，角色数量/位置/颜色/姿势都在。

## 七、需要你确认的决策点

1. **是否接受引入第三方资产**：`ue-mannequin-retopology.glb` 是 Sketchfab Standard 授权（可商用、可衍生），我会连同 license 文件一起放进 `public/director/models/`。若你不想引入，就只能走 S5（胶囊按上游公式重写），外观会明显弱于上游。
2. **是否保留胶囊 fallback**：保留（推荐，上游也有）还是删掉只留 GLB。
3. **改动范围**：本轮只做角色（S1–S5），UI 审计另起一轮；还是同一轮里一起做。
4. **UI 问题具体位置**：哪几屏不对（顶栏？左栏对象树？右侧属性面板？时间轴？），有截图最好。
