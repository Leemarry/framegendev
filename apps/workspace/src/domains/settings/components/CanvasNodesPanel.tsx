import { Loader2, RotateCcw, SquareStack } from "lucide-react";
import type React from "react";
import { useState } from "react";
import useSWR from "swr";
import {
	canvasNodeSettingsKey,
	getCanvasNodeSettings,
	saveCanvasNodeSettings,
} from "@/domains/settings/api/settings";
import {
	listManageableNodeTools,
	type NodeOutputKind,
} from "@/domains/generation/lib/workflow-node-capabilities";
import { useCanvasCapabilitySettings } from "@/domains/generation/lib/canvas-capability-settings";
import { Button } from "@/shared/components/ui/button";
import { SettingsPanelLayout } from "@/domains/settings/components/SettingsPanelLayout";
import { Switch } from "@/shared/components/ui/switch";
import { useToast } from "@/hooks/useToast";
import { settingsInsetRowClassName } from "@/lib/settings-layout";

const kindLabels: Record<NodeOutputKind, string> = {
	text: "文本",
	image: "图片",
	video: "视频",
	audio: "音频",
};

/**
 * 画布节点管理。
 *
 * 列的是画布工具（超分、局部重绘、截帧…），不是平台默认节点：默认节点是画布的基础，
 * 禁掉只会让用户丢掉入口。禁用只影响入口是否出现，画布上已有的节点照常渲染和运行。
 */
export const CanvasNodesPanel: React.FC = () => {
	const toast = useToast();
	const { data, mutate, isLoading } = useSWR(canvasNodeSettingsKey, getCanvasNodeSettings);
	const [saving, setSaving] = useState<string>();
	const setDisabled = useCanvasCapabilitySettings((state) => state.setDisabled);
	const disabled = data?.disabled ?? [];
	const tools = listManageableNodeTools();

	const toggle = async (id: string, enabled: boolean) => {
		const next = enabled ? disabled.filter((item) => item !== id) : [...disabled, id];
		setSaving(id);
		try {
			const saved = await saveCanvasNodeSettings(next);
			// 先落服务端再更新本地：写失败时开关不该先跳过去，否则用户以为已经生效。
			setDisabled(saved.disabled);
			await mutate(saved, { revalidate: false });
		} catch (cause) {
			toast.error("保存失败", {
				description: cause instanceof Error ? cause.message : String(cause),
			});
		} finally {
			setSaving(undefined);
		}
	};

	const reset = async () => {
		setSaving("__all__");
		try {
			const saved = await saveCanvasNodeSettings([]);
			setDisabled(saved.disabled);
			await mutate(saved, { revalidate: false });
			toast.success("已全部恢复");
		} catch (cause) {
			toast.error("保存失败", {
				description: cause instanceof Error ? cause.message : String(cause),
			});
		} finally {
			setSaving(undefined);
		}
	};

	return (
		<SettingsPanelLayout
			icon={<SquareStack className="size-4" />}
			title="画布节点"
			description="关掉不需要的画布能力，节点工具栏上就不会再出现。平台默认节点不在此列。"
			actions={
				<Button
					size="sm"
					variant="outline"
					disabled={!disabled.length || saving === "__all__"}
					onClick={() => void reset()}
				>
					<RotateCcw className="size-3.5" />
					全部恢复
				</Button>
			}
		>
			{isLoading ? (
				<div className="flex items-center gap-2 text-xs text-muted-foreground">
					<Loader2 className="size-3.5 animate-spin" />
					读取中…
				</div>
			) : (
				<div className="flex flex-col gap-2">
					{tools.map((tool) => {
						const enabled = !disabled.includes(tool.id);
						return (
							<div
								key={tool.id}
								className={`${settingsInsetRowClassName} flex items-center justify-between gap-4`}
							>
								<div className="min-w-0">
									<p className="truncate text-sm font-medium text-foreground">{tool.label}</p>
									<p className="truncate text-xs text-muted-foreground">
										{tool.appliesTo.length
											? `适用于${tool.appliesTo.map((kind) => kindLabels[kind]).join("、")}节点`
											: "所有节点"}
									</p>
								</div>
								<Switch
									aria-label={`${tool.label} ${enabled ? "已启用" : "已禁用"}`}
									checked={enabled}
									disabled={saving === tool.id}
									onCheckedChange={(checked) => void toggle(tool.id, checked)}
								/>
							</div>
						);
					})}
					<p className="mt-2 text-xs text-muted-foreground">
						禁用只影响新建入口：画布上已经存在的节点照常显示、照常运行。
					</p>
				</div>
			)}
		</SettingsPanelLayout>
	);
};
