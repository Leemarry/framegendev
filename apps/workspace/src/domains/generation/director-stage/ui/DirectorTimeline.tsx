/** 时间轴呈现层：对象/属性共用一组时间坐标，数据操作仍由 timeline-operations 负责。 */
import { Fragment, useState } from "react";
import {
	Play,
	Pause,
	Repeat2,
	Timer,
	Undo2,
	Redo2,
	ChevronRight,
	ChevronDown,
	DiamondPlus,
	Trash2,
	UserRound,
	Camera,
	Box,
} from "lucide-react";
import type { DirectorProject, DirectorTrackProperty } from "../model/document";
import type { TimelineView } from "../state/timeline-operations";
import { directorTimeline } from "../spec/scene";
import {
	animatedProperties,
	keyframeAt,
	keyframeValueFor,
	removeKeyframe,
	setTimelineDuration,
	fullTimelineView,
	panTimelineView,
	timeInView,
	timeToPercent,
	timelineTrackOf,
	upsertKeyframe,
	zoomTimelineView,
} from "../state/timeline-operations";
import { DirectorNumberInput } from "./DirectorNumberInput";

const propertyLabels: Record<DirectorTrackProperty, string> = {
	position: "位置",
	rotation: "旋转",
	scale: "缩放",
	pose: "姿势",
	fov: "视野",
};
const objectIcons = { character: UserRound, camera: Camera, prop: Box };

export interface DirectorTimelineProps {
	onSelect?: (objectId: string) => void;
	onExportVideo?: () => void;
	exporting?: boolean;
	exportProgress?: number;
	project: DirectorProject;
	onChange: (project: DirectorProject) => void;
	/** 当前选中的对象；没有选中就没有轨道可记录。 */
	selectedId: string | null;
	/** 播放头位置（秒）。 */
	time: number;
	onTimeChange: (time: number) => void;
	playing: boolean;
	onPlayingChange: (playing: boolean) => void;
	loop: boolean;
	onLoopChange: (loop: boolean) => void;
	/** 撤销/重做；不传则不显示按钮（快捷键仍在）。 */
	/** 可见时间窗；不传则显示整条时间轴。 */
	view?: TimelineView;
	onViewChange?: (view: TimelineView) => void;
	onUndo?: () => void;
	onRedo?: () => void;
	canUndo?: boolean;
	canRedo?: boolean;
	/** 自动帧：开着的状态下改属性就自动记关键帧。 */
	autoKeyframe?: boolean;
	onAutoKeyframeChange?: (autoKeyframe: boolean) => void;
}

