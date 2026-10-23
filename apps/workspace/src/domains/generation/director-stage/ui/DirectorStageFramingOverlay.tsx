/**
 * 取景辅助 —— 遮罩 + 画幅框 + 三分构图线。
 *
 * 纯装饰层：`pointer-events-none`，不吃鼠标事件，不参与 three 渲染。
 * 画幅只画框，不裁画面 —— 真正出图的比例由导出参数决定（见 `directorVideoExport`）。
 *
 * 对齐上游 `.viewport-aspect-overlay` 三层结构：
 * 1. 遮罩 `.ds-aspect-veil`：铺满视口，做 `backdrop-filter: blur(22px)` + 压暗，
 *    再用 `mask-composite: exclude` 把画幅那一块挖空——所以是「框外模糊压暗、框内原样」，
 *    这正是上游的观感。挖洞位置必须知道画幅框相对视口的偏移，这里用 `getBoundingClientRect`
 *    量一次，并跟随尺寸变化重算（转成 veil 的 padding，content-box 就是那个洞）。
 * 2. 画幅框 `.ds-aspect-frame`：只有描边。
 * 3. 三分线：交给 `guides`。
 *
 * 兼容性：不支持 `mask-composite` 的浏览器不让 veil 生效（见 CSS 的 `@supports`），
 * 退回「画幅框用 `box-shadow` 大扩散压暗」的老办法，绝不出现「整个视口被盖住」。
 */

import { useLayoutEffect, useRef, useState } from "react";

export interface DirectorStageFramingOverlayProps {
	/** 宽高比；`null` 表示「自动」，此时不画框。 */
	aspect: number | null;
	/** 是否画三分线。 */
	guides: boolean;
}

/** 画幅框相对视口四条边的距离，直接当 veil 的 padding 用。 */
interface HoleInsets {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

export const DirectorStageFramingOverlay = ({
	aspect,
	guides,
}: DirectorStageFramingOverlayProps) => {
	const overlayRef = useRef<HTMLDivElement | null>(null);
	const fitRef = useRef<HTMLDivElement | null>(null);
	const [frame, setFrame] = useState<{
		left: number;
		top: number;
		width: number;
		height: number;
	} | null>(null);
	const [hole, setHole] = useState<HoleInsets | null>(null);

	// 画幅比例变了、容器尺寸变了都要重量；量不到就不挂 veil（退回 box-shadow 方案）。
	useLayoutEffect(() => {
		const overlay = overlayRef.current;
		const fit = fitRef.current;
		if (!overlay || !fit || aspect === null) return;

		const measure = () => {
			const outer = overlay.getBoundingClientRect();
			const available = fit.getBoundingClientRect();
			const width = Math.min(available.width, available.height * aspect);
			const height = width / aspect;
			const left = available.left - outer.left + (available.width - width) / 2;
			const top = available.top - outer.top + (available.height - height) / 2;
			if (outer.width === 0 || outer.height === 0) return;
			setFrame({ left, top, width, height });
			setHole({
				top,
				left,
				right: outer.width - left - width,
				bottom: outer.height - top - height,
			});
		};

		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(overlay);
		observer.observe(fit);
		return () => observer.disconnect();
	}, [aspect]);

	if (aspect === null) return null;
	return (
		<div ref={overlayRef} className="ds-aspect-overlay">
			<div ref={fitRef} className="ds-aspect-fit" aria-hidden="true" />
			{hole ? (
				<div
					className="ds-aspect-veil"
					aria-hidden="true"
					style={{
						paddingTop: `${hole.top}px`,
						paddingRight: `${hole.right}px`,
						paddingBottom: `${hole.bottom}px`,
						paddingLeft: `${hole.left}px`,
					}}
				/>
			) : null}
			<div
				className="ds-aspect-frame"
				aria-label="视口画幅框"
				style={frame ? { ...frame, aspectRatio: String(aspect) } : { visibility: "hidden" }}
			>
				{guides ? (
					<>
						<span className="ds-aspect-guide ds-aspect-guide-v" style={{ left: "33.333%" }} />
						<span className="ds-aspect-guide ds-aspect-guide-v" style={{ left: "66.667%" }} />
						<span className="ds-aspect-guide ds-aspect-guide-h" style={{ top: "33.333%" }} />
						<span className="ds-aspect-guide ds-aspect-guide-h" style={{ top: "66.667%" }} />
					</>
				) : null}
			</div>
		</div>
	);
};
