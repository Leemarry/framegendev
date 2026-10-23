/**
 * 六向坐标球 —— 上游视口角落那个可拖的三维取向指示器。
 *
 * 原来这里是六个「X+ / X- / Y+ …」按钮，功能对但样子不像。上游是一个立方体：
 * 六个面各代表一个视角，点哪个面就切过去，按住拖动则绕场景转。
 *
 * 分工没变：
 * - 本组件只管「点哪个面 → 哪个视角」「拖了多少 → 转多少度」；
 * - 相机怎么摆、距离怎么保持全归 `DirectorStageViewport`；
 * - `orientation` 由视口回报，所以球体朝向始终和真实相机一致。
 */

import { useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

export type AxisViewAxis = "x" | "y" | "z";

export interface DirectorAxisSwitcherProps {
	onSelect: (axis: AxisViewAxis, sign: 1 | -1) => void;
	/** 拖动坐标球时按度数请求转向；不传则只能点面。 */
	onOrbit?: (deltaXDeg: number, deltaYDeg: number) => void;
	/** 当前相机朝向（度），由视口回报。 */
	orientation?: { azimuthDeg: number; polarDeg: number };
}

/** 立方体半边长（px），必须和 CSS 里的 `--ds-axis-cube-half` 保持一致。 */
const half = 22;

/** 一个像素算多少度。压一点，小控件也能转得动。 */
const degreesPerPixel = 0.9;

interface CubeFace {
	key: string;
	axis: AxisViewAxis;
	sign: 1 | -1;
	label: string;
	/** 让这个面朝向观察者的变换。 */
	transform: string;
}

const faces: readonly CubeFace[] = [
	{ key: "z+", axis: "z", sign: 1, label: "Z+", transform: `translateZ(${half}px)` },
	{
		key: "z-",
		axis: "z",
		sign: -1,
		label: "Z-",
		transform: `rotateY(180deg) translateZ(${half}px)`,
	},
	{ key: "x+", axis: "x", sign: 1, label: "X+", transform: `rotateY(90deg) translateZ(${half}px)` },
	{
		key: "x-",
		axis: "x",
		sign: -1,
		label: "X-",
		transform: `rotateY(-90deg) translateZ(${half}px)`,
	},
	{ key: "y+", axis: "y", sign: 1, label: "Y+", transform: `rotateX(90deg) translateZ(${half}px)` },
	{
		key: "y-",
		axis: "y",
		sign: -1,
		label: "Y-",
		transform: `rotateX(-90deg) translateZ(${half}px)`,
	},
];

export const DirectorAxisSwitcher = ({
	onSelect,
	onOrbit,
	orientation,
}: DirectorAxisSwitcherProps) => {
	/** 上一次的指针位置；为空表示当前不是在拖。 */
	const dragRef = useRef<{ x: number; y: number } | null>(null);
	/** 累计拖动距离：松手时用它区分「点面」和「拖了一下」。 */
	const movedRef = useRef(0);

	const azimuth = orientation?.azimuthDeg ?? 0;
	const polar = orientation?.polarDeg ?? 90;

	const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (!onOrbit) return;
		dragRef.current = { x: event.clientX, y: event.clientY };
		movedRef.current = 0;
		event.currentTarget.setPointerCapture?.(event.pointerId);
	};

	const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
		const start = dragRef.current;
		if (!start || !onOrbit) return;
		const dx = event.clientX - start.x;
		const dy = event.clientY - start.y;
		if (dx === 0 && dy === 0) return;
		movedRef.current += Math.abs(dx) + Math.abs(dy);
		dragRef.current = { x: event.clientX, y: event.clientY };
		onOrbit(dx * degreesPerPixel, dy * degreesPerPixel);
	};

	const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
		dragRef.current = null;
		if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
	};

	return (
		<div
			className="ds-axis-cube"
			role="group"
			aria-label="坐标轴视角"
			onPointerDown={handlePointerDown}
			onPointerMove={handlePointerMove}
			onPointerUp={endDrag}
			onPointerCancel={endDrag}
		>
			<div
				className="ds-axis-cube-body"
				style={{
					// 俯仰角决定绕 X 的倾斜，方位角决定绕 Y 的偏航：
					// phi=90°（平视）时为 0°，phi=0（俯视）时正好翻出顶面。
					transform: `rotateX(${polar - 90}deg) rotateY(${-azimuth}deg)`,
				}}
			>
				{faces.map((face) => (
					<button
						key={face.key}
						type="button"
						className="ds-axis-face"
						aria-label={`切换到 ${face.label.slice(0, 1)} ${face.sign > 0 ? "正" : "反"}向视图`}
						title={`切换到 ${face.label.slice(0, 1)} ${face.sign > 0 ? "正" : "反"}向视图`}
						data-axis={face.axis}
						data-direction={face.axis + (face.sign > 0 ? "1" : "-1")}
						data-face={face.key}
						style={{ transform: face.transform }}
						onPointerDown={(event) => {
							// 面自己处理点击，不进入容器拖动；同时清掉上一次拖动累计。
							movedRef.current = 0;
							event.stopPropagation();
						}}
						onClick={() => {
							// 刚拖过就不算点击，避免松手时误切视角。
							if (movedRef.current > 6) return;
							onSelect(face.axis, face.sign);
						}}
					>
						{face.label}
					</button>
				))}
			</div>
		</div>
	);
};
