# 聚合 / 自定义供应商：视频模型导入规则（决定记录）

> 2026-10-25 更新：本文旧判定与 unknown 拦截结论保留作历史。当前导入和测试规则见末节“通用接入续作”。

> 日期：2026-10-24　状态：已定，待实现
> 相关：`services/server/internal/service/settings/custom_provider_operations.go:34`（DiscoverCustomModels）

## 已查明的断点（2026-10-24 补充）

`custom_provider_operations.go:73-80` 解析上游 `/v1/models` 时只取两个字段：

```go
Data []struct {
    ID          string `json:"id"`
    DisplayName string `json:"display_name"`
} `json:"data"`
```

随后 `result = append(result, DiscoveredCustomModel{ID: item.ID, Name: name})`。

**`category` / `capabilities` / `supported_endpoint_types` / `group_name` 全部被丢弃**，且 `DiscoveredCustomModel` 没有 kind 字段。

→ 这是「视频模型进不来」的真正原因：不是过滤，是根本没读。

注意：页面上「图片 · 4 个模型」的分类来自**聚合平台接入**的另一条代码路径，与自定义供应商无关。

### 因此实现必须覆盖四处

1. `DiscoveredCustomModel` 增加 `Kind string`（`json:"kind"`）
2. payload 增加 `Category` / `Capabilities` / `SupportedEndpointTypes` / `GroupName` 四个字段
3. 新增 `classifyDiscoveredKind(...)`：四字段 + 名字兜底，集中一处，常量注释指向本文档
4. 前端类型补 `kind`；候选列表按 kind 预选协议（视频默认视频协议）

## 背景

用户在「聚合平台接入」里配好了两个 API，界面显示「配置完整」，但视频模型下拉里选不到：

- `https://yf.token6688.com/v1` → 自动获取「图片 · 4 个模型」
- `https://www.lingdongapi.com/v1` → 自动获取「文本 / 图片 · 19 个模型」

上游实际有大量视频模型，但发现阶段被过滤掉，导致 `/generation/models` 里 22 个视频路由只有 1 个 `configured=true`。

## 判定规则（三种字段都认 + 名字兜底）

一个候选模型判定为 **video**，满足任意一条即可：

1. `category == "video"`
2. `capabilities` 含 `"video"`
3. `supported_endpoint_types` 含 `"video"`
4. 兜底：`group_name == "video"`
5. **名字兜底**（用户 2026-10-24 明确要求加）：id 小写后含下列任一关键词
   `video` / `kling` / `veo` / `sora` / `seedance` / `wan` / `pixverse` / `hailuo` / `cvk` / `vidu`

同理 image / audio / text 各自按字段判定，名字兜底只用于 video。

## 为什么加名字兜底

上游把视频模型标成 `category: "chat"` 的情况真实存在。用户贴的 token6688 返回里：

- `kling-v3`、`kling-v4`、`kling-avatar`、`kling-lip-sync`、`kling-v3-omni-cankao`
- `minimax-h3`、`minimax-hailuo-2-3`
- `pixverse-v6`、`pixverse-c1`
- `wan-2-6`、`wan-3-0`
- `happyhorse-1-1`
- `omni-flash-1-1`

这些 `category` 都是 `chat`，但名字/用途明显是视频。只认官方字段会全部漏掉。

## 已知代价

名字兜底可能误收个别非视频模型（例如 id 里带 `wan` 的文本模型）。可接受，因为：

- 误收只是多一个下拉选项，不会自动发起生成、不产生费用；
- 漏收会让用户「配了却用不了」，这是更严重的体验问题。

## 实现要求（下一轮）

1. 判定逻辑集中在一处函数里，**不要散落多个 if**；每个兜底关键词上方写注释说明来源（本文件第四节）。
2. 关键字列表用常量，附注释指向本文档。
3. 单元测试至少覆盖：
   - `category: video` → video
   - `supported_endpoint_types: [video]` → video
   - `category: chat` + id `kling-v3` → video（名字兜底）
   - `category: chat` + id `gpt-5.4` → 非 video（不误收）

## 附带的两个前端改动（同一批，独立提交）

- 自定义供应商弹窗：候选列表加搜索框（141 条无法浏览）
- 重新获取列表时清空勾选，**不得自动全选**（自动全选后一保存就是 141 条模型记录，等于写脏用户配置）

## 2026-10-25 参考图一致性修复记录

本节记录当前实现，覆盖上面的旧分析，不改变旧配置和任务数据。

