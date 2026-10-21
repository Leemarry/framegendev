import { Loader2 } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PhotoProvider } from "react-photo-view";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import {
	BatchSelectionToolbar,
	DocumentResourceCard,
	type DocumentResourceSelectedAudio,
	resourceSelectedAudio,
	resourceSelectedImages,
} from "@/domains/documents/components/DocumentResourceCards";
import type { SelectedGenerationAsset } from "@/domains/generation/api/generation";
import { selectedGenerationResourceDescriptorMap } from "@/domains/generation/lib/selected-resources";
import type { ResourceGenerationStatus } from "@/domains/generation/lib/resource-generation-status";
import type { WorkspaceDocumentResource } from "@/domains/workspace/api/workspace";
import type { AgentResourceType } from "@/domains/workspace/lib/workbench-route";
import { TooltipProvider } from "@/shared/components/ui/tooltip";

export const DocumentResourcesDialog: React.FC<{
	assets: SelectedGenerationAsset[];
	error?: unknown;
	generationStatuses: Map<string, ResourceGenerationStatus>;
	isLoading: boolean;
	open: boolean;
	resourceType: AgentResourceType | null;
	resources: WorkspaceDocumentResource[];
	onBatchGenerate: (resources: WorkspaceDocumentResource[]) => void;
	onGenerate: (resource: WorkspaceDocumentResource) => void;
	onOpenChange: (open: boolean) => void;
	onSelectAudio: (resource: WorkspaceDocumentResource) => void;
}> = ({
	assets,
	error,
	generationStatuses,
	isLoading,
	open,
	resourceType,
	resources,
	onBatchGenerate,
	onGenerate,
	onOpenChange,
	onSelectAudio,
}) => {
	const descriptor = resourceType ? selectedGenerationResourceDescriptorMap[resourceType] : null;
	const filteredResources = useMemo(
		() => (resourceType ? resources.filter((resource) => resource.type === resourceType) : []),
		[resources, resourceType],
	);
	const selectableResources = useMemo(
		() => filteredResources.filter((resource) => resource.canGenerate),
		[filteredResources],
	);
	const selectableResourceIds = useMemo(
		() => selectableResources.map((resource) => resource.id),
		[selectableResources],
	);
	const [selectedResourceIds, setSelectedResourceIds] = useState<string[]>([]);
	const selectedResourceIdSet = useMemo(() => new Set(selectedResourceIds), [selectedResourceIds]);
	const selectedResources = useMemo(
		() =>
			filteredResources.filter(
				(resource) => resource.canGenerate && selectedResourceIdSet.has(resource.id),
			),
		[filteredResources, selectedResourceIdSet],
	);
	const allSelectableResourcesSelected =
		selectableResources.length > 0 && selectedResources.length === selectableResources.length;
	const audioPreview = useDocumentResourceAudioPreview(open);

	useEffect(() => {
		setSelectedResourceIds([]);
	}, [open, resourceType]);

	useEffect(() => {
		const selectableIdSet = new Set(selectableResourceIds);
		setSelectedResourceIds((current) => current.filter((id) => selectableIdSet.has(id)));
	}, [selectableResourceIds]);

	const selectAllResources = useCallback(() => {
		setSelectedResourceIds(selectableResourceIds);
	}, [selectableResourceIds]);

	const clearSelectedResources = useCallback(() => {
		setSelectedResourceIds([]);
	}, []);
	const generateSelectedResources = useCallback(() => {
		if (selectedResources.length === 0) return;

		onBatchGenerate(selectedResources);
		setSelectedResourceIds([]);
	}, [onBatchGenerate, selectedResources]);

	const toggleSelectedResource = useCallback((resource: WorkspaceDocumentResource) => {
		if (!resource.canGenerate) return;
		setSelectedResourceIds((current) =>
			current.includes(resource.id)
				? current.filter((id) => id !== resource.id)
				: [...current, resource.id],
		);
	}, []);

	if (!descriptor) return null;

	const Icon = descriptor.icon;
	const titleId = `document-derived-resources-${descriptor.key}-title`;
	const supportsAudioSelection = descriptor.key === "character";
	const mediaLabel = supportsAudioSelection ? "图片和音频" : "图片";

	return (
		<GenerationModalShell
			open={open}
			title={
				<span className="flex min-w-0 items-center gap-2">
					<Icon className="size-4 shrink-0 text-muted-foreground" />
					<span className="truncate">
						{descriptor.label} · {mediaLabel}
					</span>
				</span>
			}
			titleId={titleId}
			contentClassName="h-[min(86vh,760px)]"
			onOpenChange={onOpenChange}
		>
			<div className="flex h-full min-h-0 flex-col bg-ide-editor">
				{isLoading ? (
					<div className="grid min-h-56 flex-1 place-items-center">
						<div className="flex items-center gap-2 text-sm text-muted-foreground">
							<Loader2 className="size-4 animate-spin" />
							<span>正在解析{mediaLabel}</span>
						</div>
					</div>
				) : null}

				{!isLoading && error ? (
					<div className="m-4 rounded-sm border border-error-border bg-error-surface p-4 text-sm text-error-foreground">
						{mediaLabel}加载失败。
					</div>
				) : null}

				{!isLoading && !error && filteredResources.length === 0 ? (
					<div className="p-4 text-sm text-muted-foreground">
						当前没有从 {descriptor.label} 文档中解析出资源。
					</div>
				) : null}

				{!isLoading && !error && filteredResources.length > 0 ? (
					<>
						<BatchSelectionToolbar
							allSelected={allSelectableResourcesSelected}
							generateLabel="批量生成图片"
							selectedCount={selectedResources.length}
							totalCount={selectableResources.length}
							onClear={clearSelectedResources}
							onGenerate={generateSelectedResources}
							onSelectAll={selectAllResources}
						/>
						<div className="min-h-0 flex-1 overflow-y-auto p-4">
							<TooltipProvider delayDuration={180}>
								<PhotoProvider maskOpacity={0.84}>
									<div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
										{filteredResources.map((resource) => (
											<DocumentResourceCard
												key={resource.id}
												canSelectAudio={supportsAudioSelection}
												generationStatus={generationStatuses.get(resource.id)}
												generatedImageCount={resource.generatedImageCount}
												selectedAudio={
													supportsAudioSelection ? resourceSelectedAudio(resource, assets) : null
												}
												selectedImages={resourceSelectedImages(resource, assets)}
												resource={resource}
												selected={selectedResourceIdSet.has(resource.id)}
												playingAudioKey={audioPreview.playingAudioKey}
												onGenerate={onGenerate}
												onSelectAudio={onSelectAudio}
												onToggleAudioPreview={audioPreview.toggleAudioPreview}
												onToggleSelected={() => toggleSelectedResource(resource)}
											/>
										))}
									</div>
								</PhotoProvider>
							</TooltipProvider>
						</div>
					</>
				) : null}
			</div>
		</GenerationModalShell>
	);
};

