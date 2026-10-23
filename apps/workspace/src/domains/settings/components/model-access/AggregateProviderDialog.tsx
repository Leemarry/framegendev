import { useEffect, useRef, useState } from "react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import {
	customProviderError,
	discoverCustomModels,
	saveCustomProvider,
	type CustomProtocol,
	type CustomProvider,
	type CustomProviderDefinition,
} from "../../api/custom-providers";
import {
	aggregateModelKindLabel,
	inferAggregateModels,
	type DiscoveredModelLike,
} from "../../lib/custom-provider-inference";
import { CustomDialogShell, CustomField, protocolLabels } from "./CustomProviderDialog";

/**
 * 聚合供应商的快捷添加框。
 *
 * 和「自定义供应商」的区别只有一个：**不出现模型卡片**。用户填 Base URL 和 Key，
 * 点一次「获取模型列表」，勾选要启用的模型即可；能力由
 * `lib/custom-provider-inference.ts` 按模型名推断。
 *
 * 需要逐条声明能力（协议混杂、自建网关）时，走自定义供应商那一区。
 */

const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm";
const providerIdPattern = /^[a-z][a-z0-9_-]{0,63}$/;

/**
 * 由名称推导供应商 ID。
 *
 * 中文名 slug 后为空，`^[a-z]` 也不成立；这两种情况都回退到 `provider`，
 * 再由调用方补序号，避免让用户卡在一个看不出来源的表单错误上。
 */
export const deriveProviderId = (name: string, taken: readonly string[]): string => {
	const slug = name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 64);
	const startsWithLetter = /^[a-z]/.test(slug);
	let base: string;
	if (startsWithLetter && slug.length >= 2) {
		base = slug;
	} else if (startsWithLetter) {
		// 单个字母（例如「中转站 A」只剩 "a"）虽合法但没有辨识度，直接回退。
		base = "provider";
	} else {
		// 数字开头或中文名（slug 为空），保留剩余部分以便区分。
		base = slug ? `provider-${slug}` : "provider";
	}
	if (!taken.includes(base)) return base;
	let index = 2;
	while (taken.includes(`${base}-${index}`)) index += 1;
	return `${base}-${index}`;
};

export interface AggregateProviderDialogProps {
	/** 传入表示编辑已有聚合供应商。 */
	provider?: CustomProvider;
	existing: readonly CustomProvider[];
	onClose: () => void;
	onSaved: () => Promise<void>;
}

