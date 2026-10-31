/**
 * 画布里的导演台宿主 —— 把新导演台外壳接到节点上。
 *
 * 职责只有三件：读 `config.params.directorStage`、把改动写回去、把截图/视频换成素材节点。
 * 3D 的一切都在 `director-stage/` 里，这里不碰 three。
 */

import { useCallback, useMemo, useState } from "react";

import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import type { MarkdownSectionContext } from "@/domains/documents/components/tiptap/section-context";
import useSWR from "swr";
import { getMediaAssets, uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { useToast } from "@/hooks/useToast";

import {
	createDefaultProject,
	directorStageVersion,
	type DirectorProject,
	type DirectorStageDocument,
} from "../../director-stage/model/document";
import type { DirectorWorkflowPanorama } from "../../lib/director-panorama";
import type { DirectorLibraryModel } from "../../director-stage/ui/DirectorStageShell";
import {
	DirectorStageShell,
	type DirectorCaptureShot,
} from "../../director-stage/ui/DirectorStageShell";
import {
	mergeDirectorStageConfig,
	readDirectorStageConfig,
	readLegacyDirectorConfig,
	resolveDirectorStageState,
} from "../../lib/director-stage-config";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";

export interface WorkflowDirectorStageProps {
	node: WorkflowNode;
	projectId: string;
	/** 当前视频片段/分镜；AI 会把它作为场景规划上下文。 */
	storyboard?: MarkdownSectionContext | null;
	/** 从工作流节点外的快速助手带进来的首句描述。 */
	assistantPrompt?: string;
	/** 写回节点配置；与画布其他配置编辑走同一条更新路径。 */
	onConfigChange: (config: WorkflowNode["data"]["config"], saveImmediately?: boolean) => void;
	onClose: () => void;
	/** 截图/视频上传后交给画布新建素材节点。 */
	onAssets: (assets: MediaAsset[]) => void;
	/** 画布素材库里的 3D 模型（素材复用）。 */
	libraryModels?: readonly DirectorLibraryModel[];
	/** 画布连线过来的全景图（工作流入边）。 */
	panoramas?: readonly DirectorWorkflowPanorama[];
	/** 导演台里断开某条全景连线，交给画布删边。 */
	onRemovePanorama?: (edgeId: string, sourceNodeId: string) => void;
}

export const WorkflowDirectorStage = ({
	node,
	projectId,
	storyboard,
	assistantPrompt,
	onConfigChange,
	onClose,
	onAssets,
	libraryModels,
	panoramas,
	onRemovePanorama,
}: WorkflowDirectorStageProps) => {
	const toast = useToast();
	const raw = readDirectorStageConfig(node.data.config);
	// 从没存过（新节点 / 只有老引擎数据）要开一张空白场景，不能当成"数据坏了"。
	const legacyRaw = readLegacyDirectorConfig(node.data.config);
	const openState = useMemo(() => resolveDirectorStageState(raw, legacyRaw), [raw, legacyRaw]);
	const [project, setProject] = useState<DirectorProject>(
		() => openState.project ?? createDefaultProject(),
	);
	/** 截图上传 / 视频导出进行中。这期间不给退出，避免把写了一半的结果丢掉。 */
	const [busy, setBusy] = useState(false);
	// 素材库里的 3D 模型：模型面板直接列出来，放进场景即可复用。
	const { data: modelLibrary } = useSWR(["director-library-models", projectId], () =>
		getMediaAssets({ kind: "model", projectId }),
	);
	/** 素材库模型 → 导演台可用的最小信息（不带字节，字节在放入时才取）。 */
	const libraryFromLibrary = useMemo<DirectorLibraryModel[]>(
		() =>
			(modelLibrary?.assets ?? []).map((asset) => ({
				id: asset.id,
				name: asset.filename,
				fileName: asset.filename,
				url: asset.url,
			})),
		[modelLibrary],
	);

	/** 写回文档。只更新自己这一个键，节点配置的其它字段原样保留。 */
	const persist = useCallback(
		(next: DirectorProject, saveImmediately = false) => {
			setProject(next);
			const document: DirectorStageDocument = {
				...(raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}),
				version: directorStageVersion,
				project: next,
				updatedAt: new Date().toISOString(),
			};
			// 只并这一个键：老 params.director 与提示词、模型等字段必须原样留着。
			onConfigChange(
				mergeDirectorStageConfig(node.data.config, document) as WorkflowNode["data"]["config"],
				saveImmediately,
			);
		},
		[node, onConfigChange, raw],
	);

	const dataUrlToFile = (dataUrl: string, fileName: string): File => {
		const [meta, base64] = dataUrl.split(",");
		const mime = meta?.match(/data:(.*?);/)?.[1] ?? "image/png";
		const binary = atob(base64 ?? "");
		const bytes = new Uint8Array(binary.length);
		for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
		return new File([bytes], fileName, { type: mime });
	};

	/** 截图落素材库并建节点。 */
	const handleCapture = async (shots: DirectorCaptureShot[]) => {
		if (shots.length === 0) return;
		setBusy(true);
		try {
			const assets: MediaAsset[] = [];
			for (const shot of shots) {
				assets.push(
					await uploadMediaAsset(dataUrlToFile(shot.dataUrl, `${shot.name}.png`), projectId),
				);
			}
			onAssets(assets);
			toast.success(`已生成 ${assets.length} 张截图节点`);
		} catch (error) {
			toast.error("截图保存失败", {
				description: error instanceof Error ? error.message : undefined,
			});
		} finally {
			setBusy(false);
		}
	};

	/** 视频落素材库并建节点。 */
	const handleExportVideo = async (video: { name: string; blob: Blob }) => {
		setBusy(true);
		try {
			const file = new File([video.blob], video.name, { type: video.blob.type || "video/mp4" });
			const asset = await uploadMediaAsset(file, projectId);
			onAssets([asset]);
			toast.success("视频已生成节点");
		} catch (error) {
			toast.error("视频保存失败", {
				description: error instanceof Error ? error.message : undefined,
			});
		} finally {
			setBusy(false);
		}
	};

	// 解析失败就停在这里：既不拿空项目覆盖，也不假装正常。
	if (openState.error !== null) {
		return (
			<GenerationModalShell
				open
				onOpenChange={(open) => {
					if (!open) onClose();
				}}
				title="3D 导演台"
				titleId={`director-${node.id}`}
				initialFullscreen
				contentClassName="h-[92vh]"
			>
				<div className="flex h-full flex-col gap-3 p-4 text-sm">
					<p className="text-destructive">导演台数据读取失败：{openState.error}</p>
					<p className="text-muted-foreground">
						原始数据已保留，没有做任何改写。可以先导出节点配置备份，再决定是否重建。
					</p>
					<pre className="max-h-[40vh] overflow-auto rounded-md bg-muted p-2 text-[11px]">
						{JSON.stringify(raw, null, 2)}
					</pre>
				</div>
			</GenerationModalShell>
		);
	}

	return (
		<GenerationModalShell
			open
			bare
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
			title="3D 导演台"
			titleId={`director-${node.id}`}
		>
			<div className="nodrag nopan nowheel flex h-full flex-col overflow-hidden">
				{openState.importedFromLegacy ? (
					<div className="shrink-0 border-b border-border bg-muted px-3 py-1.5 text-xs text-muted-foreground">
						已从旧版导演台还原这份场景（对象与机位）。旧版的分镜与灯光没有对应结构，未迁移；原始数据仍留在节点配置里。
					</div>
				) : null}
				<div className="min-h-0 flex-1 overflow-hidden">
					<DirectorStageShell
						libraryModels={libraryModels ?? libraryFromLibrary}
						panoramas={panoramas}
						onRemovePanorama={onRemovePanorama}
						project={project}
						projectId={projectId}
						storyboard={storyboard}
						assistantPrompt={assistantPrompt}
						onChange={persist}
						onExit={busy ? undefined : onClose}
						onCapture={(shots) => {
							void handleCapture(shots);
						}}
						onExportVideo={(video) => {
							void handleExportVideo(video);
						}}
					/>
				</div>
			</div>
		</GenerationModalShell>
	);
};
