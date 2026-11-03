import { useRef, useState } from "react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import {
	customProviderError,
	getCustomProviderTemplate,
	saveCustomProvider,
	validateCustomProvider,
	type CustomProvider,
	type CustomProviderDefinition,
} from "../../api/custom-providers";
import { customModelKey } from "../../lib/custom-provider-inference";
import {
	CustomDialogShell,
	CustomField,
	ModelCapabilitySummary,
	downloadProviderJSON,
} from "./ProviderDialogShared";

interface CustomProviderDialogProps {
	provider?: CustomProvider;
	existing: readonly CustomProvider[];
	onClose: () => void;
	onSaved: () => Promise<void>;
}
const record = (value: unknown): value is Record<string, unknown> =>
	Boolean(value) && typeof value === "object" && !Array.isArray(value);
const importKey = (value: unknown) => {
	if (!record(value)) return undefined;
	const definition = record(value.definition) ? value.definition : value;
	const candidate = value.apiKey ?? definition.apiKey;
	return typeof candidate === "string" && candidate.trim() && candidate.trim() !== "${API_KEY}"
		? candidate
		: undefined;
};

export function CustomProviderDialog({
	provider,
	existing,
	onClose,
	onSaved,
}: CustomProviderDialogProps) {
	const [source, setSource] = useState("");
	const [draft, setDraft] = useState<CustomProviderDefinition | undefined>(provider?.definition);
	const [apiKey, setAPIKey] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [replace, setReplace] = useState(false);
	const sequence = useRef(0);
	const match = draft ? existing.find((item) => item.definition.id === draft.id) : undefined;
	const hasScript = draft?.models.some((model) =>
		Boolean(
			model.script || (model.protocolGroup && draft.protocolGroups?.[model.protocolGroup]?.script),
		),
	);
	const replacing = !provider && Boolean(match);
	const validate = async (text: string) => {
		const current = ++sequence.current;
		setBusy(true);
		setError("");
		setDraft(undefined);
		setReplace(false);
		try {
			const value: unknown = JSON.parse(text);
			const key = importKey(value);
			const validated = await validateCustomProvider(value);
			if (current !== sequence.current) return;
			if (provider && validated.id !== provider.definition.id)
				throw new Error("导入配置的供应商 ID 与当前供应商不同，请从列表使用「导入配置」创建。");
			setDraft(validated);
			setSource("");
			if (key) setAPIKey(key);
		} catch (err) {
			if (current === sequence.current) setError(customProviderError(err));
		} finally {
			if (current === sequence.current) setBusy(false);
		}
	};
	const save = async () => {
		if (!draft || (replacing && !replace)) return;
		setBusy(true);
		setError("");
		try {
			await saveCustomProvider(
				{
					definition: draft,
					revision: (provider ?? match)?.revision,
					apiKey: apiKey.trim() && apiKey.trim() !== "${API_KEY}" ? apiKey : undefined,
				},
				(provider ?? match)?.definition.id,
			);
			await onSaved();
			onClose();
		} catch (err) {
			setError(customProviderError(err));
		} finally {
			setBusy(false);
		}
	};
	const template = async () => {
		setBusy(true);
		setError("");
		try {
			downloadProviderJSON(await getCustomProviderTemplate(), "provider-template.json");
		} catch (err) {
			setError(customProviderError(err));
		} finally {
			setBusy(false);
		}
	};
	return (
		<CustomDialogShell
			title={provider ? `配置 ${provider.definition.name}` : "导入供应商配置"}
			onClose={onClose}
			busy={busy}
		>
			<div className="space-y-4">
				<p className="text-sm text-muted-foreground">
					下载服务端模板，按接口文档填写后导入
					JSON。校验通过后查看模型与能力摘要，再保存到本地；密钥单独存入凭据存储。
				</p>
				<Button variant="outline" disabled={busy} onClick={() => void template()}>
					下载模板
				</Button>
				{error ? (
					<p role="alert" className="break-words text-sm text-error-foreground">
						{error}
					</p>
				) : null}
				<fieldset disabled={busy} className="min-w-0 space-y-4">
					<CustomField title="配置 JSON 文件">
						<Input
							type="file"
							accept=".json,application/json"
							onChange={async (event) => {
								const file = event.target.files?.[0];
								if (!file) return;
								try {
									const text = await file.text();
									await validate(text);
								} catch (err) {
									setError(customProviderError(err));
								}
								event.target.value = "";
							}}
						/>
					</CustomField>
					<CustomField title="配置 JSON">
						<textarea
							className="min-h-32 w-full rounded border border-input bg-background p-2 font-mono text-xs"
							value={source}
							onChange={(event) => {
								sequence.current += 1;
								setSource(event.target.value);
								setDraft(undefined);
								setAPIKey("");
								setReplace(false);
							}}
							placeholder="也可以粘贴完整配置 JSON"
						/>
					</CustomField>
					<Button variant="outline" disabled={!source.trim()} onClick={() => void validate(source)}>
						校验配置
					</Button>
					{draft ? (
						<div
							data-testid="provider-import-summary"
							className="space-y-3 rounded border border-border p-3"
						>
							<div className="text-sm">
								<strong>{draft.name}</strong>
								<p className="break-all text-xs text-muted-foreground">
									{draft.id} · v{draft.schemaVersion} · {draft.baseURL}
								</p>
								<p>
									{draft.models.length} 个模型 · {Object.keys(draft.protocolGroups ?? {}).length}{" "}
									个协议组
								</p>
								{hasScript ? (
									<p className="text-warning-foreground">
										脚本仅转换协议；不接触密钥、文件、网络或进程。请求由后端鉴权并限制为同源路径。
									</p>
								) : null}
							</div>
							<div className="max-h-72 space-y-3 overflow-y-auto">
								{draft.models.map((model) => (
									<div
										key={customModelKey(model)}
										className="space-y-1 border-t border-border pt-2"
									>
										<p className="break-all text-sm font-medium">
											{model.name} · {model.id}
										</p>
										<ModelCapabilitySummary model={model} />
									</div>
								))}
							</div>
							<p className="text-xs text-muted-foreground">
								配置已校验。
								{apiKey
									? "已读取密钥，摘要不会显示明文。"
									: draft.auth?.type === "none"
										? "此配置无需鉴权。"
										: "未携带新密钥；保存已有供应商时保留原密钥。"}
							</p>
						</div>
					) : null}
					{replacing ? (
						<label className="flex gap-2 text-sm">
							<input
								type="checkbox"
								className="size-4 shrink-0 cursor-pointer rounded-sm border-border accent-primary"
								checked={replace}
								onChange={(event) => setReplace(event.target.checked)}
							/>
							替换已有供应商 {match?.definition.name} 的配置（保留原密钥，除非提供新密钥）
						</label>
					) : null}
					<CustomField
						title={
							provider?.configured || match?.configured
								? "替换 API Key（留空保留已保存密钥）"
								: "API Key"
						}
					>
						<Input
							type="password"
							autoComplete="new-password"
							value={apiKey}
							onChange={(event) => setAPIKey(event.target.value)}
							placeholder="配置已携带密钥或无需鉴权时可留空"
						/>
					</CustomField>
					<div className="flex justify-end gap-2">
						<Button variant="outline" onClick={onClose}>
							取消
						</Button>
						<Button disabled={!draft || (replacing && !replace)} onClick={() => void save()}>
							{busy ? "保存中…" : "保存"}
						</Button>
					</div>
				</fieldset>
			</div>
		</CustomDialogShell>
	);
}