- 路由参考能力现在分为 `supported`、`unsupported`、`unknown`。模型没有声明参考能力时，普通文生视频仍可提交；只要选了参考素材，提交前会明确阻止并提示补充配置，不能静默清空图片。
- `GenerationReferenceMedia` 和 `GenerationReferenceBinding` 可携带 `referenceName`。`@名称` 绑定按 asset id 或 URL 匹配，同名的多张图片全部保留；没有名称的手动素材保持普通 `reference`。
- `Wire.referenceRoleSource` 支持 `declared`、`mentionName`、`index`，`referenceRoleTemplate` 只允许数据占位符。需要名称但素材没有名称时，Core 直接报错。
- `requestTemplate` 是声明式数组模板，可生成 Seedance/可灵/MiniMax 所需的 `contents[]`/`content[]`。模板支持 prompt、image/video/audio、首帧、尾帧、嵌套路径、URL、Base64 和 MIME 字段，不执行脚本。
- 旧 `referenceUrls` 仍按图片兼容发送；有 typed media 时按 URL 去重。历史任务优先恢复 typed media，因此角色名称不会在历史面板中丢失。

GY 中转没有声明参考图能力时仍保持 `unknown`，不能因为模型名猜测支持。只有完成中转 Mock 或真实验证后，才在该供应商 JSON 中补 `maxReferenceImages`、角色来源和请求模板。

此段是 2026-10-25 早些时候的条件判断；用户随后提供了新的中转文档。当前 special 的配置依据、通用失败终态与可续查测试规则见 `E:/AI/AI视频统一/04-中转参考图与任务测试维护-2026-10-25.md`。已知图片输入不要求编造 `maxReferenceImages` 上限。

### 2026-10-25 GY promo 实测更新

前文的 GY unknown 结论仅适用于尚未核验的模型。seedance-2-0-promo 已完成一次带单张图片的真实模型级测试：提交、轮询、下载成功，返回 1,242,405 字节的 MP4。保存的 GY 定义已声明该模型图片输入，移除迁移误写的 maxReferenceImages: 0，配置 imagesField: images 和按序角色提示词；未填写未经证实的图片上限，其他 GY 模型仍为 unknown。路由 ID 和凭据保持不变。同名多图的普通 @名称 转换现保留所有图片编号。测试尚未证明四图输入或成片人物外貌一致；详情见 E:/AI/AI视频统一/GY-Seedance-promo-参考图实测-2026-10-25.md。

## 2026-10-30 category:"chat" 抢占判定导致出图出片模型混入文本列表

**症状**：「优化提示词」的模型下拉里出现 `cvk-2.5-480`、`sd-2.5-720-v3`、`满血-480p`、`minimax-h3-1`
等 17 个出图/出片模型，而真正的文本模型只有 `deepseek-v4.1-flash` 一个。

**根因**：`classifyDiscoveredKind` 的第一轮循环把 `{category}` 排在第一位，命中即 `return`。
聚合网关把出图出片模型挂在 `/v1/chat/completions` 下，于是 `category` 与
`capabilities` 都写成 `"chat"` / `["text"]`，函数在第一步就返回 `KindText`，
下面的视频名字兜底**永远执行不到**。

这违背了最初实现的设计意图，原注释写得很清楚：

> `"chat"/"text"` 不作为最终结论，因为上游会用它标记实际是视频的模型，交给名字兜底再判一次。

重构时这条意图丢了，而 `TestClassifyDiscoveredKind` 里的用例
（`category 显式 text 优先于视频名字兜底`、`category beats minimax H3 hint`）
把 bug 行为当成了契约固定下来。

**修法**（`custom_provider_discovery.go`）：

1. 第一轮只认**强信号** —— `image`/`video`/`audio` 这类描述产物的取值，命中即返回；
   `chat`/`text`/`llm`/`completion` 视为**弱信号**，跳过，交给名字兜底。
2. 强信号内部顺序固定 `category → capabilities → endpoint → group`。
   `group_name` 放最后：它是平台分组名，常被复用成 `image`/`audio` 这样的容器分类，
   可信度低于逐模型字段。
3. 名字兜底扩到图片：新增 `discoveryImageNameHints`（`sd-` / `sd2` / `stable-diffusion`
   / `sdxl` / `flux` / `dall-e` 等）与分辨率正则 `discoveryResolutionPattern`
   （`480p|720p|1080p|...`）。文本模型不会按分辨率命名，命中即说明是图像或视频；
   分不清二者时按图片处理。
4. 名字仍无结论时，弱文本信号才作为兜底证据，最后才是 `unknown`。

