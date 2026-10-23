/**
 * 角色面板 —— 上游角色右侧属性面板（「属性 / 姿势」两页）。
 *
 * 属性页：变换、素体、配色（含 HEX）。
 * 姿势页：姿势预设、逐关节微调。
 *
 * 面板只做两件事：把当前数据摆出来、把用户操作翻译成新的项目数据交回去。
 * 具体怎么写、怎么夹紧在 `state/project-operations` 里，面板不重复实现规则。
 */

import { useMemo, useState } from "react";

import type { DirectorCharacterObject, DirectorProject } from "../model/document";
import {
	characterOf,
	setCharacterBodyType,
	setCharacterChannel,
	setCharacterColor,
	setCharacterPose,
} from "../state/project-operations";
import { bodyTypes, characterColors, type BodyTypeId } from "../spec/body-types";
import {
	poseChannelRange,
	poseControlGroups,
	poseMatchesPreset,
	poseOffsetKey,
	posePresetOf,
	posePresets,
} from "../spec/poses";
import { DirectorStageSlider } from "./DirectorStageSlider";
import { DirectorTransformPanel } from "./DirectorTransformPanel";

export interface DirectorCharacterPanelProps {
	project: DirectorProject;
	/** 选中的角色 id；选中其它类型时面板不渲染内容。 */
	objectId: string;
	onChange: (project: DirectorProject) => void;
}

/** 一段小标题，保证各分组视觉一致。 */
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
	<section className="ds-control-section">
		<h4 className="text-xs font-medium text-foreground">{title}</h4>
		{children}
	</section>
);

type CharacterTab = "attribute" | "pose";

const tabs: readonly { id: CharacterTab; label: string }[] = [
	{ id: "attribute", label: "属性" },
	{ id: "pose", label: "姿势" },
];

export const DirectorCharacterPanel = ({
	project,
	objectId,
	onChange,
}: DirectorCharacterPanelProps) => {
	/** 上游角色面板分「属性 / 姿势」两页，这里保持同样的两页。 */
	const [tab, setTab] = useState<CharacterTab>("attribute");
	const character = characterOf(project, objectId);
	const activePose = useMemo(() => {
		if (!character) return undefined;
		const presetId = character.characterRig.posePresetId;
		const preset = presetId ? posePresetOf(presetId) : undefined;
		if (preset) return preset;
		return posePresets.find((item) => poseMatchesPreset(character.characterRig.controls, item));
	}, [character]);

	if (!character) {
		return (
			<p className="p-3 text-xs text-muted-foreground">当前选中的对象不是角色，角色面板不适用。</p>
		);
	}

	const controls = character.characterRig.controls;

	const update = (next: DirectorProject) => {
		if (next !== project) onChange(next);
	};

	return (
		<div className="space-y-4">
			<div className="ds-inspector-tabs" role="tablist" aria-label="角色面板标签">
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

			{tab === "attribute" ? (
				<div className="space-y-4">
					<DirectorTransformPanel project={project} objectId={objectId} onChange={onChange} />

					<Section title="素体">
						<div className="ds-preset-grid">
							{bodyTypes.map((item) => {
								const active = item.id === character.bodyType;
								return (
									<button
										key={item.id}
										type="button"
										aria-pressed={active}
										title={`${item.label}（约 ${item.labelAnchorY.toFixed(2)} m）`}
										className={
											active
												? "rounded-md border border-primary bg-primary/10 px-1 py-1 text-[11px] text-primary"
												: "rounded-md border border-border px-1 py-1 text-[11px] text-muted-foreground hover:bg-muted"
										}
										onClick={() =>
											update(setCharacterBodyType(project, objectId, item.id as BodyTypeId))
										}
									>
										{item.label}
									</button>
								);
							})}
						</div>
					</Section>

					<Section title="配色">
						<div className="flex flex-wrap gap-1.5">
							{characterColors.map((color) => {
								const active = color.toLowerCase() === character.color.toLowerCase();
								return (
									<button
										key={color}
										type="button"
										aria-label={`配色 ${color}`}
										aria-pressed={active}
										className={
											active
												? "size-6 rounded-full ring-2 ring-primary ring-offset-2 ring-offset-card"
												: "size-6 rounded-full ring-1 ring-border"
										}
										style={{ backgroundColor: color }}
										onClick={() => update(setCharacterColor(project, objectId, color))}
									/>
								);
							})}
						</div>
						{/* 取色器 + HEX 两个入口写同一个值，和上游一致。 */}
						<div className="flex items-center gap-2">
							<input
								aria-label="角色颜色"
								type="color"
								className="h-7 w-12 rounded border border-border bg-transparent"
								value={character.color}
								onChange={(event) =>
									update(setCharacterColor(project, objectId, event.target.value))
								}
							/>
							<input
								aria-label="角色颜色 HEX"
								className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-[11px] text-foreground"
								value={character.color}
								onChange={(event) =>
									update(setCharacterColor(project, objectId, event.target.value))
								}
							/>
						</div>
					</Section>
				</div>
			) : null}

			{tab === "pose" ? (
				<div className="ds-pose-content">
					<Section title="姿势预设">
						<div className="ds-preset-grid">
							{posePresets.map((preset) => {
								const active = activePose?.id === preset.id;
								return (
									<button
										key={preset.id}
										type="button"
										aria-pressed={active}
										className={
											active
												? "rounded-md border border-primary bg-primary/10 px-1 py-1 text-[11px] text-primary"
												: "rounded-md border border-border px-1 py-1 text-[11px] text-muted-foreground hover:bg-muted"
										}
										onClick={() => update(setCharacterPose(project, objectId, preset.id))}
									>
										{preset.label}
									</button>
								);
							})}
						</div>
					</Section>

					<Section title="姿势调节">
						<div className="space-y-3">
							{poseControlGroups.map((group) => (
								<div key={group.title} className="space-y-1.5">
									<p className="text-[11px] text-muted-foreground">{group.title}</p>
									{group.controls.map((control) => (
										<DirectorStageSlider
											key={control.key}
											label={control.label}
											ariaLabel={`${group.title}${control.label}`}
											value={channelValue(controls, control.key)}
											range={poseChannelRange(control.key, character.bodyType)}
											unit={control.key === poseOffsetKey ? "m" : "°"}
											onChange={(value) =>
												update(setCharacterChannel(project, objectId, control.key, value))
											}
										/>
									))}
								</div>
							))}
						</div>
					</Section>
				</div>
			) : null}
		</div>
	);
};

/** 通道缺失时按 0 显示：预设里没写的通道就是零位。 */
const channelValue = (
	controls: DirectorCharacterObject["characterRig"]["controls"],
	key: string,
) => {
	const value = controls[key];
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
};
