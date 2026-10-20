import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	ArrowLeftToLine,
	Circle,
	Eraser,
	Pencil,
	RotateCcw,
	RotateCw,
	Square,
	Trash2,
	Type,
} from "lucide-react";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { useToast } from "@/hooks/useToast";
import { Button } from "@/shared/components/ui/button";

export type MarkTool = "brush" | "rectangle" | "circle" | "text" | "eraser";

type Point = { x: number; y: number };

/**
 * 标记动作。对应 Toonflow `imageNode/components/imageEditor.vue`：
 * 笔迹、矩形、圆形、文本、橡皮擦，全部画在图片上方的一层独立画布上，
 * 保存时与底图合成一张 PNG，再作为新素材插入画布。
 */
type MarkShape =
	| { kind: "stroke"; tool: "brush" | "eraser"; points: Point[]; width: number; color: string }
	| { kind: "rect"; start: Point; end: Point; width: number; color: string }
	| { kind: "circle"; start: Point; end: Point; width: number; color: string }
	| { kind: "text"; x: number; y: number; text: string; size: number; color: string };

export interface ImageMarkState {
	active: boolean;
	image: HTMLImageElement | null;
	shapes: MarkShape[];
	tool: MarkTool;
	setTool: (tool: MarkTool) => void;
	color: string;
	setColor: (color: string) => void;
	size: number;
	setSize: (size: number) => void;
	/** 文本工具正在输入的位置；为 null 表示没有未提交的文本。 */
	textDraft: { x: number; y: number } | null;
	textValue: string;
	setTextValue: (value: string) => void;
	commitText: () => void;
	busy: boolean;
	start: () => void;
	cancel: () => void;
	undo: () => void;
	redo: () => void;
	clear: () => void;
	save: () => void;
	canUndo: boolean;
	canRedo: boolean;
	canvasHandlers: {
		onPointerDown: (event: React.PointerEvent<HTMLCanvasElement>) => void;
		onPointerMove: (event: React.PointerEvent<HTMLCanvasElement>) => void;
		onPointerUp: () => void;
		onPointerCancel: () => void;
	};
}

/**
 * 标记状态机。画布与工具条是两块独立 UI（画布盖在节点图片上、工具条在浮动条里），
 * 靠这个 hook 共享同一份状态，避免两处各存一份。
 */
