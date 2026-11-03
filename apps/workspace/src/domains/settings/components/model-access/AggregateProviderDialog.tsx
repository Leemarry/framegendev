import { useEffect, useRef, useState } from "react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/shared/components/ui/select";
import {
	customProviderError,
	discoverCustomModels,
	saveCustomProvider,
	type CustomModel,
	type CustomProvider,
	type CustomProviderDefinition,
	type CustomProtocolGroup,
} from "../../api/custom-providers";
import {
	customModelKey,
	matchesModelModalityFilter,
	mergeDiscoveredModels,
	modelModalityFilters,
	type ModelModalityFilter,
} from "../../lib/custom-provider-inference";
import { CustomDialogShell, CustomField, ModelCapabilitySummary } from "./ProviderDialogShared";

export const deriveProviderId = (name: string, taken: readonly string[]) => {
	const slug = name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 54);
	const base =
		/^[a-z]/.test(slug) && slug.length > 1
			? slug
			: slug && !/^[a-z]/.test(slug)
				? `provider-${slug}`
				: "provider";
	let id = base;
	let index = 2;
	while (taken.includes(id)) id = `${base}-${index++}`;
	return id;
};
const providerIdPattern = /^[a-z][a-z0-9_-]{0,63}$/;
export interface AggregateProviderDialogProps {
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
	const [baseURL, setBaseURL] = useState(target?.baseURL ?? "");
	const [apiKey, setAPIKey] = useState("");
	const [name, setName] = useState(target?.name ?? "");
	const [id, setID] = useState(target?.id ?? "");
	const [models, setModels] = useState<CustomModel[]>(target?.models ?? []);
	const [groups, setGroups] = useState<Record<string, CustomProtocolGroup>>(
		target?.protocolGroups ?? {},
	);
	const [metadata, setMetadata] = useState<Record<string, unknown>>(target?.metadata ?? {});
	const [selected, setSelected] = useState(() => new Set(target?.models.map(customModelKey) ?? []));
	const [query, setQuery] = useState("");
	const [modalityFilter, setModalityFilter] = useState<ModelModalityFilter>("all");
	const [selectedOnly, setSelectedOnly] = useState(false);
	const [busy, setBusy] = useState(false);
	const [discovering, setDiscovering] = useState(false);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const request = useRef<AbortController | null>(null);
	useEffect(() => () => request.current?.abort(), []);
	const takenIDs = existing
		.filter((item) => item.definition.id !== target?.id)
		.map((item) => item.definition.id);
	let defaultName = "";
	try {
		defaultName = new URL(baseURL.trim()).hostname;
	} catch {
		// The URL field is validated before saving; keep the optional fields usable while typing.
	}
	const defaultID = deriveProviderId(defaultName, takenIDs);
	const discover = async () => {
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		setDiscovering(true);
		setError("");
		try {
			const result = await discoverCustomModels(
				{
					baseURL: baseURL.trim(),
					apiKey: apiKey || undefined,
					providerId: target?.id,
					revision: provider?.revision,
				},
				controller.signal,
			);
			if (controller.signal.aborted) return;
			if (!result.models.length) {
				setError("对方未返回模型列表，已保留现有模型。请检查 API 根地址和密钥。");
				return;
			}
			setBaseURL(result.baseURL || baseURL.trim());
			setModels((current) =>
				mergeDiscoveredModels(current, result.models, {
					legacyCapabilities: target?.legacySchemaVersion === 1,
				}),
			);
			setGroups((current) => ({ ...result.protocolGroups, ...current }));
			setMetadata((current) => ({ ...result.metadata, ...current }));
			setNotice("已保留原有模型和勾选，新发现的模型不会自动选中。");
		} catch (err) {
			if (!controller.signal.aborted) setError(customProviderError(err));
		} finally {
			if (request.current === controller) setDiscovering(false);
		}
	};
	const save = async () => {
		const chosen = models.filter((model) => selected.has(customModelKey(model)));
		if (!chosen.length) return;
		setBusy(true);
		setError("");
		try {
			const host = new URL(baseURL.trim()).hostname;
			const providerID = target?.id ?? (id.trim() || deriveProviderId(host, takenIDs));
			if (!providerIdPattern.test(providerID)) {
				throw new Error(
					"供应商 ID 须以小写字母开头，仅含小写字母、数字、横线或下划线，最多 64 位。",
				);
			}
			if (takenIDs.includes(providerID)) {
				throw new Error("供应商 ID 已存在，请换一个 ID。");
			}
			const definition: CustomProviderDefinition = target
				? {
						...target,
						name: name.trim() || target.name,
						baseURL: baseURL.trim(),
						models: chosen,
						...(Object.keys(groups).length ? { protocolGroups: groups } : {}),
						...(Object.keys(metadata).length ? { metadata } : {}),
					}
				: {
						schemaVersion: 2,
						id: providerID,
						name: name.trim() || host,
						baseURL: baseURL.trim(),
						enabled: true,
						mode: "aggregate",
						models: chosen,
						protocolGroups: groups,
						metadata: { ...metadata, source: "discovery" },
					};
			await saveCustomProvider(
				{ definition, revision: provider?.revision, apiKey: apiKey || undefined },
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
	const normalizedQuery = query.trim().toLowerCase();
	const visibleModels = models.filter(
		(model) =>
			(!selectedOnly || selected.has(customModelKey(model))) &&
			matchesModelModalityFilter(model, modalityFilter) &&
			`${model.id} ${model.name}`.toLowerCase().includes(normalizedQuery),
	);
	return (
		<CustomDialogShell
			title={target ? `配置 ${target.name}` : "自动获取供应商"}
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
					填写地址与密钥，获取模型后手动选择。能力由服务端识别，未确认项会明确标注；特殊接口可用「导入配置」。
				</p>
				{error ? (
					<p role="alert" className="break-words text-sm text-error-foreground">
						{error}
					</p>
				) : null}
				<fieldset disabled={busy || discovering} className="min-w-0 space-y-4">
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
							value={apiKey}
							onChange={(event) => setAPIKey(event.target.value)}
							placeholder={provider?.masked || "无需鉴权的本地服务可留空"}
						/>
					</CustomField>
					<details className="rounded border border-border px-3 py-2">
						<summary className="cursor-pointer text-sm text-muted-foreground">
							名称与 ID（可选）
						</summary>
						<div className="mt-3 space-y-3">
							<CustomField title="供应商名称">
								<Input
									value={name}
									onChange={(event) => setName(event.target.value)}
									placeholder={defaultName || "默认使用地址域名"}
								/>
							</CustomField>
							<CustomField title="供应商 ID">
								<Input
									value={id}
									onChange={(event) => setID(event.target.value)}
									placeholder={defaultID}
									readOnly={Boolean(target)}
									maxLength={64}
									pattern="[a-z][a-z0-9_-]{0,63}"
								/>
							</CustomField>
							<p className="text-xs text-muted-foreground">
								留空使用地址生成默认名称和 ID；已有供应商的 ID 不可修改，以保留模型路由。
							</p>
						</div>
					</details>
					<Button
						type="button"
						variant="outline"
						disabled={!baseURL.trim()}
						onClick={() => void discover()}
					>
						{discovering ? "正在获取…" : models.length ? "重新获取模型列表" : "获取模型列表"}
					</Button>
					{notice ? (
						<p role="status" className="text-xs text-muted-foreground">
							{notice}
						</p>
					) : null}
					{models.length ? (
						<div className="space-y-3 rounded border border-border p-3">
							<div className="flex flex-wrap items-center gap-2 text-sm">
								<span>
									发现 {models.length} 个模型，已选 {selected.size} 个
								</span>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									onClick={() =>
										setSelected(
											(current) => new Set([...current, ...visibleModels.map(customModelKey)]),
										)
									}
								>
									全选筛出的
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									onClick={() => setSelected(new Set())}
								>
									清空
								</Button>
							</div>
							<div className="flex flex-wrap items-center gap-2">
								<Select
									value={modalityFilter}
									onValueChange={(value) => setModalityFilter(value as ModelModalityFilter)}
								>
									<SelectTrigger aria-label="按模型能力筛选" className="w-24 shrink-0">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{modelModalityFilters.map((option) => (
											<SelectItem key={option.value} value={option.value}>
												{option.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<Input
									className="min-w-40 flex-1"
									aria-label="搜索模型"
									placeholder="搜索模型名称或 ID"
									value={query}
									onChange={(event) => setQuery(event.target.value)}
								/>
								<Button
									type="button"
									size="sm"
									className="shrink-0"
									variant={selectedOnly ? "secondary" : "outline"}
									aria-pressed={selectedOnly}
									onClick={() => setSelectedOnly(!selectedOnly)}
								>
									已选 {selected.size}
								</Button>
							</div>
							<div className="max-h-80 space-y-2 overflow-y-auto">
								{visibleModels.map((model) => (
									<div key={customModelKey(model)} className="rounded border border-border p-2">
										<label className="mb-1 flex items-center gap-2 text-sm">
											<input
												type="checkbox"
												className="size-4 shrink-0 cursor-pointer rounded-sm border-border accent-primary"
												checked={selected.has(customModelKey(model))}
												onChange={() =>
													setSelected((current) => {
														const next = new Set(current);
														const key = customModelKey(model);
														if (next.has(key)) next.delete(key);
														else next.add(key);
														return next;
													})
												}
											/>
											<span className="min-w-0 break-all">
												{model.name} · {model.id}
											</span>
										</label>
										<ModelCapabilitySummary model={model} />
									</div>
								))}
								{!visibleModels.length ? (
									<p className="text-sm text-muted-foreground">没有匹配的模型。</p>
								) : null}
							</div>
						</div>
					) : null}
					<div className="flex justify-end gap-2">
						<Button type="button" variant="outline" onClick={onClose}>
							取消
						</Button>
						<Button type="submit" disabled={!selected.size || !baseURL.trim()}>
							{busy ? "保存中…" : "保存"}
						</Button>
					</div>
				</fieldset>
			</form>
		</CustomDialogShell>
	);
}
