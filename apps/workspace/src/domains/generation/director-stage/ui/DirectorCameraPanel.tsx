/**
 * 机位面板 —— 多机位管理、视野、注视方式、机位位置。
 *
 * 机位的真实数据只在 `project.cameras` 一处，场景里的替身由 operations 同步，
 * 所以这里改任何一项都只需要调 `updateCamera`。
 */

import { useState } from "react";

import type { DirectorCharacterObject, DirectorProject } from "../model/document";
import { objectPositionRange, objectRotationRange, sceneLimits } from "../spec/scene";
import type { Vec3 } from "../spec/types";
import {
	addCamera,
	removeCamera,
	setActiveCamera,
	updateCamera,
} from "../state/project-operations";
import { DirectorAxisInput } from "./DirectorAxisInput";
import { DirectorStageSlider } from "./DirectorStageSlider";
import type { DirectorCaptureShot } from "./DirectorStageShell";

export interface DirectorCameraPanelProps {
	project: DirectorProject;
	onChange: (project: DirectorProject) => void;
	/** 本次会话拍下的截图；上游「截图」页签列的就是它。 */
	shots?: readonly DirectorCaptureShot[];
	/** 清空截图（上游 `清空全部`）。 */
	onClearShots?: () => void;
	onCapture?: () => void;
}

type CameraTab = "shots" | "list";

const tabs: readonly { id: CameraTab; label: string }[] = [
	{ id: "list", label: "属性" },
	{ id: "shots", label: "摄像机截图" },
];