const useDocumentResourceAudioPreview = (open: boolean) => {
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const [playingAudioKey, setPlayingAudioKey] = useState("");

	const stopAudioPreview = useCallback((targetKey?: string) => {
		audioRef.current?.pause();
		if (audioRef.current) audioRef.current.onended = null;
		audioRef.current = null;
		setPlayingAudioKey((current) => (!targetKey || current === targetKey ? "" : current));
	}, []);

	const toggleAudioPreview = useCallback(
		(audio: DocumentResourceSelectedAudio) => {
			if (!audio.src) return;
			if (playingAudioKey === audio.key) {
				stopAudioPreview(audio.key);
				return;
			}

			stopAudioPreview();
			const player = new Audio(audio.src);
			player.onended = () => {
				if (audioRef.current !== player) return;
				audioRef.current = null;
				setPlayingAudioKey((current) => (current === audio.key ? "" : current));
			};
			audioRef.current = player;
			void player
				.play()
				.then(() => setPlayingAudioKey(audio.key))
				.catch(() => {
					if (audioRef.current === player) audioRef.current = null;
					setPlayingAudioKey((current) => (current === audio.key ? "" : current));
				});
		},
		[playingAudioKey, stopAudioPreview],
	);

	useEffect(() => {
		if (!open) stopAudioPreview();
	}, [open, stopAudioPreview]);

	useEffect(
		() => () => {
			audioRef.current?.pause();
			if (audioRef.current) audioRef.current.onended = null;
			audioRef.current = null;
		},
		[],
	);

	return { playingAudioKey, toggleAudioPreview };
};
