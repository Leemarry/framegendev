import { Button } from "@/shared/components/ui/button";
import { confirmDialog } from "@/shared/components/callable/ConfirmDialog";
import {
	clearCustomProviderKey,
	customModelKindLabels,
	customProviderModeOf,
	deleteCustomProvider,
	saveCustomProvider,
	type CustomProvider,
} from "../../api/custom-providers";

/**
 * 一个自定义/聚合供应商在列表里的卡片。
 *
 * 两个区块（聚合平台接入、自定义供应商）共用这一份渲染，避免同一张卡片写两遍。
 * 差异只有「配置」按钮打开哪个对话框，由调用方通过 `onConfigure` 决定。
 */

export function exportProvider(provider: CustomProvider) {
	const url = URL.createObjectURL(
		new Blob([JSON.stringify(provider.definition, null, 2)], { type: "application/json" }),
	);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = `${provider.definition.id}.provider.json`;
	anchor.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface CustomProviderCardProps {
	provider: CustomProvider;
	disabled: boolean;
	onConfigure: () => void;
	onTest: () => void;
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
	const latest = provider.tests.at(-1);
	const mode = customProviderModeOf(definition);
	const kinds = [...new Set(definition.models.map((model) => customModelKindLabels[model.kind]))];
	return (
		<article
			className="flex min-h-52 min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4"
			data-testid={`custom-provider-${definition.id}`}
		>
			<div className="flex items-start justify-between gap-2">
				<h4 className="break-words font-medium">{definition.name}</h4>
				<span className="shrink-0 rounded bg-muted px-2 py-1 text-xs">
					{!definition.enabled ? "已停用" : provider.configured ? "配置完整" : "未配置密钥"}
				</span>
			</div>
			<p className="break-all text-xs text-muted-foreground">{definition.baseURL}</p>
			<p className="text-xs text-muted-foreground">
				{mode === "aggregate" ? "自动获取" : "手动配置"} · {kinds.join(" / ")} ·{" "}
				{definition.models.length} 个模型
			</p>
			<div className="min-h-10 text-xs text-muted-foreground">
				{latest ? (
					<>
						<span>
							{latest.passed ? "测试通过" : "测试失败"} · {latest.modelId} · {latest.operation}
						</span>
						<br />
						<span>{new Date(latest.testedAt).toLocaleString()}</span>
					</>
				) : (
					"未测试"
				)}
			</div>
			<div className="mt-auto flex flex-wrap gap-1">
				<Button size="sm" variant="outline" disabled={disabled} onClick={onConfigure}>
					配置
				</Button>
				<Button
					size="sm"
					variant="outline"
					disabled={disabled || !definition.enabled || !provider.configured}
					onClick={onTest}
				>
					测试
				</Button>
				<Button size="sm" variant="ghost" onClick={() => exportProvider(provider)}>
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
