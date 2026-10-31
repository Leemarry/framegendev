# DSH 会话历史：在哪、怎么读、怎么清

排查本项目的 DSH 相关问题时（尤其 dsh-acp 自检、provider 回退），经常需要知道某个会话当时到底
发了什么 prompt、用了哪家 provider。本文记录 `~/.dsh` 的会话存储结构、直接读盘的方法，以及清理
旧会话而不弄坏索引的做法。

结论先行：**会话是文件不是数据库**，可以直接读；但它是**多帧 zstd**，普通解压只能拿到第一帧。

## 存储结构

```
~/.dsh/
├── sessions/
│   └── <把 cwd 斜杠换成 - 的工作区名>/
│       └── session-<uuid>/
│           └── session.v4.jsonl.zstd      # 一个会话一个目录
├── storages/
│   └── workspace.json                     # 唯一的会话索引
├── attachments/                           # 附件（图片等），按 asset id 存
└── .credentials.yaml                      # 凭据（明文 refs + 明文值）
```

实测规模（2026-10-30 本机）：`sessions` 356 个会话 / 233.2 MB，`attachments` 517 个文件 / 180.7 MB，
其中 `--E-AI-framegendev--` 一个工作区就占 189.2 MB。

### 没有数据库

`~/.dsh` 下没有 sqlite/mdb 之类的库，`storages/workspace.json` 是 JSON 文件，结构是：

```json
{
  "unit": {},
  "global": {
    "initialized": true,
    "defaultWorkspaceId": "...",
    "workspaceIds": ["..."],
    "archivedSessionIds": ["session-..."],
    "pinnedSessionIds": ["session-..."]
  },
  "tables": {
    "workspaces": {
      "<workspaceId>": {
        "path": "E:\\AI\\framegendev",
        "title": "framegendev",
        "sessionIds": ["session-..."],
        "createdAt": "...", "updatedAt": "..."
      }
    }
  }
}
```

**同一个 session id 出现在三处**：`tables.workspaces[*].sessionIds`、`global.archivedSessionIds`、
`global.pinnedSessionIds`。删会话时三处都要同步，否则 UI 会列出打不开的条目。

## 为什么普通解压读不全

`session.v4.jsonl.zstd` 是由**多个 zstd 帧拼接**而成，每次追加写一帧。Node 的
`zstdDecompressSync` 只解第一帧就停，实测 16 MB 的会话只能拿到 199 字节。必须按块头遍历帧边界：

```
帧 = magic(4) | frame_header(1) | [window_desc] | [dict_id] | [content_size] | blocks | [checksum]
块头 3 字节：bit0=last, bit1-2=type(RLE 只占 1 字节), bit3+=size
```

实测一个 16,164,752 字节的会话共 **9813 帧**，逐帧遍历后恰好消费完，说明遍历逻辑正确。

### 记录格式

每行一个 JSON，统一是 `{type, seq, time, data}`，正文按 type 取：

| type | 正文位置 | 说明 |
| --- | --- | --- |
| `session` | `id` / `cwd` / `createdAt` | 首行元数据，注意这几个字段在顶层不在 `data` |
| `user/message` / `assistant/message` / `system/message` | `data.message.content[]` 或 `data.content[]` | 内容块数组，`type:"text"` 是正文，另有 `reasoning` / `tool-call` / `tool-result` |
| `request/context` | `data.provider` / `data.model` | 这一轮实际用的 route，排查 provider 问题看这里 |
| `session/title` | `data.title` | 会话标题 |

## 工具

两个脚本，都在 `scripts/dev/`，只读 `~/.dsh`，不写。

### 读会话：`dsh-session.mjs`

```bash
node scripts/dev/dsh-session.mjs list                       # 全部会话，按时间倒序
node scripts/dev/dsh-session.mjs list --workspace framegendev
node scripts/dev/dsh-session.mjs read session-1ca9776d      # 按 id 前缀
node scripts/dev/dsh-session.mjs read <path/to/session.v4.jsonl.zstd>
node scripts/dev/dsh-session.mjs grep "SUB2API_API_KEY" --workspace framegendev
```

`read` 输出形如 `23:41:30 user/message: …`，超过 400 字截断；`grep` 跨会话搜内容，
命中行带 `session-id#序号` 便于回查。`DSH_HOME` 环境变量可指向别的 DSH 目录。

### 清会话：`dsh-session-prune.mjs`

```bash
node scripts/dev/dsh-session-prune.mjs --older-than 14                    # 演练
node scripts/dev/dsh-session-prune.mjs --older-than 14 --apply            # 真删
node scripts/dev/dsh-session-prune.mjs --keep-latest 3 --older-than 30 --apply
node scripts/dev/dsh-session-prune.mjs --workspace framegendev --older-than 7 --apply
```

安全设计（每条都实测过）：

| 保护 | 行为 |
| --- | --- |
| 默认演练 | 不加 `--apply` 只打印候选，不动文件 |
| 置顶保护 | `pinnedSessionIds` 里的会话永不删除 |
| 最近保留 | `--keep-latest N` 保住最新 N 个，避免删掉正在看的那个 |
| 路径校验 | 删除前确认目录在 `~/.dsh/sessions` 内，防止误删 |
| 索引备份 | 改写 `workspace.json` 前先写 `.before-prune-<ts>.bak` |
| 阻止并发 | DeepSeek Harness 在运行时**拒绝执行**，因为应用把索引缓存在内存里，会覆盖或弄坏 |
| 索引同步 | 删除后从三处 id 列表里一并移除 |

**必须先完全退出 DeepSeek Harness 再 `--apply`**，否则脚本会直接报错退出。这是刻意的：
索引文件被运行中的应用覆盖导致"删了还在"或视图错乱，比不删更麻烦。

### 验证方式

删除逻辑用 `%TEMP%` 下的沙箱验证（造 3 个假会话 + 假索引，`DSH_HOME` 指过去）：
置顶项被跳过、旧的被删、新的保留、索引三处同步更新、备份生成，全部符合预期。
真实数据从头到尾未被改写——验证后确认 356 个会话、索引 80/2 条不变，且无任何 `.bak` 残留。

## 踩过的坑

1. **目录是三层不是两层**：`sessions/<工作区>/<sessionId>/session.v4.jsonl.zstd`。
   按两层扫会一个都找不到（`list` 最初返回空就是栽在这）。
2. **`zstdDecompressSync` 只解第一帧**，不做帧遍历就以为文件损坏。
3. **PowerShell `Set-Content` 会写 BOM**，JSON 夹具因此 `Unexpected token '﻿'`。
   写 JSON 一律用 `[System.IO.File]::WriteAllText(path, text, UTF8Encoding($false))`。
4. **管道捕获 stderr 会让退出码显示成 1**：`node ... 2>&1 | Out-String` 下
   `$LASTEXITCODE` 反映的是管道状态。用 `> $null 2>$null` 单独取退出码才准。
5. **`describe` 一开始什么都读不出来**：记录是 `{type, data:{message:{content:[]}}}`，
   不是扁平 `{role, text}`，按扁平猜只能拿到空字符串。

## 相关文件

- 会话格式（DSH 内部）：`C:\Users\Amireux\AppData\Local\Programs\DeepSeek Harness\resources\app.asar\dsh\`
- provider 回退与自检背景：[DSH Agent 后端](dsh-agent-backend.md)
