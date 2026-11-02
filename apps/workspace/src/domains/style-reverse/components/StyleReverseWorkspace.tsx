import { Copy, ImagePlus, Loader2, Save, Sparkles, Wand2, X } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { generationModelsKey, getGenerationModels } from "@/domains/generation/api/generation";
import { PromptOptimizeModelPicker } from "@/domains/generation/components/PromptOptimizeModelPicker";
import { useLocalTextAgents } from "@/domains/generation/hooks/useLocalTextAgents";
import { promptOptimizeModelOptions } from "@/domains/generation/lib/prompt-optimize-runner";
import {
	listPromptPresets,
	promptPresetsCategoryKey,
	promptPresetsKey,
	type PromptPreset,
} from "@/domains/generation/api/prompt-presets";
import { stylePromptCategory } from "@/domains/generation/lib/prompt-categories";
import {
	styleReverseTemplateId,
	useSystemPromptText,
} from "@/domains/settings/lib/system-prompt-templates";
import { uploadMediaAsset } from "@/domains/workspace/api/media";
import { StudioBackLink } from "@/domains/workspace/components/StudioBackLink";
import { useToast } from "@/hooks/useToast";
import { PageIntro } from "@/shared/components/ui/page-intro";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { writeClipboardText } from "@/shared/lib/clipboard";
import { errorMessage } from "@/shared/lib/error-message";
import { saveReverseStylePreset } from "../api/style-reverse";
import { useStyleReverseCenter, type ReverseReference } from "../lib/style-reverse-center";
import {
	type StyleReverseResult,
	styleReverseFallbackInstruction,
	styleReverseToPromptText,
} from "../lib/style-reverse";

/**
 * 每次反推最多几张参考图。再多模型注意力会散，成本也上去了；
 * 1-4 张足够看出「这批图的共同定调」。
 */
const maxReferences = 4;

/**
 * 风格反推面板。
 *
 * 只做一件事：给一到四张参考图，判断它们「共同是怎么画出来的」，产出可直接当
 * 优化提示词基线的风格串。不参与生成流程，也不向工作台借状态；
 * 结果可以复制，或存成风格条目回到「优化提示词」里被选中。
 *
 * 面板本身既给独立页面用，也给设置里的「试试反推」弹窗用，两边是同一份实现。
 */
