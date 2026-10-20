import { useRef } from "react";
import { cn } from "@/shared/lib/utils";

/**
 * 太阳方位盘：拖动圆点同时调方位角与高度角。
 *
 * 数字输入调光很别扭——用户想看的是「影子往哪边倒」。盘面从中心到边缘对应
 * 高度 90°→0°，绕圈对应方位；负高度（地平线以下）仍需数字输入，所以这里
 * 只负责 0°–90°，超出范围由旁边的数字框兜住。
 */
export function DirectorSunDial({
	azimuth,
	elevation,
	disabled,
	onChange,
}: {
	azimuth: number;
	elevation: number;
	disabled?: boolean;
	onChange: (azimuth: number, elevation: number) => void;
}) {
	const pad = useRef<HTMLDivElement>(null);
	const radius = Math.max(0, Math.min(1, 1 - Math.max(0, elevation) / 90));
	const angle = (azimuth * Math.PI) / 180;
	const left = 50 + Math.sin(angle) * radius * 50;
	const top = 50 - Math.cos(angle) * radius * 50;
	const drag = (clientX: number, clientY: number) => {
		const rect = pad.current?.getBoundingClientRect();
		if (!rect) return;
		const dx = (clientX - rect.left - rect.width / 2) / (rect.width / 2);
		const dy = (clientY - rect.top - rect.height / 2) / (rect.height / 2);
		const distance = Math.min(1, Math.hypot(dx, dy));
		onChange(Math.round((Math.atan2(dx, -dy) * 180) / Math.PI), Math.round((1 - distance) * 90));
	};
	return (
		<div
			ref={pad}
			role="slider"
			tabIndex={disabled ? -1 : 0}
			aria-label="太阳方位盘"
			aria-disabled={disabled}
			aria-valuetext={`方位 ${azimuth}°，高度 ${elevation}°`}
			aria-valuemin={-180}
			aria-valuemax={180}
			aria-valuenow={azimuth}
			className={cn(
				"relative size-24 shrink-0 touch-none rounded-full border border-border bg-muted outline-none",
				"focus-visible:ring-2 focus-visible:ring-primary",
				disabled ? "opacity-50" : "cursor-crosshair",
			)}
			onPointerDown={(event) => {
				if (disabled) return;
				event.currentTarget.setPointerCapture(event.pointerId);
				drag(event.clientX, event.clientY);
			}}
			onPointerMove={(event) => {
				if (disabled || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
				drag(event.clientX, event.clientY);
			}}
			onPointerUp={(event) => {
				if (event.currentTarget.hasPointerCapture(event.pointerId))
					event.currentTarget.releasePointerCapture(event.pointerId);
			}}
			onKeyDown={(event) => {
				if (disabled) return;
				const step = event.shiftKey ? 15 : 1;
				const moves: Record<string, [number, number]> = {
					ArrowLeft: [-step, 0],
					ArrowRight: [step, 0],
					ArrowUp: [0, step],
					ArrowDown: [0, -step],
				};
				const move = moves[event.key];
				if (!move) return;
				event.preventDefault();
				onChange(
					Math.max(-180, Math.min(180, azimuth + move[0])),
					Math.max(0, Math.min(90, elevation + move[1])),
				);
			}}
		>
			<span className="pointer-events-none absolute inset-x-0 top-1 text-center text-[10px] text-muted-foreground">
				后
			</span>
			<span className="pointer-events-none absolute inset-x-0 bottom-1 text-center text-[10px] text-muted-foreground">
				前
			</span>
			<span
				className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary shadow"
				style={{ left: `${left}%`, top: `${top}%` }}
			/>
		</div>
	);
}
