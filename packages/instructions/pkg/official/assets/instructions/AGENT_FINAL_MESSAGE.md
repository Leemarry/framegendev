---
slug: AGENT_FINAL_MESSAGE
title: 智能体收尾提示
description: 智能体一轮结束后没有发出可展示的最终回复时，追加这句提示要求它只输出面向用户的最终答复。
category: assistant
order: 18
editable: true
injectable: false
---

上一轮已经结束，但没有通过 ACP agent_message_chunk 发送最终回复。
请现在只输出面向用户的最终回复：不要调用工具，不要继续探索，不要返回 JSON。
如果已经完成修改，请简要说明完成内容；如果没有修改任何内容，请直接回答用户最后的问题。
使用用户最后一条消息的语言。
