import { openExternalUrl } from "@/shared/desktop/actions";

/**
 * 两个生成界面（`GenerationWorkspace` 独立页、`MediaGenerationWorkspace` 嵌入式面板）
 * 共用的运行时小工具。
 *
 * 为什么集中在这里
 * ----------------
 * 这四项此前在两个文件里逐字节各写了一遍：
 * `openDocumentationUrl`、`voicePreviewPlaybackBlockedMessage`、
 * `errorMessage`、`isPlaybackBlockedError`。
 * 两个界面职责不同（一个是整页、一个是可嵌对话框），不该为了这四行合并组件，
 * 但也不该各自维护一份副本——改一处漏一处的风险高于收益。
 *
 * 注意
 * ----
 * 这里**只**放两个界面都需要、且实现完全相同的东西。属于某个界面自己的逻辑
 * 不要往这里加，否则会变成第二个杂物间。
 */

/** 打开文档链接。包一层是为了让界面代码不直接依赖 desktop 动作模块。 */
export const openDocumentationUrl = async (url: string) => {
	await openExternalUrl(url);
};

/** 浏览器拦截自动播放时给用户的提示；两处语音试听共用同一句。 */
export const voicePreviewPlaybackBlockedMessage = "浏览器拦截了自动播放，请再点一次播放。";

/**
 * 从任意抛出物里取错误消息。
 * 取不到时返回空串而不是兜底文案——调用方自己决定显示什么，
 * 避免这里塞一句和上下文不符的通用错误。
 */
export const errorMessage = (err: unknown) =>
	err && typeof err === "object" && "message" in err
		? String((err as { message?: unknown }).message || "")
		: "";

/**
 * 判断是否是「自动播放被浏览器拦截」。
 * 必须同时处理 DOMException 实例和跨 realm 的普通对象，
 * 否则 iframe / worker 里抛出的同类错误会漏判，导致提示语错成通用失败。
 */
export const isPlaybackBlockedError = (err: unknown) =>
	err instanceof DOMException
		? err.name === "NotAllowedError"
		: err && typeof err === "object" && "name" in err
			? String((err as { name?: unknown }).name || "") === "NotAllowedError"
			: false;
