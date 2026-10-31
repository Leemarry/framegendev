import type {
	GenerationPromptOptimizationRequest,
	GenerationReferenceMedia,
} from "@/api/types/generation";
import { mediaAssetIdFromURL, normalizedAssetURL } from "@/domains/workspace/lib/asset-library";
import type { GenerationRoute } from "../api/generation";
import { isWorkflowVideoFrameMode, workflowVideoModes } from "./workflow-video-frames";

/**
 * 软首帧（镜与镜之间的衔接）。
 *
 * 有的中转模型只吃“参考图”：既不接受 `first_frame` / `last_frame` 字段，也不能把
 * 首尾帧和普通参考图混在同一个请求里（传了会直接报错）。这种情况下仍然要表达
 * “这张图是上一镜的最后一帧，请当本镜的首帧接着拍”，唯一的通道就是提示词：
 * 把这张图排在参考图第一位，再用一段文字说清它的身份和连续性要求。
 *
 * 因此这里的约束是**软**的：`role` 保持 `reference`，请求体和不用衔接时完全一致，
 * 一个字段都不多传；只有提示词多一段说明。字段级首尾帧（硬约束）由
 * `workflow-video-frames.ts` 负责，两条通道互斥，不叠加。
 */
export interface SoftFirstFrame {
	/** 被指定为首帧的参考素材：素材库 id 或直链，与参考条上的那一张对应。 */
	ref: string;
	/**
	 * 同一张图的地址。
	 *
	 * 参考条上的 id 来自文档图片（`document-image:…`）或素材库，提交时用的却是
	 * 素材库 id 或直链，两套 id 不通用。存一份地址才能在任何一层对上同一张图。
	 */
	url?: string;
	/** 上一镜的名字（例如「镜01 4s | 檐雨·上弦」），只用于提示词里点名。 */
	fromShot?: string;
}

type SoftFrameRoute = Pick<GenerationRoute, "kind" | "params" | "supportsReferenceUrls">;

/**
 * 只有“纯参考图”的视频路由才需要软约束。
 *
 * 声明了首尾帧模式的模型走字段级角色，再补一段提示词只会让两套语义打架；
 * 不支持参考素材的路由连图都传不过去，也就无所谓衔接。
 */
export const supportsSoftFirstFrame = (route: SoftFrameRoute | undefined | null) => {
	if (!route || route.kind !== "video" || !route.supportsReferenceUrls) return false;

	return !workflowVideoModes(route.params).some(isWorkflowVideoFrameMode);
};

export const softFirstFrameBadge = "首帧 · 接上一镜尾帧";

export const softFirstFrameActionLabel = "设为首帧（接上一镜尾帧）";

/**
 * 视频参考的定位说明。
 *
 * 首帧只能是一张静态图：软约束靠“把它排到第 1 张参考图 + 一句话说明”，视频进的是
 * 另一个字段（`video_urls`），上游也不会按图去读它。所以视频只当运动/风格参考，
 * 界面上不给它首帧开关，提示词里也把它排除在首帧构图之外。
 */
export const videoReferenceHint = "视频只作运动与风格参考，不能设为首帧";

/**
 * 注入提示词的软约束正文。
 *
 * 措辞刻意点明“第 1 张”：上游只按 `referenceMedia` 的顺序读图，没有别的锚点，
 * 所以顺序由 `applySoftFirstFrame` 保证，这里只负责说清语义。
 */
export const softFirstFramePromptBlock = (fromShot?: string | null) => {
	const source = fromShot?.trim();
	const subject = source
		? `第 1 张参考图是上一镜「${source}」的最后一帧`
		: "第 1 张参考图是上一镜视频的最后一帧";

	return [
		`参考图说明：${subject}，请把它当作本镜的首帧继续拍摄，保持机位、光位、人物姿态、服装和道具位置与上一镜连续；`,
		"其余参考素材仅用于角色与场景造型、以及运动与风格参考，不参与首帧构图。",
	].join("");
};

/**
 * 同一张参考图在参考条、素材库和请求里有三种写法：素材库 id、相对地址
 * （`/api/v1/media-assets/…/content`）、同源绝对地址。比较前统一收敛成素材库 id
 * 或“路径 + 查询串”，否则标记时存下的绝对地址和请求里的相对地址对不上，排序会静默失效。
 */
const referenceSourceKeys = (value: string | null | undefined): string[] => {
	const trimmed = value?.trim() ?? "";
	if (!trimmed) return [];

	const keys = [`source:${trimmed}`];
	if (/^(?:data|blob):/iu.test(trimmed)) return keys;

	const assetID = mediaAssetIdFromURL(trimmed);
	if (assetID) keys.push(`media:${assetID}`);

	const path = normalizedAssetURL(trimmed);
	if (path) keys.push(`path:${path}`);
	return keys;
};

/** 判断两个参考来源是否指向同一张图（容忍素材库 id / 相对地址 / 绝对地址）。 */
export const sameReferenceSource = (
	left: string | null | undefined,
	right: string | null | undefined,
) => {
	const rightKeys = new Set(referenceSourceKeys(right));
	if (rightKeys.size === 0) return false;

	return referenceSourceKeys(left).some((key) => rightKeys.has(key));
};

