---
name: drama-screenplay-writer
title: 剧本写作（Plus 格式契约）
description: 在 Plus 流程中创建或编辑 screenplay 类型文档、将已确认剧情或小说章节整理成单集剧本时使用。
group: 写作
document_category: screenplay
---
# 剧本写作

[格式契约](../../references/format-contract.md) 是场次、台词和数字的唯一事实源。保留用户已确认的事件、人物关系、说话人和原文台词；不借格式修复改写剧情。

1. 先读本集来源和已确认设定；已有剧本不重复立项。只有想法时调用 drama-bootstrap，小说改编调用 drama-novel-adapter，诊断旧稿调用 drama-script-doctor。
2. 一集一文档；按契约 H2 场次与场景、出场、动作、台词字段组织。动作可拍、空间和持物变化有因果；不在剧本混入摄影机指令。
3. 台词逐字保持。超出契约只沿语义边界拆句并保留顺序；不能凭统一字速删对白。画外音、内心独白与实际发声明确归属。
4. 复用真实资源；加载 auto-mention-resolver 获取索引。不要求图片先生成。三册未创建时先完成可确定的剧本文本，随后通过 drama-entity-extract 建册，刷新索引补引用。
5. 保存时保留旧 section-id、用户正文和候选，按已授权范围修改。汇报实际完成的场次、未决来源和下一阶段，不伪称视频已制作。
