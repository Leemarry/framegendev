/** 画幅比例的小方块图形，画布与聊天共用。 */
export function RatioShape({ value }: { value: string }) {
	const [width = 1, height = 1] = value.split(":").map(Number);
	const w = Number.isFinite(width) && width > 0 ? width : 1;
	const h = Number.isFinite(height) && height > 0 ? height : 1;
	return (
		<span
			aria-hidden="true"
			className="inline-block shrink-0 rounded-[2px] border border-current"
			style={{
				width: `${16 * Math.min(w / h, 1)}px`,
				height: `${16 * Math.min(h / w, 1)}px`,
			}}
		/>
	);
}
