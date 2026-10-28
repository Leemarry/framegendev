import { useEffect, useRef, useState } from "react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import {
	customProviderError,
	testCustomProvider,
	type CustomModel,
	type CustomProvider,
	type CustomTestResult,
} from "../../api/custom-providers";
import { customModelKey, modelParameterOptions } from "../../lib/custom-provider-inference";
import {
	CustomDialogShell,
	CustomField,
	ModelCapabilitySummary,
	ProviderTestSummary,
} from "./ProviderDialogShared";

type TestInput = Parameters<typeof testCustomProvider>[1];
const defaultPrompt = (model: CustomModel | undefined) =>
	model?.kind === "text" ? "Reply with OK." : "A calm landscape with gentle movement.";
const selectClass = "h-9 w-full min-w-0 rounded border border-input bg-background px-2 text-sm";
const mediaFields = [
	{ key: "images", kind: "image", role: "reference", label: "参考图片 URL（每行一个）" },
	{ key: "firstFrame", kind: "image", role: "firstFrame", label: "首帧图片 URL" },
	{ key: "lastFrame", kind: "image", role: "lastFrame", label: "尾帧图片 URL" },
	{ key: "videos", kind: "video", role: "reference", label: "参考视频 URL（每行一个）" },
	{ key: "audio", kind: "audio", role: "reference", label: "参考音频 URL（每行一个）" },
] as const;

