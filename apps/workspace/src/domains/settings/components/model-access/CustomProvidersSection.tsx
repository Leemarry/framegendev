import { useEffect, useRef, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import useSWR, { useSWRConfig } from "swr";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/hooks/useToast";
import { generationModelsKey } from "@/domains/generation/api/generation";
import { isAgentRuntimeConfigKey } from "@/domains/agent/api/agent";
import { generationProvidersKey } from "../../api/settings";
import {
	customProviderError,
	customProviderModeOf,
	customProvidersKey,
	getCustomProviders,
	testCustomProvider,
	type CustomModel,
	type CustomProvider,
	type CustomProviderMode,
	type CustomTestResult,
} from "../../api/custom-providers";
import { CustomProviderCard } from "./CustomProviderCard";
import { AggregateProviderDialog } from "./AggregateProviderDialog";
import {
	CustomDialogShell,
	CustomField,
	CustomProviderDialog,
	protocolLabels,
} from "./CustomProviderDialog";
import { ProviderCardsGrid, ProviderSection } from "./ProviderSection";

function ProviderTestDialog({
	provider,
	onClose,
	onTested,
}: {
	provider: CustomProvider;
	onClose: () => void;
	onTested: () => Promise<void>;
}) {
	const [index, setIndex] = useState(0);
	const model = provider.definition.models[index];
	const [operation, setOperation] = useState(model?.generation ? "generate" : "edit");
	const [prompt, setPrompt] = useState(
		model?.kind === "image" ? "A simple blue circle on a white background." : "Reply with OK.",
	);
	const [references, setReferences] = useState<string[]>([]);
	const [result, setResult] = useState<CustomTestResult>();
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const request = useRef<AbortController | null>(null);
	useEffect(() => () => request.current?.abort(), []);
	const run = async () => {
		if (!model) return;
		setError("");
		setResult(undefined);
		setBusy(true);
		const controller = new AbortController();
		request.current = controller;
		try {
			const next = await testCustomProvider(
				provider,
				{
					modelId: model.id,
					protocol: model.protocol,
					operation: model.kind === "text" ? "text" : operation,
					prompt,
					referenceURLs: operation === "edit" ? references : undefined,
				},
				controller.signal,
			);
			if (!controller.signal.aborted) {
				setResult(next);
				await onTested();
			}
		} catch (err) {
			if (!controller.signal.aborted) setError(customProviderError(err));
		} finally {
			setBusy(false);
		}
	};
	return (
		<CustomDialogShell title={`测试 ${provider.definition.name}`} onClose={onClose}>
			<div className="space-y-4">
				<p className="text-sm text-muted-foreground">
					测试会真实调用所选模型，可能产生费用。这里只检查接口返回，正式创作请在工作区生成并保存素材。
				</p>
				<CustomField title="测试模型">
					<select
						className="h-9 w-full rounded border border-input bg-background px-2"
						disabled={busy}
						value={index}
						onChange={(e) => {
							const nextIndex = Number(e.target.value);
							setIndex(nextIndex);
							const nextModel = provider.definition.models[nextIndex];
							setOperation(nextModel?.generation ? "generate" : "edit");
							setPrompt(
								nextModel?.kind === "image"
									? "A simple blue circle on a white background."
									: "Reply with OK.",
							);
							setResult(undefined);
						}}
					>
						{provider.definition.models.map((m: CustomModel, i: number) => (
							<option key={`${m.protocol}:${m.id}`} value={i}>
								{m.name} · {protocolLabels[m.protocol]}
							</option>
						))}
					</select>
				</CustomField>
				{model?.kind === "image" && (
					<CustomField title="测试操作">
						<select
							disabled={busy}
							className="h-9 w-full rounded border border-input bg-background px-2"
							value={operation}
							onChange={(e) => {
								setOperation(e.target.value);
								setResult(undefined);
							}}
						>
							{model.generation && <option value="generate">文生图</option>}
							{model.editing && <option value="edit">图片编辑</option>}
						</select>
					</CustomField>
				)}
				<CustomField title="测试提示词">
					<Input disabled={busy} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
				</CustomField>
				{model?.kind === "image" && operation === "edit" && (
					<CustomField title="参考图片">
						<Input
							type="file"
							accept="image/*"
							multiple
							disabled={busy}
							onChange={async (e) => {
								const files = Array.from(e.target.files ?? []);
								if (
									files.length > (model.maxReferenceImages || 1) ||
									files.some((file) => file.size > 1024 * 1024)
								) {
									setError("测试参考图每张不超过 1 MB，数量不能超过模型限制");
									return;
								}
								try {
									const values = await Promise.all(
										files.map(
											(file) =>
												new Promise<string>((resolve, reject) => {
													const reader = new FileReader();
													reader.onload = () =>
														typeof reader.result === "string"
															? resolve(reader.result)
															: reject(new Error("读取图片失败"));
													reader.onerror = () => reject(new Error("读取图片失败"));
													reader.readAsDataURL(file);
												}),
										),
									);
									setReferences(values);
									setError("");
								} catch (err) {
									setError(customProviderError(err));
								}
							}}
						/>
					</CustomField>
				)}
				{error && (
					<p role="alert" className="break-words text-sm text-error-foreground">
						{error}
					</p>
				)}
				{result && (
					<p
						role="status"
						className={`break-words text-sm ${result.passed ? "text-success-foreground" : "text-error-foreground"}`}
					>
						{result.passed ? "测试通过" : "测试失败"} · {result.modelId} · {result.message}
					</p>
				)}
				<div className="flex flex-wrap justify-end gap-2">
					{busy ? (
						<Button
							variant="outline"
							onClick={() => {
								request.current?.abort();
								setBusy(false);
							}}
						>
							停止等待
						</Button>
					) : (
						<Button variant="outline" onClick={onClose}>
							关闭
						</Button>
					)}
					<Button
						disabled={
							busy ||
							!prompt.trim() ||
							(model?.kind === "image" && operation === "edit" && !references.length)
						}
						onClick={() => void run()}
					>
						{busy ? "调用中…" : "开始真实调用测试"}
					</Button>
				</div>
			</div>
		</CustomDialogShell>
	);
}

export interface CustomProvidersSectionProps {
	/** 这个区块只显示该接入方式的供应商。 */
	mode: CustomProviderMode;
	title: string;
	description: string;
	testid: string;
	/** 「添加」按钮文案，两种接入方式措辞不同。 */
	addLabel: string;
	/** 内置供应商卡片，只有聚合区块需要传。 */
	children?: ReactNode;
}

export function CustomProvidersSection({
	mode,
	title,
	description,
	testid,
	addLabel,
	children,
}: CustomProvidersSectionProps) {
	const { data, error, mutate } = useSWR(customProvidersKey, getCustomProviders);
	const { mutate: mutateGlobal } = useSWRConfig();
	const toast = useToast();
	const [editor, setEditor] = useState<CustomProvider | "new">();
	const [testing, setTesting] = useState<CustomProvider>();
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
	const providers = (data?.providers ?? []).filter(
		(provider) => customProviderModeOf(provider.definition) === mode,
	);
	return (
		<ProviderSection
			title={title}
			description={description}
			testid={testid}
			actions={
				<Button size="sm" variant="outline" onClick={() => setEditor("new")}>
					<Plus className="mr-1 size-4" />
					{addLabel}
				</Button>
			}
		>
			{error && (
				<div role="alert" className="mb-3 text-sm text-error-foreground">
					自定义供应商加载失败。
					<Button size="sm" variant="ghost" onClick={() => void mutate()}>
						重试
					</Button>
				</div>
			)}
			<ProviderCardsGrid>
				{children}
				{providers.map((provider) => (
					<CustomProviderCard
						key={provider.definition.id}
						provider={provider}
						disabled={pending === provider.definition.id}
						onConfigure={() => setEditor(provider)}
						onTest={() => setTesting(provider)}
						run={run}
					/>
				))}
			</ProviderCardsGrid>
			{editor &&
				(mode === "aggregate" ? (
					<AggregateProviderDialog
						provider={editor === "new" ? undefined : editor}
						existing={data?.providers ?? []}
						onClose={() => setEditor(undefined)}
						onSaved={async () => {
							await refresh();
							toast.success("已保存配置");
						}}
					/>
				) : (
					<CustomProviderDialog
						provider={editor === "new" ? undefined : editor}
						existing={data?.providers ?? []}
						onClose={() => setEditor(undefined)}
						onSaved={async () => {
							await refresh();
							toast.success("已保存配置");
						}}
					/>
				))}
			{testing && (
				<ProviderTestDialog
					provider={testing}
					onClose={() => setTesting(undefined)}
					onTested={refresh}
				/>
			)}
		</ProviderSection>
	);
}
