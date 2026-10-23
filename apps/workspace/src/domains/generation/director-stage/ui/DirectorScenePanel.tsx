/**
 * 场景属性面板 —— 上游「场景右侧属性面板」。
 *
 * 对象列表在左栏（`DirectorObjectTree`），这里只放**场景自身**的参数：
 * 整体平移/旋转/缩放、地面与网格、天空与全景。
 */

import type { DirectorProject } from "../model/document";
import { setScene } from "../state/project-operations";
import {
	objectPositionRange,
	objectRotationRange,
	objectScaleRange,
	sceneLimits,
} from "../spec/scene";
import type { DirectorWorkflowPanorama } from "../../lib/director-panorama";
import { DirectorPanoramaPanel } from "./DirectorPanoramaPanel";
import { DirectorAxisInput } from "./DirectorAxisInput";
import { DirectorStageSlider } from "./DirectorStageSlider";
import { DirectorStageSwitch } from "./DirectorStageSwitch";

export interface DirectorScenePanelProps {
	project: DirectorProject;
	onChange: (project: DirectorProject) => void;
	/** 画布连线过来的全景图候选（工作流入边）。 */
	workflowPanoramas?: readonly DirectorWorkflowPanorama[];
	onRemoveWorkflowPanorama?: (edgeId: string, sourceNodeId: string) => void;
}

export const DirectorScenePanel = ({
	project,
	onChange,
	workflowPanoramas,
	onRemoveWorkflowPanorama,
}: DirectorScenePanelProps) => {
	const update = (next: DirectorProject) => {
		if (next !== project) onChange(next);
	};
	const { scene } = project;

	return (
		<div className="space-y-5">
			<section className="space-y-2">
				<h4 className="text-xs font-medium text-foreground">场景变换</h4>
				<DirectorStageSlider
					label="场景缩放"
					ariaLabel="场景缩放滑杆"
					value={scene.scale}
					range={objectScaleRange}
					onChange={(scale) => update(setScene(project, { scale }))}
				/>
				<DirectorAxisInput
					label="场景平移"
					values={scene.position}
					range={objectPositionRange}
					onChange={(index, value) => {
						const position = [...scene.position] as [number, number, number];
						position[index] = value;
						update(setScene(project, { position }));
					}}
				/>
				<DirectorAxisInput
					label="场景旋转"
					values={scene.rotation}
					range={objectRotationRange}
					onChange={(index, value) => {
						const rotation = [...scene.rotation] as [number, number, number];
						rotation[index] = value;
						update(setScene(project, { rotation }));
					}}
				/>
			</section>

			<section className="space-y-2">
				<h4 className="text-xs font-medium text-foreground">天空与全景</h4>
				<DirectorPanoramaPanel
					project={project}
					onChange={onChange}
					workflowPanoramas={workflowPanoramas}
					onRemoveWorkflowPanorama={onRemoveWorkflowPanorama}
				/>
				{/* 颜色 + HEX：上游是同一个值两个入口，改哪个都同步。 */}
				<div className="ds-color-group">
					<span>天空颜色</span>
					<div className="ds-color-row">
						<input
							aria-label="天空颜色"
							type="color"
							className="h-6 w-12 rounded border border-border bg-transparent"
							value={scene.backgroundColor}
							onChange={(event) =>
								update(setScene(project, { backgroundColor: event.target.value }))
							}
						/>
						<input
							aria-label="天空颜色 HEX"
							className="h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] text-foreground"
							value={scene.backgroundColor}
							onChange={(event) =>
								update(setScene(project, { backgroundColor: event.target.value }))
							}
						/>
					</div>
				</div>
				<DirectorStageSlider
					label="全景球水平旋转"
					ariaLabel="全景球水平旋转滑杆"
					unit="°"
					value={scene.panoramaYaw}
					range={sceneLimits.panoramaYaw}
					onChange={(panoramaYaw) => update(setScene(project, { panoramaYaw }))}
				/>
				<DirectorStageSlider
					label="全景球半径"
					ariaLabel="全景球半径滑杆"
					unit="m"
					value={scene.panoramaRadius}
					range={sceneLimits.panoramaRadius}
					onChange={(panoramaRadius) => update(setScene(project, { panoramaRadius }))}
				/>
			</section>
			<div className="ds-scene-switches">
				<DirectorStageSwitch
					label="显示地面"
					checked={scene.showGround}
					onChange={(showGround) => update(setScene(project, { showGround }))}
				/>
				<DirectorStageSwitch
					label="网格显示"
					checked={scene.showGrid}
					onChange={(showGrid) => update(setScene(project, { showGrid }))}
				/>
				<DirectorStageSwitch
					label="网格吸附"
					checked={scene.snapToGrid}
					onChange={(snapToGrid) => update(setScene(project, { snapToGrid }))}
				/>
				<DirectorStageSwitch
					label="显示名称标签"
					checked={scene.showLabels}
					onChange={(showLabels) => update(setScene(project, { showLabels }))}
				/>
			</div>
			<section className="space-y-2">
				<h4 className="text-xs font-medium text-foreground">地面与网格</h4>
				<DirectorStageSlider
					label="地面高度"
					ariaLabel="地面高度滑杆"
					unit="m"
					value={scene.groundHeight}
					range={sceneLimits.groundHeight}
					onChange={(groundHeight) => update(setScene(project, { groundHeight }))}
				/>
				<DirectorStageSlider
					label="地面透明度"
					ariaLabel="地面透明度滑杆"
					value={scene.groundOpacity}
					range={sceneLimits.groundOpacity}
					onChange={(groundOpacity) => update(setScene(project, { groundOpacity }))}
				/>
			</section>
		</div>
	);
};
