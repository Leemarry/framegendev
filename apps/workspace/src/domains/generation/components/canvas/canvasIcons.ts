import {
	AlignLeft,
	AudioWaveform,
	Box,
	Boxes,
	Brush,
	Clapperboard,
	Crop,
	FileText,
	Frame,
	Gauge,
	History,
	Image as ImageIcon,
	ImagePlus,
	Layers,
	LayoutGrid,
	Maximize,
	Music,
	Pencil,
	Rotate3d,
	ScanEye,
	Scissors,
	Sun,
	Video,
} from "lucide-react";
import type { NodeIconName, ToolIconName } from "../../lib/workflow-node-capabilities";

/**
 * 节点图标与工具图标的唯一映射表。
 *
 * 官方每个节点在 `defineOptions({ icon })` 里声明一个 Tabler 图标，
 * 工具栏、节点壳、「添加节点」菜单渲染的都是同一个图标；这里按同样的口径
 * 把图标标识映射到 Lucide 组件，三个地方共用本文件，不再各存一份。
 */
export const nodeIconComponents: Record<NodeIconName, typeof ImageIcon> = {
	text: FileText,
	image: ImageIcon,
	video: Video,
	audio: Music,
	imageGeneration: ImagePlus,
	videoGeneration: Clapperboard,
	audioGeneration: AudioWaveform,
	director: Boxes,
	default: Box,
};

/** 官方 `topActions` 每个动作都带图标，图标标识只写在能力表里。 */
export const toolIconComponents: Record<ToolIconName, typeof ImageIcon> = {
	text: AlignLeft,
	panorama: ScanEye,
	brush: Brush,
	sun: Sun,
	rotate: Rotate3d,
	grid: LayoutGrid,
	crop: Crop,
	/**
	 * 官方视频节点「截帧」下拉用的是 `IconPhotoScan`（带画框的取景），
	 * Lucide 没有对应物，`Frame` 的画框语义最接近；纯角标的 `Scan` 看起来像扫码。
	 */
	photoScan: Frame,
	pencil: Pencil,
	history: History,
	scissors: Scissors,
	music: Music,
	layers: Layers,
	gauge: Gauge,
	upscale: Maximize,
	director: Boxes,
};
