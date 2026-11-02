import { useState } from "react";
import useSWR from "swr";
import type { AgentBackend } from "@/api/types/agent";
import {
	agentBackendPathKey,
	browseAgentBackendDirectory,
	getAgentBackendPath,
	saveAgentBackendPath,
} from "@/domains/agent/api/agent";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { openExternalUrl, pickDesktopFile, pickDesktopDirectory } from "@/shared/desktop/actions";
import { desktopRuntime } from "@/shared/desktop/runtime";
import { useToast } from "@/hooks/useToast";

export function AgentBackendSetup({
	backend,
	onChanged,
}: {
	backend: AgentBackend;
	onChanged: () => Promise<void>;
}) {
	const toast = useToast();
	const { data, error, mutate } = useSWR(
		backend.pathConfigurable ? agentBackendPathKey(backend.id) : null,
		() => getAgentBackendPath(backend.id),
	);
	const [draft, setDraft] = useState<string>();
	const [saving, setSaving] = useState(false);
	const [browsing, setBrowsing] = useState(false);
	const path = draft ?? data?.path ?? "";
	const save = async (value: string) => {
		setSaving(true);
		try {
			const result = await saveAgentBackendPath(backend.id, value);
			await mutate(result, { revalidate: false });
			setDraft(undefined);
			toast.success("程序路径已保存", { description: "新建会话使用新路径。" });
			await onChanged();
		} catch (err) {
			toast.error("保存失败", { description: err instanceof Error ? err.message : String(err) });
		} finally {
			setSaving(false);
		}
	};
	const browseDirectory = async () => {
		setBrowsing(true);
		try {
			const selected =
				desktopRuntime() === "electron"
					? await pickDesktopDirectory(`选择 ${backend.name} 安装目录`)
					: await browseAgentBackendDirectory(backend.id);
			if (selected) setDraft(selected);
		} catch (err) {
			toast.error("无法选择目录", {
				description: err instanceof Error ? err.message : String(err),
			});
		} finally {
			setBrowsing(false);
		}
	};
	const browse = async () => {
		try {
			const selected = await pickDesktopFile({ title: `选择 ${backend.name} 程序文件` });
			if (selected) setDraft(selected);
		} catch (err) {
			toast.error("无法选择文件", { description: String(err) });
		}
	};
	return (
		<div className="min-w-0 space-y-3 text-xs text-muted-foreground">
			{backend.setupHint ? <p className="leading-5">{backend.setupHint}</p> : null}
			{backend.guideUrl ? (
				<Button size="sm" variant="outline" onClick={() => void openExternalUrl(backend.guideUrl!)}>
					官方安装与登录指引
				</Button>
			) : null}
			{backend.pathConfigurable ? (
				<details className="rounded-lg border border-border bg-card p-3">
					<summary className="cursor-pointer text-foreground">
						安装目录与程序路径（自动检测 / 手动指定）
					</summary>
					<div className="mt-3 space-y-2">
						<p>
							留空使用自动检测。可选择 Agent
							的安装目录，应用会查找程序入口；也可直接指定程序文件。保存后下次启动继续使用。
						</p>
						{error ? (
							<p role="alert" className="text-destructive">
								读取路径失败：{String(error.message)}
							</p>
						) : null}
						<Input
							aria-label={`${backend.name} 程序路径`}
							placeholder="自动检测"
							value={path}
							disabled={saving || !data || !!error}
							onChange={(event) => setDraft(event.target.value)}
						/>
						<div className="flex flex-wrap gap-2">
							<Button
								size="sm"
								variant="outline"
								disabled={saving || browsing || !data || !!error}
								onClick={() => void browseDirectory()}
							>
								{browsing ? "正在选择…" : "选择安装目录"}
							</Button>
							{desktopRuntime() === "electron" ? (
								<Button
									size="sm"
									variant="outline"
									disabled={saving || !data}
									onClick={() => void browse()}
								>
									选择文件
								</Button>
							) : null}
							<Button
								size="sm"
								disabled={saving || !data || !!error}
								onClick={() => void save(path)}
							>
								保存路径
							</Button>
							<Button
								size="sm"
								variant="outline"
								disabled={saving || !data || !!error}
								onClick={() => void save("")}
							>
								恢复自动检测
							</Button>
						</div>
					</div>
				</details>
			) : null}
		</div>
	);
}
