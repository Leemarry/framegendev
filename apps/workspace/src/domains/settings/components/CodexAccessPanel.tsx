import { useEffect, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { isAgentRuntimeConfigKey, agentBackendsKey } from "@/domains/agent/api/agent";
import {
	codexRuntimeKey,
	getCodexRuntime,
	saveCodexRuntime,
	type CodexRuntimeSettings,
} from "@/domains/settings/api/settings";
import { ManagedCodexAccessPanel } from "./ManagedCodexAccessPanel";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { useToast } from "@/hooks/useToast";

export const CodexAccessPanel: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
	const toast = useToast();
	const { mutate: mutateGlobal } = useSWRConfig();
	const { data, error, isLoading, isValidating, mutate } = useSWR(
		codexRuntimeKey,
		getCodexRuntime,
		{ revalidateOnFocus: true, refreshInterval: 60000, shouldRetryOnError: false },
	);
	const [draft, setDraft] = useState<CodexRuntimeSettings>({
		mode: "local",
		executable: "",
		home: "",
	});
	const [saving, setSaving] = useState(false);
	const mode = data?.settings.mode;
	const executable = data?.settings.executable;
	const home = data?.settings.home;
	useEffect(() => {
		if (mode) setDraft({ mode, executable, home });
	}, [mode, executable, home]);
	const save = async () => {
		setSaving(true);
		try {
			await saveCodexRuntime(draft);
			await mutate();
			await mutateGlobal(isAgentRuntimeConfigKey);
			await mutateGlobal(agentBackendsKey);
			await mutateGlobal("/agent/backends/codex/health");
			toast.success("Codex 运行来源已保存", {
				description: "下一轮对话生效，正在执行的任务不受影响。",
			});
		} catch (cause) {
			toast.error("保存失败", { description: message(cause) });
		} finally {
			setSaving(false);
		}
	};
	const unavailable = !!error || data?.state === "error";
	return (
		<section className="space-y-3" data-testid="codex-runtime-panel">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h3 className="text-sm font-semibold text-foreground">Codex 本机 Agent</h3>
					<p className="mt-1 text-xs text-muted-foreground">
						默认使用本机 Codex 的配置和认证，官方服务或中转均由 Codex 管理。
					</p>
				</div>
				<Button variant="outline" size="sm" disabled={isValidating} onClick={() => void mutate()}>
					{isValidating ? "检测中…" : "重新检测"}
				</Button>
			</div>
			<div className="space-y-3 rounded-lg border border-border bg-card p-4">
				<p className="text-sm font-medium">
					{error
						? "连接状态未知"
						: data?.settings.mode === "managed"
							? "项目独立配置"
							: "跟随本机配置"}
				</p>
				{isLoading ? (
					<p className="text-xs text-muted-foreground">正在检测本机 Codex…</p>
				) : (
					<p
						role={unavailable ? "alert" : "status"}
						className={unavailable ? "text-xs text-destructive" : "text-xs text-muted-foreground"}
					>
						{error
							? "无法连接应用后端：" + message(error)
							: isValidating
								? "正在重新检测，连接状态未知…"
								: data?.detail}
					</p>
				)}
				{!error && data ? (
					<dl className="grid min-w-0 gap-2 text-xs sm:grid-cols-[5rem_1fr]">
						<dt className="text-muted-foreground">程序</dt>
						<dd className="break-all font-mono">{data.executable || "未找到"}</dd>
						<dt className="text-muted-foreground">版本</dt>
						<dd>{data.version || "未读取"}</dd>
						<dt className="text-muted-foreground">配置目录</dt>
						<dd className="break-all font-mono">{data.home || "未读取"}</dd>
						<dt className="text-muted-foreground">当前模型</dt>
						<dd>{data.model || "由本机配置决定"}</dd>
					</dl>
				) : null}
				<p className="text-xs text-muted-foreground">
					检测不调用模型，不产生生成任务。模型调用未验证；实际结果以对话为准。
				</p>
			</div>
			<details className="rounded-lg border border-border bg-card p-4">
				<summary className="cursor-pointer text-sm font-medium">高级设置</summary>
				<div className="mt-4 space-y-4">
					<div className="space-y-2">
						<Label htmlFor="codex-runtime-mode">配置来源</Label>
						<select
							id="codex-runtime-mode"
							className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
							value={draft.mode}
							onChange={(e) =>
								setDraft({ ...draft, mode: e.target.value as CodexRuntimeSettings["mode"] })
							}
						>
							<option value="local">跟随本机配置</option>
							<option value="managed">项目独立配置</option>
						</select>
					</div>
					<div className="space-y-2">
						<Label htmlFor="codex-executable">Codex 程序路径（可选）</Label>
						<Input
							id="codex-executable"
							value={draft.executable ?? ""}
							placeholder="留空：桌面运行时 → PATH 中的 codex"
							onChange={(e) => setDraft({ ...draft, executable: e.target.value })}
						/>
					</div>
					{draft.mode === "local" ? (
						<div className="space-y-2">
							<Label htmlFor="codex-home">Codex 配置目录（可选）</Label>
							<Input
								id="codex-home"
								value={draft.home ?? ""}
								placeholder="留空：CODEX_HOME 或本机默认目录"
								onChange={(e) => setDraft({ ...draft, home: e.target.value })}
							/>
						</div>
					) : null}
					<p className="text-xs leading-5 text-muted-foreground">
						旧登录信息、中转配置和密钥继续保留；只有保存并启用“项目独立配置”后才用于运行。不会改写本机
						Codex 配置。
					</p>
					<Button disabled={saving || isLoading || !!error} onClick={() => void save()}>
						{saving ? "保存中…" : "保存运行来源"}
					</Button>
					{!error && data?.settings.mode === "managed" ? (
						<ManagedCodexAccessPanel embedded={embedded} />
					) : null}
				</div>
			</details>
		</section>
	);
};
const message = (value: unknown): string =>
	value && typeof value === "object" && "message" in value ? String(value.message) : String(value);
