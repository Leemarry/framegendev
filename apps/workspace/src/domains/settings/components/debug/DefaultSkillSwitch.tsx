import { useState } from "react";
import {
	setDefaultSkillEnabled,
	type PromptPack,
	type PromptPackEntry,
} from "@/domains/settings/api/packs";
import { useToast } from "@/hooks/useToast";
import { Switch } from "@/shared/components/ui/switch";

/** Switches a default-pack entry, leaving its content and external providers intact. */
export function DefaultSkillSwitch({
	pack,
	entry,
	onChanged,
}: {
	pack: PromptPack;
	entry: PromptPackEntry;
	onChanged: () => Promise<void>;
}) {
	const [saving, setSaving] = useState(false);
	const toast = useToast();
	if (pack.source !== "default" || entry.kind !== "skill") return null;
	const enabled = !pack.runtime?.disabledSkills?.includes(entry.slug);
	const label = `启用默认技能 ${entry.title || entry.name || entry.slug}`;
	const change = async (next: boolean) => {
		setSaving(true);
		try {
			await setDefaultSkillEnabled(pack.id, entry.slug, next);
			toast.success(next ? "默认技能已启用" : "默认技能已停用");
			try {
				await onChanged();
			} catch {
				toast.error("开关已保存，但状态刷新失败，请重新打开页面。");
			}
		} catch (error) {
			toast.error("技能开关设置失败", {
				description: error instanceof Error ? error.message : "请检查后端服务。",
			});
		} finally {
			setSaving(false);
		}
	};
	return (
		<div className="flex shrink-0 items-center gap-2 text-sm whitespace-nowrap text-muted-foreground">
			<span>{enabled ? "已启用" : "已停用"}</span>
			<Switch
				aria-label={label}
				checked={enabled}
				disabled={saving || !pack.enabled || !pack.skillToggleSupported}
				onCheckedChange={(next) => void change(next)}
			/>
			{!pack.skillToggleSupported ? <span>需要更新后端</span> : null}
		</div>
	);
}
