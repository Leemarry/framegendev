/**
 * 群众阵列 —— 一排人不是 N 个独立角色，而是"一个阵列 + N 个成员"。
 *
 * 数据上分两处，各管一件事：
 * - `project.crowds`：**编排参数**（行、列、间距、锚点、素体），唯一事实源；
 * - 角色对象上的 `crowdId`/`crowdLabel`：**成员关系**，跟着角色走。
 *
 * 这样时间轴可以针对整个阵列打一条轨道（`targetType: "crowd"`），
 * 同时每个成员仍然能被单独选中调姿势。
 *
 * 网格数值对齐上游：以锚点为中心向两侧铺开，行优先排列，
 * 坐标保留 4 位小数并消掉负零 —— 这些值会写进节点 JSON。
 */

import type { BodyTypeId } from "../spec/body-types";
import { defaultBodyTypeId } from "../spec/body-types";
import { sceneLimits } from "../spec/scene";
import { clampToRange, type Vec3 } from "../spec/types";

/** 一个群众阵列的编排参数。 */
export interface DirectorCrowd {
	id: string;
	/** 显示名，如「群众（3x3）」。 */
	label: string;
	rows: number;
	columns: number;
	/** 相邻两人的间距（米）。 */
	spacing: number;
	/** 阵列中心的位置。 */
	position: Vec3;
	bodyType: BodyTypeId;
}

/** 新阵列的默认规模：3x3、间距 1.2 米，够看出"一群人"又不至于糊成一片。 */
export const crowdDefaults = {
	rows: 3,
	columns: 3,
	spacing: 1.2,
	position: [0, 0, 4] as Vec3,
} as const;

/** 阵列显示名，与上游一致。 */
export const crowdLabel = (rows: number, columns: number): string => `群众（${rows}x${columns}）`;

/**
 * 把规模收进合法范围。
 *
 * 上下限都取自 `sceneLimits`（唯一事实源）：行列为 1–12、间距 0.1–10。
 * 上限必须夹紧 —— 越界值若流进 `crowdGridOffsets`，一份脏数据就能乘出
 * 成千上万个角色把渲染器拖死。下限夹紧则保证「0 行」不会变成空阵列。
 */
export const normalizeCrowdSize = (rows: number, columns: number, spacing: number) => ({
	rows: Math.round(clampToRange(Number.isFinite(rows) ? rows : 1, sceneLimits.crowdRows, 1)),
	columns: Math.round(
		clampToRange(Number.isFinite(columns) ? columns : 1, sceneLimits.crowdColumns, 1),
	),
	spacing: clampToRange(Number.isFinite(spacing) ? spacing : 1, sceneLimits.crowdSpacing, 1),
});

/** 保留 4 位小数，同时把 `-0` 归一成 `0`。 */
const round4 = (value: number): number => {
	const rounded = Math.round(value * 1000) / 1000;
	return rounded === 0 ? 0 : rounded;
};

/**
 * 阵列的成员偏移：以原点为中心，行优先（先排第一排，从左到右）。
 * 单位米，Y 恒为 0 —— 竖直位置由角色的 `body.offsetY` 决定，不在这里。
 */
export const crowdGridOffsets = (rows: number, columns: number, spacing: number): Vec3[] => {
	const size = normalizeCrowdSize(rows, columns, spacing);
	const offsets: Vec3[] = [];
	for (let row = 0; row < size.rows; row += 1) {
		for (let column = 0; column < size.columns; column += 1) {
			offsets.push([
				round4(column * size.spacing - ((size.columns - 1) * size.spacing) / 2),
				0,
				round4(row * size.spacing - ((size.rows - 1) * size.spacing) / 2),
			]);
		}
	}
	return offsets;
};

/** 阵列的成员位置 = 锚点 + 偏移。 */
export const crowdMemberPositions = (crowd: DirectorCrowd): Vec3[] => {
	const [x, y, z] = crowd.position;
	return crowdGridOffsets(crowd.rows, crowd.columns, crowd.spacing).map(
		([dx, dy, dz]) => [x + dx, y + dy, z + dz] as Vec3,
	);
};

/** 新阵列的编排参数。 */
export const createCrowdRecord = (
	id: string,
	options: {
		rows?: number;
		columns?: number;
		spacing?: number;
		position?: Vec3;
		bodyType?: BodyTypeId;
	} = {},
): DirectorCrowd => {
	const size = normalizeCrowdSize(
		options.rows ?? crowdDefaults.rows,
		options.columns ?? crowdDefaults.columns,
		options.spacing ?? crowdDefaults.spacing,
	);
	return {
		id,
		label: crowdLabel(size.rows, size.columns),
		rows: size.rows,
		columns: size.columns,
		spacing: size.spacing,
		position: options.position ?? ([...crowdDefaults.position] as Vec3),
		bodyType: options.bodyType ?? defaultBodyTypeId,
	};
};