export function ProviderTestDialog({
	provider,
	initialModelIndex = 0,
	onClose,
	onTested,
}: {
	provider: CustomProvider;
	initialModelIndex?: number;
	onClose: () => void;
	onTested: () => Promise<void>;
}) {
	const [index, setIndex] = useState(initialModelIndex);
	const model = provider.definition.models[index];
	const [operation, setOperation] = useState(model?.generation ? "generate" : "edit");
	const [prompt, setPrompt] = useState(() => defaultPrompt(model));
	const [references, setReferences] = useState<Record<string, string>>({});
	const [files, setFiles] = useState<string[]>([]);
	const [params, setParams] = useState<NonNullable<TestInput["params"]>>({});
	const [results, setResults] = useState<Record<string, CustomTestResult>>({});
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const [cancelled, setCancelled] = useState(false);
	const request = useRef<AbortController | null>(null);
	useEffect(() => () => request.current?.abort(), []);
	const inputs =
		model?.capabilities?.input ??
		(model?.vision || model?.editing || (model?.maxReferenceImages ?? 0) > 0
			? ["text", "image"]
			: ["text"]);
	const referenceEnabled = model?.kind !== "image" || operation === "edit";
	const visibleMedia = mediaFields.filter(
		(field) =>
			referenceEnabled &&
			inputs.includes(field.kind) &&
			(field.role === "reference" || model?.kind === "video"),
	);
	const testKey = model
		? `${customModelKey(model)}:${model.kind === "text" ? "text" : operation}`
		: "";
	const result = model
		? (results[testKey] ??
			provider.tests
				.slice()
				.reverse()
				.find(
					(test) =>
						test.modelId === model.id &&
						test.protocol === model.protocol &&
						test.operation === (model.kind === "text" ? "text" : operation),
				))
		: undefined;
	const resumeTaskID =
		result?.pending && result.revision === provider.revision ? result.taskId : undefined;
	const run = async () => {
		if (!model || model.kind === "unknown") return;
		setError("");
		setCancelled(false);
		const referenceMedia: NonNullable<TestInput["referenceMedia"]> = visibleMedia.flatMap((field) =>
			(references[field.key] ?? "")
				.split(/\r?\n/)
				.map((url) => url.trim())
				.filter(Boolean)
				.map((url) => ({ kind: field.kind, role: field.role, url })),
		);
		referenceMedia.push(
			...(referenceEnabled ? files : []).map((url) => ({
				kind: "image" as const,
				role: "reference" as const,
				url,
			})),
		);
		const max = model.capabilities?.params?.maxReferenceImages ?? model.maxReferenceImages;
		if (
			!resumeTaskID &&
			max !== undefined &&
			referenceMedia.filter((item) => item.kind === "image").length > max
		) {
			setError(`参考图片数量不能超过 ${max} 张。`);
			return;
		}
		if (!resumeTaskID && model.kind === "image" && operation === "edit" && !referenceMedia.length) {
			setError("图片编辑测试需要参考图片。");
			return;
		}
		if (
			!resumeTaskID &&
			referenceMedia.some(
				(item) => !/^https?:\/\//i.test(item.url) && !/^data:(image|video|audio)\//i.test(item.url),
			)
		) {
			setError("参考素材请使用 http(s) URL 或上传图片。");
			return;
		}
		const controller = new AbortController();
		request.current = controller;
		setBusy(true);
		try {
			const next = await testCustomProvider(
				provider,
				{
					modelId: model.id,
					...(resumeTaskID ? { taskId: resumeTaskID } : {}),
					protocol: model.protocol,
					operation: model.kind === "text" ? "text" : operation,
					prompt,
					...(!resumeTaskID && referenceMedia.length ? { referenceMedia } : {}),
					...(!resumeTaskID && Object.keys(params).length ? { params } : {}),
				},
				controller.signal,
			);
			if (!controller.signal.aborted) {
				setResults((current) => ({ ...current, [testKey]: next }));
				await onTested();
			}
		} catch (err) {
			if (!controller.signal.aborted) setError(customProviderError(err));
		} finally {
			if (request.current === controller) setBusy(false);
		}
	};
	return (
		<CustomDialogShell title={`测试 ${provider.definition.name}`} onClose={onClose}>
			<div className="space-y-4">
				<p className="text-sm text-muted-foreground">
					测试会真实调用所选模型，可能产生费用。只有点击下方按钮才会发起调用；测试结果按模型保存。
				</p>
				<fieldset disabled={busy} className="min-w-0 space-y-4">
					<CustomField title="测试模型">
						<select
							className={selectClass}
							value={index}
							onChange={(event) => {
								const next = Number(event.target.value);
								setIndex(next);
								setOperation(provider.definition.models[next]?.generation ? "generate" : "edit");
								setPrompt(defaultPrompt(provider.definition.models[next]));
								setReferences({});
								setFiles([]);
								setParams({});
								setError("");
								setCancelled(false);
							}}
						>
							{provider.definition.models.map((item, i) => (
								<option key={customModelKey(item)} value={i}>
									{item.name}
								</option>
							))}
						</select>
					</CustomField>
					{model ? <ModelCapabilitySummary model={model} /> : null}
					{model?.kind === "unknown" ? (
						<p className="text-sm text-warning-foreground">
							模型能力未确认，请导入补充声明后测试。
						</p>
					) : null}
					{model?.kind === "image" ? (
						<CustomField title="测试操作">
							<select
								className={selectClass}
								value={operation}
								onChange={(event) => setOperation(event.target.value)}
							>
								{model.generation ? <option value="generate">文生图</option> : null}
								{model.editing ? <option value="edit">图片编辑</option> : null}
							</select>
						</CustomField>
					) : null}
					<CustomField title="测试提示词">
						<Input value={prompt} onChange={(event) => setPrompt(event.target.value)} />
					</CustomField>
					{model ? (
						<div className="grid gap-3 md:grid-cols-2">
							{modelParameterOptions(model).map((field) => (
								<CustomField key={field.key} title={field.label}>
									<select
										className={selectClass}
										value={params[field.key] ?? ""}
										onChange={(event) =>
											setParams((current) => {
												const next = { ...current };
												if (event.target.value) next[field.key] = event.target.value;
												else delete next[field.key];
												return next;
											})
										}
									>
										<option value="">不指定</option>
										{field.values.map((value) => (
											<option key={value} value={value}>
												{value}
											</option>
										))}
									</select>
								</CustomField>
							))}
						</div>
					) : null}
					{visibleMedia.map((field) => (
						<CustomField key={field.key} title={field.label}>
							<textarea
								className="min-h-16 w-full rounded border border-input bg-background p-2 text-xs"
								value={references[field.key] ?? ""}
								onChange={(event) =>
									setReferences((current) => ({ ...current, [field.key]: event.target.value }))
								}
							/>
						</CustomField>
					))}
					{referenceEnabled && inputs.includes("image") ? (
						<CustomField title="参考图片文件">
							<Input
								key={index}
								type="file"
								accept="image/*"
								multiple
								onChange={async (event) => {
									const selectedFiles = Array.from(event.target.files ?? []);
									if (selectedFiles.some((file) => file.size > 1024 * 1024)) {
										setError("测试参考图片每张不能超过 1 MB。");
										setFiles([]);
										return;
									}
									try {
										const values = await Promise.all(
											selectedFiles.map(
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
										setFiles(values);
										setError("");
									} catch (err) {
										setError(customProviderError(err));
									}
								}}
							/>
						</CustomField>
					) : null}
				</fieldset>
				{error ? (
					<p role="alert" className="break-words text-sm text-error-foreground">
						{error}
					</p>
				) : null}
				{cancelled ? (
					<p role="status" className="text-sm text-muted-foreground">
						已停止等待；上游任务可能仍在运行。
					</p>
				) : result ? (
					<ProviderTestSummary result={result} revision={provider.revision} showOutput />
				) : null}
				<div className="flex flex-wrap justify-end gap-2">
					{busy ? (
						<Button
							variant="outline"
							onClick={() => {
								request.current?.abort();
								setBusy(false);
								setCancelled(true);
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
							busy || (!resumeTaskID && !prompt.trim()) || !model || model.kind === "unknown"
						}
						onClick={() => void run()}
					>
						{busy ? "调用中…" : resumeTaskID ? "继续查询当前任务" : "开始真实调用测试"}
					</Button>
				</div>
			</div>
		</CustomDialogShell>
	);
}
