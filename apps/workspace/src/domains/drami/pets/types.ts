import type { DramiOptionalPose, RequiredDramiPose } from "../pose";

/**
 * 电子小宠物（Drami 助手形象）的声明式描述。
 *
 * 造型、配色和各姿态的动效全部是数据，内置宠物与用户导入的宠物走同一套
 * 渲染器 —— 新增宠物不需要写渲染分支。导入时只做校验、不重建对象，所以
 * 宠物包里渲染器不认识的字段会原样保留。
 */

/**
 * 按姿态的映射：必需姿态全量，声明了回落的姿态可选。
 *
 * 用它在类型层面就把「后加姿态对老宠物包是可选的」这件事表达出来，
 * 与 `dramiPoseFallbacks` 共用同一份姿态事实，不另建清单。
 */
export type PetPoseRecord<T> = Record<RequiredDramiPose, T> & Partial<Record<DramiOptionalPose, T>>;

/** 单个姿态的配色：渐变三段 + 眼睛 + 光环。 */
export interface PetPalette {
	light: string;
	mid: string;
	dark: string;
	eye: string;
	aura: string;
}

/**
 * 形状填充来源。主题相关的部分用关键字引用，其它用固定颜色，
 * 这样同一份造型能在六种配色之间切换而不必手抄六份。
 */
export type PetPaint =
	| "bodyGradient"
	| "bodyInner"
	| "glass"
	| "eye"
	| "aura"
	| "none"
	| { color: string; opacity?: number };

export type PetShape =
	| {
			kind: "path";
			d: string;
			fill?: PetPaint;
			stroke?: PetPaint;
			strokeWidth?: number;
	  }
	| {
			kind: "ellipse";
			cx: number;
			cy: number;
			rx: number;
			ry: number;
			fill?: PetPaint;
			stroke?: PetPaint;
			strokeWidth?: number;
	  };

export type PetEyeVariant = "normal" | "happy" | "shock" | "thinking";

export interface PetEyesArt {
	/** 双目所在坐标，眼睛形状以它为原点绘制。 */
	offset: [number, number];
	normal: PetShape[];
	happy: PetShape[];
	shock: PetShape[];
	/** 思考眼（对角眼、汗珠之类），缺省时回落到 normal。 */
	thinking?: PetShape[];
}

/** 触须：数量、排布与摆动幅度，摆动相位由姿态动效驱动。 */
export interface PetTentaclesArt {
	kind: "tentacles";
	count: number;
	startX: number;
	stepX: number;
	startY: number;
	length: number;
	amplitude: number;
	strokeWidth?: number;
}

/** 尾巴：以 origin 为轴心旋转，角度由姿态动效驱动。 */
export interface PetTailArt {
	kind: "tail";
	origin: [number, number];
	path: string;
	detail?: PetShape[];
}

export type PetAppendageArt = PetTentaclesArt | PetTailArt;

export interface PetEarArt {
	shapes: PetShape[];
	pivot: [number, number];
}

/** 以 pivot 为轴心摆动的附属件：双马尾、呆毛、触角都走这一种。 */
export type PetLimbArt = PetEarArt;

/**
 * 同心旋转光环（赛博智核造型）。
 *
 * 光环是恒定角速度旋转，不是振荡，所以速度写在 `motion[pose].rings` 里，
 * 几何只留在 art 中。
 */
export interface PetRingArt {
	r: number;
	strokeWidth: number;
	dash?: string;
	opacity?: number;
	stroke?: PetPaint;
}

export interface PetAuraArt {
	cx: number;
	cy: number;
	r: number;
	strokeWidth?: number;
	dash?: string;
}

export interface PetArt {
	viewBox: string;
	/** 主体旋转与缩放的轴心。 */
	pivot: [number, number];
	body: PetShape[];
	eyes: PetEyesArt;
	appendage?: PetAppendageArt;
	ears?: { left: PetEarArt; right: PetEarArt };
	aura?: PetAuraArt;
	/** 左右成对的摆动附属件（双马尾），动效走 pendantLeft / pendantRight。 */
	pendants?: { left: PetLimbArt; right: PetLimbArt };
	/** 顶部单根摆动附属件（呆毛），动效走 topknot。 */
	topknot?: PetLimbArt;
	/** 同心旋转光环，速度按索引取自 motion[pose].rings。 */
	rings?: PetRingArt[];
}

/** 单个通道的振荡：value = base + amplitude · sin(frequency · t + phase)。 */
export interface PetChannel {
	base?: number;
	amplitude?: number;
	/** 弧度 / 秒。 */
	frequency?: number;
	/** 弧度。 */
	phase?: number;
}

export interface PetAppendageMotion {
	base?: number;
	amplitude?: number;
	frequency?: number;
	phase?: number;
}

/** 姿态切换瞬间的一次性动作，结束后转入持续摆动。 */
export interface PetIntroMotion {
	kind: "jump" | "shake";
	durationMs: number;
	amplitude: number;
	/** 旋转幅度，方向由 intro 种类决定。 */
	rotate?: number;
	scaleX?: number;
	scaleY?: number;
	aura?: number;
}

export interface PetPoseMotion {
	bodyX?: PetChannel;
	bodyY?: PetChannel;
	rotate?: PetChannel;
	scaleX?: PetChannel;
	scaleY?: PetChannel;
	earLeft?: PetChannel;
	earRight?: PetChannel;
	/** 双马尾左右摆角（度），两根通常取相反振幅。 */
	pendantLeft?: PetChannel;
	pendantRight?: PetChannel;
	/** 呆毛摆角（度）。 */
	topknot?: PetChannel;
	/** 与 art.rings 同序：每秒旋转角度（度），负值反向。 */
	rings?: { speed: number }[];
	/** 尾巴角度（度）或触须摆动速度（弧度 / 秒）。 */
	appendage?: PetAppendageMotion;
	eyes?: PetEyeVariant;
	aura?: number;
	intro?: PetIntroMotion;
}

export interface PetDefinition {
	schemaVersion: 1;
	id: string;
	name: string;
	description?: string;
	art: PetArt;
	themes: PetPoseRecord<PetPalette>;
	motion: PetPoseRecord<PetPoseMotion>;
}

export const petSchemaVersion = 1;