export function AggregateProviderDialog({
	provider,
	existing,
	onClose,
	onSaved,
}: AggregateProviderDialogProps) {
	const target = provider?.definition;
	const [name, setName] = useState(target?.name ?? "");
	const [id, setId] = useState(target?.id ?? "");
	const [idTouched, setIdTouched] = useState(Boolean(target));
	const [baseURL, setBaseURL] = useState(target?.baseURL ?? "");
	const [key, setKey] = useState("");
	const [enabled, setEnabled] = useState(target?.enabled ?? true);
	const [protocol, setProtocol] = useState<CustomProtocol>(
		target?.models[0]?.protocol ?? "openai-completions",
	);
	const [discovered, setDiscovered] = useState<DiscoveredModelLike[]>(
		target?.models.map((model) => ({ id: model.id, name: model.name })) ?? [],
	);
	const [selected, setSelected] = useState<string[]>(target?.models.map((model) => model.id) ?? []);
	const [skipped, setSkipped] = useState<string[]>([]);
	const [refreshNotice, setRefreshNotice] = useState("");
	const [query, setQuery] = useState("");
	const [selectedOnly, setSelectedOnly] = useState(false);
	const [busy, setBusy] = useState(false);
	const [discovering, setDiscovering] = useState(false);
	const [error, setError] = useState("");
	const request = useRef<AbortController | null>(null);
	useEffect(() => () => request.current?.abort(), []);

	const takenIDs = existing
		.filter((item) => item.definition.id !== target?.id)
		.map((item) => item.definition.id);
	const effectiveID = idTouched ? id : deriveProviderId(name, takenIDs);
	const inference = inferAggregateModels(discovered, protocol);
	const inferenceByID = new Map(inference.models.map((model) => [model.id, model]));

	// 聚合站动辄上百个模型，勾选状态肉眼找不到，所以列表要能按名字过滤、也能只看已选。
	const normalizedQuery = query.trim().toLowerCase();
	const visibleModels = inference.models.filter((model) => {
		if (selectedOnly && !selected.includes(model.id)) return false;
		if (!normalizedQuery) return true;
		return `${model.id} ${model.name}`.toLowerCase().includes(normalizedQuery);
	});
	const filtering = selectedOnly || normalizedQuery.length > 0;

	const toggle = (modelID: string) =>
		setSelected((current) =>
			current.includes(modelID)
				? current.filter((item) => item !== modelID)
				: [...current, modelID],
		);

	const discover = async () => {
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		setDiscovering(true);
		setError("");
		try {
			const result = await discoverCustomModels(
				{
					baseURL,
					protocol,
					apiKey: key || undefined,
					providerId: target ? target.id : undefined,
					revision: provider?.revision,
				},
				controller.signal,
			);
			if (controller.signal.aborted) return;
			if (!result.models.length) {
				setError("对方未返回模型列表，请确认地址是否为兼容 /v1 的 API 根地址。");
				return;
			}
			const next = inferAggregateModels(result.models, protocol);
			const nextIDs = next.models.map((model) => model.id);
			const available = new Set(nextIDs);
			// 已经有一份列表时，重新获取通常是想看看有没有新模型；这时候必须保留用户
			// 已有的勾选，否则「再查一次」就等于把手工挑的模型全部重置成全选。
			const knownIDs = new Set(discovered.map((model) => model.id));
			const added = nextIDs.filter((modelID) => !knownIDs.has(modelID)).length;
			setDiscovered(result.models);
			setSkipped(next.skipped);
			if (!knownIDs.size) {
				// 第一次拿到列表：默认全选，让用户取消比让用户逐个勾更快。
				setSelected(nextIDs);
				setRefreshNotice("");
			} else {
				setSelected((current) => current.filter((modelID) => available.has(modelID)));
				setRefreshNotice(
					added > 0
						? `已保留你之前的勾选，新出现的 ${added} 个模型未自动勾选。`
						: "已保留你之前的勾选。",
				);
			}
		} catch (err) {
			if (!controller.signal.aborted) setError(customProviderError(err));
		} finally {
			if (request.current === controller) setDiscovering(false);
		}
	};

	const save = async () => {
		if (!name.trim()) {
			setError("请填写供应商名称。");
			return;
		}
		if (!providerIdPattern.test(effectiveID)) {
			setError("供应商 ID 须以小写字母开头，仅含小写字母、数字、横线或下划线，最多 64 位。");
			return;
		}
		const models = inference.models.filter((model) => selected.includes(model.id));
		if (!models.length) {
			setError("请先获取模型列表并至少勾选一个模型。");
			return;
		}
		const definition: CustomProviderDefinition = {
			schemaVersion: 1,
			id: effectiveID,
			name: name.trim(),
			baseURL: baseURL.trim(),
			enabled,
			mode: "aggregate",
			models,
		};
		setBusy(true);
		setError("");
		try {
			await saveCustomProvider(
				{ definition, revision: provider?.revision, apiKey: key || undefined },
				target?.id,
			);
			await onSaved();
			onClose();
		} catch (err) {
			setError(customProviderError(err));
		} finally {
			setBusy(false);
		}
	};

	return (
		<CustomDialogShell
			title={provider ? "配置聚合供应商" : "添加聚合供应商"}
			onClose={onClose}
			busy={busy}
		>
			<form
				className="space-y-4"
				onSubmit={(event) => {
					event.preventDefault();
					void save();
				}}
			>
				<p className="text-sm text-muted-foreground">
					填 Base URL 和 API Key 即可，模型清单从对方的 /models 自动获取，能力按模型名推断。
					需要逐个模型声明能力时，请改用「自定义供应商」。
				</p>
				{error && (
					<p
						role="alert"
						className="break-words rounded border border-error bg-error-surface p-3 text-sm text-error-foreground"
					>
						{error}
					</p>
				)}
				<fieldset disabled={busy} className="min-w-0 space-y-4">
					<div className="grid gap-3 md:grid-cols-2">
						<CustomField title="供应商名称">
							<Input
								required
								value={name}
								onChange={(event) => setName(event.target.value)}
								placeholder="例如 中转站 A"
							/>
						</CustomField>
						<CustomField title="供应商 ID">
							<Input
								required
								value={effectiveID}
								disabled={Boolean(target)}
								onChange={(event) => {
									setIdTouched(true);
									setId(event.target.value);
								}}
								placeholder="例如 relay-a"
							/>
						</CustomField>
					</div>
					<CustomField title="API Base URL">
						<Input
							required
							type="url"
							value={baseURL}
							onChange={(event) => setBaseURL(event.target.value)}
							placeholder="https://example.com/v1"
						/>
					</CustomField>
					<CustomField
						title={provider?.configured ? "替换 API Key（留空保留已保存密钥）" : "API Key"}
					>
						<Input
							type="password"
							autoComplete="new-password"
							value={key}
							onChange={(event) => setKey(event.target.value)}
							placeholder={provider?.masked || "仅保存到本地凭据存储"}
						/>
					</CustomField>
					<label className="flex items-center gap-2 text-sm">
						<input
							type="checkbox"
							checked={enabled}
							onChange={(event) => setEnabled(event.target.checked)}
						/>
						启用供应商
					</label>
					<div className="flex flex-wrap items-center gap-2">
						<select
							aria-label="获取模型使用的协议"
							className={`${selectClass} md:w-auto`}
							value={protocol}
							onChange={(event) => setProtocol(event.target.value as CustomProtocol)}
						>
							{Object.entries(protocolLabels).map(([value, label]) => (
								<option key={value} value={value}>
									{label}
								</option>
							))}
						</select>
						<Button
							type="button"
							variant="outline"
							disabled={discovering || !baseURL.trim()}
							onClick={() => void discover()}
						>
							{discovering ? "正在获取…" : discovered.length ? "重新获取模型列表" : "获取模型列表"}
						</Button>
					</div>
					{discovered.length > 0 && (
						<div className="space-y-2 rounded border border-border p-3">
							<div className="flex flex-wrap items-center justify-between gap-2 text-sm">
								<span>
									发现 {inference.models.length} 个可用模型，已选 {selected.length} 个
								</span>
								<div className="flex gap-1">
									<Button
										type="button"
										size="sm"
										variant="ghost"
										onClick={() =>
											setSelected((current) => [
												...current,
												...visibleModels
													.map((model) => model.id)
													.filter((modelID) => !current.includes(modelID)),
											])
										}
									>
										{filtering ? "全选筛出的" : "全选"}
									</Button>
									<Button type="button" size="sm" variant="ghost" onClick={() => setSelected([])}>
										清空
									</Button>
								</div>
							</div>
							<div className="flex flex-wrap items-center gap-2">
								<Input
									aria-label="搜索模型"
									className="h-8 flex-1 text-sm"
									placeholder="搜索模型名称或 ID"
									value={query}
									onChange={(event) => setQuery(event.target.value)}
								/>
								<Button
									type="button"
									size="sm"
									variant={selectedOnly ? "secondary" : "outline"}
									aria-pressed={selectedOnly}
									onClick={() => setSelectedOnly((value) => !value)}
								>
									已选 {selected.length}
								</Button>
							</div>
							{skipped.length > 0 && (
								<p className="text-xs text-muted-foreground">
									已跳过 {skipped.length} 个非生成模型（向量、语音、审核等）。
								</p>
							)}
							{refreshNotice && <p className="text-xs text-muted-foreground">{refreshNotice}</p>}
							{filtering && (
								<p role="status" className="text-xs text-muted-foreground">
									筛出 {visibleModels.length} 个模型（共 {inference.models.length} 个）
								</p>
							)}
							<div className="max-h-64 space-y-1 overflow-y-auto">
								{visibleModels.length === 0 && (
									<p className="px-1 py-2 text-sm text-muted-foreground">
										{selectedOnly
											? normalizedQuery
												? "已选的模型里没有匹配项。"
												: "还没有勾选任何模型。"
											: "没有匹配的模型。"}
									</p>
								)}
								{visibleModels.map((model) => (
									<label
										key={model.id}
										className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-muted"
									>
										<input
											type="checkbox"
											checked={selected.includes(model.id)}
											onChange={() => toggle(model.id)}
										/>
										<span className="min-w-0 flex-1 truncate" title={model.id}>
											{model.name}
										</span>
										<span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
											{aggregateModelKindLabel(inferenceByID.get(model.id) ?? model)}
										</span>
									</label>
								))}
							</div>
						</div>
					)}
					<div className="flex justify-end gap-2">
						<Button type="button" variant="outline" disabled={busy} onClick={onClose}>
							取消
						</Button>
						<Button type="submit" disabled={busy}>
							{busy ? "保存中…" : "保存"}
						</Button>
					</div>
				</fieldset>
			</form>
		</CustomDialogShell>
	);
}
