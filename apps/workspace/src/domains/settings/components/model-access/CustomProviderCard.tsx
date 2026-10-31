import { Button } from "@/shared/components/ui/button";
import { confirmDialog } from "@/shared/components/callable/ConfirmDialog";
import {
	clearCustomProviderKey,
	customModelKindLabels,
	customProviderModeOf,
	deleteCustomProvider,
	exportCustomProvider,
	saveCustomProvider,
	type CustomProvider,
} from "../../api/custom-providers";
import {
	ModelCapabilitySummary,
	ProviderTestSummary,
	downloadProviderJSON,
} from "./ProviderDialogShared";
import { customModelKey } from "../../lib/custom-provider-inference";

async function exportProvider(provider: CustomProvider) {
	downloadProviderJSON(
		await exportCustomProvider(provider.definition.id),
		`${provider.definition.id}.provider.json`,
	);
}

export interface CustomProviderCardProps {
	provider: CustomProvider;
	disabled: boolean;
	onConfigure: () => void;
	onTest: (modelIndex?: number) => void;
	/** 启停、清钥、删除都走同一条「执行 + 刷新 + 提示」通道。 */
	run: (provider: CustomProvider, operation: () => Promise<unknown>) => Promise<void>;
}

export function CustomProviderCard({
	provider,
	disabled,
	onConfigure,
	onTest,
	run,
}: CustomProviderCardProps) {
	const definition = provider.definition;
	const latest =
		provider.tests
			.slice()
			.reverse()
			.find((test) => test.revision === provider.revision) ?? provider.tests.at(-1);
	const mode = customProviderModeOf(definition);
	const fromDSH = definition.source === "dsh";
	const counts = new Map<string, number>();
	for (const model of definition.models) {
		const kind = customModelKindLabels[model.kind] ?? "未确认";
		counts.set(kind, (counts.get(kind) ?? 0) + 1);
	}
	const kinds = [...counts].map(([kind, count]) => `${kind} ${count}`);
	const canTest = definition.enabled && (provider.configured || definition.auth?.type === "none");
	return (
		<article
			className="flex min-h-52 min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4"
			data-testid={`custom-provider-${definition.id}`}
		>
			<div className="flex items-start justify-between gap-2">
				<h4 className="break-words font-medium">{definition.name}</h4>
				<span className="shrink-0 rounded bg-muted px-2 py-1 text-xs">
					{!definition.enabled
						? "已停用"
						: provider.configured || definition.auth?.type === "none"
							? "配置完整"
							: "未配置密钥"}
				</span>
			</div>
			<p className="break-all text-xs text-muted-foreground">{definition.baseURL}</p>
			<p className="text-xs text-muted-foreground">
				来源：
				{fromDSH
					? "DSH 同步"
					: mode === "aggregate"
						? "自动获取"
						: definition.schemaVersion === 1
							? "旧版配置"
							: "导入配置"}{" "}
				· {kinds.join(" / ")} · {definition.models.length} 个模型
			</p>
			{fromDSH ? (
				<p className="text-xs text-warning-foreground">
					DSH
					应用「Models」页维护：同步会覆盖这里的地址、声明过的模型和密钥（启停状态和你自己加的模型保留）；
					在 DSH 里删掉这条中转，这里也会跟着消失。
				</p>
			) : null}
			<p className="text-xs text-muted-foreground">
				密钥：
				{definition.auth?.type === "none"
					? "无需鉴权"
					: provider.configured
						? provider.masked || "已保存"
						: "未配置"}
			</p>
			<details className="text-sm">
				<summary className="cursor-pointer">模型与测试状态（{definition.models.length}）</summary>
				<div className="mt-3 max-h-80 space-y-3 overflow-y-auto">
					{definition.models.map((model, index) => {
						const test = provider.tests
							.slice()
							.reverse()
							.find((item) => item.modelId === model.id && item.protocol === model.protocol);
						return (
							<div key={customModelKey(model)} className="space-y-1 border-t border-border pt-2">
								<p className="break-all font-medium">{model.name}</p>
								<ModelCapabilitySummary model={model} />
								<ProviderTestSummary result={test} revision={provider.revision} />
								<Button
									size="sm"
									variant="outline"
									disabled={disabled || !canTest || model.kind === "unknown"}
									onClick={() => onTest(index)}
								>
									测试 {model.name}
								</Button>
							</div>
						);
					})}
				</div>
			</details>
			<ProviderTestSummary result={latest} revision={provider.revision} />
			<div className="mt-auto flex flex-wrap gap-1">
				<Button size="sm" variant="outline" disabled={disabled} onClick={onConfigure}>
					配置
				</Button>
				<Button
					size="sm"
					variant="outline"
					disabled={disabled || !canTest}
					onClick={() => onTest()}
				>
					测试
				</Button>
				<Button
					size="sm"
					variant="ghost"
					disabled={disabled}
					onClick={() => void run(provider, () => exportProvider(provider))}
				>
					导出
				</Button>
				<Button
					size="sm"
					variant="ghost"
					disabled={disabled}
					onClick={() =>
						void run(provider, () =>
							saveCustomProvider(
								{
									definition: { ...definition, enabled: !definition.enabled },
									revision: provider.revision,
								},
								definition.id,
							),
						)
					}
				>
					{definition.enabled ? "停用" : "启用"}
				</Button>
				{provider.masked && (
					<Button
						size="sm"
						variant="ghost"
						disabled={disabled}
						onClick={async () => {
							if (
								await confirmDialog({
									title: `清除 ${definition.name} 的 API Key？`,
									description: "保留模型配置，清除后需要重新填写密钥。",
								})
							)
								void run(provider, () => clearCustomProviderKey(provider));
						}}
					>
						清除 Key
					</Button>
				)}
				<Button
					size="sm"
					variant="ghost"
					disabled={disabled}
					onClick={async () => {
						if (
							await confirmDialog({
								title: `删除 ${definition.name}？`,
								description: "将删除配置和密钥，已有素材和历史消息仍会保留。",
							})
						)
							void run(provider, () => deleteCustomProvider(provider));
					}}
				>
					删除
				</Button>
			</div>
		</article>
	);
}