**存量数据**：只改判定函数不影响已保存的配置。17 条错误记录是发现阶段写进
`app_settings` 的，用户下拉读的是存量。因此在 `CustomProvider.normalized()`（每次读取
都会执行）挂 `repairDiscoveredModelKinds`：

- 只复核 `kind == "text"` 的模型 —— 其余类型是显式声明的产物类型，重新猜测只会改坏；
- 判定为 `unknown` 或仍是 `text` 时**保持原值**，不把不确定结果写回去；
- 改 `Kind` / `Protocol` / `ProtocolGroup` **以及 `Capabilities.Output`**；
- `id`、`MaxReferenceImages`、`Capabilities.Input` 等用户配置一律保留；
- 没有可修项时返回原切片，不做无谓分配。

### 第一次修复没生效，原因值得记住

只改 `Kind` 不够，实测重启后端后 17 个模型**仍然**是 text。真正的出口在
`custom.Definition.RuntimeModels()`（`packages/core/pkg/generation/custom/normalization.go:208`）：

```go
outputs := []generation.Kind{m.Kind}
if m.Capabilities != nil && len(m.Capabilities.Output) > 0 {
    outputs = m.Capabilities.Output   // ← 覆盖了 Kind
}
```

存量的 `capabilities.output` 里还写着 `["text"]`，于是路由永远按 text 展开。
**同步改写 `Capabilities.Output`（把 text 换成真实 kind）才真正生效。**
`Capabilities.Input` 不动：那是「模型能接受什么」，出图模型同样收文本提示词。

**实测**（2026-10-30，真实 `settings.db` 副本）：

```
https-www-lingdongapi-com  models=19  text=0     ← 修复前 text=17
kittyapi                   models=1   text=1     ← deepseek-v4.1-flash 正确保留
lk888 / local-comfyui-minimax-h3 / token6688image / yf-token6688-com  text=0
```

重启后端后 `/api/v1/generation/models` 的真实变化：

| kind | 修复前 | 修复后 |
| --- | --- | --- |
| text | 69 | 52 |
| video | 24 | 34 |
| image | 30 | 37 |

lingdongapi 19 个模型归为 9 video + 8 image + 2 image（原有 gpt-image 系），
「优化模型」下拉只剩 3 条真文本模型：`deepseek-v4-flash`、`deepseek-v4-pro`、
`deepseek-v4.1-flash`。

> 注意：改完必须**重启后端**。`go run` 不会热加载，截图里看到的脏列表就是旧进程返回的。

**已知代价**：`text-model-720p` 这类名字带分辨率的文本模型会被判成 image。与既有
名字兜底同一取舍 —— 多一个选项不会产生费用，漏收才会让人「配了却用不了」。

**为什么没加 DSH 执行器**：`textcompletion` 已有 `auto` / `route` / `codex` 三种执行器，
前端 `PromptOptimizeControl` 早就有「文本路由 ↔ Codex」切换，`executor:"codex"` 也
能传到后端。缺的是 DSH 后端实现（`CodexBackend` 是 `codex exec` 专用）。本轮只修
数据污染，不新增执行器 —— 否则「模型列表里混着出图模型」这个真问题会被新功能盖住。



普通用户在设置页填 API 根地址和密钥，获取 /models 后只勾选需要的模型。若上游没有声明参考能力，界面标“未验证”，仍可带参考素材尝试一次；若明确不支持，则阻止。模型名只辅助识别输出，不决定输入能力。

非标准协议由 API 文档生成同一份 provider.json：声明 baseURL、auth、models[]；先选合适的内置协议，差异写 requestOverride/resultOverride 或 requestTemplate。JSON 不够表达转换时，模型或协议组显式选择 scripted-http-v1，并放入 version:1 的 script.source；钩子只描述同源 GET/POST 请求及解析结果，不能自己联网，也不会收到 API Key。更新一家中转时修改其 JSON 后重新导入，无须新增厂商代码。提交后的脚本任务继续用提交时的无密钥快照轮询。

导入后逐模型测试。异步任务拿到 ID 后，只继续查询同一 ID；超时或 5xx 不自动再次付费提交。测试成功只说明所选操作的链路和产物可解析，不证明人物外貌一致。真实调用前核对中转自己的文档、参数和计费；不要把官方模型能力直接当成中转已支持的字段。

2026-11-02：批量图片与视频设置会列出未配置凭据或已停用的导入模型并提示前往模型接入；这些模型不能选作生成路由。目录对未配置状态可能省略 `configured`，界面以非 `true` 判断，并按声明的输出类型区分图片和视频。供应商标签与类型读取模型目录，不再把自定义供应商误显示为未知类型。
