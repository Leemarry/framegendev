# 参考名额（@ 引用占满后选不了参考素材）

2026-10-31 用户报「点参考素材，弹窗里所有图都是灰的，选不了」。这篇记现象、根因和修法，避免下次再做出「静默置灰」。

## 现象

- 视频生成弹窗 →「参考素材」：右上角显示「已选 3 / 2 个」，所有素材置灰，图片副标题仍写「可作为参考」，点下去没反应，也没有任何提示。
- 同一时刻输入面板的提示词里有 3 个 @ 引用（角色/场景），参考条上的图正是这些 @ 引用自动带进来的。

## 根因

1. 名额（`maxReferenceUrlsForRoute()`，来自供给方声明的 `maxReferenceImages`）只在「手选」那一侧拦截：`useGenerationReferences` 的 `addReferenceAssetIdWithinLimit()` 会拒绝超额的勾选。
2. @ 引用、内联引用是从提示词派生的，直接叠加进 `referenceCount`，没人拦，所以**名额可以被自动参考占满甚至超出**（3 / 2）。
3. 弹窗里的参考条只渲染 `selectedReferenceAssets`（手选），自动带入的参考在弹窗里既看不到、也删不掉；达标时 `ReferenceSelectionDialog` 只把素材置灰，不给原因。用户既不知道是谁占了名额，也没有出口——这就是「点不动」。
4. 本地 ComfyUI H3 声明 `maxReferenceImages: 2`，提示词里 3 个 @ 引用立刻占满并超出，于是完全选不了。

## 修法

- 弹窗改用与输入面板**同一份**合并参考列表（手选 + @ 引用 + 内联），删除动作走 `removePreviewReferenceAsset`，所以自动带入的参考也能在弹窗里当场删掉、腾出名额。
- 新增 `externalReferenceCount`（名额里「不是自己勾的」那部分）。名额达标时弹窗显示一行说明：谁占了名额、去哪里删；超限时计数用警示色，不再只靠置灰表达。
- 参考条删除按钮补上 `aria-label`（此前只有图标，没有无障碍名字）。
- 事实源收敛：名单、计数、删除三处现在都由 workspace 的 `previewReferenceAssets` + `ws.referenceCount` 派生，弹窗不再维护第二份。

## 仍未覆盖

- 删掉某个角色 @ 引用的**最后一张**图会触发「缺少参考图」校验（服务端要求视觉引用必须带图）。要腾名额应该删 @ 引用本身，或只删多带的那一张。
- 名额就是该模型能吃下的图数。H3 的工作流只有首帧/尾帧两个 `LoadImage`，2 张图的真实含义是首帧+尾帧；「3 个角色 + 接上一镜尾帧」在 2 张图的模型上本来就放不下，需要换成参考图更多的中转模型，或改用首尾帧字段表达衔接。
- 未在真实浏览器里点过（没有浏览器自动化），只覆盖单元测试。

## 验证

- `MediaGenerationDialogs.test.tsx`：名额被 @ 引用占满时显示说明，参考条删除走 `onRemoveReference`。
- `MediaGenerationWorkspace.test.tsx`：把 @ 引用预览与外部参考数量传进弹窗，删除回落到 `onRemoveReferencePreview`。
- `tsc -b` / `pnpm lint` / `pnpm format` / `pnpm build` 通过；`vitest src/domains/generation src/domains/episode` 183 文件 / 1453 用例通过。