export const DirectorCameraPanel = ({
	project,
	onChange,
	shots = [],
	onClearShots,
	onCapture,
}: DirectorCameraPanelProps) => {
	/** 机位属性和摄像机截图分开；只展开当前机位，其他机位从下拉切换。 */
	const [tab, setTab] = useState<CameraTab>("list");
	const characters = project.objects.filter(
		(object): object is DirectorCharacterObject => object.kind === "character",
	);

	return (
		<div className="ds-camera-panel">
			<div className="ds-inspector-tabs" role="tablist" aria-label="机位面板标签">
				{tabs.map((item) => (
					<button
						key={item.id}
						type="button"
						role="tab"
						aria-selected={tab === item.id}
						aria-pressed={tab === item.id}
						onClick={() => setTab(item.id)}
					>
						{item.label}
					</button>
				))}
			</div>

			{tab === "shots" ? (
				<div className="flex flex-col gap-2">
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-medium text-foreground">相机截图列表</span>
						<button
							type="button"
							className="rounded-md border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted disabled:opacity-40"
							disabled={shots.length === 0}
							onClick={onClearShots}
						>
							清空全部
						</button>
					</div>
					{shots.length === 0 ? (
						<p className="text-xs text-muted-foreground">暂无摄像机截图</p>
					) : (
						<ul className="grid grid-cols-3 gap-2">
							{shots.map((shot) => (
								<li key={shot.name} className="flex flex-col gap-1">
									<img
										src={shot.dataUrl}
										alt={shot.name}
										className="w-full rounded border border-border object-contain"
									/>
									<span className="truncate text-[11px] text-muted-foreground">{shot.name}</span>
								</li>
							))}
						</ul>
					)}
				</div>
			) : null}

			{tab === "list" ? (
				<div className="flex flex-col gap-3">
					{project.cameras
						.filter((camera) => camera.id === (project.activeCameraId ?? project.cameras[0]?.id))
						.map((camera) => {
							const patch = (next: Parameters<typeof updateCamera>[2]) =>
								onChange(updateCamera(project, camera.id, next));
							/** 逐轴改位置：先取整份坐标再替换一轴，避免把其他轴清零。 */
							const setAxis = (source: Vec3, index: 0 | 1 | 2, value: number): Vec3 => {
								const next: Vec3 = [...source];
								next[index] = value;
								return next;
							};

							return (
								<section key={camera.id} className="ds-camera-controls">
									<label className="block text-xs text-muted-foreground">
										名称
										<input
											aria-label={`${camera.id} 名称`}
											className="mt-1 w-full rounded-md border border-input bg-background px-1.5 py-1 text-xs text-foreground"
											value={camera.name}
											onChange={(event) => patch({ name: event.target.value })}
										/>
									</label>

									<label>
										切换机位
										<select
											aria-label="切换机位"
											value={camera.id}
											onChange={(event) => onChange(setActiveCamera(project, event.target.value))}
										>
											{project.cameras.map((item) => (
												<option key={item.id} value={item.id}>
													{item.name}
												</option>
											))}
										</select>
									</label>
									<DirectorAxisInput
										label="位置"
										ariaLabel={camera.id + " 机位位置"}
										values={camera.transform.position}
										range={objectPositionRange}
										onChange={(index, value) =>
											patch({
												transform: {
													...camera.transform,
													position: setAxis(camera.transform.position, index, value),
												},
											})
										}
									/>

									{/* 注视目标：上游是一个下拉（label「注视目标」、aria「注视目标模式」），
								    选项是「手动坐标」+ 每个对象；不再拆成按钮 + 二级下拉两个控件。 */}
									<label className="block text-xs text-muted-foreground">
										注视目标
										<select
											aria-label={`${camera.id} 注视目标模式`}
											className="mt-1 w-full rounded-md border border-input bg-background px-1.5 py-1 text-xs text-foreground"
											value={
												camera.targetMode === "manual"
													? "manual"
													: `object:${camera.targetObjectId ?? ""}`
											}
											onChange={(event) => {
												const value = event.target.value;
												if (value === "manual") {
													patch({ targetMode: "manual" });
													return;
												}
												patch({
													targetMode: "object",
													targetObjectId: value.slice("object:".length) || undefined,
												});
											}}
										>
											<option value="manual">手动坐标</option>
											{camera.targetMode === "object" && !camera.targetObjectId ? (
												<option value="object:">未选择</option>
											) : null}
											{characters.map((character) => (
												<option key={character.id} value={`object:${character.id}`}>
													{character.name}
												</option>
											))}
										</select>
									</label>

									{camera.targetMode === "manual" ? (
										<details className="ds-camera-target">
											<summary className="cursor-pointer">手动注视点</summary>
											<DirectorAxisInput
												label="注视点"
												ariaLabel={camera.id + " 注视点"}
												values={camera.target}
												range={objectPositionRange}
												onChange={(index, value) =>
													patch({ target: setAxis(camera.target, index, value) })
												}
											/>
										</details>
									) : null}
									<DirectorAxisInput
										label="机位旋转"
										ariaLabel={camera.id + " 机位旋转"}
										values={camera.transform.rotation}
										range={objectRotationRange}
										onChange={(index, value) =>
											patch({
												transform: {
													...camera.transform,
													rotation: setAxis(camera.transform.rotation, index, value),
												},
											})
										}
									/>
									<DirectorStageSlider
										label="视野角度 (FOV)"
										ariaLabel={camera.id + " 机位 FOV 滑杆"}
										value={camera.fov}
										range={sceneLimits.cameraFov}
										digits={0}
										unit="°"
										onChange={(fov) => patch({ fov })}
									/>
									{onCapture ? (
										<section className="ds-control-section">
											<h3>相机截图</h3>
											<button type="button" onClick={onCapture}>
												当前机位截图
											</button>
										</section>
									) : null}
									<div className="ds-camera-actions">
										<button type="button" onClick={() => onChange(addCamera(project))}>
											添加机位
										</button>
										<button
											type="button"
											disabled={project.cameras.length <= 1}
											onClick={() => onChange(removeCamera(project, camera.id))}
										>
											删除机位
										</button>
									</div>
								</section>
							);
						})}
				</div>
			) : null}
		</div>
	);
};