export const StyleReversePanel: React.FC<{
	projectId?: string;
	initialReferences?: ReverseReference[];
	onUseResult?: (result: { name: string; prompt: string; referenceAssetIds: string[] }) => void;
}> = ({ projectId, initialReferences = [], onUseResult }) => {
	const toast = useToast();
	const { mutate } = useSWRConfig();
	const fileInputRef = useRef<HTMLInputElement>(null);

	// 一到多张参考图：多张时要求模型求交集，得到「这批图的共同定调」。
	const sessionKey = projectId ? `project:${projectId}` : "standalone";
	const session = useStyleReverseCenter((state) => state.sessions[sessionKey]);
	const initialize = useStyleReverseCenter((state) => state.initialize);
	const update = useStyleReverseCenter((state) => state.update);
	const run = useStyleReverseCenter((state) => state.run);
	useEffect(() => {
		initialize(sessionKey, initialReferences.slice(0, maxReferences));
	}, [sessionKey, initialize]);
	const references = session?.references ?? initialReferences.slice(0, maxReferences);
	const result = session?.result ?? null;
	const error = session?.error ?? "";
	const isReversing = session?.status === "running";
	const setReferences = (
		change: ReverseReference[] | ((current: ReverseReference[]) => ReverseReference[]),
	) =>
		update(sessionKey, (current) => ({
			...current,
			references: typeof change === "function" ? change(current.references) : change,
		}));
	const setResult = (
		change:
			| StyleReverseResult
			| null
			| ((current: StyleReverseResult | null) => StyleReverseResult | null),
	) =>
		update(sessionKey, (current) => ({
			...current,
			result: typeof change === "function" ? change(current.result) : change,
		}));
	const setError = (message: string) =>
		update(sessionKey, (current) => ({ ...current, error: message }));
	const [isUploading, setIsUploading] = useState(false);
	const [isSaving, setIsSaving] = useState(false);
	const initialReferencesTruncated = initialReferences.length > maxReferences;
	const [isDragging, setIsDragging] = useState(false);
	const [savedPreset, setSavedPreset] = useState<PromptPreset | null>(null);

	const systemInstruction = useSystemPromptText(
		styleReverseTemplateId,
		styleReverseFallbackInstruction,
	);

	const { data: modelCatalog } = useSWR(generationModelsKey, getGenerationModels, {
		revalidateOnFocus: false,
	});
	const { agents: localAgents } = useLocalTextAgents();
	const codexAvailable = localAgents.some((agent) => agent.id === "codex");
	const modelOptions = useMemo(
		() => promptOptimizeModelOptions(modelCatalog, localAgents, true),
		[modelCatalog, localAgents],
	);
	const routeId = session?.routeId ?? null;
	const setRouteId = (id: string) => update(sessionKey, (current) => ({ ...current, routeId: id }));
	useEffect(() => {
		if (routeId !== null) return;
		if (modelOptions.length) setRouteId(modelOptions[0].id);
		else if (codexAvailable) setRouteId("codex");
	}, [routeId, modelOptions, codexAvailable]);
	const selectedOption = modelOptions.find((option) => option.id === routeId) ?? null;
	const canReverse =
		references.length > 0 && (routeId === "codex" ? codexAvailable : !!selectedOption);

	// 已保存的风格条目放在侧边，方便确认「存进去的就是这条」。
	const { data: stylePresets = [] } = useSWR(
		promptPresetsCategoryKey(stylePromptCategory),
		() => listPromptPresets({ category: stylePromptCategory }),
		{ revalidateOnFocus: false },
	);

	const acceptFiles = async (files: FileList | File[] | null | undefined) => {
		if (isReversing) return;
		const picked = Array.from(files ?? []);
		if (picked.length === 0) return;
		const remaining = maxReferences - references.length;
		if (remaining <= 0) {
			setError(`最多同时反推 ${maxReferences} 张图。`);
			return;
		}
		const images = picked.filter((file) => file.type.startsWith("image/"));
		if (images.length !== picked.length) {
			setError("只能反推图片，非图片文件已跳过。");
		}
		setIsUploading(true);
		setResult(null);
		setSavedPreset(null);
		try {
			const uploaded = await Promise.all(
				images.slice(0, remaining).map(async (file) => {
					const asset = await uploadMediaAsset(file, projectId);
					return { url: asset.url, name: asset.filename || file.name, assetId: asset.id };
				}),
			);
			setReferences((current) => [...current, ...uploaded].slice(0, maxReferences));
		} catch (uploadError) {
			setError(errorMessage(uploadError));
		} finally {
			setIsUploading(false);
		}
	};

	const removeReference = (url: string) => {
		if (isReversing) return;
		setReferences((current) => current.filter((item) => item.url !== url));
		setResult(null);
		setSavedPreset(null);
	};

	const runReverse = async () => {
		if (references.length === 0 || isReversing) return;
		setSavedPreset(null);
		await run(sessionKey, {
			imageUrls: references.map((item) => item.url),
			systemInstruction,
			routeId: routeId === "codex" ? undefined : (routeId ?? undefined),
			executor: routeId === "codex" ? "codex" : undefined,
			model: selectedOption?.route.model,
		});
	};

	const copyResult = async () => {
		if (!result) return;
		try {
			await writeClipboardText(styleReverseToPromptText(result));
			toast.success("已复制风格提示词");
		} catch (copyError) {
			toast.error("复制失败", { description: errorMessage(copyError) });
		}
	};

	const saveResult = async () => {
		if (!result || isSaving) return;
		setIsSaving(true);
		setError("");
		try {
			const preset = await saveReverseStylePreset(result);
			await mutate(promptPresetsKey);
			await mutate(promptPresetsCategoryKey(stylePromptCategory));
			setSavedPreset(preset);
			toast.success("已存为风格条目", { description: preset.name });
		} catch (saveError) {
			const message = errorMessage(saveError);
			setError(message);
			toast.error("保存失败", { description: message });
		} finally {
			setIsSaving(false);
		}
	};

	const resetAll = () => {
		if (isReversing) return;
		setReferences([]);
		setResult(null);
		setSavedPreset(null);
		setError("");
	};

	return (
		<div className="flex flex-col gap-4">
			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
				<section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
					<div className="flex items-center justify-between gap-3">
						<h3 className="text-sm font-semibold text-foreground">
							参考图
							{references.length > 0 ? `（${references.length}）` : ""}
						</h3>
						{references.length > 0 ? (
							<Button
								onClick={resetAll}
								size="sm"
								type="button"
								variant="ghost"
								disabled={isReversing}
							>
								<X />
								<span>清空</span>
							</Button>
						) : null}
					</div>
					{initialReferencesTruncated ? (
						<p role="status" className="text-xs text-warning-foreground">
							反推最多使用 {maxReferences} 张图片，已带入前 {maxReferences}{" "}
							张；其余风格参考图仍会保留。
						</p>
					) : null}

					<input
						accept="image/*"
						className="sr-only"
						multiple
						onChange={(event) => {
							void acceptFiles(event.target.files);
							event.target.value = "";
						}}
						ref={fileInputRef}
						type="file"
					/>

					{references.length > 0 ? (
						<div className="grid grid-cols-2 gap-2">
							{references.map((item, index) => (
								<div
									className="group relative overflow-hidden rounded-lg border border-border bg-surface-section"
									key={item.url}
								>
									<img
										alt={item.name || `参考图 ${index + 1}`}
										className="h-36 w-full object-cover"
										src={item.url}
									/>
									<button
										disabled={isReversing}
										aria-label={`移除参考图 ${index + 1}`}
										className="absolute top-1.5 right-1.5 rounded-full bg-background/85 p-1 text-muted-foreground transition-colors hover:text-foreground"
										onClick={() => removeReference(item.url)}
										type="button"
									>
										<X className="size-3.5" />
									</button>
								</div>
							))}
							{references.length < maxReferences ? (
								<button
									className="flex h-36 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-surface-subtle/40 text-center transition-colors duration-200 hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
									disabled={isUploading || isReversing}
									onClick={() => fileInputRef.current?.click()}
									type="button"
								>
									{isUploading ? (
										<Loader2 className="size-4 animate-spin text-muted-foreground" />
									) : (
										<ImagePlus className="size-4 text-muted-foreground" />
									)}
									<span className="text-[11px] text-muted-foreground">
										{isUploading ? "正在上传…" : "再加一张"}
									</span>
								</button>
							) : null}
						</div>
					) : (
						<button
							className={`flex min-h-[240px] cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 text-center transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
								isDragging
									? "border-primary/60 bg-primary/5"
									: "border-border bg-surface-subtle/40 hover:border-primary/40"
							}`}
							disabled={isUploading || isReversing}
							onClick={() => fileInputRef.current?.click()}
							onDragLeave={() => setIsDragging(false)}
							onDragOver={(event) => {
								event.preventDefault();
								setIsDragging(true);
							}}
							onDrop={(event) => {
								event.preventDefault();
								setIsDragging(false);
								void acceptFiles(event.dataTransfer.files);
							}}
							type="button"
						>
							{isUploading ? (
								<Loader2 className="size-5 animate-spin text-muted-foreground" />
							) : (
								<ImagePlus className="size-5 text-muted-foreground" />
							)}
							<span className="text-xs text-muted-foreground">
								{isUploading ? "正在上传…" : `点击选择，或把图片拖进来（最多 ${maxReferences} 张）`}
							</span>
						</button>
					)}

					<p className="text-[11px] leading-5 text-muted-foreground">
						{references.length > 1
							? "多张图会作为一批参考，要求模型提取共同画风；结果仍需检查是否混入单图的内容。"
							: "可放同一批作品的 1-4 张图，要求模型提取画风；结果仍需人工检查。"}
					</p>

					<div className="flex flex-col gap-1.5">
						<span className="text-[11px] font-medium text-muted-foreground">反推模型</span>
						<PromptOptimizeModelPicker
							rememberSelection={false}
							className="w-full max-w-none"
							codexAvailable={
								codexAvailable &&
								!modelOptions.some((option) => option.route.provider === "local-agent/codex")
							}
							disabled={!codexAvailable && modelOptions.length === 0}
							options={modelOptions}
							selectedOption={selectedOption}
							onSelectCodex={() => setRouteId("codex")}
							onSelectRoute={setRouteId}
						/>
						<span className="text-[11px] leading-5 text-muted-foreground">
							请选择能读取图片的模型；是否支持取决于模型及其接入方式。
						</span>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<Button
							disabled={!canReverse || isReversing || isUploading}
							onClick={() => void runReverse()}
							type="button"
						>
							{isReversing ? <Loader2 className="animate-spin" /> : <Wand2 />}
							<span>{isReversing ? "正在反推…" : "反推风格"}</span>
						</Button>
						<span className="text-[11px] text-muted-foreground">
							用设置里的「风格反推助手」提示词，可在设置中修改。
						</span>
					</div>

					{error ? (
						<Alert variant="destructive">
							<AlertDescription>{error}</AlertDescription>
						</Alert>
					) : null}
				</section>

				<section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
					<div className="flex items-center justify-between gap-3">
						<h3 className="text-sm font-semibold text-foreground">反推结果</h3>
						{result ? (
							<span className="text-[11px] text-muted-foreground">
								置信度 {Math.round(result.confidence * 100)}%
							</span>
						) : null}
					</div>

					{result ? (
						<div className="flex flex-col gap-3">
							<div className="flex flex-col gap-1.5">
								<label
									className="text-[11px] font-medium text-muted-foreground"
									htmlFor="style-reverse-name"
								>
									风格名
								</label>
								<Input
									id="style-reverse-name"
									disabled={isReversing}
									onChange={(event) =>
										setResult((current) =>
											current ? { ...current, name: event.target.value } : current,
										)
									}
									value={result.name}
								/>
							</div>

							<div className="flex flex-col gap-1.5">
								<label
									className="text-[11px] font-medium text-muted-foreground"
									htmlFor="style-reverse-prompt"
								>
									项目共同风格
								</label>
								<Textarea
									className="min-h-40"
									id="style-reverse-prompt"
									disabled={isReversing}
									onChange={(event) =>
										setResult((current) =>
											current ? { ...current, stylePrompt: event.target.value } : current,
										)
									}
									value={result.stylePrompt}
								/>
							</div>
							{result.adaptations && Object.values(result.adaptations).some(Boolean) ? (
								<div className="space-y-2 border-t border-border pt-3">
									<h4 className="text-xs font-semibold">分类适配建议</h4>
									{(
										[
											["character", "角色"],
											["scene", "场景"],
											["prop", "道具"],
										] as const
									).map(([key, label]) => {
										const text = result.adaptations?.[key];
										if (!text) return null;
										return (
											<div key={key} className="flex items-start gap-2 text-xs leading-relaxed">
												<span className="w-8 shrink-0 font-semibold">{label}</span>
												<p className="min-w-0 flex-1 whitespace-pre-wrap text-muted-foreground">
													{text}
												</p>
												<button
													type="button"
													aria-label={`复制${label}适配建议`}
													title={`复制${label}适配建议`}
													className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
													onClick={() =>
														void writeClipboardText(text)
															.then(() => toast.success(`已复制${label}建议`))
															.catch((err) =>
																toast.error("复制失败", { description: errorMessage(err) }),
															)
													}
												>
													<Copy className="size-3.5" />
												</button>
											</div>
										);
									})}
								</div>
							) : null}

							{result.tags.length > 0 ? (
								<div className="flex flex-wrap gap-1.5">
									{result.tags.map((tag) => (
										<span
											className="rounded-full border border-border bg-surface-section px-2 py-0.5 text-[11px] text-muted-foreground"
											key={tag}
										>
											{tag}
										</span>
									))}
								</div>
							) : null}

							{result.negative.length > 0 ? (
								<p className="text-[11px] leading-5 text-muted-foreground">
									避免：{result.negative.join("、")}
								</p>
							) : null}

							<div className="flex flex-wrap items-center gap-2">
								{onUseResult ? (
									<Button
										type="button"
										onClick={() =>
											onUseResult({
												name: result.name,
												prompt: styleReverseToPromptText(result),
												referenceAssetIds: references.flatMap((reference) =>
													reference.assetId ? [reference.assetId] : [],
												),
											})
										}
									>
										使用为项目风格草稿
									</Button>
								) : null}
								<Button onClick={() => void copyResult()} type="button" variant="outline">
									<Copy />
									<span>复制结果</span>
								</Button>
								<Button disabled={isSaving} onClick={() => void saveResult()} type="button">
									{isSaving ? <Loader2 className="animate-spin" /> : <Save />}
									<span>存为风格条目</span>
								</Button>
							</div>

							{savedPreset ? (
								<p className="text-[11px] text-muted-foreground">
									已存入风格分类：{savedPreset.name}。回到生成面板的「优化提示词」即可选到它。
								</p>
							) : null}
						</div>
					) : (
						<div className="flex min-h-[240px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-surface-subtle/40 px-6 text-center">
							<Sparkles className="size-5 text-muted-foreground" />
							<p className="text-xs leading-5 text-muted-foreground">
								{isReversing ? "正在读这几张图的共同画风…" : "上传 1-4 张图片后点「反推风格」"}
							</p>
						</div>
					)}
				</section>
			</div>

			{stylePresets.length > 0 ? (
				<section className="rounded-xl border border-border/70 bg-surface-subtle/40 px-5 py-4">
					<h3 className="text-xs font-semibold text-foreground">
						风格条目（{stylePresets.length}）
					</h3>
					<p className="mt-1 text-[11px] leading-5 text-muted-foreground">
						{stylePresets
							.slice(0, 6)
							.map((preset) => preset.name)
							.join("、")}
						{stylePresets.length > 6 ? " 等" : ""}
					</p>
				</section>
			) : null}
		</div>
	);
};

/** 独立页面外壳：`/style-reverse`，与弹窗共用同一个面板。 */
export const StyleReverseWorkspace: React.FC = () => (
	<div className="h-full overflow-y-auto bg-background text-foreground">
		<div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
			<StudioBackLink />
			<PageIntro
				description="给一到四张同一批作品的参考图，提取它们共同的画风、渲染与镜头语言，产出可以直接填进「优化提示词」的风格描述。不描述图里画了什么。"
				eyebrow="风格反推"
				title="从参考图倒推出画风"
			/>
			<StyleReversePanel />
		</div>
	</div>
);
