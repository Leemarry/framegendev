# Drami 电子小宠物与六姿态动效

> 部分已过期，仅供参考：姿态已扩到七态（新增 `notify` 通知），代码也已从 `domains/agent/pets/` 迁到 `domains/drami/pets/`。当前事实源是 [Drami 待确认中心](drami-attention-center.md) §4「第 7 姿态 `notify`」与 `apps/workspace/src/domains/drami/pose.ts`；本文其余关于帧引擎、宠物包契约、验证方式的描述仍然有效。

记录「全局 Drami 助手与动效控制」的实现取舍、宠物包契约和验证方式。功能进度只写在 [差距表](../parity/GAP.md)，本文不重复。

## 结构

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 姿态模型 | `apps/workspace/src/domains/agent/lib/drami-pose.ts` | 六姿态枚举、文案、`resolveDramiPose()` 状态映射、`nextDramiPose()` 序列 |
| 宠物类型 | `apps/workspace/src/domains/agent/pets/types.ts` | 宠物包 schema（art / themes / motion） |
| 动效引擎 | `apps/workspace/src/domains/agent/pets/motion.ts` | 纯函数：某时刻的姿态帧、静止帧、帧插值、触须路径 |
| 注册表 | `apps/workspace/src/domains/agent/pets/registry.ts` | 内置宠物、导入校验、`resolvePets()` |
| 内置宠物 | `apps/workspace/src/domains/agent/pets/builtin/{nomi,kiki}.ts` | Nomi（紫色果冻、触须）、Kiki（机械狐狸、尾巴与耳朵） |
| 偏好 | `apps/workspace/src/domains/agent/stores/drami-pet.ts` | 主使用宠物 + 导入宠物，`drami-pet.v1` 持久化 |
| 渲染 | `apps/workspace/src/domains/agent/components/DramiMascot.tsx` | 按宠物包渲染 SVG，rAF 逐帧写属性 |
| 姿态投影 | `apps/workspace/src/domains/agent/components/useDramiPose.ts` | 会话状态 → 姿态（含收尾姿态回落） |
| 控制页 | `apps/workspace/src/domains/settings/components/DramiMotionPanel.tsx` | 设置「Drami 动效」 |

## 关键取舍

1. **造型、配色、动效全是数据。** 新增宠物不写渲染分支，只加一份宠物包；`DramiMascot` 里没有任何「哪只宠物」的判断，只有「这个宠物有没有触须/尾巴/耳朵/光环」的结构判断。
2. **动效用通道描述，不用回调。** 每个通道是 `value = base + amplitude · sin(frequency·t + phase)`（频率单位 rad/s，相位 rad），所以宠物包可 JSON 化、可校验、可在测试里直接断言。姿态切换瞬间的一次性动作（完成跃起、异常抖动）单独用 `intro { kind: jump | shake }` 描述。
3. **React 不碰 `transform`。** 每帧由 rAF 直接写 SVG 属性，避免父组件轮询重渲染（AgentPanel 3s 刷新一次）把动画坐标打回静态值。`data-drami-pose / pet / motion` 只做标记，不参与动画。
4. **校验不重建对象。** `parsePetDefinition()` 只校验并返回原始对象，渲染器不认识的字段原样保留，为后续扩展留路。
5. **导入失败不销毁数据。** `resolvePets()` 把解析不了的条目计入 `invalidCount`，界面显示「有 N 个宠物包无法解析，已跳过显示；原始数据仍保留在本地存储里」，不做静默删除。
6. **姿态映射不猜运行阶段。** 只有运行中→执行、待授权→等待、闲置→静候（完成/异常 6s 后回落）。「思考」没有可信的服务端信号，只出现在设置页手动预览里，避免编造中间状态。

## 宠物包契约（导入格式）

