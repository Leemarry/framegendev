/**
 * 画布连线 → 导演台全景图。
 *
 * 规则只有一条：**连到导演台节点上的图片输出**就是一张候选全景图。
 * 这里不判断节点类型，只认输出里声明的 `dataType`——同一份能力表决定谁能产出图片，
 * 视图层不写 `node.type === "image"` 这种分支。
 */

import type { PanoramaSource } from "../director-stage/model/document";
import type { WorkflowGraph } from "./workflow-schema-v4";

/** 上游默认的图片文件名：画布图片节点没标题时用它。 */
const fallbackFileName = "画布图片.png";

/** 画布连线过来的一张候选全景图。 */
export interface DirectorWorkflowPanorama {
	edgeId: string;
	sourceNodeId: string;
	url: string;
	fileName: string;
	projection: "equirectangular" | "backdrop";
}

/**
 * 已选的全景图是不是「来源已经没了」。
 *
 * 连线可能在画布上被删掉，也可能被上游换成别的图：这两种情况下导演台记录的来源都失效了，
 * 场景里不该继续贴着一张没有来源的全景图。判定放在 lib 里，视图只负责清掉。
 */
export const panoramaSourceMissing = (
	panorama: PanoramaSource | null,
	panoramas: readonly DirectorWorkflowPanorama[],
): boolean => {
	if (!panorama || panorama.kind !== "workflow") return false;
	return !panoramas.some((item) => item.edgeId === panorama.edgeId);
};

export const directorPanoramasOf = (
	graph: WorkflowGraph,
	nodeId: string,
): DirectorWorkflowPanorama[] => {
	const byId = new Map(graph.nodes.map((node) => [node.id, node]));
	const panoramas: DirectorWorkflowPanorama[] = [];

	for (const edge of graph.edges) {
		if (edge.target !== nodeId) continue;
		const source = byId.get(edge.source);
		if (!source) continue;
		// 端口优先按连线记下的 handle 找，找不到就退回该节点的默认输出端口。
		const handles = source.data.handles.filter((handle) => handle.type === "source");
		const handle =
			handles.find((item) => item.id === edge.sourceHandle) ??
			(handles.length === 1 ? handles[0] : undefined);
		if (!handle) continue;

		const output = source.data.outputs?.[handle.id];
		const value = output?.value;
		if (typeof value !== "string" || value.trim() === "") continue;
		// 输出声明了图片类型才算；连线本身标了 IMAGE 也认（历史数据只有边上的类型）。
		if (output?.dataType !== "IMAGE" && edge.dataType !== "IMAGE") continue;

		// 等距柱状（2:1）当全景球用，其余当背景板——和上游 projectionMode 一致。
		const projection =
			source.data.config?.params?.panoramaProjection === "equirectangular"
				? "equirectangular"
				: "backdrop";

		panoramas.push({
			edgeId: edge.id,
			sourceNodeId: source.id,
			url: value,
			fileName: source.data.label?.trim() ? source.data.label : fallbackFileName,
			projection,
		});
	}

	return panoramas;
};