export function useImageMark({
	src,
	label,
	projectId,
	onSaved,
}: {
	src: string | undefined;
	label: string;
	projectId: string;
	onSaved: (assets: MediaAsset[]) => void;
}): ImageMarkState {
	const [active, setActive] = useState(false);
	const [image, setImage] = useState<HTMLImageElement | null>(null);
	const [shapes, setShapes] = useState<MarkShape[]>([]);
	const [redoStack, setRedoStack] = useState<MarkShape[]>([]);
	const [tool, setTool] = useState<MarkTool>("brush");
	const [color, setColor] = useState("#ff3b30");
	const [size, setSize] = useState(8);
	const [textDraft, setTextDraft] = useState<{ x: number; y: number } | null>(null);
	const [textValue, setTextValue] = useState("");
	const [busy, setBusy] = useState(false);
	const draftShape = useRef<MarkShape | null>(null);
	const toast = useToast();

	// 进入标记时才加载底图：平时只看预览，不需要再取一份原始像素。
	useEffect(() => {
		if (!active || !src) return;
		const next = new Image();
		next.crossOrigin = "anonymous";
		next.onload = () => setImage(next);
		next.onerror = () => toast.error("图片读取失败", { description: "请检查素材是否可访问" });
		next.src = src;
		return () => {
			next.onload = null;
			next.onerror = null;
		};
	}, [active, src, toast]);

	const start = useCallback(() => {
		setActive(true);
		setShapes([]);
		setRedoStack([]);
	}, []);

	const cancel = useCallback(() => {
		setActive(false);
		setShapes([]);
		setRedoStack([]);
		setTextDraft(null);
		setTextValue("");
	}, []);

	const commitText = useCallback(() => {
		setTextDraft((draft) => {
			if (draft && textValue.trim())
				setShapes((current) => [
					...current,
					{ kind: "text", x: draft.x, y: draft.y, text: textValue, size, color },
				]);
			return null;
		});
		setTextValue("");
	}, [color, size, textValue]);

	const point = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
		const canvas = event.currentTarget;
		const rect = canvas.getBoundingClientRect();
		return {
			x: ((event.clientX - rect.left) * canvas.width) / rect.width,
			y: ((event.clientY - rect.top) * canvas.height) / rect.height,
		};
	};

	const canvasHandlers = {
		onPointerDown: (event: React.PointerEvent<HTMLCanvasElement>) => {
			if (busy || !image || event.button !== 0) return;
			const at = point(event);
			if (tool === "text") {
				commitText();
				setTextDraft(at);
				return;
			}
			event.currentTarget.setPointerCapture(event.pointerId);
			const shape: MarkShape =
				tool === "rectangle"
					? { kind: "rect", start: at, end: at, width: size, color }
					: tool === "circle"
						? { kind: "circle", start: at, end: at, width: size, color }
						: {
								kind: "stroke",
								tool: tool === "eraser" ? "eraser" : "brush",
								points: [at],
								width: size,
								color,
							};
			draftShape.current = shape;
			setRedoStack([]);
			setShapes((current) => [...current, shape]);
		},
		onPointerMove: (event: React.PointerEvent<HTMLCanvasElement>) => {
			const draft = draftShape.current;
			if (!draft || draft.kind === "text") return;
			const at = point(event);
			const next: MarkShape =
				draft.kind === "stroke"
					? { ...draft, points: [...draft.points, at] }
					: { ...draft, end: at };
			draftShape.current = next;
			setShapes((current) => [...current.slice(0, -1), next]);
		},
		onPointerUp: () => {
			draftShape.current = null;
		},
		onPointerCancel: () => {
			draftShape.current = null;
		},
	};

	const undo = useCallback(() => {
		setShapes((current) => {
			const last = current.at(-1);
			if (last) setRedoStack((stack) => [...stack, last]);
			return current.slice(0, -1);
		});
	}, []);

	const redo = useCallback(() => {
		setRedoStack((current) => {
			const last = current.at(-1);
			if (last) setShapes((shapesNow) => [...shapesNow, last]);
			return current.slice(0, -1);
		});
	}, []);

	const clear = useCallback(() => {
		setShapes([]);
		setRedoStack([]);
	}, []);

	const save = useCallback(async () => {
		if (!image || busy) return;
		setBusy(true);
		try {
			const result = document.createElement("canvas");
			result.width = image.naturalWidth;
			result.height = image.naturalHeight;
			const ctx = result.getContext("2d")!;
			ctx.drawImage(image, 0, 0);
			// 还没提交的文本也要进图，否则「输入了字但没点别处」会丢掉这段内容。
			drawMark(
				ctx,
				textDraft && textValue.trim()
					? [
							...shapes,
							{
								kind: "text",
								x: textDraft.x,
								y: textDraft.y,
								text: textValue,
								size,
								color,
							},
						]
					: shapes,
			);
			const blob = await new Promise<Blob>((resolve, reject) =>
				result.toBlob(
					(value) => (value ? resolve(value) : reject(new Error("图片导出失败"))),
					"image/png",
				),
			);
			const asset = await uploadMediaAsset(
				new File([blob], `${label}-标记.png`, { type: "image/png" }),
				projectId,
			);
			toast.success("已生成标记图片");
			onSaved([asset]);
			cancel();
		} catch (failure) {
			toast.error("标记保存失败", { description: String(failure) });
		} finally {
			setBusy(false);
		}
	}, [
		busy,
		cancel,
		color,
		image,
		label,
		onSaved,
		projectId,
		shapes,
		size,
		textDraft,
		textValue,
		toast,
	]);

	return useMemo(
		() => ({
			active,
			image,
			shapes,
			tool,
			setTool,
			color,
			setColor,
			size,
			setSize,
			textDraft,
			textValue,
			setTextValue,
			commitText,
			busy,
			start,
			cancel,
			undo,
			redo,
			clear,
			save: () => void save(),
			canUndo: shapes.length > 0,
			canRedo: redoStack.length > 0,
			canvasHandlers,
		}),
		[
			active,
			busy,
			cancel,
			clear,
			color,
			commitText,
			image,
			redo,
			redoStack.length,
			save,
			shapes,
			size,
			start,
			textDraft,
			textValue,
			tool,
			undo,
		],
	);
}

/** 盖在节点图片上的标记画布；尺寸跟底图一致，按显示尺寸缩放。 */
export function ImageMarkCanvas({ mark }: { mark: ImageMarkState }) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const canvas = canvasRef.current;
		const image = mark.image;
		if (!canvas || !image) return;
		canvas.width = image.naturalWidth;
		canvas.height = image.naturalHeight;
		const ctx = canvas.getContext("2d")!;
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		drawMark(ctx, mark.shapes);
	}, [mark.image, mark.shapes]);
	if (!mark.active || !mark.image) return null;
	return (
		<div className="absolute inset-0">
			<canvas
				ref={canvasRef}
				aria-label="图片标记画布"
				className="nodrag nopan nowheel size-full touch-none"
				style={{ cursor: mark.tool === "text" ? "text" : "crosshair" }}
				{...mark.canvasHandlers}
			/>
			{mark.textDraft && (
				<textarea
					autoFocus
					aria-label="标记文本"
					rows={1}
					value={mark.textValue}
					onChange={(event) => mark.setTextValue(event.target.value)}
					onBlur={mark.commitText}
					onKeyDown={(event) => {
						event.stopPropagation();
						if (event.key === "Enter") mark.commitText();
						if (event.key === "Escape") mark.commitText();
					}}
					className="nodrag nopan absolute w-32 rounded border border-primary bg-background/90 p-1 text-xs"
					style={{
						left: `${(mark.textDraft.x / (mark.image?.naturalWidth ?? 1)) * 100}%`,
						top: `${(mark.textDraft.y / (mark.image?.naturalHeight ?? 1)) * 100}%`,
					}}
				/>
			)}
		</div>
	);
}

