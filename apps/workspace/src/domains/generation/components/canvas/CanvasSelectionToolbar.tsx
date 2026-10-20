import { Columns3, CopyPlus, LayoutGrid, Rows3, Ungroup } from "lucide-react";
import type { SelectionLayout } from "../../lib/workflow-canvas-editing";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils";

/**
 * 多选节点上方的悬浮操作条，对应官方
 * `panels/canvas/components/selectionToolbar.vue`。
 *
 * 官方结构：`[水平排列][垂直排列][宫格排列] │ [创建副本][打组][解组]`，
 * 卡片贴在选区上沿居中、左右按画布宽度夹取；拖动框选的过程中隐藏。
 * 这里只做展示与回调，排列/打组/解组的实现仍在画布编辑器里，
 * 和右键菜单共用同一批函数，避免两套逻辑。
 */
export interface CanvasSelectionToolbarProps {
	/** 选区上沿中点的容器坐标。 */
	anchor: { x: number; y: number };
	/** 画布容器尺寸，用于夹取，避免贴边时被裁掉。 */
	bounds: { width: number; height: number };
	/** 选中节点太少或没有尺寸时，排列按钮置灰（官方 canArrangeSelection）。 */
	canArrange: boolean;
	/** 选区里含分组时，「解组」可用（官方 hasGroup）。 */
	hasGroup: boolean;
	onArrange: (layout: SelectionLayout) => void;
	onDuplicate: () => void;
	onGroup: () => void;
	onUngroup: () => void;
}

const arrangeActions = [
	{ layout: "horizontal", label: "水平排列", icon: Columns3 },
	{ layout: "vertical", label: "垂直排列", icon: Rows3 },
	{ layout: "grid", label: "宫格排列", icon: LayoutGrid },
] as const;

export function CanvasSelectionToolbar({
	anchor,
	bounds,
	canArrange,
	hasGroup,
	onArrange,
	onDuplicate,
	onGroup,
	onUngroup,
}: CanvasSelectionToolbarProps) {
	const left = Math.max(48, Math.min(anchor.x, Math.max(48, bounds.width - 48)));
	const top = Math.max(40, anchor.y);
	return (
		<div
			role="toolbar"
			aria-label="选区操作"
			className={cn(
				"absolute z-20 flex w-max -translate-x-1/2 -translate-y-full items-center gap-0.5",
				"rounded-lg border border-border bg-card p-1 shadow-md",
			)}
			style={{ left, top }}
			onPointerDown={(event) => event.stopPropagation()}
			onClick={(event) => event.stopPropagation()}
		>
			{arrangeActions.map(({ layout, label, icon: Icon }) => (
				<Button
					key={layout}
					size="sm"
					variant="ghost"
					title={label}
					disabled={!canArrange}
					onClick={() => onArrange(layout)}
				>
					<Icon className="size-4" />
					{label}
				</Button>
			))}
			<span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-border" />
			<Button size="sm" variant="ghost" title="创建副本" onClick={onDuplicate}>
				<CopyPlus className="size-4" />
				创建副本
			</Button>
			<Button size="sm" variant="ghost" title="打组" onClick={onGroup}>
				<LayoutGrid className="size-4" />
				打组
			</Button>
			<Button size="sm" variant="ghost" title="解组" disabled={!hasGroup} onClick={onUngroup}>
				<Ungroup className="size-4" />
				解组
			</Button>
		</div>
	);
}
