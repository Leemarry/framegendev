/** React director document: metres, radians, +Y up and +Z forward. */
export type DirectorVector = [number, number, number];
export const directorJoints = [
	"hips",
	"spine",
	"neck",
	"head",
	"leftShoulder",
	"leftElbow",
	"leftWrist",
	"rightShoulder",
	"rightElbow",
	"rightWrist",
	"leftHip",
	"leftKnee",
	"leftAnkle",
	"rightHip",
	"rightKnee",
	"rightAnkle",
] as const;
export type DirectorJoint = (typeof directorJoints)[number];
export const directorShapes = [
	"mannequin",
	"box",
	"sphere",
	"cylinder",
	"cone",
	"ring",
	"torus",
	"capsule",
	"plane",
] as const;
export type DirectorTransform = {
	position: DirectorVector;
	rotation: DirectorVector;
	scale: DirectorVector;
	pose: Partial<Record<DirectorJoint, DirectorVector>>;
};
export type DirectorObject = DirectorTransform & {
	id: string;
	name: string;
	shape: (typeof directorShapes)[number];
	color: string;
	hiddenParts: DirectorJoint[];
};
export type DirectorCamera = { position: DirectorVector; target: DirectorVector; fov: number };
/**
 * 两套光源，和官方导演台一致：
 * 全局光均匀铺底、不投阴影；太阳光有方向、投阴影，方位角/高度角决定影子方向。
 */
export type DirectorLighting = {
	globalEnabled: boolean;
	globalIntensity: number;
	sunEnabled: boolean;
	sunColor: string;
	sunIntensity: number;
	/** 0° 在 +Z，顺时针递增。 */
	sunAzimuth: number;
	/** 90° 在正上方，负值表示落到地平线以下。 */
	sunElevation: number;
};
export type DirectorFrame = {
	id: string;
	time: number;
	easing: "linear" | "smooth" | "cut";
	camera: DirectorCamera;
	objects: Record<string, DirectorTransform>;
};
export type DirectorPlan = {
	id: string;
	name: string;
	instruction: string;
	duration: number;
	frames: DirectorFrame[];
};
export type DirectorDocument = {
	version: 1;
	objects: DirectorObject[];
	camera: DirectorCamera;
	settings: {
		aspect: number;
		grid: boolean;
		sky: boolean;
		lighting: DirectorLighting;
	};
	plans: DirectorPlan[];
	selectedPlanId: string;
};
export const directorDefaultCamera = (): DirectorCamera => ({
	position: [3, 2.2, 4],
	target: [0, 0.9, 0],
	fov: 50,
});
export const directorDefaultLighting = (): DirectorLighting => ({
	globalEnabled: true,
	globalIntensity: 0.8,
	sunEnabled: true,
	sunColor: "#ffffff",
	sunIntensity: 2,
	sunAzimuth: 40,
	sunElevation: 55,
});
export function createDirectorDocument(): DirectorDocument {
	return {
		version: 1,
		objects: [],
		camera: directorDefaultCamera(),
		settings: {
			aspect: 16 / 9,
			grid: true,
			sky: true,
			lighting: directorDefaultLighting(),
		},
		plans: [],
		selectedPlanId: "",
	};
}
export function createDirectorObject(shape: DirectorObject["shape"], index = 0): DirectorObject {
	return {
		id: crypto.randomUUID(),
		name: shape === "mannequin" ? `人物 ${index + 1}` : `${shape} ${index + 1}`,
		shape,
		color: "#c7a77b",
		position: [index * 1.2, shape === "mannequin" ? 0 : 0.5, 0],
		rotation: [0, 0, 0],
		scale: [1, 1, 1],
		pose: {},
		hiddenParts: [],
	};
}

function record(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new Error("导演台数据必须是对象");
	return value as Record<string, unknown>;
}
function number(value: unknown, min: number, max: number): number {
	if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
		throw new Error(`数值必须在 ${min}～${max} 之间`);
	return value;
}
function string(value: unknown, max = 100): string {
	if (typeof value !== "string" || !value.trim() || value.length > max)
		throw new Error("名称或 ID 无效");
	return value;
}
function vector(value: unknown, min = -10000, max = 10000): DirectorVector {
	if (!Array.isArray(value) || value.length !== 3) throw new Error("坐标必须包含三个数值");
	return [number(value[0], min, max), number(value[1], min, max), number(value[2], min, max)];
}
function list(value: unknown, max: number): unknown[] {
	if (!Array.isArray(value) || value.length > max) throw new Error(`列表最多 ${max} 项`);
	return value;
}
function color(value: unknown): string {
	if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value))
		throw new Error("颜色必须为六位十六进制值");
	return value;
}
/** 光照只影响画面，不是结构数据：越界就收敛，不因为一个滑块值让整份草稿打不开。 */
function lightNumber(value: unknown, min: number, max: number, fallback: number): number {
	if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
	return Math.min(max, Math.max(min, value));
}
function lightColor(value: unknown, fallback: string): string {
	return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}
