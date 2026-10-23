/**
 * 导演台共享基础类型 —— 只放被两层以上共用的形状，避免各处各写一份。
 */

/** 三维向量：位置（米）或欧拉角（度）。 */
export type Vec3 = [number, number, number];

/** 数值范围，滑杆与校验共用。 */
export interface Range {
	min: number;
	max: number;
	step: number;
}

/** 把一个可能越界/非有限的数字夹到范围内；非有限值退回 `fallback`。 */
export const clampToRange = (value: number, range: Range, fallback?: number): number => {
	if (!Number.isFinite(value)) return fallback ?? range.min;
	return Math.min(range.max, Math.max(range.min, value));
};
