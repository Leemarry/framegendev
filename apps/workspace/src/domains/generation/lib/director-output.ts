/**
 * 导演台出图的回填：截图进候选、导出的视频进本节点输出。
 *
 * 放在 lib 里而不是视图里，因为这是「工作流数据怎么变」的规则：
 * 下游引用导演台时要能直接拿到截图和视频，不必先去找那些派生出来的节点。
 * 视图只负责把点到的结果传进来。
 */

import type { WorkflowCandidate, WorkflowNode } from "./workflow-schema-v4";

/** 导演台交给画布的一份产出。 */
export interface DirectorOutputAsset {
	id: string;
	kind: string;
	url: string;
}

const imageOf = (asset: DirectorOutputAsset) => asset.kind === "image";
const videoOf = (asset: DirectorOutputAsset) => asset.kind === "video";

/**
 * 算出要写回节点 `data` 的那部分；没有任何产出时返回 `null`，调用方就不必更新。
 *
 * 只增不改：候选沿用已有列表往后追加，输出沿用已有键。
 *
 * 两个输出端口都要回填，缺一个就会「连上了但取不到值」：
 * - `capture` ← 最新一张截图（`screenshotOf` 取最后一张，与播放头/最近操作一致）；
 * - `video` ← 导出的视频。
 * 以前只写了 `video`，能力表里的「截图」端口一直是空的，下游引用导演台截图时拿不到东西。
 */
export const directorOutputPatch = (
	data: Pick<WorkflowNode["data"], "candidates" | "outputs">,
	assets: readonly DirectorOutputAsset[],
): Pick<WorkflowNode["data"], "candidates" | "outputs"> | null => {
	const captures = assets.filter(imageOf);
	const video = assets.find(videoOf);
	if (captures.length === 0 && !video) return null;

	const appended: WorkflowCandidate[] = captures.map((asset) => ({
		url: asset.url,
		dataType: "IMAGE",
		assetId: asset.id,
	}));
	const latest = captures.at(-1);

	return {
		...(captures.length > 0 ? { candidates: [...(data.candidates ?? []), ...appended] } : {}),
		outputs: {
			...data.outputs,
			...(latest ? { capture: { dataType: "IMAGE" as const, value: latest.url } } : {}),
			...(video ? { video: { dataType: "VIDEO" as const, value: video.url } } : {}),
		},
	};
};