/**
 * 读取光照设置，兼容早期平铺字段（ambient/sunlight/lightColor/azimuth/elevation）。
 * 老画布里已经存下的导演节点必须还能打开，不能因为字段改名就整份解析失败。
 */
function parseLighting(value: unknown): DirectorLighting {
	const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
	const defaults = directorDefaultLighting();
	return {
		globalEnabled: typeof v.globalEnabled === "boolean" ? v.globalEnabled : defaults.globalEnabled,
		globalIntensity: lightNumber(v.globalIntensity ?? v.ambient, 0, 10, defaults.globalIntensity),
		sunEnabled: typeof v.sunEnabled === "boolean" ? v.sunEnabled : defaults.sunEnabled,
		sunColor: lightColor(v.sunColor ?? v.lightColor, defaults.sunColor),
		sunIntensity: lightNumber(v.sunIntensity ?? v.sunlight, 0, 10, defaults.sunIntensity),
		sunAzimuth: lightNumber(v.sunAzimuth ?? v.azimuth, -180, 180, defaults.sunAzimuth),
		sunElevation: lightNumber(v.sunElevation ?? v.elevation, -90, 90, defaults.sunElevation),
	};
}
function parseCamera(value: unknown): DirectorCamera {
	const v = record(value);
	const camera = {
		position: vector(v.position),
		target: vector(v.target),
		fov: number(v.fov, 10, 120),
	};
	if (camera.position.every((n, i) => n === camera.target[i]))
		throw new Error("相机位置不能与目标点重合");
	return camera;
}
function parseTransform(value: unknown): DirectorTransform {
	const v = record(value);
	const pose: DirectorTransform["pose"] = {};
	for (const [key, angles] of Object.entries(record(v.pose ?? {}))) {
		if (!directorJoints.includes(key as DirectorJoint)) throw new Error(`未知关节：${key}`);
		pose[key as DirectorJoint] = vector(angles, -Math.PI * 2, Math.PI * 2);
	}
	return {
		position: vector(v.position),
		rotation: vector(v.rotation),
		scale: vector(v.scale, 0.01, 1000),
		pose,
	};
}

/** Validate imported/model-generated data before creating GPU objects or replacing the saved draft. */
export function parseDirectorDocument(value: unknown): DirectorDocument {
	if (JSON.stringify(value).length > 1_000_000) throw new Error("导演台数据超过 1 MB");
	const v = record(value);
	if (v.version !== 1) throw new Error("不支持的导演台版本");
	const ids = new Set<string>();
	const objects = list(v.objects, 200).map((item): DirectorObject => {
		const o = record(item);
		const id = string(o.id);
		if (ids.has(id) || ["__proto__", "constructor", "prototype"].includes(id))
			throw new Error("物体 ID 重复或无效");
		ids.add(id);
		const shape = directorShapes.find((shape) => shape === o.shape);
		if (!shape) throw new Error("不支持的物体类型");
		const hiddenParts = list(o.hiddenParts ?? [], 16).map((part) => {
			const joint = directorJoints.find((joint) => joint === part);
			if (!joint) throw new Error("隐藏部位无效");
			return joint;
		});
		const transform = parseTransform(o);
		if (shape !== "mannequin" && (hiddenParts.length || Object.keys(transform.pose).length))
			throw new Error("只有人偶可以设置关节");
		return { ...transform, id, name: string(o.name), shape, color: color(o.color), hiddenParts };
	});
	const planIds = new Set<string>();
	let frameCount = 0;
	const plans = list(v.plans, 50).map((item): DirectorPlan => {
		const p = record(item);
		const id = string(p.id);
		if (planIds.has(id)) throw new Error("方案 ID 重复");
		planIds.add(id);
		const duration = number(p.duration, 0.2, 300);
		const frameIds = new Set<string>();
		const frames = list(p.frames, 120).map((item): DirectorFrame => {
			const f = record(item);
			const frameId = string(f.id);
			if (frameIds.has(frameId)) throw new Error("关键帧 ID 重复");
			frameIds.add(frameId);
			const easing = f.easing;
			if (easing !== "linear" && easing !== "smooth" && easing !== "cut")
				throw new Error("镜头插值方式无效");
			const transforms: Record<string, DirectorTransform> = {};
			for (const [objectId, transform] of Object.entries(record(f.objects))) {
				if (!ids.has(objectId)) throw new Error(`动画物体不存在：${objectId}`);
				const parsed = parseTransform(transform);
				if (
					objects.find((o) => o.id === objectId)?.shape !== "mannequin" &&
					Object.keys(parsed.pose).length
				)
					throw new Error("只有人偶支持关节动画");
				transforms[objectId] = parsed;
			}
			return {
				id: frameId,
				time: number(f.time, 0, duration),
				easing,
				camera: parseCamera(f.camera),
				objects: transforms,
			};
		});
		frameCount += frames.length;
		if (
			!frames.length ||
			frames[0].time !== 0 ||
			frames.some((f, i) => i > 0 && f.time <= frames[i - 1].time)
		)
			throw new Error("关键帧时间必须从 0 开始且严格递增");
		return {
			id,
			name: string(p.name, 80),
			instruction: typeof p.instruction === "string" ? p.instruction.slice(0, 20000) : "",
			duration,
			frames,
		};
	});
	if (frameCount > 2000) throw new Error("关键帧总数不能超过 2000");
	const s = record(v.settings);
	if (typeof s.grid !== "boolean" || typeof s.sky !== "boolean")
		throw new Error("场景显示设置无效");
	if (typeof v.selectedPlanId !== "string" || (v.selectedPlanId && !planIds.has(v.selectedPlanId)))
		throw new Error("选中的方案不存在");
	return {
		version: 1,
		objects,
		camera: parseCamera(v.camera),
		settings: {
			aspect: number(s.aspect, 0.25, 4),
			grid: s.grid,
			sky: s.sky,
			lighting: parseLighting(s.lighting ?? s),
		},
		plans,
		selectedPlanId: v.selectedPlanId,
	};
}

