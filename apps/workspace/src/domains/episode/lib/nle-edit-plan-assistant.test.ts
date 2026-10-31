import { describe, expect, it } from "vitest";
import { sampleEpisode, type Episode, type TimelineClip } from "./sample";
import { suggestNLEEditPlan } from "./nle-edit-plan";
import {
	applyNLEEditPlanModelSelection,
	buildNLEEditPlanPrompt,
	parseNLEEditPlanResponse,
} from "./nle-edit-plan-assistant";

const clips: TimelineClip[] = [
	{
		id: "c1",
		title: "c1",
		start: 0,
		end: 2,
		content: "第一句",
		status: "ready",
		captionStyle: { fontSize: 40, color: "#ffffff" },
	},
	{
		id: "c2",
		title: "c2",
		start: 2.2,
		end: 4,
		content: "第二句",
		status: "ready",
		captionStyle: { fontSize: 48, color: "#ffcc00" },
	},
	{
		id: "c3",
		title: "c3",
		start: 5.5,
		end: 6.5,
		content: "   ",
		status: "ready",
	},
	{
		id: "c4",
		title: "c4",
		start: 7.5,
		end: 8.5,
		content: "第三句",
		status: "ready",
	},
];

function captionEpisode(): Episode {
	return {
		...sampleEpisode,
		duration: 12,
		tracks: [{ id: "caption", type: "caption", label: "字幕", clips }],
	};
}

const candidates = suggestNLEEditPlan(captionEpisode());

describe("buildNLEEditPlanPrompt", () => {
	it("lists every allowed candidate id with timeline context", () => {
		const result = buildNLEEditPlanPrompt(captionEpisode(), "把字幕整理干净", candidates);
		expect(result.systemInstruction).toContain("只能使用候选中的 id");
		expect(result.systemInstruction).toContain("只输出 JSON 对象");
		expect(result.prompt).toContain("用户指令：把字幕整理干净");
		expect(result.prompt).toContain("总时长 12.0 秒");
		expect(result.prompt).toContain("字幕 4 条");
		expect(result.prompt).toContain("id=unify-caption-style");
		expect(result.prompt).toContain("id=remove-empty-captions");
		expect(result.prompt).toContain("id=tighten-caption-pauses");
	});

	it("rejects empty instructions and empty candidate lists", () => {
		expect(() => buildNLEEditPlanPrompt(captionEpisode(), "  ", candidates)).toThrow(
			"请输入剪辑指令",
		);
		expect(() => buildNLEEditPlanPrompt(captionEpisode(), "整理字幕", [])).toThrow(
			"没有可执行的剪辑方案",
		);
	});
});

describe("parseNLEEditPlanResponse", () => {
	it("parses plain and fenced selections in model order", () => {
		const plain = parseNLEEditPlanResponse(
			JSON.stringify({
				summary: "先删除空字幕，再统一字幕样式",
				proposals: [
					{ id: "remove-empty-captions", reason: "空字幕没有信息量" },
					{ id: "unify-caption-style" },
				],
			}),
			candidates,
		);
		expect(plain.summary).toBe("先删除空字幕，再统一字幕样式");
		expect(plain.proposals).toEqual([
			{ id: "remove-empty-captions", reason: "空字幕没有信息量" },
			{ id: "unify-caption-style" },
		]);

		const fenced = parseNLEEditPlanResponse(
			'```json\n{"summary":"压缩停顿","proposals":[{"id":"tighten-caption-pauses","reason":"旁白更紧凑"}]}\n```',
			candidates,
		);
		expect(fenced.proposals).toEqual([{ id: "tighten-caption-pauses", reason: "旁白更紧凑" }]);
	});

	it("rejects malformed, incomplete, unknown and duplicate selections", () => {
		expect(() => parseNLEEditPlanResponse("not json", candidates)).toThrow("合法的剪辑方案 JSON");
		expect(() => parseNLEEditPlanResponse("[]", candidates)).toThrow("剪辑方案对象");
		expect(() =>
			parseNLEEditPlanResponse('{"proposals":[{"id":"remove-empty-captions"}]}', candidates),
		).toThrow("没有说明剪辑思路");
		expect(() => parseNLEEditPlanResponse('{"summary":"空的"}', candidates)).toThrow(
			"没有返回剪辑方案列表",
		);
		expect(() =>
			parseNLEEditPlanResponse(
				'{"summary":"未知","proposals":[{"id":"invent-a-plan"}]}',
				candidates,
			),
		).toThrow("未知的剪辑方案 id");
		expect(() =>
			parseNLEEditPlanResponse(
				'{"summary":"重复","proposals":[{"id":"remove-empty-captions"},{"id":"remove-empty-captions"}]}',
				candidates,
			),
		).toThrow("重复选择了剪辑方案");
	});

	it("trims and bounds model explanations", () => {
		const result = parseNLEEditPlanResponse(
			JSON.stringify({
				summary: `  ${"说明".repeat(200)}  `,
				proposals: [{ id: "remove-empty-captions", reason: `  ${"理由".repeat(200)}  ` }],
			}),
			candidates,
		);
		expect(result.summary.length).toBe(240);
		expect(result.proposals[0]?.reason?.length).toBe(200);
	});
});

describe("applyNLEEditPlanModelSelection", () => {
	it("returns full proposals in model order with explanations", () => {
		const selected = applyNLEEditPlanModelSelection(candidates, {
			summary: "先删空字幕，再统一",
			proposals: [
				{ id: "remove-empty-captions", reason: "空字幕占位" },
				{ id: "unify-caption-style" },
			],
		});
		expect(selected.map((proposal) => proposal.id)).toEqual([
			"remove-empty-captions",
			"unify-caption-style",
		]);
		expect(selected[0]).toMatchObject({
			label: "删除空字幕",
			reason: "空字幕占位",
		});
		expect(selected[1]?.reason).toBeUndefined();
	});
});