const tools: { id: MarkTool; label: string; icon: typeof Pencil }[] = [
	{ id: "brush", label: "画笔", icon: Pencil },
	{ id: "rectangle", label: "矩形", icon: Square },
	{ id: "circle", label: "圆形", icon: Circle },
	{ id: "text", label: "文本", icon: Type },
	{ id: "eraser", label: "橡皮擦", icon: Eraser },
];

/** 标记进行中的浮动条内容，顶替普通工具栏（对应官方把画笔条 teleport 到 top 槽）。 */
export function ImageMarkToolbar({ mark }: { mark: ImageMarkState }) {
	return (
		<>
			<Button size="sm" variant="ghost" disabled={mark.busy} onClick={mark.cancel}>
				<ArrowLeftToLine className="size-4" />
				标记
			</Button>
			{tools.map(({ id, label, icon: Icon }) => (
				<Button
					key={id}
					size="icon"
					variant={mark.tool === id ? "secondary" : "ghost"}
					title={label}
					aria-label={label}
					aria-pressed={mark.tool === id}
					disabled={mark.busy}
					onClick={() => mark.setTool(id)}
				>
					<Icon className="size-4" />
				</Button>
			))}
			<input
				type="color"
				aria-label="画笔颜色"
				title="画笔颜色"
				value={mark.color}
				disabled={mark.busy}
				onChange={(event) => mark.setColor(event.target.value)}
				className="nodrag nopan h-6 w-6 cursor-pointer rounded border border-border bg-transparent"
			/>
			<label className="flex items-center gap-1 text-xs text-muted-foreground">
				{mark.tool === "text" ? "字号" : "粗细"}
				<input
					type="range"
					aria-label={mark.tool === "text" ? "文本字号" : "画笔粗细"}
					min={mark.tool === "text" ? 12 : 2}
					max={60}
					value={mark.size}
					disabled={mark.busy}
					onChange={(event) => mark.setSize(Number(event.target.value))}
					className="nodrag nopan w-16"
				/>
				<span>{mark.size}</span>
			</label>
			<Button
				size="icon"
				variant="ghost"
				title="撤销"
				aria-label="撤销标记"
				disabled={mark.busy || !mark.canUndo}
				onClick={mark.undo}
			>
				<RotateCcw className="size-4" />
			</Button>
			<Button
				size="icon"
				variant="ghost"
				title="恢复"
				aria-label="恢复标记"
				disabled={mark.busy || !mark.canRedo}
				onClick={mark.redo}
			>
				<RotateCw className="size-4" />
			</Button>
			<Button
				size="icon"
				variant="ghost"
				title="清空标记"
				aria-label="清空标记"
				disabled={mark.busy || !mark.canUndo}
				onClick={mark.clear}
			>
				<Trash2 className="size-4" />
			</Button>
			<Button
				size="sm"
				disabled={mark.busy || (!mark.canUndo && !mark.textValue.trim())}
				onClick={mark.save}
			>
				{mark.busy ? "保存中…" : "保存"}
			</Button>
		</>
	);
}

/** 把标记合成到目标画布；橡皮擦用 destination-out 擦掉已画的笔迹。 */
function drawMark(ctx: CanvasRenderingContext2D, shapes: readonly MarkShape[]) {
	for (const shape of shapes) {
		if (shape.kind === "text") {
			ctx.globalCompositeOperation = "source-over";
			ctx.fillStyle = shape.color;
			ctx.font = `${shape.size}px sans-serif`;
			shape.text
				.split("\n")
				.forEach((line, index) => ctx.fillText(line, shape.x, shape.y + shape.size * (index + 1)));
			continue;
		}
		if (shape.kind === "rect" || shape.kind === "circle") {
			ctx.globalCompositeOperation = "source-over";
			ctx.strokeStyle = shape.color;
			ctx.lineWidth = shape.width;
			ctx.beginPath();
			if (shape.kind === "rect") {
				ctx.strokeRect(
					shape.start.x,
					shape.start.y,
					shape.end.x - shape.start.x,
					shape.end.y - shape.start.y,
				);
			} else {
				const rx = Math.abs(shape.end.x - shape.start.x) / 2;
				const ry = Math.abs(shape.end.y - shape.start.y) / 2;
				ctx.ellipse(
					Math.min(shape.start.x, shape.end.x) + rx,
					Math.min(shape.start.y, shape.end.y) + ry,
					rx,
					ry,
					0,
					0,
					Math.PI * 2,
				);
				ctx.stroke();
			}
			continue;
		}
		ctx.globalCompositeOperation = shape.tool === "eraser" ? "destination-out" : "source-over";
		ctx.strokeStyle = shape.color;
		ctx.lineWidth = shape.width;
		ctx.lineJoin = "round";
		ctx.lineCap = "round";
		ctx.beginPath();
		shape.points.forEach((point, index) =>
			index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y),
		);
		if (shape.points.length === 1) ctx.lineTo(shape.points[0].x + 0.1, shape.points[0].y);
		ctx.stroke();
	}
	ctx.globalCompositeOperation = "source-over";
}