export const DirectorTimeline = ({
	project,
	onChange,
	selectedId,
	onSelect,
	time,
	onTimeChange,
	playing,
	onPlayingChange,
	loop,
	onLoopChange,
	view,
	onViewChange,
	onUndo,
	onRedo,
	canUndo = false,
	canRedo = false,
	autoKeyframe = false,
	onAutoKeyframeChange,
	onExportVideo,
	exporting = false,
	exportProgress = 0,
}: DirectorTimelineProps) => {
	const [expanded, setExpanded] = useState<Record<string, boolean>>({});
	const duration = project.timeline.durationSeconds;
	const window_ = view ?? fullTimelineView(duration);
	const onWheel = (event: React.WheelEvent) => {
		if (!onViewChange) return;
		event.preventDefault();
		onViewChange(
			event.ctrlKey || event.metaKey
				? zoomTimelineView(window_, event.deltaY < 0 ? 1.25 : 1 / 1.25, time, duration)
				: panTimelineView(window_, ((event.deltaY + event.deltaX) / 400) * window_.span, duration),
		);
	};
	return (
		<div className="ds-timeline-layout">
			<div className="ds-timeline-toolbar">
				<button
					type="button"
					aria-label={playing ? "暂停" : "播放"}
					title={playing ? "暂停" : "播放"}
					onClick={() => onPlayingChange(!playing)}
				>
					{playing ? <Pause size={15} /> : <Play size={15} />}
				</button>
				{onAutoKeyframeChange ? (
					<button
						type="button"
						role="switch"
						aria-label="自动帧"
						title="自动帧"
						aria-checked={autoKeyframe}
						onClick={() => onAutoKeyframeChange(!autoKeyframe)}
					>
						<Timer size={15} />
					</button>
				) : null}
				<button
					type="button"
					role="switch"
					aria-label="循环播放"
					title="循环播放"
					aria-checked={loop}
					onClick={() => onLoopChange(!loop)}
				>
					<Repeat2 size={15} />
				</button>
				<div className="ds-timeline-time-fields">
					<DirectorNumberInput
						label="当前时间"
						value={time}
						range={{ min: 0, max: duration, step: 1 / directorTimeline.fps }}
						digits={2}
						onChange={onTimeChange}
					/>
					<DirectorNumberInput
						label="时间轴时长"
						value={duration}
						range={{ min: 1, max: 60, step: 1 }}
						digits={2}
						onChange={(seconds) => onChange(setTimelineDuration(project, seconds))}
					/>
					<span>s</span>
				</div>
				{onUndo ? (
					<button type="button" aria-label="撤销" title="撤销" disabled={!canUndo} onClick={onUndo}>
						<Undo2 size={15} />
					</button>
				) : null}
				{onRedo ? (
					<button type="button" aria-label="重做" title="重做" disabled={!canRedo} onClick={onRedo}>
						<Redo2 size={15} />
					</button>
				) : null}
				<span className="ds-timeline-fps">{directorTimeline.fps} fps</span>
				{onExportVideo ? (
					<button
						type="button"
						className="ds-timeline-export"
						disabled={exporting}
						onClick={onExportVideo}
					>
						{exporting ? "正在导出… " + exportProgress + "%" : "导出视频到画布"}
					</button>
				) : null}
			</div>
			<div className="ds-timeline-scroll" onWheel={onWheel}>
				<div className="ds-timeline-ruler-row">
					<h3 className="ds-timeline-heading">场景轨道</h3>
					<div className="ds-timeline-ruler">
						{Array.from({ length: 11 }, (_, index) => {
							const tick = window_.start + (index * window_.span) / 10;
							return (
								<span key={index} style={{ left: index * 10 + "%" }}>
									{Number(tick.toFixed(2))}s
								</span>
							);
						})}
						<input
							type="range"
							aria-label="时间轴播放头"
							min={window_.start}
							max={Math.min(duration, window_.start + window_.span)}
							step={1 / directorTimeline.fps}
							value={time}
							onChange={(event) => onTimeChange(Number(event.target.value))}
						/>
					</div>
				</div>
				<div className="ds-timeline-tracks">
					{project.objects.map((object) => {
						const open = expanded[object.id] ?? object.id === selectedId;
						const Icon = objectIcons[object.kind];
						return (
							<Fragment key={object.id}>
								<div
									className={
										"ds-timeline-object-row" + (selectedId === object.id ? " is-selected" : "")
									}
								>
									<div className="ds-timeline-object-label">
										<button
											type="button"
											aria-label={(open ? "折叠 " : "展开 ") + object.name + " 轨道"}
											aria-expanded={open}
											onClick={() => setExpanded((current) => ({ ...current, [object.id]: !open }))}
										>
											{open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
										</button>
										<button type="button" onClick={() => onSelect?.(object.id)}>
											<Icon size={13} />
											<span>{object.name}</span>
										</button>
									</div>
									<div />
								</div>
								{open
									? animatedProperties(
											project,
											object.kind === "camera" ? (object.linkedCameraId ?? object.id) : object.id,
										).map((property) => {
											const ref = {
												targetType: property === "fov" ? ("camera" as const) : ("object" as const),
												targetId:
													property === "fov" && object.kind === "camera"
														? (object.linkedCameraId ?? object.id)
														: object.id,
												property,
											};
											const track = timelineTrackOf(project, ref);
											const keyframes = track?.keyframes ?? [];
											const atHere = track ? keyframeAt(track, time, duration) : undefined;
											return (
												<div className="ds-timeline-track-row" key={property}>
													<div className="ds-timeline-property">
														<span>{propertyLabels[property]}</span>
														<span className="ds-timeline-key-count">{keyframes.length}</span>
														<button
															type="button"
															aria-label="记录"
															title={"记录" + propertyLabels[property] + "关键帧"}
															onClick={() => {
																const value = keyframeValueFor(project, ref.targetId, property);
																if (value !== null)
																	onChange(upsertKeyframe(project, ref, time, value));
															}}
														>
															<DiamondPlus size={12} />
														</button>
														<button
															type="button"
															aria-label={"删除 " + propertyLabels[property] + " 当前帧"}
															title="删除当前帧"
															disabled={!atHere}
															onClick={() => onChange(removeKeyframe(project, ref, time))}
														>
															<Trash2 size={12} />
														</button>
													</div>
													<div className="ds-timeline-lane">
														{keyframes
															.filter((keyframe) => timeInView(keyframe.time, window_))
															.map((keyframe) => (
																<button
																	key={keyframe.time}
																	type="button"
																	aria-label={keyframe.time.toFixed(2) + " 秒关键帧"}
																	className="ds-timeline-keyframe"
																	style={{ left: timeToPercent(keyframe.time, window_) + "%" }}
																	onClick={() => onTimeChange(keyframe.time)}
																/>
															))}
													</div>
												</div>
											);
										})
									: null}
							</Fragment>
						);
					})}
					{!selectedId ? (
						<p className="ds-timeline-hint">先在场景里选中对象，再记录关键帧。</p>
					) : null}
				</div>
				{timeInView(time, window_) ? (
					<div className="ds-timeline-playhead-layer" aria-hidden="true">
						<div
							className="ds-timeline-playhead"
							style={{ left: timeToPercent(time, window_) + "%" }}
						/>
					</div>
				) : null}
			</div>
		</div>
	);
};
