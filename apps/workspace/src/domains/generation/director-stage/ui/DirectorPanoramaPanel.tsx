/**
 * 全景图来源面板 —— 对齐上游「全景图 / 全景图来源 / 全景图连接状态」区块。
 *
 * 来源有两条：画布连线过来的图片（工作流入边）与本机导入的图片。
 * 连线来源保留 `edgeId`，在导演台里断开时要能删掉画布上的那条线。
 */

import { useRef, useState } from "react";

import type { DirectorWorkflowPanorama } from "../../lib/director-panorama";
import type { DirectorProject, PanoramaSource } from "../model/document";
import { setPanorama } from "../state/project-operations";

export interface DirectorPanoramaPanelProps {
	project: DirectorProject;
	onChange: (project: DirectorProject) => void;
	/** 画布连线过来的全景图；不传表示这个导演台没有入边。 */
	workflowPanoramas?: readonly DirectorWorkflowPanorama[];
	/** 导演台里断开某条连线，交给画布删边。 */
	onRemoveWorkflowPanorama?: (edgeId: string, sourceNodeId: string) => void;
}

/** 上游明确支持的三种格式。 */
const acceptedTypes = ["image/jpeg", "image/png", "image/webp"];

const readAsDataUrl = (file: File) =>
	new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
		reader.onerror = () => reject(new Error("读取文件失败"));
		reader.readAsDataURL(file);
	});

export const DirectorPanoramaPanel = ({
	project,
	onChange,
	workflowPanoramas = [],
	onRemoveWorkflowPanorama,
}: DirectorPanoramaPanelProps) => {
	const fileRef = useRef<HTMLInputElement>(null);
	const [error, setError] = useState<string | null>(null);
	const current = project.panorama;

	const apply = (next: PanoramaSource) => {
		setError(null);
		onChange(setPanorama(project, next));
	};

	/** 本机导入：先校验格式，再读成 dataURL，再确认浏览器能取到尺寸。 */
	const importLocal = async (file: File) => {
		if (!acceptedTypes.includes(file.type)) {
			setError("当前全景图仅支持 JPG / PNG / WEBP");
			return;
		}
		try {
			const url = await readAsDataUrl(file);
			if (url === "") {
				setError("全景图加载失败");
				return;
			}
			const image = new Image();
			image.onerror = () => setError("无法读取全景图尺寸，请重新选择图片");
			image.onload = () => {
				if (image.naturalWidth === 0 || image.naturalHeight === 0) {
					setError("无法读取全景图尺寸，请重新选择图片");
					return;
				}
				apply({ kind: "local", url, fileName: file.name, projection: "equirectangular" });
			};
			image.src = url;
		} catch {
			setError("全景图加载失败");
		}
	};

	/** 当前全景图是不是来自某条连线（用于显示来源）。 */
	const sourceLabel =
		current === null
			? "未选择全景图"
			: current.kind === "workflow"
				? "来自画布连线"
				: "来自本机导入";

	return (
		<div className="space-y-2">
			<div className="flex items-center justify-between gap-2">
				<span className="text-xs text-muted-foreground">全景图连接状态</span>
				<span className="truncate text-[11px] text-foreground">{sourceLabel}</span>
			</div>

			{current === null ? (
				<p className="rounded-md border border-dashed border-border px-2 py-3 text-center text-[11px] text-muted-foreground">
					{workflowPanoramas.length === 0 ? "未连接全景图" : "未选择全景图，可从下方来源里选一张"}
				</p>
			) : (
				<div className="flex items-center gap-2 rounded-md border border-border p-1.5">
					<img src={current.url} alt={current.fileName} className="size-12 rounded object-cover" />
					<div className="min-w-0 flex-1">
						<p className="truncate text-[11px] text-foreground">{current.fileName}</p>
						<p className="text-[10px] text-muted-foreground">{sourceLabel}</p>
					</div>
					<button
						type="button"
						aria-label="删除全景图"
						className="shrink-0 rounded px-1 text-[10px] text-muted-foreground hover:text-destructive"
						onClick={() => onChange(setPanorama(project, null))}
					>
						删除
					</button>
				</div>
			)}

			{workflowPanoramas.length > 0 ? (
				<div className="space-y-1">
					<p className="text-[10px] font-medium text-muted-foreground">全景图来源（画布连线）</p>
					<ul className="space-y-1">
						{workflowPanoramas.map((item) => {
							const active = current?.kind === "workflow" && current.edgeId === item.edgeId;
							return (
								<li
									key={item.edgeId}
									className={
										active
											? "flex items-center gap-2 rounded-md border border-primary bg-primary/5 p-1.5"
											: "flex items-center gap-2 rounded-md border border-border p-1.5"
									}
								>
									<img
										src={item.url}
										alt={item.fileName}
										className="size-10 rounded object-cover"
									/>
									<span className="min-w-0 flex-1 truncate text-[11px] text-foreground">
										{item.fileName}
									</span>
									<button
										type="button"
										aria-pressed={active}
										aria-label={`使用全景图 ${item.fileName}`}
										className="shrink-0 rounded px-1 text-[10px] text-primary"
										onClick={() =>
											apply({
												kind: "workflow",
												url: item.url,
												fileName: item.fileName,
												projection: item.projection,
												edgeId: item.edgeId,
												sourceNodeId: item.sourceNodeId,
											})
										}
									>
										{active ? "使用中" : "使用"}
									</button>
									<button
										type="button"
										aria-label={`断开连线 ${item.fileName}`}
										className="shrink-0 rounded px-1 text-[10px] text-muted-foreground hover:text-destructive"
										onClick={() => {
											if (active) onChange(setPanorama(project, null));
											onRemoveWorkflowPanorama?.(item.edgeId, item.sourceNodeId);
										}}
									>
										断开
									</button>
								</li>
							);
						})}
					</ul>
				</div>
			) : null}

			<input
				ref={fileRef}
				aria-label="导入全景图"
				type="file"
				accept={acceptedTypes.join(",")}
				className="hidden"
				onChange={(event) => {
					const file = event.target.files?.[0];
					event.target.value = "";
					if (file) void importLocal(file);
				}}
			/>
			<button
				type="button"
				className="w-full rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted"
				onClick={() => fileRef.current?.click()}
			>
				导入全景图
			</button>

			{error !== null ? (
				<p role="alert" className="text-[11px] text-destructive">
					{error}
				</p>
			) : null}
		</div>
	);
};
