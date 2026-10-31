import type { DirectorScenePlan, DirectorScenePlanKeyframe } from "../model/scene-plan";
import { posePresets } from "../spec/poses";
import type { Vec3 } from "../spec/types";
import { DirectorNumberInput } from "./DirectorNumberInput";

type MotionGroup = "characters" | "cameras";

/** Edits only existing keyframe fields, preserving the rest of the draft. */
export const DirectorPlanMotionEditor = ({
	plan,
	disabled,
	onChange,
}: {
	plan: DirectorScenePlan;
	disabled: boolean;
	onChange: (plan: DirectorScenePlan) => void;
}) => {
	const updateFrame = (
		group: MotionGroup,
		itemIndex: number,
		frameIndex: number,
		patch: Partial<DirectorScenePlanKeyframe>,
	) => {
		const items = plan[group];
		const nextItems = items.map((item, index) =>
			index !== itemIndex
				? item
				: {
						...item,
						keyframes: item.keyframes?.map((frame, i) =>
							i === frameIndex ? { ...frame, ...patch } : frame,
						),
					},
		);
		onChange({ ...plan, [group]: nextItems });
	};

	return (
		<div className="ds-plan-motion" aria-label="动作与运镜关键帧">
			{(["characters", "cameras"] as const).flatMap((group) =>
				plan[group].flatMap((item, itemIndex) => {
					if (!item || typeof item.name !== "string" || !Array.isArray(item.keyframes)) return [];
					return item.keyframes.flatMap((frame, frameIndex) => {
						if (
							!frame ||
							typeof frame !== "object" ||
							typeof frame.time !== "number" ||
							!Number.isFinite(frame.time)
						)
							return [];
						const title = `${group === "characters" ? "角色" : "机位"} ${item.name} 第${frameIndex + 1}帧`;
						return (
							<fieldset key={`${group}-${itemIndex}-${frameIndex}`} disabled={disabled}>
								<legend>{title}</legend>
								<label>
									时间（秒）
									<input
										aria-label={`${title} 时间`}
										type="number"
										min={0}
										max={600}
										step={1 / 30}
										value={frame.time}
										onChange={(event) => {
											const value = event.currentTarget.valueAsNumber;
											if (Number.isFinite(value))
												updateFrame(group, itemIndex, frameIndex, { time: value });
										}}
									/>
								</label>
								{(["position", "rotation"] as const).map((property) => {
									const vector = frame[property];
									if (
										!Array.isArray(vector) ||
										vector.length !== 3 ||
										!vector.every((value) => typeof value === "number" && Number.isFinite(value))
									)
										return null;
									const label = property === "position" ? "位置（米）" : "旋转（度）";
									return (
										<div className="ds-plan-vector" key={property}>
											<span>{label}</span>
											{(["X", "Y", "Z"] as const).map((axis, axisIndex) => (
												<label key={axis}>
													{axis}
													<DirectorNumberInput
														label={`${title} ${label} ${axis}`}
														range={{ min: -Number.MAX_VALUE, max: Number.MAX_VALUE, step: 0.1 }}
														value={vector[axisIndex]}
														onChange={(value) => {
															const next = [...vector] as Vec3;
															next[axisIndex] = value;
															updateFrame(group, itemIndex, frameIndex, { [property]: next });
														}}
													/>
												</label>
											))}
										</div>
									);
								})}
								{group === "characters" && typeof frame.pose === "string" ? (
									<label>
										姿势
										<select
											aria-label={`${title} 姿势`}
											value={frame.pose}
											onChange={(event) =>
												updateFrame(group, itemIndex, frameIndex, { pose: event.target.value })
											}
										>
											{posePresets.map((pose) => (
												<option key={pose.id} value={pose.id}>
													{pose.label}
												</option>
											))}
										</select>
									</label>
								) : null}
								{group === "cameras" &&
								typeof frame.fov === "number" &&
								Number.isFinite(frame.fov) ? (
									<label>
										视野 FOV
										<input
											aria-label={`${title} 视野`}
											type="number"
											min={10}
											max={120}
											step={1}
											value={frame.fov}
											onChange={(event) => {
												const value = event.currentTarget.valueAsNumber;
												if (Number.isFinite(value))
													updateFrame(group, itemIndex, frameIndex, { fov: value });
											}}
										/>
									</label>
								) : null}
							</fieldset>
						);
					});
				}),
			)}
		</div>
	);
};
