import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { useToast } from "@/hooks/useToast";
import { getGenerationModels, streamGenerationText } from "../../api/generation";
import { workflowNodeRequest } from "../../lib/workflow-node-generation";
import type { WorkflowGraph, WorkflowNode } from "../../lib/workflow-schema-v4";
import { WorkflowNodeSettings } from "./WorkflowNodeSettings";
import {
	createDirectorDocument,
	createDirectorObject,
	directorJoints,
	directorShapes,
	directorGenerationInstructions,
	parseDirectorDocument,
	recordDirectorFrame,
	type DirectorDocument,
	type DirectorCamera,
	type DirectorLighting,
	type DirectorObject,
	type DirectorJoint,
	type DirectorVector,
} from "../../lib/workflow-director";
import {
	createDirectorStage,
	renderDirectorVideo,
	type DirectorStage,
} from "../../lib/workflow-director-render";
import { DirectorSunDial } from "./DirectorSunDial";

const selectClass = "w-full rounded border border-input bg-background p-1 text-sm";
function VectorFields({
	label,
	value,
	onChange,
	min = -10000,
	max = 10000,
}: {
	label: string;
	value: DirectorVector;
	onChange: (v: DirectorVector) => void;
	min?: number;
	max?: number;
}) {
	return (
		<fieldset className="space-y-1">
			<legend className="text-xs text-muted-foreground">{label}</legend>
			<div className="grid grid-cols-3 gap-1">
				{value.map((n, i) => (
					<Input
						key={i}
						aria-label={`${label} ${"XYZ"[i]}`}
						type="number"
						step="any"
						min={min}
						max={max}
						value={Number(n.toFixed(3))}
						onChange={(e) => {
							if (e.target.value !== "" && e.target.validity.valid) {
								const next: DirectorVector = [...value];
								next[i] = e.target.valueAsNumber;
								onChange(next);
							}
						}}
					/>
				))}
			</div>
		</fieldset>
	);
}
function NumberField({
	label,
	value,
	min,
	max,
	step = 0.1,
	onChange,
}: {
	label: string;
	value: number;
	min: number;
	max: number;
	step?: number;
	onChange: (v: number) => void;
}) {
	return (
		<label className="flex items-center justify-between gap-2 text-xs">
			{label}
			<Input
				aria-label={label}
				className="w-24"
				type="number"
				value={value}
				min={min}
				max={max}
				step={step}
				onChange={(e) => {
					if (e.target.value !== "" && e.target.validity.valid) onChange(e.target.valueAsNumber);
				}}
			/>
		</label>
	);
}

export function WorkflowDirector3D(props: {
	node: WorkflowNode;
	graph: WorkflowGraph;
	projectId: string;
	documentId: string;
	workflowId: string;
	onChange: (config: NonNullable<WorkflowNode["data"]["config"]>) => void;
	onAssets: (assets: MediaAsset[]) => void;
	onClose: () => void;
}) {
	const [initial] = useState(() => {
		try {
			return {
				document: props.node.data.config?.params?.director
					? parseDirectorDocument(props.node.data.config.params.director)
					: createDirectorDocument(),
				error: "",
			};
		} catch (error) {
			return { document: null, error: String(error) };
		}
	});
	return (
		<GenerationModalShell
			open
			title="3D 导演台"
			titleId={`director-${props.node.id}`}
			contentClassName="h-[92vh]"
			onOpenChange={(open) => {
				if (!open) props.onClose();
			}}
		>
			{initial.document ? (
				<DirectorEditor {...props} initial={initial.document} />
			) : (
				<p role="alert" className="p-6 text-error-foreground">
					读取场景失败：{initial.error}。原数据已保留，请检查场景文档。
				</p>
			)}
		</GenerationModalShell>
	);
}

