import type React from "react";
import type { MediaAsset } from "@/domains/workspace/api/media";
import {
	GenerationComposerPanel,
	type GenerationComposerSubmitTone,
} from "@/domains/generation/components/GenerationComposerPanel";
import { GenerationCountControl } from "@/domains/generation/components/MediaGenerationDialogs";
import { ReferencePreviewStrip } from "@/domains/generation/components/ReferencePreviewStrip";

export interface MediaGenerationCountControlConfig {
	max: number;
	min: number;
	onChange: (value: number) => void;
	value: number;
}

export const MediaGenerationInputPanel: React.FC<{
	canSelectReferenceImages: boolean;
	canCopyPrompt?: boolean;
	canSubmit: boolean;
	error?: string | null;
	fillHeight?: boolean;
	generationCountControl?: MediaGenerationCountControlConfig | null;
	imageSpecControl?: React.ReactNode;
	isSubmitting: boolean;
	modelSummary: string;
	modelControls?: React.ReactNode;
	onCopyPrompt?: () => void;
	onOpenReferenceDialog: () => void;
	/** 提示词区工具栏左侧的额外按钮，用于插入「提示词库」入口。 */
	promptLibraryButton?: React.ReactNode;
	onRemoveReferencePreview: (asset: MediaAsset) => void;
	onToggleFirstFrame?: (asset: MediaAsset) => void;
	/** 被标记为“本镜首帧（上一镜尾帧）”的素材 id；为空表示没有软首帧。 */
	firstFrameAssetId?: string;
	previewReferenceAssets: MediaAsset[];
	referenceButtonLabel?: string;
	layeredComposer?: React.ReactNode;
	primaryParamControls?: React.ReactNode;
	promptEditor: React.ReactNode;
	promptExtras: React.ReactNode;
	/** 「历史」入口单独给：它和复制/放大是一组，不该沉到底部工具栏。 */
	promptHistoryControl?: React.ReactNode;
	promptOptimizeControl?: React.ReactNode;
	promptActions?: React.ReactNode;
	referenceBadges?: Record<string, string>;
	referenceDisabledMessage?: string;
	referenceWarning?: string;
	requiresReference: boolean;
	secondaryParamControls?: React.ReactNode;
	showReferencePreviewStrip: boolean;
	submitLabel: string;
	submitTone?: GenerationComposerSubmitTone;
	videoSettingsControl?: React.ReactNode;
}> = ({
	canSelectReferenceImages,
	canCopyPrompt = false,
	canSubmit,
	error,
	fillHeight = false,
	firstFrameAssetId,
	generationCountControl,
	imageSpecControl,
	isSubmitting,
	modelSummary,
	modelControls,
	layeredComposer,
	onCopyPrompt,
	onOpenReferenceDialog,
	onRemoveReferencePreview,
	onToggleFirstFrame,
	previewReferenceAssets,
	promptEditor,
	promptExtras,
	promptHistoryControl,
	promptOptimizeControl,
	promptActions,
	promptLibraryButton,
	referenceButtonLabel,
	primaryParamControls,
	referenceBadges,
	referenceDisabledMessage,
	referenceWarning,
	requiresReference,
	secondaryParamControls,
	showReferencePreviewStrip,
	submitLabel,
	submitTone = "image",
	videoSettingsControl,
}) => (
	<GenerationComposerPanel
		canCopyPrompt={canCopyPrompt}
		canSelectReference={canSelectReferenceImages}
		canSubmit={canSubmit}
		className="bg-card"
		error={error}
		errorTone="error"
		fillHeight={fillHeight}
		isSubmitting={isSubmitting}
		layeredComposer={layeredComposer}
		leftControls={
			<>
				{promptLibraryButton}
				{modelControls ?? <p className="truncate text-xs text-muted-foreground">{modelSummary}</p>}
			</>
		}
		promptExtras={promptExtras}
		promptHeaderActions={
			<>
				{promptActions}
				{promptHistoryControl}
			</>
		}
		promptInput={promptEditor}
		referencePreview={
			showReferencePreviewStrip ? (
				<ReferencePreviewStrip
					disabled={!canSelectReferenceImages}
					disabledMessage={referenceDisabledMessage}
					enableImagePreview
					firstFrameAssetId={firstFrameAssetId}
					notice={referenceWarning}
					referenceBadges={referenceBadges}
					references={previewReferenceAssets}
					requiresReference={requiresReference}
					simple
					onRemove={onRemoveReferencePreview}
					onToggleFirstFrame={onToggleFirstFrame}
				/>
			) : null
		}
		referenceButtonLabel={referenceButtonLabel}
		rightControls={
			<>
				{promptOptimizeControl}
				{imageSpecControl}
				{videoSettingsControl}
				{primaryParamControls}
				{generationCountControl ? (
					<GenerationCountControl
						max={generationCountControl.max}
						min={generationCountControl.min}
						value={generationCountControl.value}
						onChange={generationCountControl.onChange}
					/>
				) : null}
				{secondaryParamControls}
			</>
		}
		submitLabel={submitLabel}
		submitTone={submitTone}
		onCopyPrompt={onCopyPrompt}
		onOpenReferenceDialog={onOpenReferenceDialog}
	/>
);
