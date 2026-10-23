/**
 * 模型颜色 —— 选中基础几何体时的单色设置。
 *
 * 导入的模型自带材质，颜色改了也看不到，所以这里只在几何体道具上出现；
 * 取色器和 HEX 输入写同一个值（上游角色/模型面板的颜色也是这两个入口）。
 */

import type { DirectorProject } from "../model/document";
import { setPropColor } from "../state/project-operations";

export interface DirectorPropHuePanelProps {
	project: DirectorProject;
	objectId: string;
	onChange: (project: DirectorProject) => void;
}

/** 几何体默认色，与新建几何体时写入的一致。 */
const fallbackColor = "#9AA3B2";

export const DirectorPropHuePanel = ({
	project,
	objectId,
	onChange,
}: DirectorPropHuePanelProps) => {
	const prop = project.objects.find((object) => object.id === objectId);
	if (!prop || prop.kind !== "prop") return null;
	// 只有基础几何体有颜色；导入模型贴的是自己的材质。
	if (!prop.geometryType) return null;

	const color = prop.color ?? fallbackColor;

	return (
		<section className="space-y-2">
			<h4 className="text-xs font-medium text-foreground">模型颜色</h4>
			<div className="flex items-center gap-2">
				<input
					aria-label="模型颜色"
					type="color"
					className="h-7 w-12 rounded border border-border bg-transparent"
					value={color}
					onChange={(event) => onChange(setPropColor(project, prop.id, event.target.value))}
				/>
				<input
					aria-label="模型颜色 HEX"
					className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-[11px] text-foreground"
					value={color}
					onChange={(event) => onChange(setPropColor(project, prop.id, event.target.value))}
				/>
			</div>
		</section>
	);
};
