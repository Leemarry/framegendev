import { useState, type ReactNode } from "react";
import { Download, Plus } from "lucide-react";
import useSWR, { useSWRConfig } from "swr";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/hooks/useToast";
import { generationModelsKey } from "@/domains/generation/api/generation";
import { isAgentRuntimeConfigKey } from "@/domains/agent/api/agent";
import { generationProvidersKey } from "../../api/settings";
import {
	customProviderError,
	customProviderModeOf,
	customProvidersKey,
	getCustomProviders,
	type CustomProvider,
} from "../../api/custom-providers";
import { CustomProviderCard } from "./CustomProviderCard";
import { AggregateProviderDialog } from "./AggregateProviderDialog";
import { CustomProviderDialog } from "./CustomProviderDialog";
import { ProviderTestDialog } from "./ProviderTestDialog";
import { ProviderCardsGrid, ProviderSection } from "./ProviderSection";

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
	const refresh = async () => {
		await mutate();
		void mutateGlobal(generationProvidersKey);
		void mutateGlobal(generationModelsKey);
		void mutateGlobal(isAgentRuntimeConfigKey);
	};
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
