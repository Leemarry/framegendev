import type React from "react";
import { useEffect, useMemo, useState } from "react";
import type { GenerationAsset, SelectedGenerationAsset } from "@/domains/generation/api/generation";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import { DocumentSectionGenerator } from "@/domains/documents/components/DocumentSectionGenerator";
import type { MarkdownSectionContext } from "@/domains/documents/components/MarkdownHybridEditor";
import {
	MediaGenerationWorkspace,
	type MediaGenerationWorkspaceProps,
} from "@/domains/generation/components/MediaGenerationWorkspace";
import { GlobalToolboxButton } from "@/domains/workspace/components/GlobalToolboxDrawer";
import { usePromptOptimizeDelegate } from "@/domains/generation/hooks/usePromptOptimizeDelegate";
import { useSectionGenerationActivity } from "@/domains/generation/hooks/useSectionGenerationActivity";
import {
	generationActivityRailState,
	sectionGenerationActivityOf,
} from "@/domains/generation/lib/section-generation-activity";
import { taskTypeForCategory } from "@/domains/generation/lib/prompt-categories";
import { useDocumentsStore } from "@/domains/documents/stores";
import { Button } from "@/shared/components/ui/button";
import { GenerationTargetRail } from "./GenerationTargetRail";
import { WorkflowGenerationSurface } from "@/domains/generation/components/WorkflowGenerationSurface";

import { WorkflowManager } from "@/domains/generation/components/canvas/WorkflowManager";

type VideoWorkspaceProps = Omit<MediaGenerationWorkspaceProps, "kind">;

const noop = () => undefined;

interface VideoGenerationDialogProps {
	onAssetSelectionPersisted?: () => void;
	onGenerationComplete?: (
		pendingId: string,
		assets: GenerationAsset[],
		sourceTaskId: string,
	) => void;
	onGenerationError?: (pendingId: string) => void;
	onGenerationStart?: (pendingId: string, prompt: string) => void;
	onOpenChange: (open: boolean) => void;
	onOpenReferenceGeneration?: (section: MarkdownSectionContext) => void;
	onToggleAsset?: (asset: GenerationAsset, selected: boolean) => void;
	open: boolean;
	projectId?: string;
	resolveLatestSection?: boolean;
	selectedAssetKeys?: string[];
	selectedGenerationAssets?: SelectedGenerationAsset[];
	section?: MarkdownSectionContext | null;
	title?: string;
	titleId?: string;
	workspaceProps?: VideoWorkspaceProps;
	targets?: Array<{ id: string; title: string; thumbnailUrl?: string }>;
	activeTargetId?: string;
	onSelectTarget?: (id: string) => void;
}

const defaultVideoTitleId = "video-generation-title";

