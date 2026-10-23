/**
 * 变换面板 —— 选中对象的位置、旋转、缩放。
 *
 * 三轴数值并排，复用场景面板的输入与拖动控件。
 *
 * 角色面板、模型面板、机位面板共用这一份实现，靠对象类型决定无障碍名前缀
 * （「角色位置 X」/「模型位置 X」/「机位位置 X」），与上游文案一致。
 */

import type { DirectorProject } from "../model/document";
import {
	renameObject,
	resetObjectTransform,
	setObjectTransform,
} from "../state/project-operations";
import {
	objectPositionRange,
	objectRotationRange,
	objectScaleRange,
	sceneLimits,
} from "../spec/scene";
import { DirectorAxisInput } from "./DirectorAxisInput";
import { DirectorStageSlider } from "./DirectorStageSlider";

export interface DirectorTransformPanelProps {
	project: DirectorProject;
	objectId: string | null;
	onChange: (project: DirectorProject) => void;
}

/** 无障碍名里的对象前缀，对齐上游三个面板各叫各的。 */
const kindLabel: Readonly<Record<"character" | "prop" | "camera", string>> = {
	character: "角色",
	prop: "模型",
	camera: "机位",
};

export const DirectorTransformPanel = ({
	project,
	objectId,
	onChange,
}: DirectorTransformPanelProps) => {
	const object = objectId ? project.objects.find((item) => item.id === objectId) : undefined;
	if (!object) {
		return <p className="p-3 text-xs text-muted-foreground">先在场景里选中一个对象。</p>;
	}

	const prefix = kindLabel[object.kind];
	const scaleRange = object.kind === "character" ? sceneLimits.characterScale : objectScaleRange;
	const update = (next: DirectorProject) => {
		if (next !== project) onChange(next);
	};

	/** 写单个轴的数值，保留其它分量不变。 */
	const setAxis = (channel: "position" | "rotation" | "scale", index: 0 | 1 | 2, value: number) => {
		const current = [...object.transform[channel]] as [number, number, number];
		current[index] = value;
		update(setObjectTransform(project, object.id, { [channel]: current }));
	};

	return (
		<div className="space-y-4">
			<div className="flex items-center justify-between gap-2">
				<label className="text-xs text-muted-foreground" htmlFor={"ds-name-" + object.id}>
					名称
				</label>
				<button
					type="button"
					className="shrink-0 rounded-md border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
					onClick={() => update(resetObjectTransform(project, object.id))}
				>
					重置变换
				</button>
			</div>

			<input
				id={"ds-name-" + object.id}
				key={object.id + object.name}
				aria-label={prefix + "名称"}
				defaultValue={object.name}
				onBlur={(event) => {
					update(renameObject(project, object.id, event.target.value));
					event.target.value = event.target.value.trim() || object.name;
				}}
				onKeyDown={(event) => {
					if (event.key === "Enter") event.currentTarget.blur();
				}}
			/>

			<DirectorAxisInput
				label="位置"
				ariaLabel={`${prefix}位置`}
				values={object.transform.position}
				range={objectPositionRange}
				onChange={(index, value) => setAxis("position", index, value)}
			/>
			<DirectorAxisInput
				label="旋转"
				ariaLabel={`${prefix}旋转`}
				values={object.transform.rotation}
				range={objectRotationRange}
				onChange={(index, value) => setAxis("rotation", index, value)}
			/>
			<DirectorAxisInput
				label="缩放"
				ariaLabel={`${prefix}缩放`}
				values={object.transform.scale}
				range={scaleRange}
				onChange={(index, value) => setAxis("scale", index, value)}
			/>

			<DirectorStageSlider
				label="统一缩放"
				ariaLabel={`${prefix}统一缩放滑杆`}
				unit="×"
				digits={2}
				value={object.transform.scale[0] ?? 1}
				range={scaleRange}
				onChange={(value) =>
					update(setObjectTransform(project, object.id, { scale: [value, value, value] }))
				}
			/>
			<p className="text-[11px] text-muted-foreground">
				{object.locked ? "对象已锁定：解锁后才能移动。" : "锁定对象可以防止误拖，锁定不影响渲染。"}
			</p>
		</div>
	);
};
