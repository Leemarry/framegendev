import type React from "react";
import {
	ReferenceSelectionDialog,
	type ReferenceSelectionShortcutGroup,
} from "@/domains/generation/components/MediaGenerationDialogs";
import type { useGenerationWorkspace } from "@/domains/generation/hooks/useGenerationWorkspace";
import {
	maxReferenceUrlsForRoute,
	type GenerationEntry,
} from "@/domains/generation/hooks/useGenerationWorkspace.helpers";
import type { MediaAsset } from "@/domains/workspace/api/media";

type GenerationWorkspaceState = ReturnType<typeof useGenerationWorkspace>;

export const MediaGenerationWorkspaceDialogs: React.FC<{
	/** 提示词 @ 引用、内联引用等自动带入、不由弹窗勾选的参考数量。 */
	externalReferenceCount?: number;
	generationEntries: GenerationEntry[];
	inlineReferenceAssetIds?: string[];
	onReferenceDialogOpenChange: (open: boolean) => void;
	onRemoveReference?: (asset: MediaAsset) => void;
	onToggleInlineReference?: (asset: GenerationWorkspaceState["mediaAssets"][number]) => void;
	referenceBadges?: Record<string, string>;
	referenceDialogOpen: boolean;
	/** 与输入面板参考条一致的合并列表：手选 + @ 引用 + 内联引用。 */
	referencePreviews?: MediaAsset[];
	referenceShortcutGroups?: ReferenceSelectionShortcutGroup[];
	workspace: GenerationWorkspaceState;
}> = ({
	externalReferenceCount = 0,
	generationEntries,
	inlineReferenceAssetIds = [],
	onReferenceDialogOpenChange,
	onRemoveReference,
	onToggleInlineReference,
	referenceBadges,
	referenceDialogOpen,
	referencePreviews,
	referenceShortcutGroups = [],
	workspace,
}) => {
	const references = referencePreviews ?? workspace.selectedReferenceAssets;

	return (
		<>
			<ReferenceSelectionDialog
				disabled={
					!workspace.hasConfiguredRoutesForKind || !workspace.selectedRoute.supportsReferenceUrls
				}
				entries={generationEntries}
				externalReferenceCount={externalReferenceCount}
				inputId={`${workspace.uploadIdPrefix}-reference-dialog-upload`}
				isUploading={workspace.isUploadingAsset}
				maxReferences={maxReferenceUrlsForRoute(workspace.selectedRoute)}
				mediaAssets={workspace.mediaAssets}
				open={referenceDialogOpen}
				referenceBadges={referenceBadges}
				referenceCount={workspace.referenceCount}
				references={references}
				requiresReference={false}
				selectableKinds={workspace.selectableReferenceKinds}
				selectedAssetIds={workspace.selectedReferenceAssetIds}
				selectedShortcutAssetIds={inlineReferenceAssetIds}
				shortcutGroups={referenceShortcutGroups}
				title={workspace.kind === "video" ? "选择参考素材" : "选择参考图"}
				onOpenChange={onReferenceDialogOpenChange}
				onRefreshAssets={() => {
					void workspace.mutateMediaAssets();
				}}
				onRemoveReference={onRemoveReference ?? workspace.toggleReferenceAsset}
				onToggleShortcutReference={onToggleInlineReference}
				onToggleReference={workspace.toggleReferenceAsset}
				onUpload={workspace.uploadReferenceAsset}
			/>
		</>
	);
};