export function directorFrame(document: DirectorDocument, time: number): DirectorFrame {
	return {
		id: crypto.randomUUID(),
		time,
		easing: "smooth",
		camera: structuredClone(document.camera),
		objects: Object.fromEntries(
			document.objects.map(({ id, position, rotation, scale, pose }) => [
				id,
				structuredClone({ position, rotation, scale, pose }),
			]),
		),
	};
}

/** Insert/replace by time, keeping the first frame at zero. */
export function recordDirectorFrame(document: DirectorDocument, time: number): DirectorDocument {
	const selected = document.plans.find((p) => p.id === document.selectedPlanId);
	const duration = selected?.duration ?? 5;
	const frame = directorFrame(
		document,
		Math.round(Math.max(0, Math.min(duration, time)) * 100) / 100,
	);
	const frames = selected?.frames.filter((f) => Math.abs(f.time - frame.time) >= 0.005) ?? [];
	const replaced = selected?.frames.find((f) => Math.abs(f.time - frame.time) < 0.005);
	if (replaced) {
		frame.id = replaced.id;
		frame.easing = replaced.easing;
	}
	if (!selected && frame.time > 0) frames.push(directorFrame(document, 0));
	frames.push(frame);
	frames.sort((a, b) => a.time - b.time);
	const plan: DirectorPlan = {
		id: selected?.id ?? crypto.randomUUID(),
		name: selected?.name ?? "镜头方案 1",
		instruction: selected?.instruction ?? "",
		duration,
		frames,
	};
	return parseDirectorDocument({
		...document,
		plans: selected
			? document.plans.map((p) => (p.id === plan.id ? plan : p))
			: [...document.plans, plan],
		selectedPlanId: plan.id,
	});
}

export function directorFramePair(plan: DirectorPlan, time: number) {
	const next = plan.frames.findIndex((frame) => frame.time >= time);
	const b = plan.frames[next < 0 ? plan.frames.length - 1 : next];
	const a = plan.frames[Math.max(0, (next < 0 ? plan.frames.length - 1 : next) - 1)];
	let alpha = a === b ? 1 : Math.min(1, Math.max(0, (time - a.time) / (b.time - a.time)));
	if (b.easing === "cut") alpha = time >= b.time ? 1 : 0;
	if (b.easing === "smooth") alpha = alpha * alpha * (3 - 2 * alpha);
	return { a, b, alpha };
}

export const directorGenerationInstructions = `你负责三维镜头预演。只返回一个完整 JSON 文档，不要 Markdown。使用用户提供的 version:1 文档结构，保留现有物体 ID 和旧方案，新增一个方案并设为 selectedPlanId。物体仅限 mannequin/box/sphere/cylinder/cone/ring/torus/capsule/plane，不允许脚本、URL或外部模型。单位米，Y向上，Z向前。position/rotation/scale 均为3个数值的数组，rotation 和 pose 为弧度。人偶关节：${directorJoints.join(",")}，pose 是关节名到旋转数组的映射。每个方案含 id/name/instruction/duration/frames。每帧含 id/time/easing/camera/objects，camera 为 position/target/fov，objects 为物体ID到 position/rotation/scale/pose 的映射。时间从0开始严格递增，时长0.2到300秒，每方案最多120帧，easing为linear/smooth/cut。按已有关键帧顺序参考取景。必须保留未修改的对象。不要输出解释或伪造渲染结果。`;
