# 项目移动目录的安全约束（删除/归档/恢复）

范围：`services/server/internal/service/document/project_trash_files.go` 的 `moveDirectory`。

## 真实事故（2026-10-24，项目「重生」）

用户在界面上删除项目，后端返回 `internal error`，重试两次仍然失败。表面是「删除不了」，
实际已经**删掉了用户两份文档**。

根因链条：

1. `os.Rename(projectDir, trashDir)` 在 Windows 上失败——项目目录里有
   `.mediago-drama/agent-sessions/session-*.jsonl` 被活着的 `dsh-acp.exe` 进程占用。
2. 失败后走兜底分支：`copyDirectory` 先把整个目录**复制**到回收站（成功）。
3. 然后 `os.RemoveAll(source)` 删除原目录。`RemoveAll` 是**逐个文件删**，删到那个被占用的
   jsonl 时中断——此时原目录已经被删掉大半，但函数只是返回错误。
4. DB 里项目状态仍是 `active`，所以界面上项目还在，只是**文档少了**
   （`work/立项书 · ….md`、`work/逐集总表 · ….md` 以及 `document-history.git` 的多数对象）。
5. 每次重试又留下一份新的回收站副本，形成重复目录。

## 现在的约束

`moveDirectory` 只在**完整副本存在**之后才删源目录，并且：

- **逐文件删除**，不直接 `RemoveAll` 源目录；
- 任一文件删不掉，就把**已删掉的文件从副本还原回原位置**，再删掉副本，最后返回
  `ErrProjectFilesInUse`；
- 失败路径结束时，磁盘状态与操作前一致：源目录完整、回收站无残留。

调用方 `DeleteProject` 不再把这种情况当 500。

回归测试：`TestProjectTrashMoveRestoresSourceWhenFileCannotBeRemoved`
（`project_trash_files_test.go`），用 `removeFile` 注入删除失败，断言两份文档仍在原路径、
回收站目录为空。

## 删除项目前先自动释放会话（2026-11-02）

不再要求用户先去关聊天面板。`document.Service.trashProject` 在拿写锁**之前**调用
`projectSessionReleaser`（`app.go` 里装上的钩子），做两件事：

1. `chat.Service.CloseProjectAgentSessions(projectID)`：flush 并关闭该项目
   `.mediago-drama/agent-sessions/*.jsonl` 的**常驻 buffered writer**，同时丢弃该前缀下的
   `eventReadCursors` / `chatProjectionCache`（文件保留，恢复项目时会重新读）。
2. `agent.AgentRuntime.ReleaseProject(projectID)`：取消该项目所有非终态 run，并
   `CloseSessions` 掉常驻 ACP 进程（codex/opencode 的 resident process 以项目目录为 cwd）。

真正的占用者就是**服务端自己的 writer**：`agentEventWriter` 打开 jsonl 后一直不关，
Windows 上目录里有句柄就 `os.Rename` 失败（`Access is denied`），跟 dsh-acp 无关。
关闭之后同一目录可以正常 rename（回归测试
`TestCloseProjectAgentSessionsReleasesTheProjectDirectory`）。

搬目录走 `moveProjectDirToTrashWithRetry`：取消 run 后 ACP 子进程是异步退出的，句柄可能晚
几百毫秒才释放，所以对 `ErrProjectFilesInUse` 重试 3 次（150ms / 300ms）。彻底删除回收站里的
项目走 `permanentlyDeleteProject`，同样先释放。

仍失败时才返回 `ErrProjectFilesInUse`，`handlers/projects_list.go` 映射为
**409 + 「项目文件仍被其他进程占用，请稍后重试」**（不再让用户去关会话）。

## 使用与排查约定

- 删除/彻底删除项目会自动取消该项目的 Agent 运行并关闭会话记录句柄，不需要手动关面板。
- 仍出现 409 时，占用者通常是外部程序（编辑器、杀毒、同步盘）持有项目目录内的文件。
- 回收站里出现同一 `projectId` 的多份 `<stamp>-<projectId>-<name>` 目录 = 历史上发生过
  失败重试。DB 只引用其中一份（`trashProjectDir`），其余是垃圾，清理前要先确认哪一份内容最完整
  （失败副本可能比正式副本更全，因为源目录在半删过程中还在被写入）。