```jsonc
{
  "schemaVersion": 1,
  "id": "kiki-copy",          // 小写字母/数字/连字符，≤40，不能与已有 id 重复
  "name": "Kiki 副本",        // ≤40
  "description": "可选说明",
  "art": {
    "viewBox": "0 0 80 80",
    "pivot": [40, 42],        // 主体旋转/缩放轴心
    "body": [ /* PetShape[] */ ],
    "eyes": {
      "offset": [40, 39],
      "normal": [ /* PetShape[] */ ],
      "happy":  [ /* PetShape[] */ ],
      "shock":  [ /* PetShape[] */ ]
    },
    "appendage": { "kind": "tentacles", "count": 5, "startX": 44, "stepX": 18,
                   "startY": 106, "length": 34, "amplitude": 4 },
    // 或 { "kind": "tail", "origin": [50, 52], "path": "M 0 0 Q ...", "detail": [...] }
    "ears": { "left": { "pivot": [26, 20], "shapes": [...] },
              "right": { "pivot": [54, 20], "shapes": [...] } },   // 可选
    "aura": { "cx": 80, "cy": 82, "r": 72, "dash": "6 5" }          // 可选
  },
  "themes": {
    "idle": { "light": "#fed7aa", "mid": "#fb923c", "dark": "#c2410c",
              "eye": "#38bdf8", "aura": "#fb923c" },
    "thinking": {}, "working": {}, "waiting": {}, "success": {}, "error": {}
  },
  "motion": {
    "idle": { "bodyY": { "amplitude": 2, "frequency": 2 },
              "appendage": { "amplitude": 18, "frequency": 4 },
              "earLeft": { "amplitude": 4, "frequency": 2.8 },
              "earRight": { "amplitude": -4, "frequency": 2.8, "phase": 0.5 },
              "scaleX": { "base": 1, "amplitude": 0.02, "frequency": 2.2 },
              "aura": 0.35, "eyes": "normal" },
    "error": { "appendage": { "base": -15 }, "eyes": "shock",
               "intro": { "kind": "shake", "durationMs": 400, "amplitude": 6, "rotate": 15 } }
  }
}
```

- `PetShape`：`{ "kind": "path", "d": "...", "fill": ..., "stroke": ..., "strokeWidth": n }` 或 `{ "kind": "ellipse", "cx", "cy", "rx", "ry", ... }`。
- 填充可用关键字 `bodyGradient` / `bodyInner` / `glass` / `eye` / `aura` / `none`，或固定色 `{ "color": "#fff", "opacity": 0.3 }`；颜色关键字让同一份造型跟随六种姿态配色。
- `themes` 与 `motion` 必须六种姿态齐全，缺一项导入会被拒绝并给出具体字段名。
- 触须的 `appendage.frequency` 是摆动速度（rad/s），尾巴的 `appendage` 是角度（度）；同一字段在两种造型下语义不同，由 `art.appendage.kind` 决定。

用户导入的宠物保存在 `localStorage` 的 `drami-pet.v1`（`activePetId` + `importedPets`），删除导入宠物时若它是主使用的，会回落到 `defaultPetId`。

## 验证

- `apps/workspace/src/domains/agent/pets/motion.test.ts`：两只宠物 × 六姿态 × 多时刻的帧都是有限数；完成跃起、异常抖动、静止帧、插值、触须路径。
- `apps/workspace/src/domains/agent/pets/registry.test.ts`：合法包通过并保留未知字段；schemaVersion/id/name/art/缺失姿态/重复 id 都被拒绝且报字段名；无法解析的导入只计数不销毁。
- `apps/workspace/src/domains/agent/lib/drami-pose.test.ts`：状态映射表、序列首尾环绕、收尾姿态判定。
- `apps/workspace/src/domains/agent/components/DramiMascot.test.tsx`：姿态/petId 输出、`working` 兼容、reduced-motion 与 `paused` 停在静止帧。
- `apps/workspace/src/domains/settings/components/DramiMotionPanel.test.tsx`：六姿态点击切换、上一个/下一个、自动轮播与关闭、三档尺寸、主用宠物切换、导入成功与失败提示。
- 质量门：`pnpm lint` / `pnpm format` / `pnpm test`（全量 306 文件 2113 项）/ `pnpm build` 均通过。

## 已知差异

- 官方 `AgentCoreMotionPanel` 没有宠物选择与导入，这两块是本项目按用户需求新增的。
- 未与官方 0.1.17 实例逐帧比对完成/异常姿态的时长与缓动曲线。
- 设置页轮播目前跟随官方 5.2s 间隔，页面隐藏时暂停；未做 IntersectionObserver 离屏暂停（看板外的宠物组件仍在跑 rAF）。
