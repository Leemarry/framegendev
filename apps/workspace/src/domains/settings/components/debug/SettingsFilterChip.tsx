import type React from "react";
import { cn } from "@/shared/lib/utils";

/**
 * 设置面板通用的筛选胶囊（技能分组、提示词分类共用一套样式）。
 *
 * @param active 是否为当前选中的筛选值
 * @param label 胶囊文案
 * @param onClick 点击回调
 */
export const SettingsFilterChip: React.FC<{
	active: boolean;
	label: string;
	onClick: () => void;
}> = ({ active, label, onClick }) => (
	<button
		type="button"
		aria-pressed={active}
		onClick={onClick}
		className={cn(
			"rounded-full border px-3 py-1 text-xs",
			active
				? "border-primary bg-primary/10 font-medium text-foreground"
				: "border-border text-muted-foreground hover:bg-ide-list-hover",
		)}
	>
		{label}
	</button>
);
