/**
 * 把文本写入剪贴板。
 *
 * 浏览器不支持 Clipboard API（非安全上下文、老 WebView）时退回
 * execCommand，避免整条复制能力在桌面壳里静默失效。
 */
export const writeClipboardText = async (text: string) => {
	if (navigator.clipboard?.writeText) {
		await navigator.clipboard.writeText(text);
		return;
	}

	const textarea = document.createElement("textarea");
	textarea.value = text;
	textarea.setAttribute("readonly", "true");
	textarea.style.position = "fixed";
	textarea.style.left = "-9999px";
	document.body.appendChild(textarea);
	textarea.select();
	const copied = document.execCommand("copy");
	document.body.removeChild(textarea);
	if (!copied) throw new Error("当前浏览器不支持剪贴板写入。");
};
