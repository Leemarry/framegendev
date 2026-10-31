import type { Episode } from "./sample";
import type { NLEEditProposal, NLEEditProposalId } from "./nle-edit-plan";
import { extractJsonPayload } from "./model-json";

export interface NLEEditPlanPrompt {
	systemInstruction: string;
	prompt: string;
}

export interface NLEEditPlanModelSelection {
	id: NLEEditProposalId;
	reason?: string;
}

export interface NLEEditPlanModelResult {
	summary: string;
	proposals: NLEEditPlanModelSelection[];
}

const maxSummaryLength = 240;
const maxReasonLength = 200;

/** 内置默认值；用户在「系统助手提示词」里保存版本后由调用方传入覆盖值。 */
export const nleEditAssistantSystemInstruction = [
	"你是 Drami 剪辑助手，只负责从候选剪辑方案中筛选并排序。",
	"候选方案由工作台根据当前时间线计算，已经过校验；你只能使用候选中的 id，不能发明方案，也不能修改时间或参数。",
	"候选无法满足的要求不要编造方案，在 summary 中说明实际取舍。",
	"按建议的应用顺序输出，至少选择 1 项。",
	'只输出 JSON 对象，不要 Markdown 代码块，不要解释；格式为 {"summary":"一句话说明剪辑思路","proposals":[{"id":"候选 id","reason":"选择理由"}]}。',
].join("\n");

function countTrackClips(episode: Episode, types: Episode["tracks"][number]["type"][]): number {
	return episode.tracks
		.filter((track) => types.includes(track.type))
		.reduce((total, track) => total + track.clips.length, 0);
}

function timelineSummary(episode: Episode): string {
	const parts = [
		`总时长 ${episode.duration.toFixed(1)} 秒`,
		`视频片段 ${countTrackClips(episode, ["video"])} 个`,
		`字幕 ${countTrackClips(episode, ["caption"])} 条`,
		`旁白 ${countTrackClips(episode, ["voiceover"])} 段`,
		`音乐 ${countTrackClips(episode, ["music"])} 段`,
	];
	return parts.join("；");
}

function formatRange(proposal: NLEEditProposal): string {
	return `${proposal.start.toFixed(1)}–${proposal.end.toFixed(1)} 秒`;
}

export function buildNLEEditPlanPrompt(
	episode: Episode,
	instruction: string,
	candidates: NLEEditProposal[],
	systemInstruction: string = nleEditAssistantSystemInstruction,
): NLEEditPlanPrompt {
	const query = instruction.trim();
	if (!query) throw new Error("请输入剪辑指令");
	if (candidates.length === 0) throw new Error("当前时间线没有可执行的剪辑方案");
	const candidateLines = candidates.map(
		(proposal, index) =>
			`${index + 1}. id=${proposal.id}｜${proposal.label}｜${proposal.description}｜${formatRange(proposal)}`,
	);
	return {
		systemInstruction,
		prompt: [
			`用户指令：${query}`,
			`当前时间线：${timelineSummary(episode)}`,
			"候选方案：",
			...candidateLines,
		].join("\n"),
	};
}

export function parseNLEEditPlanResponse(
	raw: string,
	candidates: NLEEditProposal[],
): NLEEditPlanModelResult {
	if (candidates.length === 0) throw new Error("没有可用的剪辑方案候选");
	const allowedIds = new Set<NLEEditProposalId>(candidates.map((proposal) => proposal.id));
	let parsed: unknown;
	try {
		parsed = JSON.parse(extractJsonPayload(raw)) as unknown;
	} catch {
		throw new Error("模型没有返回合法的剪辑方案 JSON");
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new Error("模型没有返回剪辑方案对象");
	}
	const record = parsed as { summary?: unknown; proposals?: unknown };
	if (typeof record.summary !== "string" || !record.summary.trim()) {
		throw new Error("模型没有说明剪辑思路");
	}
	if (!Array.isArray(record.proposals) || record.proposals.length === 0) {
		throw new Error("模型没有返回剪辑方案列表");
	}
	const selected: NLEEditPlanModelSelection[] = [];
	const seen = new Set<NLEEditProposalId>();
	for (const entry of record.proposals) {
		if (!entry || typeof entry !== "object") throw new Error("模型返回的剪辑方案格式不正确");
		const id = String((entry as { id?: unknown }).id ?? "").trim() as NLEEditProposalId;
		if (!allowedIds.has(id)) throw new Error("模型返回了未知的剪辑方案 id");
		if (seen.has(id)) throw new Error("模型重复选择了剪辑方案");
		seen.add(id);
		const reasonRaw = (entry as { reason?: unknown }).reason;
		const reason = typeof reasonRaw === "string" ? reasonRaw.trim().slice(0, maxReasonLength) : "";
		selected.push(reason ? { id, reason } : { id });
	}
	return {
		summary: record.summary.trim().slice(0, maxSummaryLength),
		proposals: selected,
	};
}

export function applyNLEEditPlanModelSelection(
	candidates: NLEEditProposal[],
	result: NLEEditPlanModelResult,
): NLEEditProposal[] {
	const byId = new Map(candidates.map((proposal) => [proposal.id, proposal]));
	const selected: NLEEditProposal[] = [];
	for (const choice of result.proposals) {
		const proposal = byId.get(choice.id);
		if (!proposal) continue;
		selected.push(choice.reason ? { ...proposal, reason: choice.reason } : { ...proposal });
	}
	return selected;
}
