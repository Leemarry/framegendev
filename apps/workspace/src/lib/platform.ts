/**
 * 运行平台判断的唯一事实源。
 *
 * 只服务于「显示哪个键帽」这类文案和入口样式，不参与业务分支：
 * 桌面端以主进程上报的平台为准，浏览器退回 UA 嗅探。
 */
const platformSignal = `${window.navigator.platform} ${window.navigator.userAgent}`;

export const isMacPlatform =
	window.mediagoDesktop?.platform === "darwin" ||
	/\b(Mac|iPhone|iPad|iPod)\b/i.test(platformSignal);

/**
 * 主修饰键键帽：macOS 是 ⌘（Command），其他平台是 Ctrl。
 *
 * 官方 canvasShortcuts 的 primaryModifier 也是这个规则；快捷键文案只显示当前平台
 * 的那一个，不写「Ctrl / ⌘」，免得 Windows 用户不认识 ⌘。
 */
export const primaryModifier = isMacPlatform ? "⌘" : "Ctrl";