export const VideoGenerationDialog: React.FC<VideoGenerationDialogProps> = ({
	onAssetSelectionPersisted,
	onGenerationComplete,
	onGenerationError,
	onGenerationStart,
	onOpenChange,
	onOpenReferenceGeneration,
	onToggleAsset,
	open,
	projectId,
	resolveLatestSection,
	selectedAssetKeys,
	selectedGenerationAssets,
	section,
	title,
	titleId = defaultVideoTitleId,
	workspaceProps,
	targets,
	activeTargetId,
	onSelectTarget,
}) => {
	const [lastSection, setLastSection] = useState<MarkdownSectionContext | null>(section ?? null);
	const [materialLibraryOpen, setMaterialLibraryOpen] = useState(false);
	const [workflowOpen, setWorkflowOpen] = useState(false);

	useEffect(() => {
		if (section) setLastSection(section);
	}, [section]);

	useEffect(() => {
		if (!open) setMaterialLibraryOpen(false);
		if (!open) setWorkflowOpen(false);
	}, [open]);

	const activeSection = section ?? workspaceProps?.notificationTarget?.section ?? lastSection;
	const sectionKey = activeSection
		? `${activeSection.documentId}:${activeSection.blockId}`
		: workspaceProps?.historyScopeId;
	useEffect(() => setMaterialLibraryOpen(false), [sectionKey]);

	const resolvedProjectId = projectId ?? workspaceProps?.projectId;
	const documents = useDocumentsStore((state) => state.documents);
	const documentMetaById = useMemo(
		() => new Map(documents.map((document) => [document.id, document])),
		[documents],
	);
	// 提示词草稿按镜头分开存：切换镜头不会清，后台跑完的优化稿也能落回它自己的镜头。
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const optimizeTargetKey = sectionKey ?? "";
	const delegateTargets = useMemo(() => {
		if (!activeSection || !optimizeTargetKey) return [];
		const document = documentMetaById.get(activeSection.documentId);
		return [
			{
				capabilityId: taskTypeForCategory(document?.category),
				documentContext: {
					...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
					documentId: activeSection.documentId,
					sectionId: activeSection.blockId,
					...(document?.version !== undefined ? { documentVersion: document.version } : {}),
				},
				key: optimizeTargetKey,
				title: activeSection.headingText,
			},
		];
	}, [activeSection, documentMetaById, optimizeTargetKey, resolvedProjectId]);
	const { delegate, optimizeStatusByTarget } = usePromptOptimizeDelegate({
		kind: "video",
		onResult: (key, prompt) =>
			setDrafts((previous) =>
				previous[key] === prompt ? previous : { ...previous, [key]: prompt },
			),
		projectId: resolvedProjectId,
		targets: delegateTargets,
	});
	const handleDraftChange = (prompt: string) =>
		setDrafts((previous) =>
			previous[optimizeTargetKey] === prompt
				? previous
				: { ...previous, [optimizeTargetKey]: prompt },
		);

	const resourceTargets =
		targets ?? (activeSection ? [{ id: sectionKey!, title: activeSection.headingText }] : []);
	// 外面（资源栏批量/别的窗口）发起的生成，侧栏也要显示「生成中」，不用点进去才发现。
	const activityBySection = useSectionGenerationActivity({
		kind: "video",
		projectId: resolvedProjectId,
	});
	const activeGenerationActivity = activeSection
		? sectionGenerationActivityOf(
				activityBySection,
				activeSection.documentId,
				activeSection.blockId,
			)
		: undefined;
	const rightPane =
		resourceTargets.length > 0 ? (
			<GenerationTargetRail
				kind="video"
				targets={resourceTargets.map((target) => ({
					...target,
					generation: generationActivityRailState(activityBySection.get(target.id)),
					status: optimizeStatusByTarget[target.id],
				}))}
				activeId={activeTargetId ?? sectionKey}
				onSelect={onSelectTarget}
			/>
		) : null;
	const workflowToggle = activeSection ? (
		<Button
			type="button"
			variant="ghost"
			size="sm"
			className="h-8 shrink-0 px-2.5 text-xs"
			onClick={() => setWorkflowOpen((value) => !value)}
			role="switch"
			aria-checked={workflowOpen}
		>
			<span>工作流</span>
			<span
				aria-hidden="true"
				className={`flex h-5 w-9 items-center rounded-full p-0.5 ${workflowOpen ? "justify-end bg-primary" : "bg-muted"}`}
			>
				<span className="size-4 rounded-full bg-foreground" />
			</span>
		</Button>
	) : null;

	const workflowProjectId = (projectId ?? workspaceProps?.projectId)?.trim();
	const workflowSurface = activeSection ? (
		workflowProjectId && activeSection.documentId.trim() && activeSection.blockId.trim() ? (
			<WorkflowManager
				projectId={workflowProjectId}
				documentId={activeSection.documentId}
				shotName={activeSection.blockId}
				section={activeSection}
			/>
		) : (
			<WorkflowGenerationSurface projectId={workflowProjectId} section={activeSection} />
		)
	) : null;

	if (workspaceProps) {
		return (
			<GenerationModalShell
				open={open}
				title={title ?? "生成视频"}
				titleId={titleId}
				headerActions={workflowToggle}
				rightPane={rightPane}
				titleAside={
					<div className="flex items-center gap-2">
						<GlobalToolboxButton
							kind="video"
							label="视频工作台"
							projectId={projectId ?? workspaceProps.projectId}
							variant="inline"
						/>
					</div>
				}
				onOpenChange={onOpenChange}
			>
				{workflowOpen && activeSection ? (
					workflowSurface
				) : (
					<MediaGenerationWorkspace
						key={workspaceProps.historyScopeId}
						{...workspaceProps}
						kind="video"
						sectionGenerationActivity={activeGenerationActivity}
						viewMode="history"
						materialLibraryImportOpen={materialLibraryOpen}
						onMaterialLibraryImportOpenChange={setMaterialLibraryOpen}
						promptOptimizeDelegate={delegate}
						promptOptimizeTargetKey={optimizeTargetKey}
						showMaterialLibraryImportCard
					/>
				)}
			</GenerationModalShell>
		);
	}

	if (!activeSection) return null;

	return (
		<GenerationModalShell
			open={open}
			title={title ?? `生成视频素材 · ${activeSection.headingText}`}
			titleId={titleId}
			headerActions={workflowToggle}
			rightPane={rightPane}
			titleAside={
				<div className="flex items-center gap-2">
					<GlobalToolboxButton
						label="视频工作台"
						kind="video"
						projectId={projectId}
						variant="inline"
					/>
				</div>
			}
			onOpenChange={onOpenChange}
		>
			{workflowOpen ? (
				workflowSurface
			) : (
				<DocumentSectionGenerator
					key={sectionKey}
					showMaterialLibraryImportCard
					kind="video"
					materialLibraryImportOpen={materialLibraryOpen}
					projectId={projectId}
					promptDraft={drafts[optimizeTargetKey]}
					onPromptDraftChange={handleDraftChange}
					promptOptimizeDelegate={delegate}
					promptOptimizeTargetKey={optimizeTargetKey}
					resolveLatestSection={resolveLatestSection}
					section={activeSection}
					selectedAssetKeys={selectedAssetKeys}
					selectedGenerationAssets={selectedGenerationAssets}
					viewMode="history"
					onAssetSelectionPersisted={onAssetSelectionPersisted}
					onGenerationComplete={onGenerationComplete ?? noop}
					onGenerationError={onGenerationError ?? noop}
					onGenerationStart={onGenerationStart ?? noop}
					onMaterialLibraryImportOpenChange={setMaterialLibraryOpen}
					onOpenReferenceGeneration={onOpenReferenceGeneration}
					onToggleAsset={onToggleAsset}
				/>
			)}
		</GenerationModalShell>
	);
};
