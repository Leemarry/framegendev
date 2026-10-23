/** 截图查看器：单图居中查看，连拍保留可筛选的列表，确认后才发送到画布。 */
import { useEffect, useState } from "react";
import { Download, LayoutGrid, Send, Trash2, X, ZoomIn, ZoomOut } from "lucide-react";
import type { DirectorCaptureShot } from "./DirectorStageShell";

export interface DirectorCaptureViewerProps {
	shots: readonly DirectorCaptureShot[];
	onSave: (shots: DirectorCaptureShot[]) => void;
	onClose: () => void;
}
const zoomSteps = [1, 1.5, 2, 3] as const;

export const DirectorCaptureViewer = ({ shots, onSave, onClose }: DirectorCaptureViewerProps) => {
	const [items, setItems] = useState<DirectorCaptureShot[]>([...shots]);
	const [viewing, setViewing] = useState<DirectorCaptureShot | null>(
		shots.length === 1 ? shots[0]! : null,
	);
	const [zoom, setZoom] = useState<number>(1);
	useEffect(() => {
		setItems([...shots]);
		setViewing(shots.length === 1 ? shots[0]! : null);
		setZoom(1);
	}, [shots]);
	useEffect(() => {
		if (!items.length) return;
		const close = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.stopPropagation();
				onClose();
			}
		};
		window.addEventListener("keydown", close);
		return () => window.removeEventListener("keydown", close);
	}, [items.length, onClose]);
	if (!items.length) return null;
	const download = (shot: DirectorCaptureShot) => {
		const link = document.createElement("a");
		link.href = shot.dataUrl;
		link.download = shot.name.endsWith(".png") ? shot.name : shot.name + ".png";
		link.click();
	};
	const removeOne = (name: string) => {
		setItems((current) => current.filter((shot) => shot.name !== name));
		if (viewing?.name === name) setViewing(null);
	};
	return (
		<div
			className={"ds-capture-viewer" + (viewing ? " is-viewing" : "")}
			role="dialog"
			aria-label="截图预览"
			aria-modal="true"
		>
			<div className="ds-capture-toolbar" role="toolbar" aria-label="相机截图查看器工具栏">
				<span className="ds-capture-title">
					{viewing ? viewing.name : "截图预览（" + items.length + " 张）"}
				</span>
				{viewing ? (
					<>
						<span className="ds-capture-zoom">{zoom}×</span>
						<button
							type="button"
							aria-label="放大图片"
							title="放大"
							onClick={() =>
								setZoom((current) => zoomSteps.find((step) => step > current) ?? current)
							}
						>
							<ZoomIn size={18} />
						</button>
						<button
							type="button"
							aria-label="缩小图片"
							title="缩小"
							onClick={() =>
								setZoom(
									(current) =>
										zoomSteps[Math.max(0, zoomSteps.findIndex((step) => step >= current) - 1)] ?? 1,
								)
							}
						>
							<ZoomOut size={18} />
						</button>
						<button
							type="button"
							aria-label="下载图片"
							title="下载"
							onClick={() => download(viewing)}
						>
							<Download size={18} />
						</button>
						<button
							type="button"
							aria-label="返回列表"
							title="返回列表"
							onClick={() => setViewing(null)}
						>
							<LayoutGrid size={18} />
						</button>
					</>
				) : (
					<button type="button" aria-label="清空全部" title="清空全部" onClick={() => setItems([])}>
						<Trash2 size={18} />
					</button>
				)}
				<button
					type="button"
					aria-label="发送到画布"
					title={viewing ? "发送当前图片到画布" : "发送全部到画布"}
					onClick={() => onSave(viewing ? [viewing] : items)}
				>
					<Send size={18} />
				</button>
				<button type="button" aria-label="关闭" title="关闭" onClick={onClose}>
					<X size={18} />
				</button>
			</div>
			{viewing ? (
				<div className="ds-capture-image-scroll">
					<div className="ds-capture-image-stage">
						<img
							src={viewing.dataUrl}
							alt={viewing.name}
							style={{ transform: "scale(" + zoom + ")" }}
						/>
					</div>
				</div>
			) : (
				<div className="ds-capture-grid">
					{items.map((shot) => (
						<figure key={shot.name}>
							<button
								type="button"
								aria-label={"查看截图 " + shot.name}
								onClick={() => {
									setViewing(shot);
									setZoom(1);
								}}
							>
								<img src={shot.dataUrl} alt={shot.name} />
							</button>
							<figcaption>
								<span>{shot.name}</span>
								<button
									type="button"
									aria-label={"下载图片 " + shot.name}
									title="下载"
									onClick={() => download(shot)}
								>
									<Download size={15} />
								</button>
								<button
									type="button"
									aria-label={"发送到画布 " + shot.name}
									title="发送"
									onClick={() => {
										onSave([shot]);
										removeOne(shot.name);
									}}
								>
									<Send size={15} />
								</button>
								<button
									type="button"
									aria-label={"删除截图 " + shot.name}
									title="删除"
									onClick={() => removeOne(shot.name)}
								>
									<Trash2 size={15} />
								</button>
							</figcaption>
						</figure>
					))}
				</div>
			)}
		</div>
	);
};
