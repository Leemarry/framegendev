# drama-plus · 短剧全流程包

一个包，三种入口，一条流水线。

## 三种入口

| 你给什么 | 它怎么走 |
| --- | --- |
| **一本小说** | 先问版权 → 每 20 章一批三栏拆解 → 分集 → 剧本 → 三册 → 分镜 → 出图 |
| **一个想法** | 13 问立项 → 立项书 + 三张清单 → 分集 → 剧本 → 同上 |
| **已有剧本** | 先评估能不能做/能不能爆 → 你点头的部分才改 → 补三册 → 分镜 → 出图 |

## 14 个技能

| 技能 | 管什么 |
| --- | --- |
| `drama-pipeline` | 判断入口、问齐参数、按序推进、每步报数 |
| `drama-bootstrap` | 只有想法时，13 问出立项书 |
| `drama-novel-adapter` | 小说改编，先问版权，分批拆解 |
| `drama-screenplay-writer` | 按统一格式契约写本集剧本 |
| `drama-script-doctor` | 已有剧本评估，没同意的字不动 |
| `drama-season-architect` | 全季结构和跨集状态 |
| `drama-hook-doctor` | 结尾钩子诊断 |
| `drama-entity-extract` | 抽角色/场景/道具三册，缺一类报错 |
| `drama-character-prompt` | 大头定妆照 + 无头三视图 + 细节条 |
| `drama-scene-prompt` | 空景、可抠图、机位光位 |
| `drama-prop-prompt` | 多角度 + 尺度参照 |
| `drama-storyboard-shot` | 一段一个 H2、按需单镜/多镜、连续性与真实 @ |
| `drama-emotion-performance` | 把情绪转成可见表演动作 |
| `drama-voice-director` | 角色声音档案、真实绑定、对白预算与口型分工 |

## 三条硬规矩

1. **角色设计板不是故事首帧**。本包默认板式为大头定妆照加无头身体视图；用于视频时明确是同一人的身份资料，按路由能力选择单人参考或场景首帧，不能把多个视图解释成多人。
2. **一个视频生成段一个 H2**。段内按叙事需要写单镜或多镜；H3 不产生独立视频资源，镜头写普通正文。
3. **提示词必须写进文档正文**。三方图像模型读不到技能，只读你提交的那段文字。

## 分镜听懂人话

| 你说 | 它落成 |
| --- | --- |
| 别切太碎 | 合并同场景相邻镜，单镜 ≥3 秒 |
| 从远慢慢拉到脸 | 运镜 `缓推`，景别 `全景→近景`，≥4 秒 |
| 脸定格 1.2 秒 | 该镜 ≥1.2 秒，动作末尾写 `定格1.2s` |
| 这里要有压迫感 | 仰拍/俯拍 + 近景 + 压暗 |

时长数字以格式契约为准，提交还须匹配当前路由支持的整数档位；不得凭“长镜理由”放宽。正文秒数不会自动修改表单或请求参数。

## 安装

在 设置 → 技能 里导入 `dist/drama-plus-1.5.0.zip`，或：

```bash
curl -X POST -F "file=@dist/drama-plus-1.5.0.zip;type=application/zip" \
  http://127.0.0.1:8090/api/v1/skills/import
```

导入后落在独立本地包 `drama-plus`。默认包原文保留；运行时按 manifest.runtime 优先使用 Plus 的同名能力和别名，内置 @、图片与视频提交能力继续复用。禁用 Plus 后恢复默认业务技能。

宿主必须包含本次 ZIP 原子导入、覆盖解析和动态 @ 索引代码；只向旧服务端导入 ZIP 无法修复宿主缺陷。宿主升级部署一次后，后续 ZIP 导入/更新的下一次技能读取直接生效，不必为换包重启；正在运行的生成任务不追溯改写。普通/会员的服务端权益自动分流尚未接入，当前为本地启用选择。

## 自检

包内 CLI 查格式、台词时间、逐镜人数与过肩身份、机位轴侧、相邻段状态，以及提供资源索引时的真实 @；
产品内置 `check_document` 当前主要负责 storyboard 结构。@ 引用的目标真实性必须结合资源索引反查，不能仅凭字符串检查通过。

## 格式事实源

所有技能共用 [references/format-contract.md](references/format-contract.md)。核心口径如下：

- 剧本：`##` 是场景；必须有 `动作：`、`台词：`；剧本单句台词 ≤35 字。
- 分镜：一个 H2 是一个视频生成段；段时长必须是 4–15 秒的整数，不能写 9.5 秒；普通镜头 2–5 秒，快切 0.5–1 秒。
- 分镜单镜台词建议 ≤14 字，并且必须满足台词估算时长不超过镜头时长。
- @ 引用必须能反查到真实文档和 section，不能只检查字符串存在。
- Markdown 用于人工编辑，CLI 在内存解析结构作校验；当前没有自动写入新的数据库字段，也没有接入网页生成按钮。

```bash
node bin/drama-check.mjs storyboard examples/good/storyboard.md
node bin/drama-check.mjs entities examples/good/characters.md examples/good/scenes.md examples/good/props.md
node bin/drama-check.mjs script examples/good/script.md
node bin/drama-check.mjs outline examples/good/outline.md
```

坏样例放在 `examples/bad/`，用来确认检查器真的能抓到问题。

## 许可

MIT。见 `NOTICE.md`。

## 1.3 连续性修复

- 新版分镜按 [格式契约](references/format-contract.md) 写画内/画外名单、机位与轴线、人物和道具起终点、参考用途。画幅/光线来自项目，不再强制竖屏或自动加伦勃朗光。
- 段时长、表单和任务参数三者核对；关闭时长开关不代表按提示词秒数生成。--request 只对照一个 H2 的当前项目任务快照，不臆测其他供应商参数名。
- source references 是唯一作者源；构建时按技能链接派生到 ZIP 的 skills/<name>/references，兼容现有导入器。CLI 与测试需解压运行，导入应用不会安装可执行脚本。
- 旧文档不会因升级技能自动重写；更新目标段时保留 section-id 和生成候选。新技能须重新加载才进入后续会话，旧会话已加载内容不会被追溯替换。

严格检查示例（resources 为项目 workspace/resources 返回的 JSON；包内示例索引只是测试数据）：

~~~bash
node bin/drama-check.mjs storyboard examples/good/continuity.md --production --resources examples/good/continuity-resources.json
node bin/drama-check.mjs storyboard 单段.md --production --resources resources.json --request task.json
node --test tests/*.test.mjs
node scripts/build-skillpack.mjs
~~~

离线通过仍需人工检查动作因果、真实图像绑定和成片；本包不会承诺模型绝不复制人物，也不会自行花费额度重生成。

## 1.4 声音与报告复核

新增 drama-voice-director：将基础声音身份、当句表演和实际音轨分开，按真实路由选择原生对白、独立配音或可用的口型流程。微表情改成有上下文的可选演法，补齐声画时序。

分镜审阅增加动作摘要与镜头正文对账、版本/资产隔离、场景拓扑、故事内文字与播放器 UI 区分。收到外部分析时核实证据，不照抄固定单镜、固定三张参考图或项目专用限制。

CLI 新增发声方式与画内关系、发声+额外停顿+独占动作预算检查；有可追溯实测记录时按实测安排，未登记时明确警告。它不能自动证明音色一致、动作语义正确或实际视频口型吻合。应用未新增人物声音数据库绑定，也未把 CLI 接入网页生成按钮；本包不会自动重写项目文档或生成媒体。
