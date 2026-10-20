import { useEffect, useState } from "react";
import { cn } from "@/shared/lib/utils";
import { captureFilmstrip } from "../../lib/video-filmstrip";

/**
 * 一个片段自己的小胶片带。
 *
 * 多段截取时如果只有上方那条整段胶片，用户根本记不住「片段 2」到底是哪几秒，
 * 所以每一行右侧各带一条只覆盖本片段区间的缩略图。
 */
export function WorkflowVideoSegmentStrip({
	src,
	start,
	end,
	frames = 4,
	className,
}: {
	src: string;
	start: number;
	end: number;
	frames?: number;
	className?: string;
}) {
	const [images, setImages] = useState<string[]>([]);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		setImages([]);
		setFailed(false);
		if (!(end > start)) return;
		// 拖边界时会连续改 start/end：等手停下来再抽帧，别每次都开一个解码器。
		let dispose: () => void = () => {};
		const timer = window.setTimeout(() => {
			dispose = captureFilmstrip(
				src,
				{ count: frames, start, end, width: 96, height: 54 },
				(frame, index) =>
					setImages((current) => {
						const next = [...current];
						next[index] = frame;
						return next;
					}),
				() => setFailed(true),
			);
		}, 260);
		return () => {
			window.clearTimeout(timer);
			dispose();
		};
	}, [src, start, end, frames]);
	return (
		<div
			role="img"
			aria-label={`片段 ${start.toFixed(2)}–${end.toFixed(2)} 秒预览`}
			className={cn(
				"flex h-9 w-28 shrink-0 overflow-hidden rounded border border-border bg-muted",
				className,
			)}
		>
			{images.length === 0 ? (
				<span className="m-auto text-[10px] text-muted-foreground">{failed ? "无预览" : "…"}</span>
			) : (
				images.map((image, index) => (
					<img key={index} src={image} alt="" className="h-full min-w-0 flex-1 object-cover" />
				))
			)}
		</div>
	);
}
