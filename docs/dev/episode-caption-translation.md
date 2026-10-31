# 字幕自动翻译

日期：2026-10-28

## 范围

剪辑工作台字幕区新增“翻译字幕”：以当前字幕轨为源，选择目标语言后调用已配置的文本模型，生成一条独立的目标语言字幕轨。翻译只新增轨道，不覆盖原文；新轨保留源轨的时间、样式、状态和语言标记，并写入目标语言标记。

## 交互流程

1. 在字幕区选择一条字幕轨，确认“译为”目标语言（中文/英文/日文/韩文/西班牙文/法文）。
2. 点击“翻译字幕”；前端收集当前轨中非空字幕的 `id` 和文本，生成严格 JSON 提示词。
3. 调用 `POST /api/v1/generation/text/complete`，服务端复用现有 `GenerationService.CompleteText`，不创建生成任务、不写生成历史。
4. 解析模型返回的 `{"id","text"}` 数组，校验 id 完整、无重复、无未知项、译文非空。
5. 用 `duplicateCaptionTrack` 复制源轨，把译文写入副本对应字幕，设置目标语言，自动选中新轨并进入现有撤销栈；自动保存由工作台统一处理。
6. 翻译期间若源轨字幕被修改，拒绝应用结果并提示重试，避免旧请求覆盖新编辑。

## 提示词与解析

`apps/workspace/src/domains/episode/lib/caption-translation.ts`：

- 源语言取字幕轨 `language`；没有标记时提示词写“自动识别”，不伪造检测结果。
- 系统指令要求保留语气、专有名词、数字和换行，不合并/拆分/删除字幕，只输出 JSON 数组。
- 单次最多 120 条字幕，提示词最多约 20KB（服务端上限 24KB）；超出时要求分批。
- 支持裸 JSON、Markdown fenced JSON 和 `{"translations":[...]}` 包装；缺项、重复、未知 id、空译文均拒绝应用。

## 服务端接口

`POST /api/v1/generation/text/complete`：

```json
{
  "prompt": "源语言：中文\n目标语言：英文\n...",
  "systemInstruction": "你是专业影视字幕翻译..."
}
```

返回：

```json
{ "text": "[{\"id\":\"caption-1\",\"text\":\"Hello\"}]" }
```

- handler 限制 prompt 24KB、systemInstruction 4KB；空 prompt 返回 400。
- 模型未配置或调用失败返回 502，并提示先在设置中配置文本模型；不伪造翻译成功。
- 该接口是非持久化通用文本补全，只供本地工作台工具使用；不落生成任务、不写历史、不计生成任务状态。
- 请求路由在 `services/server/internal/http/routes/routes.go`，handler 在 `services/server/internal/http/handlers/generation_text.go`。

## 限制

- 依赖用户已配置可用的文本模型（或可用的 Codex 文本后端）；没有模型时不能翻译。
- 当前是整轨一次翻译，不支持逐条重试、术语表、翻译记忆或人工校对的 diff 视图。
- 不自动检测源语言；没有语言标记时由模型自行识别。
- 目标语言选项是固定列表，不支持自定义语言。
- 自动翻译结果仍是模型输出，用户需要自行校对专有名词和语气。

## 验证

- `caption-translation.test.ts`：4 条通过，覆盖提示词、裸/fenced/包装 JSON、缺项/未知/重复/空译文和上限。
- `EpisodeNLEWorkbench.test.tsx`：34 条通过；新增目标语言翻译后保存，断言新轨语言、四条译文和源轨不变。
- Go `internal/http/handlers`：新增 3 条测试，覆盖成功、空 prompt 和模型失败。
- episode 域全量：29 个文件 / 186 条测试通过。
- `pnpm exec tsc -b`、`pnpm lint`、`pnpm format`、`pnpm build` 通过；`go test ./internal/http/handlers`、`go build ./...` 通过。

## 相关文件

- `apps/workspace/src/domains/episode/lib/caption-translation.ts`
- `apps/workspace/src/domains/episode/lib/caption-translation.test.ts`
- `apps/workspace/src/domains/episode/api/caption-translation.ts`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.tsx`
- `apps/workspace/src/domains/episode/components/EpisodeNLEWorkbench.test.tsx`
- `services/server/internal/http/handlers/generation_text.go`
- `services/server/internal/http/handlers/generation_text_test.go`
- `services/server/internal/http/dto/generation_text.go`
- `services/server/internal/http/routes/routes.go`
- `docs/parity/GAP.md`
