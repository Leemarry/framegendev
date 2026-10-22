import { dramiPoseHasFallback, dramiPoses } from "../pose";
import { auraPet } from "./builtin/aura";
import { kikiPet } from "./builtin/kiki";
import { nenePet } from "./builtin/nene";
import { nomiPet } from "./builtin/nomi";
import { petSchemaVersion, type PetPaint, type PetDefinition } from "./types";

/**
 * 宠物注册表：内置宠物 + 用户导入的宠物包。
 *
 * 导入只做校验，不重建对象，所以宠物包里渲染器不认识的字段会原样保留；
 * 校验不过的条目不会被静默丢弃，`resolvePets` 会把它们计入 `invalidCount`
 * 让界面如实提示。
 */

export const builtinPets: readonly PetDefinition[] = [nomiPet, kikiPet, auraPet, nenePet];

export const defaultPetId = nomiPet.id;

export type PetImportResult = { ok: true; pet: PetDefinition } | { ok: false; error: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number =>
	typeof value === "number" && Number.isFinite(value);

const isColor = (value: unknown): value is string =>
	typeof value === "string" && value.trim().length > 0 && value.length <= 40;

const petIdPattern = /^[a-z0-9][a-z0-9_-]{0,39}$/;

const paintKeywords: readonly PetPaint[] = [
	"bodyGradient",
	"bodyInner",
	"glass",
	"eye",
	"aura",
	"none",
];

const isPaint = (value: unknown): boolean => {
	if (value === undefined) return true;
	if (typeof value === "string") return paintKeywords.includes(value as PetPaint);
	return (
		isRecord(value) &&
		isColor(value.color) &&
		(value.opacity === undefined || isNumber(value.opacity))
	);
};

const shapeError = (shape: unknown, at: string): string | null => {
	if (!isRecord(shape)) return `${at} 需要是形状对象`;
	if (!isPaint(shape.fill) || !isPaint(shape.stroke)) return `${at} 的填充或描边颜色不合法`;
	if (shape.strokeWidth !== undefined && !isNumber(shape.strokeWidth))
		return `${at} 的 strokeWidth 需要是数字`;
	if (shape.kind === "path")
		return typeof shape.d === "string" && shape.d.trim().length > 0 ? null : `${at} 缺少 path 的 d`;
	if (shape.kind === "ellipse")
		return [shape.cx, shape.cy, shape.rx, shape.ry].every(isNumber)
			? null
			: `${at} 的椭圆 cx/cy/rx/ry 需要是数字`;
	return `${at} 的 kind 只能是 path 或 ellipse`;
};

const shapeListError = (value: unknown, at: string, allowEmpty = false): string | null => {
	if (!Array.isArray(value) || (!allowEmpty && value.length === 0))
		return `${at} 需要是非空形状数组`;
	for (const [index, shape] of value.entries()) {
		const error = shapeError(shape, `${at}[${index}]`);
		if (error) return error;
	}
	return null;
};

const pairError = (value: unknown, at: string): string | null =>
	Array.isArray(value) && value.length === 2 && value.every(isNumber)
		? null
		: `${at} 需要是两个数字组成的坐标`;

const channelError = (value: unknown, at: string): string | null => {
	if (value === undefined) return null;
	if (!isRecord(value)) return `${at} 需要是 { base, amplitude, frequency, phase } 对象`;
	for (const key of ["base", "amplitude", "frequency", "phase"]) {
		if (value[key] !== undefined && !isNumber(value[key])) return `${at}.${key} 需要是数字`;
	}
	return null;
};

const limbError = (value: unknown, at: string): string | null => {
	if (!isRecord(value)) return `${at} 需要是 { pivot, shapes } 对象`;
	const pivotError = pairError(value.pivot, `${at}.pivot`);
	if (pivotError) return pivotError;
	return shapeListError(value.shapes, `${at}.shapes`);
};

const artError = (art: unknown): string | null => {
	if (!isRecord(art)) return "art 需要是对象";
	if (typeof art.viewBox !== "string" || art.viewBox.trim().length === 0)
		return "art.viewBox 需要是 SVG 视口字符串";
	const pivotError = pairError(art.pivot, "art.pivot");
	if (pivotError) return pivotError;
	const bodyError = shapeListError(art.body, "art.body");
	if (bodyError) return bodyError;

	if (!isRecord(art.eyes)) return "art.eyes 需要是对象";
	const offsetError = pairError(art.eyes.offset, "art.eyes.offset");
	if (offsetError) return offsetError;
	for (const variant of ["normal", "happy", "shock"] as const) {
		const error = shapeListError(art.eyes[variant], `art.eyes.${variant}`);
		if (error) return error;
	}
	if (art.eyes.thinking !== undefined) {
		const thinkingError = shapeListError(art.eyes.thinking, "art.eyes.thinking");
		if (thinkingError) return thinkingError;
	}

	if (art.appendage !== undefined) {
		if (!isRecord(art.appendage)) return "art.appendage 需要是对象";
		if (art.appendage.kind === "tentacles") {
			for (const key of ["count", "startX", "stepX", "startY", "length", "amplitude"]) {
				if (!isNumber(art.appendage[key])) return `art.appendage.${key} 需要是数字`;
			}
		} else if (art.appendage.kind === "tail") {
			const originError = pairError(art.appendage.origin, "art.appendage.origin");
			if (originError) return originError;
			if (typeof art.appendage.path !== "string" || art.appendage.path.trim().length === 0)
				return "art.appendage.path 需要是 SVG 路径";
			if (art.appendage.detail !== undefined) {
				const detailError = shapeListError(art.appendage.detail, "art.appendage.detail", true);
				if (detailError) return detailError;
			}
		} else {
			return "art.appendage.kind 只能是 tentacles 或 tail";
		}
	}

	if (art.ears !== undefined) {
		if (!isRecord(art.ears)) return "art.ears 需要是对象";
		for (const side of ["left", "right"] as const) {
			const ear = art.ears[side];
			if (!isRecord(ear)) return `art.ears.${side} 需要是对象`;
			const earPivotError = pairError(ear.pivot, `art.ears.${side}.pivot`);
			if (earPivotError) return earPivotError;
			const shapesError = shapeListError(ear.shapes, `art.ears.${side}.shapes`);
			if (shapesError) return shapesError;
		}
	}

	if (art.aura !== undefined) {
		if (!isRecord(art.aura)) return "art.aura 需要是对象";
		if (![art.aura.cx, art.aura.cy, art.aura.r].every(isNumber))
			return "art.aura 的 cx/cy/r 需要是数字";
		if (art.aura.strokeWidth !== undefined && !isNumber(art.aura.strokeWidth))
			return "art.aura.strokeWidth 需要是数字";
		if (art.aura.dash !== undefined && typeof art.aura.dash !== "string")
			return "art.aura.dash 需要是字符串";
	}

	for (const side of ["pendants", "topknot"] as const) {
		const value = art[side];
		if (value === undefined) continue;
		if (side === "topknot") {
			const topknotError = limbError(art.topknot, "art.topknot");
			if (topknotError) return topknotError;
			continue;
		}
		if (!isRecord(value)) return "art.pendants 需要是 { left, right } 对象";
		for (const edge of ["left", "right"] as const) {
			const error = limbError(value[edge], `art.pendants.${edge}`);
			if (error) return error;
		}
	}

	if (art.rings !== undefined) {
		if (!Array.isArray(art.rings) || art.rings.length === 0) return "art.rings 需要是非空数组";
		for (const [index, ring] of art.rings.entries()) {
			if (!isRecord(ring)) return `art.rings[${index}] 需要是对象`;
			if (!isNumber(ring.r) || !isNumber(ring.strokeWidth))
				return `art.rings[${index}] 的 r / strokeWidth 需要是数字`;
			if (!isPaint(ring.stroke)) return `art.rings[${index}].stroke 颜色不合法`;
			if (ring.dash !== undefined && typeof ring.dash !== "string")
				return `art.rings[${index}].dash 需要是字符串`;
			if (ring.opacity !== undefined && !isNumber(ring.opacity))
				return `art.rings[${index}].opacity 需要是数字`;
		}
	}

	return null;
};

const themesError = (themes: unknown): string | null => {
	if (!isRecord(themes)) return "themes 需要包含各姿态的配色";
	for (const pose of dramiPoses) {
		const palette = themes[pose];
		if (palette === undefined && dramiPoseHasFallback(pose)) {
			// 后加姿态对宠物包是可选的：缺省时渲染器沿回落链取，
			// 这样历史宠物包不必补图也仍然可用。
			continue;
		}
		if (!isRecord(palette)) return `themes.${pose} 缺失`;
		for (const key of ["light", "mid", "dark", "eye", "aura"] as const) {
			if (!isColor(palette[key])) return `themes.${pose}.${key} 需要是颜色字符串`;
		}
	}
	return null;
};

const motionError = (motion: unknown): string | null => {
	if (!isRecord(motion)) return "motion 需要包含各姿态的动效";
	for (const pose of dramiPoses) {
		const value = motion[pose];
		if (value === undefined && dramiPoseHasFallback(pose)) continue;
		if (!isRecord(value)) return `motion.${pose} 缺失`;
		for (const key of [
			"bodyX",
			"bodyY",
			"rotate",
			"scaleX",
			"scaleY",
			"earLeft",
			"earRight",
			"pendantLeft",
			"pendantRight",
			"topknot",
		]) {
			const error = channelError(value[key], `motion.${pose}.${key}`);
			if (error) return error;
		}
		const appendageError = channelError(value.appendage, `motion.${pose}.appendage`);
		if (appendageError) return appendageError;
		if (value.rings !== undefined) {
			if (!Array.isArray(value.rings)) return `motion.${pose}.rings 需要是数组`;
			for (const [index, ring] of value.rings.entries()) {
				if (!isRecord(ring) || !isNumber(ring.speed))
					return `motion.${pose}.rings[${index}].speed 需要是数字`;
			}
		}
		if (value.aura !== undefined && !isNumber(value.aura)) return `motion.${pose}.aura 需要是数字`;
		if (
			value.eyes !== undefined &&
			!["normal", "happy", "shock", "thinking"].includes(String(value.eyes))
		)
			return `motion.${pose}.eyes 只能是 normal、happy、shock 或 thinking`;
		if (value.intro !== undefined) {
			const intro = value.intro;
			if (!isRecord(intro)) return `motion.${pose}.intro 需要是对象`;
			if (intro.kind !== "jump" && intro.kind !== "shake")
				return `motion.${pose}.intro.kind 只能是 jump 或 shake`;
			if (!isNumber(intro.durationMs) || intro.durationMs <= 0)
				return `motion.${pose}.intro.durationMs 需要是正数`;
			if (!isNumber(intro.amplitude)) return `motion.${pose}.intro.amplitude 需要是数字`;
			for (const key of ["rotate", "scaleX", "scaleY", "aura"]) {
				if (intro[key] !== undefined && !isNumber(intro[key]))
					return `motion.${pose}.intro.${key} 需要是数字`;
			}
		}
	}
	return null;
};

/** 校验一份宠物包；通过时返回原对象，未知字段保持不动。 */
export const parsePetDefinition = (value: unknown): PetImportResult => {
	if (!isRecord(value)) return { ok: false, error: "宠物包需要是 JSON 对象" };
	if (value.schemaVersion !== petSchemaVersion)
		return { ok: false, error: `schemaVersion 需要是 ${petSchemaVersion}` };
	if (typeof value.id !== "string" || !petIdPattern.test(value.id))
		return { ok: false, error: "id 需要是小写字母、数字或连字符（最长 40）" };
	if (typeof value.name !== "string" || value.name.trim().length === 0 || value.name.length > 40)
		return { ok: false, error: "name 需要是 1~40 个字符的名称" };
	if (value.description !== undefined && typeof value.description !== "string")
		return { ok: false, error: "description 需要是字符串" };

	const detailsError = artError(value.art);
	if (detailsError) return { ok: false, error: detailsError };
	const paletteError = themesError(value.themes);
	if (paletteError) return { ok: false, error: paletteError };
	const posesError = motionError(value.motion);
	if (posesError) return { ok: false, error: posesError };

	return { ok: true, pet: value as unknown as PetDefinition };
};

/** 解析 JSON 文本并与已有宠物查重。 */
export const importPetJson = (
	text: string,
	existing: readonly PetDefinition[],
): PetImportResult => {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return { ok: false, error: "无法解析 JSON，请检查大括号和引号是否完整" };
	}

	const parsed = parsePetDefinition(raw);
	if (!parsed.ok) return parsed;
	if (existing.some((pet) => pet.id === parsed.pet.id))
		return { ok: false, error: `宠物 id「${parsed.pet.id}」已存在，请先改名再导入` };
	return parsed;
};

/** 内置宠物 + 可解析的导入宠物；无法解析的条目只计数，不销毁。 */
export const resolvePets = (
	imported: readonly unknown[] = [],
): { pets: PetDefinition[]; invalidCount: number } => {
	const pets: PetDefinition[] = [...builtinPets];
	let invalidCount = 0;
	for (const candidate of imported) {
		const parsed = parsePetDefinition(candidate);
		if (!parsed.ok || pets.some((pet) => pet.id === parsed.pet.id)) {
			invalidCount += 1;
			continue;
		}
		pets.push(parsed.pet);
	}
	return { pets, invalidCount };
};

/** 按 id 取宠物，找不到时退回第一只内置宠物。 */
export const findPet = (
	id: string | null | undefined,
	pets: readonly PetDefinition[],
): PetDefinition => pets.find((pet) => pet.id === id) ?? pets[0] ?? nomiPet;