function DirectorEditor({
	initial,
	...props
}: Parameters<typeof WorkflowDirector3D>[0] & { initial: DirectorDocument }) {
	const [document, setDocument] = useState(initial);
	/** 场景面板默认展开；它是浮层，不占舞台宽度，可一键收成图标栏。 */
	const [scenePanel, setScenePanel] = useState(true);
	const [objectId, setObjectId] = useState(initial.objects[0]?.id ?? "");
	const [joint, setJoint] = useState<DirectorJoint>("rightElbow");
	const [time, setTime] = useState(0);
	const [playing, setPlaying] = useState(false);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState("");
	const [progress, setProgress] = useState(0);
	const [json, setJson] = useState<string | null>(null);
	const [dragged, setDragged] = useState<string | null>(null);
	const [viewMode, setViewMode] = useState(false);
	const [config, setConfig] = useState(props.node.data.config ?? {});
	const canvas = useRef<HTMLCanvasElement>(null);
	const stage = useRef<DirectorStage | null>(null);
	const [preview, setPreview] = useState({ camera: initial.camera, objects: initial.objects });
	const timeRef = useRef(time);
	timeRef.current = time;
	const locked = useRef(false);
	locked.current = !!busy || playing;
	const pointerStart = useRef<{ x: number; y: number } | null>(null);
	const controller = useRef<AbortController | null>(null);
	const mounted = useRef(true);
	const toast = useToast();
	const selected = preview.objects.find((o) => o.id === objectId);
	// 输入端口接了文本节点时，用户要求由上游提供，生成按钮不该被空提示词挡住。
	const hasUpstreamInput = props.graph.edges.some((edge) => edge.target === props.node.id);
	const plan = document.plans.find((p) => p.id === document.selectedPlanId);
	const update = (next: DirectorDocument) => {
		try {
			const valid = parseDirectorDocument(next);
			const selectedPlan = valid.plans.find((p) => p.id === valid.selectedPlanId);
			const nextTime =
				document.selectedPlanId !== valid.selectedPlanId && document.selectedPlanId
					? 0
					: Math.min(timeRef.current, selectedPlan?.duration ?? 5);
			timeRef.current = nextTime;
			setTime(nextTime);
			setDocument(valid);
			const nextConfig = { ...config, params: { ...config.params, director: valid } };
			setConfig(nextConfig);
			props.onChange(nextConfig);
			setError("");
		} catch (failure) {
			setError(String(failure));
		}
	};
	const refreshPreview = () => {
		if (stage.current)
			setPreview({ camera: stage.current.view(), objects: stage.current.snapshot() });
	};
	const editPose = (
		next: DirectorDocument,
		pose: { camera?: DirectorCamera; objects?: DirectorObject[] },
	) => {
		if (!plan) return update(next);
		const recorded = recordDirectorFrame(
			{
				...next,
				camera: pose.camera ?? stage.current?.view() ?? preview.camera,
				objects: pose.objects ?? stage.current?.snapshot() ?? preview.objects,
			},
			timeRef.current,
		);
		update({ ...next, plans: recorded.plans });
	};
	const patchObject = (patch: Partial<DirectorObject>) =>
		editPose(
			{
				...document,
				objects: document.objects.map((o) => (o.id === objectId ? { ...o, ...patch } : o)),
			},
			{ objects: preview.objects.map((o) => (o.id === objectId ? { ...o, ...patch } : o)) },
		);
	const editCamera = (camera: DirectorCamera) =>
		editPose({ ...document, camera: plan ? document.camera : camera }, { camera });
	const editLighting = (patch: Partial<DirectorLighting>) =>
		update({
			...document,
			settings: { ...document.settings, lighting: { ...document.settings.lighting, ...patch } },
		});
	const editCameraRef = useRef(editCamera);
	editCameraRef.current = editCamera;
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			controller.current?.abort(new Error("导演台已关闭"));
		};
	}, []);
	useEffect(() => {
		if (!canvas.current) return;
		let runtime: DirectorStage;
		try {
			runtime = createDirectorStage(canvas.current, document);
		} catch (failure) {
			setError(`无法启动三维预览：${String(failure)}`);
			return;
		}
		stage.current = runtime;
		runtime.sample(timeRef.current, document.selectedPlanId);
		refreshPreview();
		const resize = () => {
			const host = canvas.current?.parentElement;
			if (host)
				runtime.resize(Math.min(host.clientWidth, host.clientHeight * document.settings.aspect));
		};
		const observer = new ResizeObserver(resize);
		observer.observe(canvas.current.parentElement!);
		resize();
		const saveView = () => {
			if (!locked.current) editCameraRef.current(runtime.view());
		};
		runtime.controls?.addEventListener("end", saveView);
		return () => {
			observer.disconnect();
			runtime.dispose();
			stage.current = null;
		};
	}, [document]);
	useEffect(() => {
		if (stage.current?.controls) stage.current.controls.enabled = !busy && !playing;
	}, [busy, playing, document]);
	useEffect(() => {
		if (!playing || !plan) return;
		let frame = 0;
		const start = performance.now() - time * 1000;
		const tick = () => {
			const next = Math.min(plan.duration, (performance.now() - start) / 1000);
			stage.current?.sample(next, plan.id);
			refreshPreview();
			setTime(next);
			if (next >= plan.duration) setPlaying(false);
			else frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
		// time advances inside this playback loop.
	}, [playing, plan]);
	const seek = (next: number) => {
		setPlaying(false);
		setTime(next);
		stage.current?.sample(next);
		refreshPreview();
	};
	const record = () => {
		setPlaying(false);
		try {
			update(
				recordDirectorFrame(
					{
						...document,
						camera: stage.current?.view() ?? document.camera,
						objects: stage.current?.snapshot() ?? document.objects,
					},
					time,
				),
			);
		} catch (failure) {
			setError(String(failure));
		}
	};
	const exportMedia = async (video: boolean, frameId?: string) => {
		if (busy || !stage.current) return;
		setPlaying(false);
		setBusy(video ? "导出视频" : "导出图片");
		setProgress(0);
		setError("");
		const abort = new AbortController();
		controller.current = abort;
		try {
			let file: File;
			if (video) file = await renderDirectorVideo(document, abort.signal, setProgress);
			else {
				const frame = plan?.frames.find((f) => f.id === frameId);
				const runtime = createDirectorStage(
					globalThis.document.createElement("canvas"),
					document,
					false,
				);
				try {
					runtime.resize(1280);
					if (frame) runtime.sample(frame.time);
					else {
						runtime.sample(time);
						runtime.setCamera(stage.current.view());
					}
					file = new File(
						[await runtime.capture()],
						`${props.node.data.label}-${(frame?.time ?? time).toFixed(2)}.png`,
						{ type: "image/png" },
					);
				} finally {
					runtime.dispose();
				}
			}
			abort.signal.throwIfAborted();
			const asset = await uploadMediaAsset(file, props.projectId);
			if (mounted.current) {
				props.onAssets([asset]);
				toast.success(video ? "视频已加入画布" : "关键帧已加入画布");
			}
		} catch (failure) {
			if (mounted.current && !abort.signal.aborted) setError(String(failure));
		} finally {
			if (mounted.current) {
				setBusy("");
				controller.current = null;
			}
		}
	};
	const generate = async () => {
		if (busy) return;
		setPlaying(false);
		setBusy("生成动画");
		setError("");
		const abort = new AbortController();
		controller.current = abort;
		const timeout = setTimeout(() => abort.abort(new Error("动画生成超过 10 分钟")), 600_000);
		try {
			// 用户要求可以来自输入端口连接的文本节点，所以这里不强制手打提示词；
			// 真正的校验在 workflowNodeRequest 里（两者都空才报错）。
			const catalog = await getGenerationModels();
			const request = workflowNodeRequest(
				props.graph,
				{
					...props.node,
					type: "textNode",
					data: {
						...props.node.data,
						config: {
							...config,
							params: Object.fromEntries(
								Object.entries(config.params ?? {}).filter(([key]) => key !== "director"),
							),
						},
					},
				},
				catalog,
				props,
			);
			request.prompt = `${directorGenerationInstructions}\n当前文档：${JSON.stringify(document)}\n用户要求：${request.prompt}`;
			const result = await streamGenerationText(request, { signal: abort.signal });
			if (result.error) throw new Error(result.error);
			const text = (result.text ?? "")
				.trim()
				.replace(/^```(?:json)?\s*/i, "")
				.replace(/\s*```$/, "");
			const generated = parseDirectorDocument(JSON.parse(text));
			const newPlan = generated.plans.find(
				(p) => p.id === generated.selectedPlanId && !document.plans.some((old) => old.id === p.id),
			);
			if (!newPlan) throw new Error("模型没有返回新的动画方案");
			const next = parseDirectorDocument({
				...generated,
				plans: [...document.plans, { ...newPlan, instruction: config.prompt }],
			});
			const runtime = createDirectorStage(globalThis.document.createElement("canvas"), next, false);
			try {
				runtime.resize(640);
				runtime.sample(0);
				await runtime.capture();
			} finally {
				runtime.dispose();
			}
			abort.signal.throwIfAborted();
			if (mounted.current) {
				update(next);
				setTime(0);
				toast.success("动画方案已生成");
			}
		} catch (failure) {
			if (mounted.current)
				setError(abort.signal.aborted ? "生成已取消，原方案已保留" : String(failure));
		} finally {
			clearTimeout(timeout);
			if (mounted.current) {
				setBusy("");
				controller.current = null;
			}
		}
	};
	return (
		<div
			className="nodrag nopan nowheel flex h-full min-h-0 flex-col"
			onKeyDown={(e) => e.stopPropagation()}
		>
			<div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
				{/*
				 * 官方导演台是「舞台占满 + 右侧 360px」，场景控件浮在舞台上。
				 * 这里同样让面板浮起来：展开时盖在舞台左侧、不挤压宽度，收起后退成一条图标栏。
				 */}
				<aside
					className={
						scenePanel
							? "absolute inset-y-0 left-0 z-20 flex w-full flex-col gap-2 overflow-auto border-r border-border bg-card p-3 shadow-lg md:w-64"
							: "flex w-full shrink-0 flex-col gap-2 overflow-auto border-r border-border p-2 md:w-11"
					}
				>
					<Button
						size="icon"
						variant="ghost"
						className="shrink-0 self-start"
						aria-label={scenePanel ? "收起场景面板" : "展开场景面板"}
						title={scenePanel ? "收起场景面板" : "展开场景面板"}
						aria-pressed={scenePanel}
						onClick={() => setScenePanel(!scenePanel)}
					>
						{scenePanel ? (
							<PanelLeftClose className="size-4" />
						) : (
							<PanelLeftOpen className="size-4" />
						)}
					</Button>
					{scenePanel && (
						<fieldset disabled={!!busy || playing} className="space-y-3">
							<h3 className="text-sm font-medium">场景与人物</h3>
							<select
								aria-label="添加布景"
								value=""
								className={selectClass}
								onChange={(e) => {
									const shape = directorShapes.find((s) => s === e.target.value);
									if (!shape) return;
									const object = createDirectorObject(shape, document.objects.length);
									update({ ...document, objects: [...document.objects, object] });
									setObjectId(object.id);
								}}
							>
								<option value="">添加人偶或布景…</option>
								{directorShapes.map((shape) => (
									<option key={shape} value={shape}>
										{shape === "mannequin" ? "关节人偶" : shape}
									</option>
								))}
							</select>
							<select
								aria-label="场景物体"
								value={objectId}
								className={selectClass}
								onChange={(e) => setObjectId(e.target.value)}
							>
								<option value="">选择物体</option>
								{document.objects.map((o) => (
									<option key={o.id} value={o.id}>
										{o.name}
									</option>
								))}
							</select>
							{selected && (
								<>
									<Input
										aria-label="物体名称"
										value={selected.name}
										onChange={(e) => patchObject({ name: e.target.value })}
									/>
									<label className="flex justify-between text-xs">
										物体颜色
										<input
											aria-label="物体颜色"
											type="color"
											value={selected.color}
											onChange={(e) => patchObject({ color: e.target.value })}
										/>
									</label>
									<VectorFields
										label="物体位置"
										value={selected.position}
										onChange={(position) => patchObject({ position })}
									/>
									<VectorFields
										label="物体旋转（弧度）"
										value={selected.rotation}
										onChange={(rotation) => patchObject({ rotation })}
									/>
									<VectorFields
										label="物体缩放"
										min={0.01}
										max={1000}
										value={selected.scale}
										onChange={(scale) => patchObject({ scale })}
									/>
									{selected.shape === "mannequin" && (
										<>
											<select
												aria-label="人偶关节"
												value={joint}
												className={selectClass}
												onChange={(e) => setJoint(e.target.value as DirectorJoint)}
											>
												{directorJoints.map((name) => (
													<option key={name}>{name}</option>
												))}
											</select>
											<VectorFields
												label="关节旋转（弧度）"
												min={-Math.PI * 2}
												max={Math.PI * 2}
												value={selected.pose[joint] ?? [0, 0, 0]}
												onChange={(value) =>
													patchObject({ pose: { ...selected.pose, [joint]: value } })
												}
											/>
											<label className="flex gap-2 text-xs">
												<input
													type="checkbox"
													checked={selected.hiddenParts.includes(joint)}
													onChange={(e) =>
														patchObject({
															hiddenParts: e.target.checked
																? [...selected.hiddenParts, joint]
																: selected.hiddenParts.filter((part) => part !== joint),
														})
													}
												/>
												隐藏此关节及下游部位
											</label>
										</>
									)}
									<Button
										size="sm"
										variant="outline"
										onClick={() => {
											update({
												...document,
												objects: document.objects.filter((o) => o.id !== objectId),
												plans: document.plans.map((p) => ({
													...p,
													frames: p.frames.map((f) => ({
														...f,
														objects: Object.fromEntries(
															Object.entries(f.objects).filter(([id]) => id !== objectId),
														),
													})),
												})),
											});
											setObjectId("");
										}}
									>
										删除物体
									</Button>
								</>
							)}
							<details>
								<summary className="cursor-pointer text-sm">画面与光照</summary>
								<div className="mt-2 space-y-2">
									<select
										aria-label="画面比例"
										className={selectClass}
										value={document.settings.aspect}
										onChange={(e) =>
											update({
												...document,
												settings: { ...document.settings, aspect: Number(e.target.value) },
											})
										}
									>
										{[
											[16 / 9, "16:9"],
											[9 / 16, "9:16"],
											[4 / 3, "4:3"],
											[1, "1:1"],
										].map(([value, label]) => (
											<option key={value} value={value}>
												{label}
											</option>
										))}
									</select>
									{(["grid", "sky"] as const).map((key) => (
										<label key={key} className="flex gap-2 text-xs">
											<input
												type="checkbox"
												checked={document.settings[key]}
												onChange={(e) =>
													update({
														...document,
														settings: { ...document.settings, [key]: e.target.checked },
													})
												}
											/>
											{key === "grid" ? "显示网格" : "显示天空"}
										</label>
									))}
									<div className="space-y-2 rounded-md border border-border p-2">
										<label className="flex items-center justify-between text-xs">
											<span>
												全局光照 <span className="text-muted-foreground">无阴影</span>
											</span>
											<input
												aria-label="全局光照"
												type="checkbox"
												checked={document.settings.lighting.globalEnabled}
												onChange={(e) => editLighting({ globalEnabled: e.target.checked })}
											/>
										</label>
										<NumberField
											label="全局强度"
											value={document.settings.lighting.globalIntensity}
											min={0}
											max={10}
											onChange={(value) => editLighting({ globalIntensity: value })}
										/>
									</div>
									<div className="space-y-2 rounded-md border border-border p-2">
										<label className="flex items-center justify-between text-xs">
											<span>
												太阳光 <span className="text-muted-foreground">有阴影</span>
											</span>
											<input
												aria-label="太阳光"
												type="checkbox"
												checked={document.settings.lighting.sunEnabled}
												onChange={(e) => editLighting({ sunEnabled: e.target.checked })}
											/>
										</label>
										<div className="flex items-start gap-3">
											<DirectorSunDial
												azimuth={document.settings.lighting.sunAzimuth}
												elevation={document.settings.lighting.sunElevation}
												disabled={!document.settings.lighting.sunEnabled}
												onChange={(sunAzimuth, sunElevation) =>
													editLighting({ sunAzimuth, sunElevation })
												}
											/>
											<div className="min-w-0 flex-1 space-y-1">
												<label className="flex items-center justify-between text-xs">
													颜色
													<input
														aria-label="太阳光颜色"
														type="color"
														value={document.settings.lighting.sunColor}
														onChange={(e) => editLighting({ sunColor: e.target.value })}
													/>
												</label>
												<NumberField
													label="太阳强度"
													value={document.settings.lighting.sunIntensity}
													min={0}
													max={10}
													onChange={(value) => editLighting({ sunIntensity: value })}
												/>
												<NumberField
													label="方位角"
													value={document.settings.lighting.sunAzimuth}
													min={-180}
													max={180}
													onChange={(value) => editLighting({ sunAzimuth: value })}
												/>
												<NumberField
													label="高度角"
													value={document.settings.lighting.sunElevation}
													min={-90}
													max={90}
													onChange={(value) => editLighting({ sunElevation: value })}
												/>
											</div>
										</div>
									</div>
								</div>
							</details>
							<Button
								size="sm"
								variant="outline"
								onClick={() => setJson(JSON.stringify(document, null, 2))}
							>
								场景 JSON 导入 / 导出
							</Button>
						</fieldset>
					)}
				</aside>
				<main className="flex min-h-0 min-w-0 flex-1 flex-col">
					<div
						className="relative flex min-h-48 flex-1 items-center justify-center overflow-hidden bg-muted"
						data-workflow-popup={viewMode ? "director-view" : undefined}
					>
						<canvas
							ref={canvas}
							tabIndex={0}
							aria-label="导演台三维预览"
							className="max-h-full max-w-full bg-background outline-none"
							onContextMenu={(e) => {
								e.preventDefault();
							}}
							onPointerDown={(e) => {
								pointerStart.current = { x: e.clientX, y: e.clientY };
							}}
							onPointerUp={(e) => {
								const start = pointerStart.current;
								pointerStart.current = null;
								if (
									e.button === 2 &&
									start &&
									Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5 &&
									!locked.current
								)
									record();
							}}
							onKeyDown={(e) => {
								if (!viewMode || locked.current || !stage.current) return;
								if (e.key === "Escape") {
									e.preventDefault();
									setViewMode(false);
									return;
								}
								const key = e.key.toLowerCase();
								if (!["w", "a", "s", "d", " ", "shift"].includes(key)) return;
								e.preventDefault();
								const camera = stage.current.camera;
								const before = camera.position.clone();
								if (key === "w" || key === "s") camera.translateZ(key === "w" ? -0.2 : 0.2);
								if (key === "a" || key === "d") camera.translateX(key === "a" ? -0.2 : 0.2);
								if (key === " " || key === "shift") camera.position.y += key === " " ? 0.2 : -0.2;
								stage.current.controls?.target.add(camera.position.clone().sub(before));
								stage.current.draw();
								editCamera(stage.current.view());
							}}
						/>
						<p className="pointer-events-none absolute left-3 top-3 rounded bg-card/80 p-2 text-xs">
							拖动旋转 · 右键拖动平移 · 滚轮缩放
							<br />
							{viewMode ? "WASD 移动 · 空格上升 · Shift 下降 · Esc 退出" : "右键单击记录关键帧"}
							{plan && (
								<>
									<br />
									编辑姿势或相机会保存到当前时间的关键帧
								</>
							)}
						</p>
					</div>
					<div className="space-y-2 border-t border-border p-3">
						<div className="flex flex-wrap items-center gap-2">
							<Button
								size="sm"
								disabled={!!busy || !plan}
								onClick={() => {
									if (time >= (plan?.duration ?? 0)) setTime(0);
									setPlaying(!playing);
								}}
							>
								{playing ? "暂停" : "播放"}
							</Button>
							<input
								className="min-w-24 flex-1 accent-primary"
								aria-label="导演台时间轴"
								type="range"
								min={0}
								max={plan?.duration ?? 5}
								step={0.01}
								value={time}
								disabled={!!busy}
								onChange={(e) => seek(Number(e.target.value))}
							/>
							<span className="text-xs">
								{time.toFixed(2)} / {plan?.duration ?? 5} 秒
							</span>
							<Button
								size="sm"
								variant="outline"
								disabled={!!busy}
								onClick={() => {
									setPlaying(false);
									setViewMode(!viewMode);
									canvas.current?.focus();
								}}
							>
								{" "}
								{viewMode ? "退出取景" : "键盘取景"}
							</Button>
							<Button size="sm" disabled={!!busy} onClick={record}>
								添加关键帧
							</Button>
						</div>
						<div className="flex gap-2 overflow-x-auto" aria-label="镜头关键帧">
							{plan?.frames.map((frame, index) => (
								<div
									key={frame.id}
									draggable={!busy}
									onDragStart={() => setDragged(frame.id)}
									onDragOver={(e) => e.preventDefault()}
									onDrop={(e) => {
										e.preventDefault();
										if (!dragged || busy) return;
										const frames = [...plan.frames];
										const from = frames.findIndex((f) => f.id === dragged);
										if (from < 0) return;
										frames.splice(index, 0, frames.splice(from, 1)[0]);
										update({
											...document,
											plans: document.plans.map((p) =>
												p.id === plan.id
													? {
															...p,
															frames: frames.map((f, i) => ({ ...f, time: plan.frames[i].time })),
														}
													: p,
											),
										});
										setDragged(null);
									}}
									className="min-w-36 space-y-1 rounded border border-border bg-card p-2 text-xs"
								>
									<button className="w-full text-left" onClick={() => seek(frame.time)}>
										镜头 {index + 1} · {frame.time.toFixed(2)}s
									</button>
									<select
										aria-label={`镜头 ${index + 1} 插值`}
										className={selectClass}
										value={frame.easing}
										disabled={!!busy}
										onChange={(e) =>
											update({
												...document,
												plans: document.plans.map((p) =>
													p.id === plan.id
														? {
																...p,
																frames: p.frames.map((f) =>
																	f.id === frame.id
																		? { ...f, easing: e.target.value as typeof f.easing }
																		: f,
																),
															}
														: p,
												),
											})
										}
									>
										<option value="smooth">平滑</option>
										<option value="linear">线性</option>
										<option value="cut">切镜</option>
									</select>
									<div className="flex gap-2">
										<button disabled={!!busy} onClick={() => void exportMedia(false, frame.id)}>
											导出 PNG
										</button>
										<button
											disabled={!!busy || index === 0}
											onClick={() =>
												update({
													...document,
													plans: document.plans.map((p) =>
														p.id === plan.id
															? { ...p, frames: p.frames.filter((f) => f.id !== frame.id) }
															: p,
													),
												})
											}
										>
											删除
										</button>
									</div>
								</div>
							))}
						</div>
					</div>
				</main>
				<aside className="w-full space-y-3 overflow-auto border-l border-border p-3 md:w-72 md:shrink-0">
					<fieldset disabled={!!busy || playing} className="space-y-3">
						<h3 className="text-sm font-medium">镜头与动画</h3>
						<VectorFields
							label="相机位置"
							value={preview.camera.position}
							onChange={(position) => editCamera({ ...preview.camera, position })}
						/>
						<VectorFields
							label="相机目标"
							value={preview.camera.target}
							onChange={(target) => editCamera({ ...preview.camera, target })}
						/>
						<NumberField
							label="视角 FOV"
							value={preview.camera.fov}
							min={10}
							max={120}
							step={1}
							onChange={(fov) => editCamera({ ...preview.camera, fov })}
						/>
						<select
							aria-label="动画方案"
							className={selectClass}
							value={document.selectedPlanId}
							onChange={(e) => {
								setPlaying(false);
								setTime(0);
								update({ ...document, selectedPlanId: e.target.value });
							}}
						>
							<option value="">自由编辑场景</option>
							{document.plans.map((p) => (
								<option key={p.id} value={p.id}>
									{p.name}
								</option>
							))}
						</select>
						{plan && (
							<>
								<Input
									aria-label="方案名称"
									value={plan.name}
									onChange={(e) =>
										update({
											...document,
											plans: document.plans.map((p) =>
												p.id === plan.id ? { ...p, name: e.target.value } : p,
											),
										})
									}
								/>
								<NumberField
									label="动画时长"
									value={plan.duration}
									min={Math.max(0.2, plan.frames.at(-1)?.time ?? 0)}
									max={300}
									onChange={(duration) =>
										update({
											...document,
											plans: document.plans.map((p) => (p.id === plan.id ? { ...p, duration } : p)),
										})
									}
								/>
								<p className="text-xs text-muted-foreground">
									{plan.instruction || "手动方案，尚无生成提示词记录"}
								</p>
								<Button
									size="sm"
									variant="outline"
									onClick={() => {
										const copy = {
											...structuredClone(plan),
											id: crypto.randomUUID(),
											name: `${plan.name} 副本`,
										};
										update({
											...document,
											plans: [...document.plans, copy],
											selectedPlanId: copy.id,
										});
									}}
								>
									复制方案
								</Button>
								<Button
									size="sm"
									variant="ghost"
									onClick={() =>
										update({
											...document,
											plans: document.plans.filter((p) => p.id !== plan.id),
											selectedPlanId: "",
										})
									}
								>
									删除方案
								</Button>
							</>
						)}
						<WorkflowNodeSettings
							type="textNode"
							config={config}
							onChange={(next) => {
								const preserved = { ...next, params: { ...next.params, director: document } };
								setConfig(preserved);
								props.onChange(preserved);
							}}
						/>
						<Textarea
							aria-label="导演台生成要求"
							value={config.prompt ?? ""}
							placeholder="描述场景、角色动作和运镜要求…"
							onChange={(e) => {
								const next = { ...config, prompt: e.target.value };
								setConfig(next);
								props.onChange(next);
							}}
						/>
						<Button
							className="w-full"
							disabled={!config.modelId || (!config.prompt?.trim() && !hasUpstreamInput)}
							onClick={() => void generate()}
						>
							生成动画
						</Button>
					</fieldset>
					<div className="flex flex-wrap gap-2">
						<Button
							size="sm"
							variant="outline"
							disabled={!!busy}
							onClick={() => void exportMedia(false)}
						>
							导出当前画面
						</Button>
						<Button size="sm" disabled={!!busy || !plan} onClick={() => void exportMedia(true)}>
							导出视频节点
						</Button>
					</div>
				</aside>
			</div>
			{json !== null && (
				<div
					className="absolute inset-4 z-10 flex flex-col gap-3 rounded border border-border bg-card p-4"
					data-workflow-popup="director-json"
				>
					<h3>场景 JSON</h3>
					<Textarea
						aria-label="导演台场景 JSON"
						className="min-h-0 flex-1 font-mono text-xs"
						value={json}
						onChange={(e) => setJson(e.target.value)}
					/>
					<div className="flex justify-end gap-2">
						<Button
							variant="outline"
							onClick={() => {
								const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
								const link = globalThis.document.createElement("a");
								link.href = url;
								link.download = "director-scene.json";
								link.click();
								setTimeout(() => URL.revokeObjectURL(url), 1000);
							}}
						>
							下载 JSON
						</Button>
						<Button variant="outline" onClick={() => setJson(null)}>
							取消
						</Button>
						<Button
							onClick={() => {
								try {
									update(parseDirectorDocument(JSON.parse(json)));
									setJson(null);
								} catch (failure) {
									setError(String(failure));
								}
							}}
						>
							校验并应用
						</Button>
					</div>
				</div>
			)}
			{(error || busy) && (
				<div className="flex items-center gap-3 border-t border-border p-2 text-sm">
					{error && (
						<p role="alert" className="text-error-foreground">
							{error}
						</p>
					)}
					{busy && (
						<>
							<p role="status">
								{busy}
								{busy === "导出视频" ? ` ${progress}%` : "…"}
							</p>
							<Button
								size="sm"
								variant="outline"
								onClick={() => controller.current?.abort(new Error("已取消"))}
							>
								取消任务
							</Button>
						</>
					)}
				</div>
			)}
		</div>
	);
}
