import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Download, Plus, RefreshCw } from "lucide-react";
import useSWR, { useSWRConfig } from "swr";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils";
import { useToast } from "@/hooks/useToast";
import { generationModelsKey } from "@/domains/generation/api/generation";
import { isAgentRuntimeConfigKey } from "@/domains/agent/api/agent";
import { generationProvidersKey } from "../../api/settings";
import {
	customProviderError,
	customProviderModeOf,
	customProvidersKey,
	getCustomProviders,
	syncDSHProviders,
	type CustomProvider,
	type DSHProviderSyncResult,
} from "../../api/custom-providers";
import { CustomProviderCard } from "./CustomProviderCard";
import { AggregateProviderDialog } from "./AggregateProviderDialog";
import { CustomProviderDialog } from "./CustomProviderDialog";
import { ProviderTestDialog } from "./ProviderTestDialog";
import { ProviderCardsGrid, ProviderSection } from "./ProviderSection";

const dshProviderName = (id: string) => id.replace(/^dsh-/, "");

const dshSyncDetail = (result: DSHProviderSyncResult) => {
	const changed = [...result.added, ...result.adopted, ...result.updated, ...result.removed].map(
		dshProviderName,
	);
	const counts = [
		result.added.length ? `新增 ${result.added.length}` : "",
		result.adopted.length ? `接管 ${result.adopted.length}` : "",
		result.updated.length ? `更新 ${result.updated.length}` : "",
		result.removed.length ? `移除 ${result.removed.length}` : "",
	].filter(Boolean);
	const summary = counts.length ? counts.join("，") : "没有变化";
	return changed.length ? `${summary}：${changed.join("、")}` : summary;
};

export function CustomProvidersSection({ children }: { children?: ReactNode }) {
	const { data, error, isLoading, mutate } = useSWR(customProvidersKey, getCustomProviders);
	const { mutate: mutateGlobal } = useSWRConfig();
	const toast = useToast();
	const [editor, setEditor] = useState<{
		method: "discover" | "import";
		provider?: CustomProvider;
	}>();
	const [testing, setTesting] = useState<{ provider: CustomProvider; modelIndex: number }>();
	const [pending, setPending] = useState<string>();
	const [syncing, setSyncing] = useState(false);
	const autoSynced = useRef(false);
	const refresh = useCallback(async () => {
		await mutate();
		void mutateGlobal(generationProvidersKey);
		void mutateGlobal(generationModelsKey);
		void mutateGlobal(isAgentRuntimeConfigKey);
	}, [mutate, mutateGlobal]);
	const run = async (provider: CustomProvider, operation: () => Promise<unknown>) => {
		setPending(provider.definition.id);
		try {
			await operation();
			await refresh();
			toast.success("已更新");
		} catch (err) {
			toast.error(customProviderError(err));
		} finally {
			setPending(undefined);
		}
	};
	// DSH 应用是这些托管供应商的唯一来源：打开页面先静默对齐一次，
	// 之后用户随时可以手动重跑。失败不打断设置页，只有主动点击才提示。
	const syncDSH = useCallback(
		async (silent: boolean) => {
			setSyncing(true);
			try {
				const result = await syncDSHProviders();
				if (!result.available) return;
				const changed =
					result.added.length +
					result.adopted.length +
					result.updated.length +
					result.removed.length;
				if (changed > 0) await refresh();
				if (!silent || changed > 0) {
					toast.success("DSH 供应商已同步", { description: dshSyncDetail(result) });
				}
				if (result.skipped.length > 0) {
					toast.error("部分 DSH 供应商未同步", { description: result.skipped.join("；") });
				}
			} catch (err) {
				if (!silent) toast.error(customProviderError(err));
			} finally {
				setSyncing(false);
			}
		},
		[refresh, toast],
	);
	useEffect(() => {
		if (autoSynced.current) return;
		autoSynced.current = true;
		void syncDSH(true);
	}, [syncDSH]);
	const editorProps = {
		provider: editor?.provider,
		existing: data?.providers ?? [],
		onClose: () => setEditor(undefined),
		onSaved: async () => {
			await refresh();
			toast.success("已保存配置");
		},
	};
	return (
		<ProviderSection
			title="供应商"
			description="自动获取模型或导入配置，统一管理模型能力、密钥和测试结果。"
			testid="providers-section"
			actions={
				<>
					<Button
						size="sm"
						variant="outline"
						disabled={syncing}
						onClick={() => void syncDSH(false)}
						title="只增删改由 DSH 同步生成的供应商，自己添加的不受影响"
					>
						<RefreshCw className={cn("size-4", syncing && "animate-spin")} />从 DSH 同步
					</Button>
					<Button size="sm" variant="outline" onClick={() => setEditor({ method: "discover" })}>
						<Plus className="size-4" />
						自动获取
					</Button>
					<Button size="sm" variant="outline" onClick={() => setEditor({ method: "import" })}>
						<Download className="size-4" />
						导入配置
					</Button>
				</>
			}
		>
			{error ? (
				<div role="alert" className="mb-3 text-sm text-error-foreground">
					供应商加载失败。
					<Button size="sm" variant="ghost" onClick={() => void mutate()}>
						重试
					</Button>
				</div>
			) : null}
			{isLoading ? (
				<p role="status" className="text-sm text-muted-foreground">
					正在加载供应商…
				</p>
			) : null}
			<ProviderCardsGrid>
				{children}
				{(data?.providers ?? []).map((provider) => (
					<CustomProviderCard
						key={provider.definition.id}
						provider={provider}
						disabled={pending === provider.definition.id}
						onConfigure={() =>
							setEditor({
								method:
									customProviderModeOf(provider.definition) === "aggregate" ? "discover" : "import",
								provider,
							})
						}
						onTest={(modelIndex = 0) => setTesting({ provider, modelIndex })}
						run={run}
					/>
				))}
			</ProviderCardsGrid>
			{!isLoading && !error && !data?.providers.length ? (
				<p className="text-sm text-muted-foreground">
					还没有添加供应商。选择「自动获取」或「导入配置」开始。
				</p>
			) : null}
			{editor?.method === "discover" ? (
				<AggregateProviderDialog {...editorProps} />
			) : editor?.method === "import" ? (
				<CustomProviderDialog {...editorProps} />
			) : null}
			{testing ? (
				<ProviderTestDialog
					key={`${testing.provider.definition.id}:${testing.modelIndex}`}
					provider={testing.provider}
					initialModelIndex={testing.modelIndex}
					onClose={() => setTesting(undefined)}
					onTested={refresh}
				/>
			) : null}
		</ProviderSection>
	);
}
