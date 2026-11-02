import { useEffect, useRef, useState } from "react";
import { CircleHelp, Sparkles, Trash2 } from "lucide-react";
import useSWR from "swr";
import {
	getProjectConfig,
	formatProjectStyleVersion,
	projectConfigKey,
	restoreProjectStyleReferences,
	updateProjectConfig,
} from "@/domains/projects/api/projects";
import { GenerationDialogShell } from "@/domains/generation/components/GenerationDialogShell";
import { ReferenceSelectionDialog } from "@/domains/generation/components/ReferenceSelectionDialog";
import { PromptLibraryDialog } from "@/domains/generation/components/prompt-library";
import {
	deletePromptPreset,
	listPromptPresets,
	promptPresetsCategoryKey,
} from "@/domains/generation/api/prompt-presets";
import { stylePromptCategory } from "@/domains/generation/lib/prompt-categories";
import { StyleReversePanel } from "@/domains/style-reverse/components/StyleReverseWorkspace";
import { useStyleReverseCenter } from "@/domains/style-reverse/lib/style-reverse-center";
import { getMediaAssets, uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { Button } from "@/shared/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { errorMessage } from "@/shared/lib/error-message";

const imageKinds = new Set<MediaAsset["kind"]>(["image"]);

export function ProjectInformationDialog({
	projectId,
	open,
	onOpenChange,
}: {
	projectId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const { data, error, mutate } = useSWR(
		open ? projectConfigKey(projectId) : null,
		() => getProjectConfig(projectId),
		{ revalidateOnFocus: false },
	);
	const {
		data: assetsData,
		error: assetsError,
		mutate: refreshAssets,
	} = useSWR(open ? ["project-style-assets", projectId] : null, () =>
		getMediaAssets({ projectId, kind: "image" }),
	);
	const {
		data: presets = [],
		error: presetsError,
		mutate: mutatePresets,
	} = useSWR(open ? promptPresetsCategoryKey(stylePromptCategory) : null, () =>
		listPromptPresets({ category: stylePromptCategory }),
	);
	const [name, setName] = useState("");
	const [prompt, setPrompt] = useState("");
	const [assetIds, setAssetIds] = useState<string[]>([]);
	const [saving, setSaving] = useState(false);
	const [uploading, setUploading] = useState(false);
	const [restoring, setRestoring] = useState(false);
	const [saveError, setSaveError] = useState("");
	const [saved, setSaved] = useState(false);
	const [referenceOpen, setReferenceOpen] = useState(false);
	const [libraryOpen, setLibraryOpen] = useState(false);
	const [reverseOpen, setReverseOpen] = useState(false);
	const [selectedPresetId, setSelectedPresetId] = useState("");
	const dirty = useRef(false);
	useEffect(() => {
		if (!open) {
			dirty.current = false;
			setSaved(false);
		}
	}, [open, projectId]);
	useEffect(() => {
		if (!open || !data || dirty.current) return;
		const current = data.styleVersions?.at(-1);
		setName(current?.name ?? "");
		setPrompt(current?.prompt ?? "");
		setAssetIds(current?.referenceAssetIds ?? []);
		setSaveError("");
	}, [open, data]);
	const edit = (change: () => void) => {
		dirty.current = true;
		setSaved(false);
		change();
	};
	// 关闭即关闭：不再弹「放弃未保存的项目风格？」二次确认。未保存的编辑直接丢弃，
	// 想保留就点「保存风格」；保存过程本身很短暂，期间把关闭按钮禁用即可。
	const handleOpenChange = (nextOpen: boolean) => {
		if (nextOpen) {
			onOpenChange(true);
			return;
		}
		if (saving) return;
		onOpenChange(false);
	};
	const save = async () => {
		setSaving(true);
		setSaveError("");
		try {
			const result = await updateProjectConfig(projectId, {
				style: { name, prompt, referenceAssetIds: assetIds },
			});
			dirty.current = false;
			await mutate(result.config, { revalidate: false });
			setSaved(true);
		} catch (err) {
			setSaveError(errorMessage(err, "保存项目风格失败"));
		} finally {
			setSaving(false);
		}
	};
	const restoreReferences = async () => {
		setRestoring(true);
		setSaveError("");
		try {
			const mapping = await restoreProjectStyleReferences(projectId);
			await refreshAssets();
			const mapped = assetIds.map((id) => mapping[id] ?? id);
			if (mapped.some((id, index) => id !== assetIds[index])) {
				edit(() => setAssetIds(mapped));
			}
		} catch (err) {
			setSaveError(errorMessage(err, "无法恢复风格参考图，请检查项目素材是否完整。"));
		} finally {
			setRestoring(false);
		}
	};
	const deleteVersion = async (version: string) => {
		setSaving(true);
		setSaveError("");
		try {
			const result = await updateProjectConfig(projectId, { deleteStyleVersion: version });
			await mutate(result.config, { revalidate: false });
		} catch (err) {
			setSaveError(errorMessage(err, "删除风格失败"));
		} finally {
			setSaving(false);
		}
	};
	const selectedPreset = presets.find((preset) => preset.id === selectedPresetId);
	const canDeletePreset = selectedPreset?.source === "user" && !selectedPreset.overridden;
	const deletePreset = async () => {
		if (!selectedPreset || !canDeletePreset) return;
		setSaving(true);
		setSaveError("");
		try {
			await deletePromptPreset(selectedPreset.id);
			await mutatePresets();
			setSelectedPresetId("");
		} catch (err) {
			setSaveError(errorMessage(err, "删除风格条目失败"));
		} finally {
			setSaving(false);
		}
	};
	const assets = assetsData?.assets ?? [];
	const selectedAssets = assets.filter((asset) => assetIds.includes(asset.id));
	const missingIDs = assetsData
		? assetIds.filter((id) => !assets.some((asset) => asset.id === id))
		: [];
	const toggle = (asset: MediaAsset) =>
		edit(() =>
			setAssetIds((ids) =>
				ids.includes(asset.id) ? ids.filter((id) => id !== asset.id) : [...ids, asset.id],
			),
		);
	const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		setUploading(true);
		setSaveError("");
		try {
			const asset = await uploadMediaAsset(file, projectId);
			await refreshAssets();
			if (asset.kind !== "image") throw new Error("请选择图片素材");
			edit(() => setAssetIds((ids) => (ids.includes(asset.id) ? ids : [...ids, asset.id])));
		} catch (err) {
			setSaveError(errorMessage(err, "上传参考图失败"));
		} finally {
			setUploading(false);
		}
	};
	return (
		<>
			<GenerationDialogShell
				open={open}
				onOpenChange={handleOpenChange}
				closeDisabled={saving}
				title="项目全局信息"
				titleId="project-information"
				description={data?.name ?? "项目配置"}
			>
				<div className="space-y-4 p-4">
					{error ? (
						<p role="alert">项目配置加载失败</p>
					) : !data ? (
						<p>加载中…</p>
					) : (
						<fieldset disabled={saving} className="space-y-4">
							<p className="text-sm text-muted-foreground">{data.description || "暂无项目简介"}</p>
							<label className="block text-sm">
								风格名称
								<input
									className="mt-1 w-full rounded border border-input bg-background p-2"
									value={name}
									onChange={(event) => edit(() => setName(event.target.value))}
								/>
							</label>
							<label className="block text-sm">
								风格描述
								<textarea
									className="mt-1 min-h-32 w-full rounded border border-input bg-background p-2"
									value={prompt}
									onChange={(event) => edit(() => setPrompt(event.target.value))}
								/>
							</label>
							<div className="flex flex-wrap gap-2">
								<Button type="button" variant="outline" onClick={() => setLibraryOpen(true)}>
									从提示词库选择
								</Button>
								<Button type="button" variant="outline" onClick={() => setReverseOpen(true)}>
									从参考图反推
								</Button>
								<Button type="button" variant="outline" onClick={() => setReferenceOpen(true)}>
									风格参考图（{assetIds.length}）
								</Button>
								<Popover>
									<PopoverTrigger asChild>
										<button
											type="button"
											aria-label="项目风格创建与参考图说明"
											title="项目风格创建与参考图说明"
											className="inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
										>
											<CircleHelp className="size-4" />
										</button>
									</PopoverTrigger>
									<PopoverContent
										align="start"
										className="w-96 max-w-[calc(100vw-2rem)] max-h-[min(28rem,70vh)] space-y-3 overflow-y-auto text-xs leading-relaxed"
									>
										<p className="font-semibold">创建与使用项目风格</p>
										<p>
											<strong>从提示词库选择：</strong>
											选择现有文字填入风格描述，可修改后保存；不会因此发送图片。
										</p>
										<p>
											<strong>从参考图反推：</strong>
											将选中的图片交给可读图的模型，生成画风文字；确认采用后还需保存。后续生成不会每次重新反推。
										</p>
										<p>
											<strong>风格参考图：</strong>
											为项目风格保存图片。生成设置中勾选“使用风格参考图”且模型支持时，这些图片会随生图请求发送；不勾选时仅使用已选风格文字。
										</p>
										<p>
											建议：想生成不同人物但保持画风，先用满意的图片反推并保存文字，生图时先不勾选风格参考图。直接发送人物图可能使新角色的长相、服装或构图受到影响，不能保证只参考画风。
										</p>
									</PopoverContent>
								</Popover>
							</div>
							<div className="space-y-1">
								<label htmlFor="project-style-preset" className="block text-sm">
									已有风格条目
								</label>
								<div className="flex h-9 w-full">
									<select
										id="project-style-preset"
										aria-label="已有风格条目"
										className="h-full min-w-0 flex-1 rounded-l-md rounded-r-none border border-input border-r-0 bg-background px-2"
										value={selectedPresetId}
										onChange={(event) => {
											const preset = presets.find((item) => item.id === event.target.value);
											setSelectedPresetId(event.target.value);
											if (preset?.prompt)
												edit(() => {
													setName(preset.name);
													setPrompt(preset.prompt);
												});
										}}
									>
										<option value="">选择已有条目</option>
										{presets.map((preset) => (
											<option key={preset.id} value={preset.id} disabled={!preset.prompt}>
												{preset.name}
											</option>
										))}
									</select>
									<Button
										type="button"
										variant="outline"
										className="h-full shrink-0 rounded-l-none border-l-0 px-3"
										disabled={!canDeletePreset || saving}
										aria-label={
											selectedPreset ? `删除风格条目 ${selectedPreset.name}` : "删除风格条目"
										}
										title={
											!selectedPreset
												? "请先选择风格条目"
												: canDeletePreset
													? "删除风格条目"
													: "内置风格不可删除"
										}
										onClick={() => void deletePreset()}
									>
										<Trash2 className="size-4" />
										<span>删除条目</span>
									</Button>
								</div>
							</div>
							{selectedPreset && !canDeletePreset ? (
								<p className="text-xs text-muted-foreground">内置风格条目不可删除。</p>
							) : null}
							{presetsError ? (
								<p role="alert" className="text-xs text-error-foreground">
									风格条目读取失败。
								</p>
							) : null}
							{assetsError ? (
								<p role="alert" className="text-xs text-error-foreground">
									参考素材读取失败，保留原有引用。
								</p>
							) : null}
							{missingIDs.map((id) => (
								<p key={id} className="text-xs text-error-foreground">
									参考图 {id} 不可用{" "}
									<button
										type="button"
										onClick={() =>
											edit(() => setAssetIds((ids) => ids.filter((item) => item !== id)))
										}
									>
										移除引用
									</button>
								</p>
							))}
							{missingIDs.length > 0 ? (
								<Button
									type="button"
									variant="outline"
									disabled={restoring}
									onClick={() => void restoreReferences()}
								>
									验证并恢复风格参考图
								</Button>
							) : null}
							<p className="text-xs text-muted-foreground">
								保存会创建新版本；项目风格参考图与角色、场景和道具各自的参考图分别选择。
							</p>
							{saveError ? <p role="alert">{saveError}</p> : null}
							{saved ? (
								<p role="status" className="text-sm text-success-foreground">
									项目风格已保存。
								</p>
							) : null}
							{!data.projectStyleSupported ? (
								<p role="alert" className="text-xs text-error-foreground">
									当前后端不支持项目风格，请更新并重启后端后再保存。
								</p>
							) : null}
							<Button
								type="button"
								onClick={() => void save()}
								disabled={
									!data.projectStyleSupported ||
									!name.trim() ||
									!prompt.trim() ||
									!!assetsError ||
									missingIDs.length > 0 ||
									(assetIds.length > 0 && !assetsData)
								}
							>
								保存风格
							</Button>
							<div className="space-y-2 border-t border-border pt-3">
								<h3 className="text-sm font-semibold">已保存风格</h3>
								{(data.styleVersions?.length ?? 0) > 0 ? (
									<>
										{!data.projectStyleDeleteSupported ? (
											<p className="text-xs text-muted-foreground">更新并重启后端后可删除风格。</p>
										) : null}
										<div className="max-h-48 overflow-y-auto">
											{[...(data.styleVersions ?? [])].reverse().map((style) => (
												<div
													key={style.version}
													className="flex items-center gap-2 border-b border-border/50 py-2"
												>
													<button
														type="button"
														className="min-w-0 flex-1 text-left text-sm hover:text-primary"
														onClick={() =>
															edit(() => {
																setName(style.name);
																setPrompt(style.prompt);
																setAssetIds(style.referenceAssetIds ?? []);
															})
														}
													>
														<span className="block truncate">{style.name}</span>
														<span className="block text-xs text-muted-foreground">
															{formatProjectStyleVersion(style.version)}
														</span>
													</button>
													<button
														type="button"
														title="删除风格"
														aria-label={`删除风格 ${style.name}`}
														disabled={!data.projectStyleDeleteSupported}
														onClick={() => void deleteVersion(style.version)}
														className="rounded-sm p-1.5 text-muted-foreground hover:text-destructive disabled:opacity-50"
													>
														<Trash2 className="size-4" />
													</button>
												</div>
											))}
										</div>
									</>
								) : (
									<p className="text-xs text-muted-foreground">暂无已保存风格。</p>
								)}
							</div>
						</fieldset>
					)}
				</div>
			</GenerationDialogShell>
			<PromptLibraryDialog
				open={libraryOpen}
				onOpenChange={setLibraryOpen}
				onInsert={(text, entry) =>
					edit(() => {
						setPrompt(text);
						if (entry?.title) setName(entry.title);
					})
				}
			/>
			<ReferenceSelectionDialog
				open={referenceOpen}
				onOpenChange={setReferenceOpen}
				title="选择项目风格参考图"
				toolbarAction={
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={saving || uploading}
						onClick={() => {
							const key = `project:${projectId}`;
							const references = selectedAssets
								.slice(0, 4)
								.map((asset) => ({ url: asset.url, name: asset.filename, assetId: asset.id }));
							const center = useStyleReverseCenter.getState();
							center.initialize(key, references);
							center.update(key, (session) =>
								session.status === "running" ? session : { ...session, references },
							);
							setReferenceOpen(false);
							setReverseOpen(true);
						}}
					>
						<Sparkles className="size-4" />
						反推风格
					</Button>
				}
				disabled={saving}
				entries={[]}
				inputId="project-style-reference-upload"
				isUploading={uploading}
				mediaAssets={assets}
				onRefreshAssets={() => void refreshAssets()}
				onRemoveReference={toggle}
				onToggleReference={toggle}
				onUpload={(event) => void upload(event)}
				references={selectedAssets}
				requiresReference={false}
				selectableKinds={imageKinds}
				selectedAssetIds={assetIds}
				visibleKindFilters={["image"]}
			/>
			{reverseOpen ? (
				<GenerationDialogShell
					open
					onOpenChange={setReverseOpen}
					title="从参考图反推风格"
					titleId="project-style-reverse"
				>
					<StyleReversePanel
						projectId={projectId}
						initialReferences={selectedAssets.map((asset) => ({
							url: asset.url,
							name: asset.filename,
							assetId: asset.id,
						}))}
						onUseResult={(result) => {
							edit(() => {
								setName(result.name);
								setPrompt(result.prompt);
								const analyzedIDs = new Set(selectedAssets.slice(0, 4).map((asset) => asset.id));
								setAssetIds([
									...result.referenceAssetIds,
									...assetIds.filter(
										(id) => !analyzedIDs.has(id) && !result.referenceAssetIds.includes(id),
									),
								]);
							});
							setReverseOpen(false);
						}}
					/>
				</GenerationDialogShell>
			) : null}
		</>
	);
}
