import { useEffect, useState } from "react";

/** 已经解码过的图片地址：切回旧候选时直接复用，不必再等一次加载。 */
const decoded = new Set<string>();

/**
 * 稳定显示地址。
 *
 * 直接把 `<img src>` 换成下一个候选时，浏览器要等新图解码完才画出像素，
 * 中间那一帧是空的，看上去就是切换时闪一下。这里让旧地址一直留着，
 * 等新图准备好再换过去，于是切换表现为「瞬间替换」而不是「先白一下再出图」。
 *
 * 只处理图片：视频/音频的加载有各自的播放器兜底，用不上这套。
 */
export function useStableImageURL(url: string | undefined) {
	const [shown, setShown] = useState(url);
	useEffect(() => {
		if (url === shown) return;
		if (!url) {
			setShown(undefined);
			return;
		}
		// 之前没有画面（首次出图、空节点）：没有需要保护的内容，直接交给浏览器。
		if (!shown) {
			setShown(url);
			return;
		}
		if (decoded.has(url)) {
			setShown(url);
			return;
		}
		let cancelled = false;
		const swap = () => {
			if (cancelled) return;
			decoded.add(url);
			setShown(url);
		};
		const image = new Image();
		image.onload = swap;
		// 加载失败也换过去：让 alt/破图提示暴露问题，而不是永远停在上一张。
		image.onerror = swap;
		image.src = url;
		return () => {
			cancelled = true;
			image.onload = null;
			image.onerror = null;
		};
	}, [url, shown]);
	return shown;
}
