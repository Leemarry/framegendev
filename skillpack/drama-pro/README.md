# drama-pro · 短剧生产专业包

8 个自包含技能 + 33 道可机检质量门，用于 AI 短剧／漫剧的完整生产链：
**立项 → 改编 → 全季结构 → 钩子 → 抽取三册 → 设定集 → 分镜 → 流水线编排**。

> 设计原则：**判据写死在门里，不靠模型自觉。**
> 每个技能都能单独拷走使用，不依赖本包的其他技能，也不依赖本仓库。

## 一、包里有什么

```
drama-pro/
├── VERSION                    1.0.0
├── manifest.json              机器可读索引（技能 / 门 / 运行时）
├── README.md                  本文件
├── NOTICE.md                  判据来源与许可
├── skills/
│   ├── drama-bootstrap/           立项引导（没有剧本时从这里开始）
│   ├── drama-novel-adapter/       小说 / 聊天 → 分集 → 剧本
│   ├── drama-season-architect/    四层反派 + 伏笔账 + 分集地图 + 集间交接
│   ├── drama-hook-doctor/         八类钩子 + 强度三问 + 叠加去重
│   ├── drama-entity-extract/      角色 / 场景 / 道具抽取（强制三类计数）
│   ├── drama-asset-bible/         可出图的设定集（音色 / 空景 / 状态变体）
│   ├── drama-storyboard-director/ 节拍认领 + 五维衔接 + 禁止段界
│   └── drama-pipeline/            全流程编排（分支询问 / 逐环节报数）
├── gates/
│   ├── script.gates.json      剧本 7 道
│   ├── storyboard.gates.json  分镜 9 道
│   ├── outline.gates.json     大纲 12 道
│   └── entity.gates.json      实体 5 道
├── bin/drama-gate.mjs         零依赖 CLI
└── examples/
    ├── good/                  全部通过的正例（33/33）
    └── bad/                   故意违规的反例（25 处失败，可定位）
```

## 二、安装

### Claude Code

```bash
unzip drama-pro-1.0.0.zip -d /tmp/drama-pro
cp -r /tmp/drama-pro/drama-pro/skills/* ~/.claude/skills/
```

### Codex

```bash
cp -r /tmp/drama-pro/drama-pro/skills/* ./.codex/skills/
```

### MediaGo Drama（本产品）

技能页 →「导入技能包」→ 选 zip。导入后直接在聊天框输入 `/` 就能看到 8 个 `drama-*` 技能。

## 三、跑一次质量门

```bash
cd drama-pro

# 看有哪些门
node bin/drama-gate.mjs list

# 校验（exit 1 = 有失败，可直接进 CI）
node bin/drama-gate.mjs validate examples/good/script.json
node bin/drama-gate.mjs validate examples/good/storyboard.json examples/good/script.json

# 只诊断，不拦（适合草稿期）
node bin/drama-gate.mjs checkup examples/bad/script.json

# 统计哪道门最常响
node bin/drama-gate.mjs stats
```

退出码：`0` 全过 / `1` 有 error 级失败 / `2` 输入非法。

## 四、文档格式

CLI 读 JSON，用 `kind` 字段声明类型：

| kind | 用于 | 关键字段 |
| --- | --- | --- |
| `script` | 剧本 | `episodes[].scenes[].beats[]`（`kind: action\|line`） |
| `storyboard` | 分镜 | `episodes[].segments[].cuts[]`（`beats: [起,止]`） |
| `outline` | 大纲 | `characters[].tier` / `beats[].episode` / `episodes[]` |
| `entities` | 三册 | `characters/scenes/props[]` |

完整样例见 `examples/good/`。**分镜校验建议带上剧本**，否则 `coverage`、`dialogue-fit`、`refs`、`ep-duration` 四道门会跳过。

## 五、八个技能怎么配合

```
drama-bootstrap              没有剧本时：一次问完 → 立项书 → 三张清单
        ↓
drama-novel-adapter          小说/聊天 → 分集梗概 → 逐集剧本
        ↕
drama-season-architect       全季骨架：四层反派 / 伏笔账 / 分集地图
drama-hook-doctor            每集钩子诊断与改写
        ↓
drama-entity-extract         剧本 → 角色 / 场景 / 道具（三类计数）
        ↓
drama-asset-bible            三册 → 可出图设定集
        ↓
drama-storyboard-director    剧本 → 分镜（节拍认领 + 五维衔接）
        ↓
drama-pipeline               编排全流程（写→抽→图→分镜→片）
```

**注意**：每个技能都能独立使用。上面的箭头是推荐顺序，不是硬依赖。

## 六、这个包解决的四个具体问题

| 问题 | 这个包怎么解决 |
| --- | --- |
| 没有剧本时不知道怎么开始 | `drama-bootstrap` 一次问完 13 项，直接出立项书 |
| 镜头 1 到镜头 2 接不上 | `drama-storyboard-director` 的节拍认领 + 五维衔接 + 禁止段界，`coverage` 门可机检 |
| 反派升不上去、写到后面没牌 | `drama-season-architect` 四层反派 + 伏笔账 + 集间交接 |
| 生成了剧本但少了角色/场景 | `drama-entity-extract` 强制三类计数，`category-count` 门为 0 直接失败 |

## 七、自定义

门的判据都在 `gates/*.json`，改 `params` 即可，无需改代码：

```json
{ "id": "line-length", "check": "maxLineChars", "params": { "max": 42 } }
```

`check` 必须是 CLI 里已实现的函数名（见 `bin/drama-gate.mjs` 的 `CHECKS`）。写错会在校验时报「引用了未知 check」，不会静默通过。

## 八、许可

MIT。判据来源见 `NOTICE.md`。
