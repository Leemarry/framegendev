import { fallbackDramiPose, type DramiPose } from "../pose";
import type {
	PetArt,
	PetChannel,
	PetDefinition,
	PetEarArt,
	PetEyeVariant,
	PetPalette,
	PetPoseMotion,
	PetPoseRecord,
	PetTentaclesArt,
} from "./types";

/**
 * 姿态动效引擎。
 *
 * 姿态动效是纯数据（振幅 / 频率 / 相位），这里把它换算成某一时刻的姿态帧；
 * 渲染组件只负责把帧写到 SVG 属性上，所以动效可以在测试里直接断言。
 *
 * 后加的姿态允许在宠物包里缺省（见 `dramiPoseFallbacks`），所以取配色和动效
 * 一律走下面的 `poseTheme` / `poseMotion`：回落逻辑只有这一份，渲染器里不出现
 * 「如果是某个新姿态就用旧姿态」这种分支。
 */

/**
 * 读取某个姿态在宠物包里的条目。
 *
 * `PetPoseRecord` 的键类型只包含「必需姿态 + 可选姿态」，用任意 `DramiPose`
 * 去索引在类型上不成立；运行时又必须能问「这个姿态老包有没有」。转换收口在
 * 这一处，调用方不必各自 cast。
 */
const poseEntry = <T>(record: PetPoseRecord<T>, pose: DramiPose): T | undefined =>
	(record as Partial<Record<DramiPose, T>>)[pose];

/** 沿回落链解析出实际可用的姿态键。 */
export const resolvePoseKey = (pet: PetDefinition, pose: DramiPose): DramiPose => {
	if (poseEntry(pet.motion, pose) || poseEntry(pet.themes, pose)) return pose;
	const fallback = fallbackDramiPose(pose);
	if (fallback !== pose && (poseEntry(pet.motion, fallback) || poseEntry(pet.themes, fallback))) {
		return fallback;
	}
	return "idle";
};

/** 按姿态取配色；宠物包缺省该姿态时沿回落链取。 */
export const poseTheme = (pet: PetDefinition, pose: DramiPose): PetPalette => {
	const key = resolvePoseKey(pet, pose);
	return pet.themes[key] ?? pet.themes.idle;
};

/** 按姿态取动效；宠物包缺省该姿态时沿回落链取。 */
export const poseMotion = (pet: PetDefinition, pose: DramiPose): PetPoseMotion => {
	const key = resolvePoseKey(pet, pose);
	return pet.motion[key] ?? pet.motion.idle ?? {};
};

export interface PetFrame {
	body: { x: number; y: number; rotate: number; scaleX: number; scaleY: number };
	aura: number;
	appendage: { angle: number; phase: number; amplitude: number };
	ears: { left: number; right: number };
	pendants: { left: number; right: number };
	topknot: number;
	/** 与 art.rings 同序的自转角（度）。 */
	ringAngles: number[];
}

const defaultAura = 0.35;
const defaultAppendageAmplitude = 1;

const channelValue = (channel: PetChannel | undefined, seconds: number, fallbackBase = 0): number =>
	(channel?.base ?? fallbackBase) +
	(channel?.amplitude ?? 0) * Math.sin((channel?.frequency ?? 0) * seconds + (channel?.phase ?? 0));

const channelBase = (channel: PetChannel | undefined, fallbackBase = 0): number =>
	channel?.base ?? fallbackBase;

/** 姿态切换瞬间的一次性动作，进度 0~1。 */
const introProgress = (motion: PetPoseMotion, stateElapsedMs: number): number | null => {
	const intro = motion.intro;
	if (!intro || stateElapsedMs >= intro.durationMs) return null;
	return Math.max(0, stateElapsedMs) / intro.durationMs;
};

const appendageFrame = (
	art: PetArt,
	motion: PetPoseMotion,
	seconds: number,
): PetFrame["appendage"] => {
	if (art.appendage?.kind === "tentacles") {
		return {
			angle: 0,
			phase: (motion.appendage?.frequency ?? 0) * seconds,
			amplitude: motion.appendage?.amplitude ?? defaultAppendageAmplitude,
		};
	}
	return {
		angle: channelValue(motion.appendage, seconds),
		phase: 0,
		amplitude: defaultAppendageAmplitude,
	};
};

const applyIntro = (motion: PetPoseMotion, stateElapsedMs: number, frame: PetFrame): PetFrame => {
	const progress = introProgress(motion, stateElapsedMs);
	const intro = motion.intro;
	if (progress === null || !intro) return frame;

	const stateSeconds = Math.max(0, stateElapsedMs) / 1000;
	if (intro.kind === "jump") {
		const lift = Math.sin(progress * Math.PI);
		frame.body.x = 0;
		frame.body.y = -lift * intro.amplitude;
		frame.body.rotate = -lift * (intro.rotate ?? 0);
	} else {
		const decay = Math.sin(stateSeconds * 55) * (1 - progress);
		frame.body.x = decay * intro.amplitude;
		frame.body.y = 0;
		frame.body.rotate = decay * (intro.rotate ?? 0);
	}
	if (intro.scaleX !== undefined) frame.body.scaleX = intro.scaleX;
	if (intro.scaleY !== undefined) frame.body.scaleY = intro.scaleY;
	if (intro.aura !== undefined) frame.aura = intro.aura;
	return frame;
};

/** 光环恒定角速度自转，取模后交给渲染器，避免角度无界增长。 */
const ringAngles = (art: PetArt, motion: PetPoseMotion, seconds: number): number[] =>
	(art.rings ?? []).map((_, index) => {
		const speed = motion.rings?.[index]?.speed ?? 0;
		return (((speed * seconds) % 360) + 360) % 360;
	});

