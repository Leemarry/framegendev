import { useEffect, useRef, useState } from "react";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import { uploadMediaAsset } from "@/domains/workspace/api/media";
import { Button } from "@/shared/components/ui/button";
import { Textarea } from "@/shared/components/ui/textarea";
import { WorkflowNodeSettings } from "./WorkflowNodeSettings";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";
import {
	anglePresets,
	canvasPNG,
	defaultImageToolSettings,
	imageToolPrompt,
	lightingPresets,
	loadWorkflowImage,
	workflowImageToolLabels,
	type ImageToolSettings,
	type WorkflowImageTool,
	type ImageToolConfig,
} from "../../lib/workflow-image-tools";

type Stroke = { points: [number, number][]; width: number };
function paintMask(ctx: CanvasRenderingContext2D, strokes: Stroke[], color: string) {
	ctx.strokeStyle = color;
	ctx.lineJoin = ctx.lineCap = "round";
	for (const stroke of strokes) {
		ctx.lineWidth = stroke.width;
		ctx.beginPath();
		stroke.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
		if (stroke.points.length === 1) ctx.lineTo(stroke.points[0][0] + 0.1, stroke.points[0][1]);
		ctx.stroke();
	}
}
export function WorkflowImageTools({
	mode,
	src,
	original,
	projectId,
	label,
	onClose,
	onCreate,
}: {
	mode: WorkflowImageTool;
	src: string;
	original: string;
	projectId: string;
	label: string;
	onClose: () => void;
	onCreate: (config: NonNullable<WorkflowNode["data"]["config"]>, label: string) => void;
}) {
	const [settings, setSettings] = useState(defaultImageToolSettings);
	const [config, setConfig] = useState<NonNullable<WorkflowNode["data"]["config"]>>({});
	const [image, setImage] = useState<HTMLImageElement | null>(null);
	const [strokes, setStrokes] = useState<Stroke[]>([]);
	const [redo, setRedo] = useState<Stroke[]>([]);
	const [brush, setBrush] = useState(30);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const canvas = useRef<HTMLCanvasElement>(null),
		drawing = useRef(false);
	useEffect(() => {
		let active = true;
		void loadWorkflowImage(src).then(
			(image) => {
				if (active) setImage(image);
			},
			(error) => {
				if (active) setError(String(error));
			},
		);
		return () => {
			active = false;
		};
	}, [src]);
	useEffect(() => {
		if (!image || !canvas.current) return;
		canvas.current.width = image.naturalWidth;
		canvas.current.height = image.naturalHeight;
		const ctx = canvas.current.getContext("2d")!;
		ctx.drawImage(image, 0, 0);
		if (mode === "inpaint") {
			ctx.globalAlpha = 0.6;
			paintMask(ctx, strokes, "red");
			ctx.globalAlpha = 1;
		}
	}, [image, strokes, mode]);
	const point = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
		const rect = e.currentTarget.getBoundingClientRect();
		return [
			Math.max(
				0,
				Math.min(
					e.currentTarget.width,
					((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
				),
			),
			Math.max(
				0,
				Math.min(
					e.currentTarget.height,
					((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
				),
			),
		];
	};
	const create = async () => {
		if (!image) return;
		setBusy(true);
		setError("");
		try {
			if (mode === "inpaint" && (!strokes.length || !settings.description.trim()))
				throw new Error("请涂抹重绘区域并填写要求");
			const tool: ImageToolConfig = { mode, settings, original };
			if (mode === "inpaint") {
				const mask = document.createElement("canvas");
				mask.width = image.naturalWidth;
				mask.height = image.naturalHeight;
				paintMask(mask.getContext("2d")!, strokes, "white");
				const maskAsset = await uploadMediaAsset(
					new File([await canvasPNG(mask)], `${label}-蒙版.png`, { type: "image/png" }),
					projectId,
				);
				const guide = document.createElement("canvas");
				guide.width = mask.width;
				guide.height = mask.height;
				const ctx = guide.getContext("2d")!;
				ctx.drawImage(image, 0, 0);
				ctx.globalAlpha = 0.6;
				paintMask(ctx, strokes, "red");
				const guideAsset = await uploadMediaAsset(
					new File([await canvasPNG(guide)], `${label}-重绘引导.png`, { type: "image/png" }),
					projectId,
				);
				tool.mask = maskAsset.url;
				tool.guide = guideAsset.url;
			}
			onCreate(
				{
					...config,
					prompt: imageToolPrompt(mode, settings),
					params: { ...config.params, imageTool: tool },
				},
				`${label} · ${workflowImageToolLabels[mode]}`,
			);
			onClose();
		} catch (failure) {
			setError(String(failure));
		} finally {
			setBusy(false);
		}
	};
	const slider = (
		key: keyof Pick<
			ImageToolSettings,
			| "azimuth"
			| "elevation"
			| "brightness"
			| "rimAzimuth"
			| "rimElevation"
			| "rimBrightness"
			| "distance"
		>,
		text: string,
		min: number,
		max: number,
		step = 1,
	) => (
		<label className="block text-xs">
			{text}：{settings[key]}
			<input
				aria-label={text}
				type="range"
				className="w-full accent-primary"
				min={min}
				max={max}
				step={step}
				value={settings[key]}
				onChange={(e) => setSettings({ ...settings, [key]: Number(e.target.value) })}
			/>
		</label>
	);
	return (
		<GenerationModalShell
			open
			title={workflowImageToolLabels[mode]}
			titleId="workflow-image-tool"
			contentClassName="h-[85vh]"
			onOpenChange={(open) => {
				if (!open && !busy) onClose();
			}}
		>
			<div
				className="nodrag nopan nowheel flex h-full min-h-0 flex-col gap-3 p-4 md:flex-row"
				onKeyDown={(e) => e.stopPropagation()}
			>
				<div className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden rounded border border-border bg-muted">
					<canvas
						ref={canvas}
						aria-label={mode === "inpaint" ? "重绘区域" : "参考原图"}
						className="max-h-full max-w-full touch-none"
						onPointerDown={(e) => {
							if (mode !== "inpaint" || busy || !image || e.button !== 0) return;
							drawing.current = true;
							e.currentTarget.setPointerCapture(e.pointerId);
							setRedo([]);
							setStrokes([...strokes, { points: [point(e)], width: brush }]);
						}}
						onPointerMove={(e) => {
							if (!drawing.current) return;
							const next = point(e);
							setStrokes((current) =>
								current.map((stroke, i) =>
									i === current.length - 1
										? { ...stroke, points: [...stroke.points, next] }
										: stroke,
								),
							);
						}}
						onPointerUp={() => {
							drawing.current = false;
						}}
						onPointerCancel={() => {
							drawing.current = false;
						}}
					/>
				</div>
				<fieldset disabled={busy} className="w-full space-y-3 overflow-y-auto md:w-80 md:shrink-0">
					{mode === "inpaint" ? (
						<>
							<p className="text-xs text-muted-foreground">
								涂抹需要修改的区域。结果按蒙版合成，区域外保持原图。
							</p>
							<label className="block text-xs">
								画笔宽度 {brush}px
								<input
									aria-label="蒙版画笔宽度"
									type="range"
									min={1}
									max={200}
									value={brush}
									className="w-full"
									onChange={(e) => setBrush(Number(e.target.value))}
								/>
							</label>
							<div className="flex gap-2">
								<Button
									size="sm"
									variant="outline"
									disabled={!strokes.length}
									onClick={() => {
										setRedo([...redo, strokes.at(-1)!]);
										setStrokes(strokes.slice(0, -1));
									}}
								>
									撤销
								</Button>
								<Button
									size="sm"
									variant="outline"
									disabled={!redo.length}
									onClick={() => {
										setStrokes([...strokes, redo.at(-1)!]);
										setRedo(redo.slice(0, -1));
									}}
								>
									重做
								</Button>
								<Button
									size="sm"
									variant="ghost"
									onClick={() => {
										setStrokes([]);
										setRedo([]);
									}}
								>
									清空
								</Button>
							</div>
						</>
					) : mode === "lighting" ? (
						<>
							<select
								aria-label="打光预设"
								defaultValue=""
								className="w-full rounded border border-input bg-background p-2"
								onChange={(e) => {
									const preset = lightingPresets.find((p) => p.name === e.target.value);
									if (preset) setSettings({ ...settings, ...preset });
								}}
							>
								<option value="">选择光照预设</option>
								{lightingPresets.map((p) => (
									<option key={p.name}>{p.name}</option>
								))}
							</select>
							{slider("azimuth", "主光方位角", -180, 180)}
							{slider("elevation", "主光高度角", -90, 90)}
							{slider("brightness", "主光亮度", 0, 100)}
							<label className="flex justify-between text-xs">
								主光颜色
								<input
									aria-label="主光颜色"
									type="color"
									value={settings.color}
									onChange={(e) => setSettings({ ...settings, color: e.target.value })}
								/>
							</label>
							<label className="flex gap-2 text-xs">
								<input
									type="checkbox"
									className="size-4 shrink-0 cursor-pointer rounded-sm border-border accent-primary"
									checked={settings.rim}
									onChange={(e) => setSettings({ ...settings, rim: e.target.checked })}
								/>
								独立轮廓光
							</label>
							{settings.rim && (
								<>
									{slider("rimAzimuth", "轮廓光方位角", -180, 180)}
									{slider("rimElevation", "轮廓光高度角", -90, 90)}
									{slider("rimBrightness", "轮廓光亮度", 0, 100)}
									<input
										aria-label="轮廓光颜色"
										type="color"
										value={settings.rimColor}
										onChange={(e) => setSettings({ ...settings, rimColor: e.target.value })}
									/>
								</>
							)}
						</>
					) : mode === "angle" ? (
						<>
							<div className="flex flex-wrap gap-1">
								{anglePresets.map(([name, azimuth, elevation]) => (
									<Button
										key={name}
										size="sm"
										variant="outline"
										onClick={() => setSettings({ ...settings, azimuth, elevation })}
									>
										{name}
									</Button>
								))}
							</div>
							{slider("azimuth", "相机方位角", -180, 180)}
							{slider("elevation", "相机仰角", -80, 80)}
							{slider("distance", "相机距离", 2, 10, 0.1)}
							<label className="block text-xs">
								镜头
								<select
									aria-label="镜头焦距"
									className="ml-2 rounded border border-input bg-background p-2"
									value={settings.lens}
									onChange={(e) => setSettings({ ...settings, lens: Number(e.target.value) })}
								>
									<option value={50}>50mm 标准</option>
									<option value={24}>24mm 广角</option>
								</select>
							</label>
						</>
					) : (
						<>
							<label className="block text-sm">
								全景模式
								<select
									aria-label="全景模式"
									value={settings.panorama}
									className="mt-2 w-full rounded border border-input bg-background p-2"
									onChange={(e) =>
										setSettings({ ...settings, panorama: e.target.value as "sphere" | "cylinder" })
									}
								>
									<option value="sphere">720° 球形 · 2:1</option>
									<option value="cylinder">360° 柱形 · 4:1</option>
								</select>
							</label>
							<p className="text-xs text-muted-foreground">
								生成后可从图片工具栏打开全景取景。请在模型参数中选择对应画面比例。
							</p>
						</>
					)}
					<Textarea
						aria-label="图片工具要求"
						value={settings.description}
						placeholder={mode === "inpaint" ? "描述选区内需要修改的内容…" : "补充要求（可选）…"}
						onChange={(e) => setSettings({ ...settings, description: e.target.value })}
					/>
					<WorkflowNodeSettings type="imageGeneration" config={config} onChange={setConfig} />
					{error && (
						<p role="alert" className="text-error-foreground">
							{error}
						</p>
					)}
					<Button
						disabled={
							!image || (mode === "inpaint" && (!strokes.length || !settings.description.trim()))
						}
						onClick={() => void create()}
					>
						{busy ? "保存中…" : "创建生成节点"}
					</Button>
					<p className="text-xs text-muted-foreground">
						参数保存到新节点，选择模型后点击生成；任务可恢复和切换候选。
					</p>
				</fieldset>
			</div>
		</GenerationModalShell>
	);
}
