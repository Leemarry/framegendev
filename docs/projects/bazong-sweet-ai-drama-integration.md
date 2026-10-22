# 霸总甜宠 AI 漫剧接入记录

本项目已把 `E:\Amireux\Documents\ChatGPT\漫剧\霸总甜宠AI漫剧` 接入当前 MediaGo Drama 开发工作区。运行中的 server 配置将工作区放在 `C:\Users\Amireux\mediago-drama-dev\workspace`，因此项目实际登记目录为：

`C:\Users\Amireux\mediago-drama-dev\workspace\projects\project-116e23a2d22502b9`

## 已接入内容

- 原始制作目录的 154 个文件完整复制到项目 `work/`，保留 60 集任务书、JSON/CSV 真源、角色与场景提示词、EP001 全套生产资料和空资产槽位。
- 工作台项目描述和创作简报已填写：AI 漫剧、现代都市甜宠、75—100 秒/集、9:16、静帧优先。
- 工作台当前扫描到 209 份 Markdown 文档。工作台为 Markdown 增加的 `id`、版本和 section 元数据是可逆管理元数据，正文内容保持不变。
- 新增 `work/03_分集制作/00_分集制作总览.md`、60 张 `EPxxx_制作卡.md`、EP001 剧本入口和 18 镜分镜时间线，让工作台按集显示时长、剧本、角色、场景、道具和分镜状态。\n- 新增 `work/05_资产登记/资产总览.md`，集中列出 7 名角色、6 组场景、6 个道具及其视觉状态。\n- 新增 `work/08_出图风格与Skill/`：风格决策、统一提示词标准、接入流水线和镜头级验收表。
- 新增项目技能包 `bazong-sweet-ai-drama`：5 个 Skill、7 个提示词、5 个分类，已启用并安装到当前开发 server 的本地技能包库。
- 技能包源文件位于项目 `library/prompt-pack/`，成品 `.mgpack` 位于 `library/霸总甜宠AI漫剧-视觉与出图工作包.mgpack`；放在 `library/` 是为了让 MediaGo 项目包导出时一并保留，避免被 Markdown 扫描器改写。

## 视觉结论

全剧统一使用“现代都市国漫半写实 + 干净深灰细线 + 电影柔光 + 低饱和都市色彩 + 轻微纸张肌理”。这个组合能同时保证成人角色比例、都市空间质感、竖屏近景可读性和跨镜头一致性。纯二次元大眼、真人摄影、3D 玩偶和厚重油画不适合本剧的合同/署名现实冲突，也更容易产生脸、手和年龄漂移。

具体灯光锚点：酒店夜雨使用左侧蓝灰窗光与右侧暖白灯；月灯书店和公寓使用木色与暖黄；总裁办公室使用冷灰玻璃与深木；公共外景使用中性城市光。金额、合同、手机、署名和字幕全部后期叠字。

## 可复验命令

在项目目录运行结构检查：

```powershell
python .\work\07_管理与检查\检查项目.py
```

在仓库根目录验证 `.mgpack`：

```powershell
go run ./packages/instructions/cmd/mediago-pack pack <项目目录>\library\prompt-pack -o <临时目录>\bazong.mgpack
```

当前 marketplace 策略可能拒绝未加密 `.mgpack` 的直接导入；这只影响发布包授权，不影响已经安装的本地技能包和项目文档。需要迁移时，优先导出 MediaGo 项目包，`library/prompt-pack/` 会随包保留。