/** 某个时刻的姿态帧。elapsedMs 是挂载以来的时间，stateElapsedMs 是切换姿态以来的时间。 */
export const petFrameForPose = (
	pet: PetDefinition,
	pose: DramiPose,
	elapsedMs: number,
	stateElapsedMs: number,
): PetFrame => {
	const motion = poseMotion(pet, pose);
	const seconds = elapsedMs / 1000;
	const frame: PetFrame = {
		body: {
			x: channelValue(motion.bodyX, seconds),
			y: channelValue(motion.bodyY, seconds),
			rotate: channelValue(motion.rotate, seconds),
			scaleX: channelValue(motion.scaleX, seconds, 1),
			scaleY: channelValue(motion.scaleY, seconds, 1),
		},
		aura: motion.aura ?? defaultAura,
		appendage: appendageFrame(pet.art, motion, seconds),
		ears: {
			left: channelValue(motion.earLeft, seconds),
			right: channelValue(motion.earRight, seconds),
		},
		pendants: {
			left: channelValue(motion.pendantLeft, seconds),
			right: channelValue(motion.pendantRight, seconds),
		},
		topknot: channelValue(motion.topknot, seconds),
		ringAngles: ringAngles(pet.art, motion, seconds),
	};
	return applyIntro(motion, stateElapsedMs, frame);
};

/** 静止帧：只取各通道的基线，用于 prefers-reduced-motion。 */
export const petStaticFrame = (pet: PetDefinition, pose: DramiPose): PetFrame => {
	const motion = poseMotion(pet, pose);
	return {
		body: {
			x: channelBase(motion.bodyX),
			y: channelBase(motion.bodyY),
			rotate: channelBase(motion.rotate),
			scaleX: channelBase(motion.scaleX, 1),
			scaleY: channelBase(motion.scaleY, 1),
		},
		aura: motion.aura ?? defaultAura,
		appendage:
			pet.art.appendage?.kind === "tentacles"
				? { angle: 0, phase: 0, amplitude: defaultAppendageAmplitude }
				: { angle: channelBase(motion.appendage), phase: 0, amplitude: defaultAppendageAmplitude },
		ears: { left: channelBase(motion.earLeft), right: channelBase(motion.earRight) },
		pendants: {
			left: channelBase(motion.pendantLeft),
			right: channelBase(motion.pendantRight),
		},
		topknot: channelBase(motion.topknot),
		ringAngles: (pet.art.rings ?? []).map(() => 0),
	};
};

const lerp = (from: number, to: number, factor: number): number => from + (to - from) * factor;

/** 向目标帧收敛，避免切换姿态时瞬移。 */
export const lerpPetFrame = (from: PetFrame, to: PetFrame, factor: number): PetFrame => ({
	body: {
		x: lerp(from.body.x, to.body.x, factor),
		y: lerp(from.body.y, to.body.y, factor),
		rotate: lerp(from.body.rotate, to.body.rotate, factor),
		scaleX: lerp(from.body.scaleX, to.body.scaleX, factor),
		scaleY: lerp(from.body.scaleY, to.body.scaleY, factor),
	},
	aura: lerp(from.aura, to.aura, factor),
	appendage: {
		angle: lerp(from.appendage.angle, to.appendage.angle, factor),
		phase: lerp(from.appendage.phase, to.appendage.phase, factor),
		amplitude: lerp(from.appendage.amplitude, to.appendage.amplitude, factor),
	},
	ears: {
		left: lerp(from.ears.left, to.ears.left, factor),
		right: lerp(from.ears.right, to.ears.right, factor),
	},
	pendants: {
		left: lerp(from.pendants.left, to.pendants.left, factor),
		right: lerp(from.pendants.right, to.pendants.right, factor),
	},
	topknot: lerp(from.topknot, to.topknot, factor),
	// 光环是恒速自转，直接采用目标角，插值会在跨 360° 时倒转。
	ringAngles: to.ringAngles,
});

export const eyesForPose = (pet: PetDefinition, pose: DramiPose): PetEyeVariant => {
	const variant = poseMotion(pet, pose).eyes ?? "normal";
	return pet.art.eyes[variant] ? variant : "normal";
};

/** 触须路径：每帧按摆动相位重算，形态随宠物包里的数量与排布变化。 */
export const tentaclePath = (
	art: PetTentaclesArt,
	index: number,
	phase: number,
	amplitude: number,
): string => {
	const baseX = art.startX + index * art.stepX;
	const spread = art.amplitude * amplitude + index * 1.2;
	const control1X = baseX + Math.sin(phase + index) * spread;
	const control2X = baseX + Math.cos(phase * 0.7 + index) * (spread * 1.3);
	const endX = baseX + Math.sin(phase * 0.5 + index * 2) * (spread * 0.9);
	const mid1Y = art.startY + art.length * 0.41;
	const mid2Y = art.startY + art.length * 0.76;
	const endY = art.startY + art.length;
	return [
		`M ${baseX.toFixed(1)} ${art.startY.toFixed(1)}`,
		`Q ${control1X.toFixed(1)} ${mid1Y.toFixed(1)} ${control2X.toFixed(1)} ${mid2Y.toFixed(1)}`,
		`T ${endX.toFixed(1)} ${endY.toFixed(1)}`,
	].join(" ");
};

export const earTransform = (ear: PetEarArt, angle: number): string =>
	`rotate(${angle.toFixed(2)} ${ear.pivot[0]} ${ear.pivot[1]})`;

export const prefersReducedMotion = (): boolean =>
	typeof window !== "undefined" &&
	typeof window.matchMedia === "function" &&
	window.matchMedia("(prefers-reduced-motion: reduce)").matches;
