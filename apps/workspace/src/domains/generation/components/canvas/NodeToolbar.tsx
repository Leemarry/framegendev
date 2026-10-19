import { AlignLeft, AudioLines, Image as ImageIcon, Video, Boxes, LayoutGrid } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";
import {
	listNodeCapabilities,
	nodeCategoryOrder,
	type NodeIconName,
} from "../../lib/workflow-node-capabilities";

type NodeType = WorkflowNode["type"];

interface NodeToolbarProps {
	onCreateNode: (type: NodeType, label: string) => void;
	className?: string;
}

/** 能力表里的图标标识 -> 具体图标组件；只在这里解析，lib 层不依赖 UI。 */
export const nodeIconByName: Record<NodeIconName, typeof ImageIcon> = {
	text: AlignLeft,
	image: ImageIcon,
	video: Video,
	audio: AudioLines,
	director: Boxes,
	default: LayoutGrid,
};

/**
 * 节点工具栏（画布左侧悬浮）。
 *
 * 条目来自能力表 `nodeCapabilities`，不在这里另写一份节点清单——
 * 新增节点类型只需往能力表加一行。
 */
export function NodeToolbar({ onCreateNode, className }: NodeToolbarProps) {
	const groups = nodeCategoryOrder
		.map(({ category, title }) => ({ title, items: listNodeCapabilities(category) }))
		.filter((group) => group.items.length > 0);
	return (
		<div
			className={cn(
				"absolute left-4 top-20 z-10",
				"flex flex-col gap-2",
				"p-2 bg-card/95 backdrop-blur-sm",
				"border border-border rounded-lg shadow-lg",
				className,
			)}
		>
			{groups.map((group, index) => (
				<div key={group.title}>
					{index > 0 && <div className="mb-2 h-px bg-border" />}
					<div className="space-y-1">
						<div className="text-xs text-muted-foreground px-2 py-1">{group.title}</div>
						{group.items.map((capability) => {
							const Icon = nodeIconByName[capability.icon];
							return (
								<ToolButton
									key={capability.type}
									icon={<Icon />}
									label={capability.label}
									onClick={() => onCreateNode(capability.type as NodeType, capability.label)}
								/>
							);
						})}
					</div>
				</div>
			))}
		</div>
	);
}

/** 工具按钮（图标 + 标签）。 */
function ToolButton({
	icon,
	label,
	onClick,
}: {
	icon: React.ReactNode;
	label: string;
	onClick: () => void;
}) {
	return (
		<Button
			variant="ghost"
			className="w-full justify-start gap-2 h-9 px-3 text-sm"
			onClick={onClick}
		>
			<div className="h-4 w-4">{icon}</div>
			<span>{label}</span>
		</Button>
	);
}
