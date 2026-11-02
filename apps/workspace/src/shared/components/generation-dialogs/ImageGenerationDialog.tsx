import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Images } from "lucide-react";
import type {
	GenerationAsset,
	GenerationMessageResponse,
	SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import { DocumentSectionGenerator } from "@/domains/documents/components/DocumentSectionGenerator";
import type { MarkdownSectionContext } from "@/domains/documents/components/MarkdownHybridEditor";
import { sectionGenerationIdentityKey } from "@/domains/documents/lib/section-generation";
import { GlobalToolboxButton } from "@/domains/workspace/components/GlobalToolboxDrawer";
import { Button } from "@/shared/components/ui/button";
import useSWR from "swr";
import {
	getWorkspaceDocumentResources,
	workspaceDocumentResourcesKey,
} from "@/domains/workspace/api/workspace";
import { documentResourceToSectionContext } from "@/domains/generation/lib/section-batch-requests";
import { taskTypeForCategory } from "@/domains/generation/lib/prompt-categories";
import { useSelectedGenerationAssets } from "@/domains/generation/hooks/useSelectedGenerationAssets";
import { generationAssetSource } from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import { usePromptOptimizeDelegate } from "@/domains/generation/hooks/usePromptOptimizeDelegate";
import { useSectionGenerationActivity } from "@/domains/generation/hooks/useSectionGenerationActivity";
import { generationActivityRailState } from "@/domains/generation/lib/section-generation-activity";
import type { ResourceGenerationStatus } from "@/domains/generation/lib/resource-generation-status";
import type { GenerationTargetRailStatus } from "./GenerationTargetRail";
import { GenerationTargetRail } from "./GenerationTargetRail";
import { useDocumentsStore } from "@/domains/documents/stores";

interface ImageGenerationDialogProps {
	onAssetSelectionPersisted?: () => void;
	onGenerationComplete: (
		section: MarkdownSectionContext,
		pendingId: string,
		assets: GenerationAsset[],
		sourceTaskId: string,
	) => void;
	onGenerationError: (section: MarkdownSectionContext, pendingId: string) => void;
	onGenerationResponse?: (
		section: MarkdownSectionContext,
		pendingId: string,
		response: GenerationMessageResponse,
	) => void;
	onGenerationStart: (section: MarkdownSectionContext, pendingId: string, prompt: string) => void;
	onOpenReferenceGeneration?: (section: MarkdownSectionContext) => void;
	onToggleImage?: (
		section: MarkdownSectionContext,
		asset: GenerationAsset,
		selected: boolean,
	) => void;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	projectId?: string;
	resolveLatestSection?: boolean;
	selectedAssetKeys?: string[] | ((section: MarkdownSectionContext) => string[]);
	selectedGenerationAssets?: SelectedGenerationAsset[];
	section: MarkdownSectionContext | null;
}

interface ImageGenerationDialogController {
	dialogs: ImageGenerationDialogPanelController[];
}

interface ImageGenerationDialogPanelController {
	dialogId: string;
	generatorKey: string;
	materialLibraryOpen: boolean;
	onAssetSelectionPersisted?: () => void;
	onGenerationComplete: (
		pendingId: string,
		assets: GenerationAsset[],
		sourceTaskId: string,
	) => void;
	onGenerationError: (pendingId: string) => void;
	onGenerationResponse: (pendingId: string, response: GenerationMessageResponse) => void;
	onGenerationStart: (pendingId: string, prompt: string) => void;
	onMaterialLibraryImportOpenChange: (open: boolean) => void;
	onOpenChange: (open: boolean) => void;
	onOpenMaterialLibrary: () => void;
	onOpenReferenceGeneration: (section: MarkdownSectionContext) => void;
	onToggleImage?: (asset: GenerationAsset, selected: boolean) => void;
	open: boolean;
	projectId?: string;
	promptOptimizeDelegate?: ReturnType<typeof usePromptOptimizeDelegate>["delegate"];
	promptOptimizeTargetKey: string;
	resolveLatestSection?: boolean;
	section: MarkdownSectionContext;
	// undefined (rather than []) when the host supplies no keys, so
	// DocumentSectionGenerator falls back to the project's authoritative
	// selected-assets store and pre-checks the 定稿 asset.
	selectedAssetKeys: string[] | undefined;
	selectedGenerationAssets?: SelectedGenerationAsset[];
	title: string;
	titleId: string;
}

export const ImageGenerationDialog: React.FC<ImageGenerationDialogProps> = (props) => {
	const [activeSection, setActiveSection] = useState(props.section);
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const { data, error, mutate } = useSWR(
		props.open && props.projectId ? workspaceDocumentResourcesKey(props.projectId) : null,
		() => getWorkspaceDocumentResources(props.projectId!),
	);
	const { assets: projectAssets } = useSelectedGenerationAssets(props.projectId, {
		enabled: props.open && !props.selectedGenerationAssets,
	});
	const documents = useDocumentsStore((state) => state.documents);
	const documentMetaById = useMemo(
		() => new Map(documents.map((document) => [document.id, document])),
		[documents],
	);
	const sectionKey = `${props.section?.documentId ?? ""}:${props.section?.blockId ?? ""}`;
	const documentId = props.section?.documentId ?? "";
	// 切角色只换视图；草稿按角色分开存，所以切换不需要清。
	useEffect(() => {
		setActiveSection(props.section);
		// 只在外部传入的角色变化时同步；rail 里主动切角色不能被父组件的重渲染拉回去。
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [sectionKey]);
	// 换文档才清草稿，否则会把上一个文档的角色提示词带到新文档里。
	useEffect(() => {
		setDrafts({});
	}, [documentId]);
	const current = activeSection ?? props.section;
	const targets = current
		? (data?.resources ?? [])
				.filter((item) => item.documentId === current.documentId)
				.map(documentResourceToSectionContext)
		: [];

	const selectedImages = props.selectedGenerationAssets ?? projectAssets;

	/*
	 * 优化委托只关心「这条任务属于哪个角色」：能力类型和文档上下文按角色算，
	 * 服务端才能把历史归档到正确的段落。任务本体在模块级中心里跑，
	 * 所以切换角色、关闭弹窗都不会取消正在进行的优化。
	 */
	const delegateTargets = useMemo(
		() =>
			targets.map((target) => {
				const key = sectionGenerationIdentityKey(target);
				const document = documentMetaById.get(target.documentId);
				return {
					capabilityId: taskTypeForCategory(document?.category),
					documentContext: {
						...(props.projectId ? { projectId: props.projectId } : {}),
						documentId: target.documentId,
						sectionId: target.blockId,
						...(document?.version !== undefined ? { documentVersion: document.version } : {}),
					},
					key,
					title: target.headingText,
				};
			}),
		[documentMetaById, props.projectId, targets],
	);

	const { delegate, optimizeStatusByTarget } = usePromptOptimizeDelegate({
		kind: "image",
		onResult: (key, prompt) => {
			setDrafts((previous) =>
				previous[key] === prompt ? previous : { ...previous, [key]: prompt },
			);
		},
		projectId: props.projectId,
		targets: delegateTargets,
	});

	const controller = useImageGenerationDialogController({
		...props,
		section: current,
		promptOptimizeDelegate: delegate,
	});
	// 外面（资源栏批量）发起的生成，弹窗里也要立刻看到，所以活动状态走项目级任务 + 乐观占位。
	const activityBySection = useSectionGenerationActivity({
		kind: "image",
		projectId: props.projectId,
	});
	return (
		<ImageGenerationDialogView
			controller={controller}
			targets={targets}
			activeSection={current}
			selectedImages={selectedImages}
			resourceError={Boolean(error)}
			onRetryResources={() => void mutate()}
			onSelectSection={setActiveSection}
			drafts={drafts}
			activityBySection={activityBySection}
			onDraftChange={(id, prompt) =>
				setDrafts((previous) =>
					previous[id] === prompt ? previous : { ...previous, [id]: prompt },
				)
			}
			optimizeStatusById={optimizeStatusByTarget}
		/>
	);
};

const useImageGenerationDialogController = ({
	onAssetSelectionPersisted,
	onGenerationComplete,
	onGenerationError,
	onGenerationResponse,
	onGenerationStart,
	onToggleImage,
	open,
	onOpenChange,
	projectId,
	promptOptimizeDelegate,
	resolveLatestSection,
	selectedAssetKeys,
	selectedGenerationAssets,
	section,
}: ImageGenerationDialogProps & {
	promptOptimizeDelegate?: ImageGenerationDialogPanelController["promptOptimizeDelegate"];
}): ImageGenerationDialogController => {
	const [lastSection, setLastSection] = useState<MarkdownSectionContext | null>(section);
	const [referenceSections, setReferenceSections] = useState<MarkdownSectionContext[]>([]);
	const [materialLibraryOpenByDialog, setMaterialLibraryOpenByDialog] = useState<
		Record<string, boolean>
	>({});

	useEffect(() => {
		if (section) setLastSection(section);
	}, [section]);

	const dialogSection = section ?? lastSection;
	const dialogSectionKey = dialogSection ? sectionGenerationIdentityKey(dialogSection) : "";

	useEffect(() => {
		if (!open) {
			clearDialogStackState(setMaterialLibraryOpenByDialog, setReferenceSections);
		}
	}, [open]);

	useEffect(() => {
		clearDialogStackState(setMaterialLibraryOpenByDialog, setReferenceSections);
	}, [dialogSectionKey]);

	const setDialogMaterialLibraryOpen = useCallback((dialogId: string, nextOpen: boolean) => {
		setMaterialLibraryOpenByDialog((current) => {
			if (!nextOpen) {
				const { [dialogId]: _removed, ...rest } = current;
				if (Object.keys(rest).length === Object.keys(current).length) return current;
				return rest;
			}
			if (current[dialogId]) return current;
			return { ...current, [dialogId]: true };
		});
	}, []);

	const closeReferenceDialog = useCallback((referenceIndex: number) => {
		setReferenceSections((current) =>
			current.length === referenceIndex ? current : current.slice(0, referenceIndex),
		);
		clearMaterialLibraryOpenState(setMaterialLibraryOpenByDialog);
	}, []);

	const openReferenceGenerationDialog = useCallback(
		(dialogIndex: number, nextSection: MarkdownSectionContext) => {
			setReferenceSections((current) => {
				const next = [...current.slice(0, dialogIndex), nextSection];
				return sameSectionStack(current, next) ? current : next;
			});
			clearMaterialLibraryOpenState(setMaterialLibraryOpenByDialog);
		},
		[],
	);

	if (!dialogSection) return { dialogs: [] };

	const sections = [dialogSection, ...referenceSections];

	return {
		dialogs: sections.map((currentSection, dialogIndex) => {
			const sectionKey = sectionGenerationIdentityKey(currentSection);
			const dialogId = `${dialogIndex}:${sectionKey}`;

			return {
				dialogId,
				generatorKey: `${sectionKey}:${currentSection.markdown}`,
				materialLibraryOpen: Boolean(materialLibraryOpenByDialog[dialogId]),
				onGenerationComplete: (pendingId, assets, sourceTaskId) =>
					onGenerationComplete(currentSection, pendingId, assets, sourceTaskId),
				onGenerationError: (pendingId) => onGenerationError(currentSection, pendingId),
				onGenerationResponse: (pendingId, response) =>
					onGenerationResponse?.(currentSection, pendingId, response),
				onGenerationStart: (pendingId, prompt) =>
					onGenerationStart(currentSection, pendingId, prompt),
				onAssetSelectionPersisted,
				onMaterialLibraryImportOpenChange: (nextOpen) =>
					setDialogMaterialLibraryOpen(dialogId, nextOpen),
				onOpenChange: (nextOpen) => {
					if (dialogIndex === 0) {
						onOpenChange(nextOpen);
						return;
					}
					if (!nextOpen) closeReferenceDialog(dialogIndex - 1);
				},
				onOpenMaterialLibrary: () => setDialogMaterialLibraryOpen(dialogId, true),
				onOpenReferenceGeneration: (nextSection) =>
					openReferenceGenerationDialog(dialogIndex, nextSection),
				onToggleImage: onToggleImage
					? (asset, selected) => onToggleImage(currentSection, asset, selected)
					: undefined,
				open: dialogIndex === 0 ? open : true,
				projectId,
				promptOptimizeDelegate,
				promptOptimizeTargetKey: sectionKey,
				resolveLatestSection,
				section: currentSection,
				selectedAssetKeys: resolveSelectedAssetKeys(selectedAssetKeys, currentSection),
				selectedGenerationAssets,
				title: `生成视觉素材 · ${currentSection.headingText}`,
				titleId: `section-generation-title-${dialogIndex}`,
			};
		}),
	};
};

const ImageGenerationDialogView: React.FC<{
	controller: ImageGenerationDialogController;
	targets: MarkdownSectionContext[];
	activeSection: MarkdownSectionContext | null;
	onSelectSection: (section: MarkdownSectionContext) => void;
	drafts: Record<string, string>;
	activityBySection: ReadonlyMap<string, ResourceGenerationStatus>;
	onDraftChange: (id: string, prompt: string) => void;
	optimizeStatusById: Record<string, GenerationTargetRailStatus>;
	resourceError: boolean;
	onRetryResources: () => void;
	selectedImages: SelectedGenerationAsset[];
}> = ({
	controller,
	targets,
	activeSection,
	onSelectSection,
	drafts,
	activityBySection,
	onDraftChange,
	optimizeStatusById,
	resourceError,
	onRetryResources,
	selectedImages,
}) => (
	<>
		{controller.dialogs.map((dialog, index) => (
			<ImageGenerationDialogPanel
				key={index === 0 ? "root" : dialog.dialogId}
				controller={dialog}
				targets={index === 0 ? targets : []}
				activeSection={activeSection}
				selectedImages={selectedImages}
				resourceError={index === 0 && resourceError}
				activityBySection={index === 0 ? activityBySection : undefined}
				optimizeStatusById={index === 0 ? optimizeStatusById : undefined}
				onRetryResources={onRetryResources}
				onSelectSection={onSelectSection}
				draft={drafts[sectionGenerationIdentityKey(dialog.section)]}
				onDraftChange={(prompt) =>
					onDraftChange(sectionGenerationIdentityKey(dialog.section), prompt)
				}
			/>
		))}
	</>
);

const ImageGenerationDialogPanel: React.FC<{
	controller: ImageGenerationDialogPanelController;
	targets: MarkdownSectionContext[];
	activeSection: MarkdownSectionContext | null;
	onSelectSection: (section: MarkdownSectionContext) => void;
	draft?: string;
	onDraftChange: (prompt: string) => void;
	activityBySection?: ReadonlyMap<string, ResourceGenerationStatus>;
	optimizeStatusById?: Record<string, GenerationTargetRailStatus>;
	resourceError: boolean;
	onRetryResources: () => void;
	selectedImages: SelectedGenerationAsset[];
}> = ({
	controller,
	targets,
	activeSection,
	onSelectSection,
	draft,
	onDraftChange,
	activityBySection,
	optimizeStatusById,
	resourceError,
	onRetryResources,
	selectedImages,
}) => (
	<GenerationModalShell
		open={controller.open}
		title={controller.title}
		titleId={controller.titleId}
		rightPane={
			targets.length > 0 || resourceError ? (
				<div>
					{resourceError && (
						<div role="alert" className="p-2 text-xs text-destructive">
							读取素材列表失败{" "}
							<Button type="button" variant="ghost" size="sm" onClick={onRetryResources}>
								重试
							</Button>
						</div>
					)}
					<GenerationTargetRail
						kind="image"
						activeId={activeSection ? sectionGenerationIdentityKey(activeSection) : undefined}
						targets={targets.map((target) => {
							const id = sectionGenerationIdentityKey(target);
							const image = selectedImages.find(
								(asset) =>
									asset.kind === "image" &&
									asset.resourceId === target.blockId &&
									(!asset.sourceDocumentId || asset.sourceDocumentId === target.documentId),
							);
							return {
								id,
								generation: generationActivityRailState(activityBySection?.get(id)),
								status: optimizeStatusById?.[id],
								title: target.headingText,
								thumbnailUrl: image ? generationAssetSource(image) : undefined,
							};
						})}
						onSelect={(id) => {
							const target = targets.find((item) => sectionGenerationIdentityKey(item) === id);
							if (target) onSelectSection(target);
						}}
					/>
				</div>
			) : undefined
		}
		titleAside={
			<div className="flex items-center gap-2">
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="h-8 shrink-0 rounded-md px-2.5 text-xs active:border-primary focus-visible:border-primary focus-visible:ring-0 focus-visible:ring-offset-0"
					onClick={controller.onOpenMaterialLibrary}
				>
					<Images className="size-4" />
					<span>从素材库中选择</span>
				</Button>
				<GlobalToolboxButton kind="image" projectId={controller.projectId} variant="inline" />
			</div>
		}
		onOpenChange={controller.onOpenChange}
	>
		<DocumentSectionGenerator
			key={controller.generatorKey}
			materialLibraryImportOpen={controller.materialLibraryOpen}
			projectId={controller.projectId}
			promptOptimizeDelegate={controller.promptOptimizeDelegate}
			promptOptimizeTargetKey={controller.promptOptimizeTargetKey}
			resolveLatestSection={controller.resolveLatestSection}
			section={controller.section}
			promptDraft={draft}
			onPromptDraftChange={onDraftChange}
			selectedAssetKeys={controller.selectedAssetKeys}
			selectedGenerationAssets={controller.selectedGenerationAssets}
			viewMode="history"
			onAssetSelectionPersisted={controller.onAssetSelectionPersisted}
			onGenerationComplete={controller.onGenerationComplete}
			onGenerationError={controller.onGenerationError}
			onGenerationResponse={controller.onGenerationResponse}
			onGenerationStart={controller.onGenerationStart}
			onMaterialLibraryImportOpenChange={controller.onMaterialLibraryImportOpenChange}
			onOpenReferenceGeneration={controller.onOpenReferenceGeneration}
			onToggleAsset={controller.onToggleImage}
		/>
	</GenerationModalShell>
);

// Passes undefined through when the host supplies no keys: a concrete []
// would short-circuit DocumentSectionGenerator's fallback to the project's
// authoritative selected-assets store, leaving the 定稿 asset unchecked.
const resolveSelectedAssetKeys = (
	selectedAssetKeys: ImageGenerationDialogProps["selectedAssetKeys"],
	section: MarkdownSectionContext,
) => (typeof selectedAssetKeys === "function" ? selectedAssetKeys(section) : selectedAssetKeys);

const clearDialogStackState = (
	setMaterialLibraryOpenByDialog: React.Dispatch<React.SetStateAction<Record<string, boolean>>>,
	setReferenceSections: React.Dispatch<React.SetStateAction<MarkdownSectionContext[]>>,
) => {
	clearMaterialLibraryOpenState(setMaterialLibraryOpenByDialog);
	setReferenceSections((current) => (current.length === 0 ? current : []));
};

const clearMaterialLibraryOpenState = (
	setMaterialLibraryOpenByDialog: React.Dispatch<React.SetStateAction<Record<string, boolean>>>,
) => {
	setMaterialLibraryOpenByDialog((current) => (Object.keys(current).length === 0 ? current : {}));
};

const sameSectionStack = (current: MarkdownSectionContext[], next: MarkdownSectionContext[]) => {
	if (current.length !== next.length) return false;
	return current.every(
		(section, index) =>
			sectionGenerationIdentityKey(section) === sectionGenerationIdentityKey(next[index]),
	);
};
