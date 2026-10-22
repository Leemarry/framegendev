import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/shared/lib/utils";
import type { DramiPose } from "./pose";
import {
	earTransform,
	eyesForPose,
	lerpPetFrame,
	petFrameForPose,
	petStaticFrame,
	poseTheme,
	prefersReducedMotion,
	tentaclePath,
	type PetFrame,
} from "./pets/motion";
import { PetShapeNode, resolvePetPaint } from "./pets/PetShapeNode";
import { useDramiPet } from "./store";

export interface DramiMascotProps {
	className?: string;
	/** 显式指定姿态；不传时按 `working` 推导，兼容旧调用点。 */
	pose?: DramiPose;
	working?: boolean;
	/** 暂停动效（离屏、收起或测试时）。 */
	paused?: boolean;
	/** 指定宠物 id，用于设置页逐只预览；不传时用主使用的宠物。 */
	petId?: string;
	/**
	 * 待确认事项数量，>0 时在右上角显示角标。
	 *
	 * 由调用方传入而不是组件自己取数：设置页逐只预览宠物时不该冒出角标，
	 * 而工作台里的小宠物需要。角标本身只是提示，点它才打开抽屉。
	 */
	attentionCount?: number;
	/** 点击角标的回调，通常是打开待确认抽屉。 */
	onAttentionClick?: () => void;
}

/**
 * 全局 Drami 助手的电子小宠物渲染器。
 *
 * 造型、配色和六姿态动效全部来自宠物包（`pets/`），这里只负责把每帧写回
 * SVG 属性；`prefers-reduced-motion`、页面隐藏和 `paused` 都会停在静止帧。
 */
