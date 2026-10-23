/**
 * 视口工具条 —— 对齐上游 `.viewport-toolbar`。
 *
 * 上游是底部居中的胶囊浮条，里面是一排**36×36 圆形图标按钮**，中文文案只在
 * 悬停/聚焦时以上浮标签出现（`.viewport-toolbar-label`）。不是一排文字胶囊 ——
 * 这是那条浮条的辨识度所在，所以这里用图标 + 浮出标签，而不是常驻文字。
 *
 * 纯受控组件：只把点击翻译成回调，真正的新增逻辑在 `state/project-operations.ts`。
 * 尺寸与浮出标签样式在 `director-stage.css`。
 */

import {
	Box,
	Move3D,
	Rotate3D,
	Scaling,
	Ratio,
	ListVideo,
	Camera,
	Film,
	Grid3x3,
	Images,
	LayoutGrid,
	Library,
	UserPlus,
	Users,
	Video,
} from "lucide-react";
import { useState } from "react";

import { capturePresets } from "../spec/capture";
import { bodyTypes, type BodyTypeId } from "../spec/body-types";
import { aspectPresets, geometryKinds, type CapturePreset } from "../spec/scene";

export interface DirectorStageToolbarProps {
	transformMode?: "translate" | "rotate" | "scale";
	onTransformModeChange?: (mode: "translate" | "rotate" | "scale") => void;
	timelineOpen?: boolean;
	onTimelineToggle?: () => void;
	/** 新增角色用的体型。 */
	bodyType: BodyTypeId;
	onBodyTypeChange: (bodyType: BodyTypeId) => void;
	onAddCharacter: () => void;
	onAddCrowd: () => void;
	onAddGeometry: (kind: string) => void;
	onAddCamera: () => void;
	/** 打开模型库（右侧「模型」面板）。 */
	onOpenModelLibrary: () => void;
	aspectId: string;
	onAspectChange: (aspectId: string) => void;
	guides: boolean;
	onGuidesChange: (guides: boolean) => void;
	/** 视口未就绪时传 false，截图与导出按钮置灰。 */
	canCapture: boolean;
	onCapture: (preset: CapturePreset) => void;
	onExportVideo?: () => void;
	exporting?: boolean;
	exportProgress?: number;
}

/** 三档截图的上游文案。 */
const captureLabels: Record<CapturePreset, string> = {
	current: "当前视角截图",
	four: "四方位截图",
	twelve: "十二方位截图",
};

/** 三档截图各用一个图标，避免三个一模一样的相机。 */
const captureIcons: Record<CapturePreset, typeof Camera> = {
	current: Camera,
	four: Images,
	twelve: LayoutGrid,
};

/** 图标按钮：文案做成上浮标签，无障碍名走 `aria-label`。 */
const IconButton = ({
	label,
	icon: Icon,
	pressed,
	asSwitch,
	disabled,
	onClick,
}: {
	label: string;
	icon: typeof Camera;
	pressed?: boolean;
	/** 九宫格辅助线这类布尔项用 `role="switch"`，读屏与测试按 `aria-checked` 判断。 */
	asSwitch?: boolean;
	disabled?: boolean;
	onClick: () => void;
}) => (
	<button
		type="button"
		aria-label={label}
		{...(asSwitch ? { role: "switch", "aria-checked": pressed === true } : {})}
		aria-pressed={pressed}
		disabled={disabled}
		onClick={onClick}
	>
		<Icon aria-hidden size={16} strokeWidth={1.8} />
		<span className="ds-toolbar-label">{label}</span>
	</button>
);