/** 标记是否仍然有效：素材被删掉、取消勾选或换到不支持软约束的模型时自动失效。 */
export const activeSoftFirstFrame = (
	soft: SoftFirstFrame | null | undefined,
	refs: readonly string[],
	route: SoftFrameRoute | undefined | null,
): SoftFirstFrame | null => {
	if (!soft?.ref.trim() || !supportsSoftFirstFrame(route)) return null;

	const targets = [soft.ref.trim(), soft.url?.trim() ?? ""].filter(Boolean);
	const present = refs.some((ref) => targets.some((target) => sameReferenceSource(ref, target)));
	if (!present) return null;

	return soft;
};

export interface SoftFirstFrameApplication {
	/** 是否真的生效（素材在本次请求里且路由支持软约束）。 */
	applied: boolean;
	/** 与提示词里“第 1 张”对应的那段说明，未生效时为空串。 */
	promptBlock: string;
	referenceAssetIds: string[];
	/** 上游真正读的顺序：第一张必须是被标记的那张。 */
	referenceMedia: GenerationReferenceMedia[];
	referenceUrls: string[];
}

/**
 * 把软首帧落到一次请求的参考输入上：这一张排到第 1 位，其余保持用户原有顺序。
 *
 * 只改顺序与提示词，不新增字段、不改角色、不碰已保存的数据。
 */
export const applySoftFirstFrame = ({
	soft,
	route,
	referenceAssetIds,
	referenceUrls,
	referenceMedia = [],
	assetUrl,
}: {
	soft: SoftFirstFrame | null | undefined;
	route: SoftFrameRoute | undefined | null;
	referenceAssetIds: readonly string[];
	referenceUrls: readonly string[];
	/** 已构造好的参考媒体；上游只按这个数组的顺序读图。 */
	referenceMedia?: readonly GenerationReferenceMedia[];
	/** 素材库 id → 请求里实际使用的地址，用来在 `referenceMedia` 里认出同一张图。 */
	assetUrl?: (assetId: string) => string | undefined;
}): SoftFirstFrameApplication => {
	const refs = [
		...referenceAssetIds,
		...referenceUrls,
		...referenceMedia.flatMap((media) => (media.url ? [media.url] : [])),
	];
	const active = activeSoftFirstFrame(soft, refs, route);
	if (!active) {
		return {
			applied: false,
			promptBlock: "",
			referenceAssetIds: [...referenceAssetIds],
			referenceMedia: [...referenceMedia],
			referenceUrls: [...referenceUrls],
		};
	}

	const targets = [
		active.ref.trim(),
		active.url?.trim() ?? "",
		assetUrl?.(active.ref)?.trim() ?? "",
	].filter(Boolean);
	// 素材库 id、直链、同源绝对地址都要能对上同一张图，否则“排到第一位”会静默不生效。
	const matches = (value: string | null | undefined) =>
		targets.some((target) => sameReferenceSource(value, target));

	const moveFirst = <T>(values: readonly T[], match: (value: T) => boolean): T[] => {
		const list = [...values];
		const index = list.findIndex(match);
		if (index <= 0) return list;

		const [first] = list.splice(index, 1);
		return first === undefined ? list : [first, ...list];
	};
	const referenceMediaOrdered = moveFirst(
		referenceMedia,
		(media) => Boolean(media.url) && matches(media.url),
	);
	// 上游只按 referenceMedia 的顺序读图。认不出被标记的那张、前面却还排着别的图时，
	// 宁可退回普通参考：提示词里“第 1 张参考图”绝不能和真正收到的顺序不一致。
	const hasLeadingImage = referenceMediaOrdered.some((media) => media.kind === "image");
	if (hasLeadingImage && !matches(referenceMediaOrdered[0]?.url)) {
		return {
			applied: false,
			promptBlock: "",
			referenceAssetIds: [...referenceAssetIds],
			referenceMedia: [...referenceMedia],
			referenceUrls: [...referenceUrls],
		};
	}

	return {
		applied: true,
		promptBlock: softFirstFramePromptBlock(active.fromShot),
		referenceAssetIds: moveFirst(referenceAssetIds, matches),
		referenceMedia: referenceMediaOrdered,
		referenceUrls: moveFirst(referenceUrls, matches),
	};
};

/**
 * 走“优化并生成”时保住那段说明。
 *
 * 优化器会整段改写提示词，而它的硬约束清单只保护版面、否定和角色身份，
 * 参考图说明不在其列——被删掉或改了序号，软约束就整段失效。这里把说明作为
 * 现成的“额外要求”再交给优化器：它要求改写时必须一并满足，且与风格要求冲突时优先。
 */
export const withSoftFirstFrameOptimization = (
	optimization: GenerationPromptOptimizationRequest | undefined,
	promptBlock: string,
): GenerationPromptOptimizationRequest | undefined => {
	const block = promptBlock.trim();
	if (!optimization || !block) return optimization;

	const requirement = `改写时必须原样保留这段参考图说明（只出现一次，不得改序号、不得删除）：\n${block}`;
	const instructions = [optimization.instructions?.trim(), requirement].filter(Boolean).join("\n");

	return { ...optimization, instructions };
};