export function DramiMascot({
	className,
	pose,
	working = false,
	paused = false,
	petId,
	attentionCount = 0,
	onAttentionClick,
}: DramiMascotProps) {
	const pet = useDramiPet(petId);
	const resolvedPose = pose ?? (working ? "working" : "idle");
	const palette = poseTheme(pet, resolvedPose);
	const eyeVariant = eyesForPose(pet, resolvedPose);
	const { art } = pet;
	const tentacles = art.appendage?.kind === "tentacles" ? art.appendage : null;
	const tail = art.appendage?.kind === "tail" ? art.appendage : null;
	const ears = art.ears ?? null;
	const aura = art.aura ?? null;
	const pendants = art.pendants ?? null;
	const topknot = art.topknot ?? null;
	const rings = art.rings ?? null;
	const eyeShapes = art.eyes[eyeVariant] ?? art.eyes.normal;

	const rawId = useId().replaceAll(":", "");
	const ids = {
		bodyGradient: `${rawId}-body-gradient`,
		bodyInner: `${rawId}-body-inner`,
		glass: `${rawId}-glass`,
	};

	const bodyRef = useRef<SVGGElement | null>(null);
	const auraRef = useRef<SVGCircleElement | null>(null);
	const tailRef = useRef<SVGGElement | null>(null);
	const earLeftRef = useRef<SVGGElement | null>(null);
	const earRightRef = useRef<SVGGElement | null>(null);
	const pendantLeftRef = useRef<SVGGElement | null>(null);
	const pendantRightRef = useRef<SVGGElement | null>(null);
	const topknotRef = useRef<SVGGElement | null>(null);
	const ringRefs = useRef<Array<SVGGElement | null>>([]);
	const tentacleRefs = useRef<Array<SVGPathElement | null>>([]);
	const mountedAt = useRef(0);
	const frameRef = useRef<PetFrame>(petStaticFrame(pet, resolvedPose));
	const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
	const [documentHidden, setDocumentHidden] = useState(
		() => typeof document !== "undefined" && document.hidden,
	);

	useEffect(() => {
		if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
		const query = window.matchMedia("(prefers-reduced-motion: reduce)");
		const update = () => setReducedMotion(query.matches);
		update();
		query.addEventListener("change", update);
		return () => query.removeEventListener("change", update);
	}, []);

	useEffect(() => {
		if (typeof document === "undefined") return;
		const update = () => setDocumentHidden(document.hidden);
		document.addEventListener("visibilitychange", update);
		return () => document.removeEventListener("visibilitychange", update);
	}, []);

	const animated = !reducedMotion && !paused && !documentHidden;

	useEffect(() => {
		const [pivotX, pivotY] = art.pivot;
		const apply = (frame: PetFrame) => {
			bodyRef.current?.setAttribute(
				"transform",
				`translate(${frame.body.x.toFixed(2)} ${frame.body.y.toFixed(2)}) translate(${pivotX} ${pivotY}) rotate(${frame.body.rotate.toFixed(2)}) scale(${frame.body.scaleX.toFixed(3)} ${frame.body.scaleY.toFixed(3)}) translate(${-pivotX} ${-pivotY})`,
			);
			auraRef.current?.setAttribute("opacity", frame.aura.toFixed(2));
			if (tail) {
				tailRef.current?.setAttribute(
					"transform",
					`translate(${tail.origin[0]} ${tail.origin[1]}) rotate(${frame.appendage.angle.toFixed(2)})`,
				);
			}
			if (tentacles) {
				for (const [index, path] of tentacleRefs.current.entries()) {
					path?.setAttribute(
						"d",
						tentaclePath(tentacles, index, frame.appendage.phase, frame.appendage.amplitude),
					);
				}
			}
			if (ears) {
				earLeftRef.current?.setAttribute("transform", earTransform(ears.left, frame.ears.left));
				earRightRef.current?.setAttribute("transform", earTransform(ears.right, frame.ears.right));
			}
			if (pendants) {
				pendantLeftRef.current?.setAttribute(
					"transform",
					earTransform(pendants.left, frame.pendants.left),
				);
				pendantRightRef.current?.setAttribute(
					"transform",
					earTransform(pendants.right, frame.pendants.right),
				);
			}
			if (topknot) {
				topknotRef.current?.setAttribute("transform", earTransform(topknot, frame.topknot));
			}
			for (const [index, ring] of ringRefs.current.entries()) {
				const angle = frame.ringAngles[index] ?? 0;
				ring?.setAttribute(
					"transform",
					`translate(${art.pivot[0]} ${art.pivot[1]}) rotate(${angle.toFixed(2)})`,
				);
			}
		};

		if (!animated) {
			frameRef.current = petStaticFrame(pet, resolvedPose);
			apply(frameRef.current);
			return;
		}

		if (!mountedAt.current) mountedAt.current = performance.now();
		const poseStartedAt = performance.now();
		let handle = 0;
		let cancelled = false;
		const tick = (now: number) => {
			if (cancelled) return;
			const target = petFrameForPose(
				pet,
				resolvedPose,
				now - mountedAt.current,
				now - poseStartedAt,
			);
			frameRef.current = lerpPetFrame(frameRef.current, target, 0.16);
			apply(frameRef.current);
			handle = window.requestAnimationFrame(tick);
		};
		handle = window.requestAnimationFrame(tick);
		return () => {
			cancelled = true;
			window.cancelAnimationFrame(handle);
		};
	}, [animated, art.pivot, ears, pendants, pet, resolvedPose, rings, tail, tentacles, topknot]);

	return (
		<span
			className={cn("relative inline-block shrink-0", className)}
			data-drami-motion={animated ? "animated" : "static"}
			data-drami-pet={pet.id}
			data-drami-pose={resolvedPose}
		>
			<svg
				aria-hidden="true"
				viewBox={art.viewBox}
				focusable="false"
				preserveAspectRatio="xMidYMid meet"
				className="pointer-events-none size-full select-none overflow-visible"
			>
				<defs>
					<linearGradient id={ids.bodyGradient} x1="20%" y1="0%" x2="80%" y2="100%">
						<stop offset="0%" stopColor={palette.light} />
						<stop offset="50%" stopColor={palette.mid} />
						<stop offset="100%" stopColor={palette.dark} />
					</linearGradient>
					<radialGradient id={ids.bodyInner} cx="50%" cy="45%" r="55%">
						<stop offset="0%" stopColor="#ffffff" stopOpacity={0.25} />
						<stop offset="100%" stopColor="#ffffff" stopOpacity={0} />
					</radialGradient>
					<radialGradient id={ids.glass} cx="35%" cy="25%" r="50%">
						<stop offset="0%" stopColor="#ffffff" stopOpacity={0.9} />
						<stop offset="40%" stopColor="#ffffff" stopOpacity={0.35} />
						<stop offset="100%" stopColor="#ffffff" stopOpacity={0} />
					</radialGradient>
				</defs>

				{rings ? (
					<g data-drami-layer="ambient" fill="none">
						{rings.map((ring, index) => (
							<g
								key={index}
								ref={(node) => {
									ringRefs.current[index] = node;
								}}
								transform={`translate(${art.pivot[0]} ${art.pivot[1]})`}
							>
								<circle
									cx={0}
									cy={0}
									r={ring.r}
									opacity={ring.opacity ?? 0.5}
									stroke={resolvePetPaint(ring.stroke ?? "aura", palette, ids)}
									strokeDasharray={ring.dash}
									strokeWidth={ring.strokeWidth}
								/>
							</g>
						))}
					</g>
				) : null}

				{aura ? (
					<circle
						ref={auraRef}
						data-drami-layer="ambient"
						cx={aura.cx}
						cy={aura.cy}
						r={aura.r}
						fill="none"
						opacity={0.35}
						stroke={palette.aura}
						strokeDasharray={aura.dash}
						strokeWidth={aura.strokeWidth ?? 2}
					/>
				) : null}

				{tentacles ? (
					<g
						data-drami-layer="pose"
						fill="none"
						opacity={0.85}
						stroke={palette.mid}
						strokeLinecap="round"
						strokeWidth={tentacles.strokeWidth ?? 3}
					>
						{Array.from({ length: tentacles.count }, (_, index) => (
							<path
								key={index}
								ref={(node) => {
									tentacleRefs.current[index] = node;
								}}
								d={tentaclePath(tentacles, index, 0, 1)}
							/>
						))}
					</g>
				) : null}

				{tail ? (
					<g ref={tailRef} data-drami-layer="pose">
						<PetShapeNode
							shape={{ kind: "path", d: tail.path, fill: "bodyGradient" }}
							palette={palette}
							ids={ids}
						/>
						{tail.detail?.map((shape, index) => (
							<PetShapeNode key={index} shape={shape} palette={palette} ids={ids} />
						))}
					</g>
				) : null}

				{ears ? (
					<>
						<g ref={earLeftRef} data-drami-layer="pose">
							{ears.left.shapes.map((shape, index) => (
								<PetShapeNode key={index} shape={shape} palette={palette} ids={ids} />
							))}
						</g>
						<g ref={earRightRef} data-drami-layer="pose">
							{ears.right.shapes.map((shape, index) => (
								<PetShapeNode key={index} shape={shape} palette={palette} ids={ids} />
							))}
						</g>
					</>
				) : null}

				{pendants ? (
					<>
						<g ref={pendantLeftRef} data-drami-layer="pose">
							{pendants.left.shapes.map((shape, index) => (
								<PetShapeNode key={index} shape={shape} palette={palette} ids={ids} />
							))}
						</g>
						<g ref={pendantRightRef} data-drami-layer="pose">
							{pendants.right.shapes.map((shape, index) => (
								<PetShapeNode key={index} shape={shape} palette={palette} ids={ids} />
							))}
						</g>
					</>
				) : null}

				{topknot ? (
					<g ref={topknotRef} data-drami-layer="pose">
						{topknot.shapes.map((shape, index) => (
							<PetShapeNode key={index} shape={shape} palette={palette} ids={ids} />
						))}
					</g>
				) : null}

				<g ref={bodyRef} data-drami-layer="pose">
					{art.body.map((shape, index) => (
						<PetShapeNode key={index} shape={shape} palette={palette} ids={ids} />
					))}
					<g
						data-drami-eyes={eyeVariant}
						transform={`translate(${art.eyes.offset[0]} ${art.eyes.offset[1]})`}
					>
						{eyeShapes.map((shape, index) => (
							<PetShapeNode key={index} shape={shape} palette={palette} ids={ids} />
						))}
					</g>
				</g>
			</svg>

			{attentionCount > 0 ? (
				onAttentionClick ? (
					<button
						type="button"
						onClick={onAttentionClick}
						className={dramiAttentionBadgeClass}
						aria-label={`${attentionCount} 项待确认，点击查看`}
						title={`${attentionCount} 项待确认`}
					>
						{attentionBadgeText(attentionCount)}
					</button>
				) : (
					// 没有回调时只做提示，不用 button：这个挂载点可能整体被包在
					// 另一个按钮里，嵌套 button 是非法结构。
					<span
						role="status"
						className={dramiAttentionBadgeClass}
						aria-label={`${attentionCount} 项待确认`}
						title={`${attentionCount} 项待确认`}
					>
						{attentionBadgeText(attentionCount)}
					</span>
				)
			) : null}
		</span>
	);
}

const dramiAttentionBadgeClass =
	"absolute -right-1 -top-1 z-10 flex min-w-5 items-center justify-center rounded-full border border-warning-border bg-warning-surface px-1 text-[10px] font-semibold leading-5 text-warning-foreground shadow-sm";

const attentionBadgeText = (count: number): string => (count > 99 ? "99+" : String(count));