export const DirectorStageToolbar = ({
	transformMode = "translate",
	onTransformModeChange,
	timelineOpen,
	onTimelineToggle,
	bodyType,
	onBodyTypeChange,
	onAddCharacter,
	onAddCrowd,
	onAddGeometry,
	onAddCamera,
	onOpenModelLibrary,
	aspectId,
	onAspectChange,
	guides,
	onGuidesChange,
	canCapture,
	onCapture,
	onExportVideo,
	exporting = false,
	exportProgress = 0,
}: DirectorStageToolbarProps) => {
	/** 展开中的下拉：同一时刻只开一个。 */
	const [openMenu, setOpenMenu] = useState<"none" | "body" | "geometry" | "aspect">("none");
	const toggleMenu = (menu: "body" | "geometry" | "aspect") =>
		setOpenMenu((current) => (current === menu ? "none" : menu));

	return (
		<>
			{onTransformModeChange ? (
				<>
					<IconButton
						label="移动"
						icon={Move3D}
						pressed={transformMode === "translate"}
						onClick={() => onTransformModeChange("translate")}
					/>
					<IconButton
						label="旋转"
						icon={Rotate3D}
						pressed={transformMode === "rotate"}
						onClick={() => onTransformModeChange("rotate")}
					/>
					<IconButton
						label="缩放"
						icon={Scaling}
						pressed={transformMode === "scale"}
						onClick={() => onTransformModeChange("scale")}
					/>
				</>
			) : null}
			{/* 添加角色 + 体型下拉（上游「选择角色体型」） */}
			<IconButton
				label="添加角色"
				icon={UserPlus}
				onClick={() => {
					setOpenMenu("none");
					onAddCharacter();
				}}
			/>
			<div className="relative flex items-center">
				<button
					type="button"
					aria-label="选择角色体型"
					aria-expanded={openMenu === "body"}
					onClick={() => toggleMenu("body")}
				>
					{/* 下拉箭头：与上游一致，紧贴「添加角色」右侧的小三角 */}
					<span aria-hidden className="text-[10px]">
						▾
					</span>
					<span className="ds-toolbar-label">选择角色体型</span>
				</button>
				{openMenu === "body" ? (
					<div role="menu" aria-label="选择角色体型" className="ds-toolbar-menu">
						{bodyTypes.map((item) => (
							<button
								key={item.id}
								role="menuitem"
								type="button"
								aria-pressed={item.id === bodyType}
								className={item.id === bodyType ? "is-selected" : undefined}
								onClick={() => {
									onBodyTypeChange(item.id as BodyTypeId);
									setOpenMenu("none");
								}}
							>
								{item.label}
							</button>
						))}
					</div>
				) : null}
			</div>

			<IconButton label="添加群众" icon={Users} onClick={onAddCrowd} />

			{/* 道具：几何体下拉 */}
			<div className="relative flex items-center">
				<IconButton
					label="添加道具"
					icon={Box}
					pressed={openMenu === "geometry"}
					onClick={() => toggleMenu("geometry")}
				/>
				{openMenu === "geometry" ? (
					<div role="menu" aria-label="选择几何模型" className="ds-toolbar-menu">
						{geometryKinds.map((item) => (
							<button
								key={item.kind}
								role="menuitem"
								type="button"
								onClick={() => {
									onAddGeometry(item.kind);
									setOpenMenu("none");
								}}
							>
								{item.label}
							</button>
						))}
					</div>
				) : null}
			</div>

			<IconButton label="模型库" icon={Library} onClick={onOpenModelLibrary} />
			<IconButton label="添加机位" icon={Video} onClick={onAddCamera} />

			<span aria-hidden className="mx-1 h-4 border-l border-border" />

			<div className="relative flex items-center">
				<IconButton
					label="选择画幅比例"
					icon={Ratio}
					pressed={openMenu === "aspect"}
					onClick={() => toggleMenu("aspect")}
				/>
				{openMenu === "aspect" ? (
					<div role="menu" aria-label="画幅比例" className="ds-toolbar-menu">
						{aspectPresets.map((preset) => (
							<button
								key={preset.id}
								type="button"
								role="menuitemradio"
								aria-checked={aspectId === preset.id}
								className={aspectId === preset.id ? "is-selected" : undefined}
								onClick={() => {
									onAspectChange(preset.id);
									setOpenMenu("none");
								}}
							>
								{preset.label}
							</button>
						))}
					</div>
				) : null}
			</div>

			<IconButton
				label="九宫格辅助线"
				icon={Grid3x3}
				pressed={guides}
				asSwitch
				onClick={() => onGuidesChange(!guides)}
			/>

			<span aria-hidden className="mx-1 h-4 border-l border-border" />

			{capturePresets.map((preset) => (
				<IconButton
					key={preset.id}
					label={captureLabels[preset.id]}
					icon={captureIcons[preset.id]}
					disabled={!canCapture}
					onClick={() => onCapture(preset.id)}
				/>
			))}

			{onTimelineToggle ? (
				<IconButton
					label="时间轴"
					icon={ListVideo}
					pressed={timelineOpen}
					onClick={onTimelineToggle}
				/>
			) : null}
			{onExportVideo ? (
				<IconButton
					label={exporting ? `正在导出… ${exportProgress}%` : "导出视频到画布"}
					icon={Film}
					disabled={!canCapture || exporting}
					onClick={onExportVideo}
				/>
			) : null}
		</>
	);
};
