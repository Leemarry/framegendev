/**
 * 画布内懒加载（导演台、全景等）的占位。
 *
 * 原先是「加载导演台…」这种文字提示，切换时会有一次生硬的文本跳变。
 * 改成淡入的呼吸方块 + 旋转描边：不出现文案，观感上是连续过渡。
 * `aria-label` 只给读屏，不产生可见文字。
 */
export function CanvasLoadingVeil() {
	return (
		<div
			role="status"
			aria-label="正在加载"
			className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-background/60 backdrop-blur-sm animate-in fade-in-0 duration-200"
		>
			<div className="relative grid size-16 place-items-center">
				<span className="absolute inset-0 rounded-2xl bg-primary/10 animate-pulse" />
				<span className="absolute inset-0 rounded-2xl border-2 border-primary/25 border-t-primary animate-spin [animation-duration:1.1s]" />
			</div>
		</div>
	);
}
