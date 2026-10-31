import { describe, expect, it } from "vitest";
import { applyNLEEditProposal, suggestNLEEditPlan } from "./nle-edit-plan";
import { defaultClipEdit } from "./nle-editing";
import { sampleEpisode, type Episode, type TimelineClip } from "./sample";

function captionEpisode(clips: TimelineClip[]): Episode {
	return {
		...sampleEpisode,
		tracks: [{ id: "caption", type: "caption", label: "字幕", clips }],
	};
}

function audioEpisode(clips: TimelineClip[]): Episode {
	return {
		...sampleEpisode,
		tracks: [{ id: "voiceover", type: "voiceover", label: "旁白", clips }],
	};
}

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

describe("suggestNLEEditPlan", () => {
	it("reports only the caption proposals that can change the episode", () => {
		expect(suggestNLEEditPlan(captionEpisode(clips)).map((proposal) => proposal.id)).toEqual([
			"unify-caption-style",
			"remove-empty-captions",
			"tighten-caption-pauses",
		]);
	});

	it("does not suggest a style change when no caption has an explicit style", () => {
		const plain = captionEpisode(clips.map((clip) => ({ ...clip, captionStyle: undefined })));
		expect(suggestNLEEditPlan(plain).map((proposal) => proposal.id)).not.toContain(
			"unify-caption-style",
		);
	});

	it("filters proposals from a natural-language command and falls back when nothing matches", () => {
		const plan = suggestNLEEditPlan(captionEpisode(clips), "统一字幕样式");
		expect(plan.map((proposal) => proposal.id)).toEqual(["unify-caption-style"]);
		expect(
			suggestNLEEditPlan(captionEpisode(clips), "统一字幕样式并删除空字幕").map(
				(proposal) => proposal.id,
			),
		).toEqual(["unify-caption-style", "remove-empty-captions"]);
		expect(
			suggestNLEEditPlan(captionEpisode(clips), "把节奏压紧一点").map((proposal) => proposal.id),
		).toEqual(["tighten-caption-pauses"]);
		expect(suggestNLEEditPlan(captionEpisode(clips), "随便剪一下").length).toBe(3);
	});

	it("suggests audio fade normalization separately from caption work", () => {
		const audio = audioEpisode([
			{
				id: "a1",
				title: "旁白 1",
				start: 0,
				end: 2,
				content: "",
				status: "ready",
				audioUrl: "/assets/a1.mp3",
			},
			{
				id: "a2",
				title: "旁白 2",
				start: 2,
				end: 4,
				content: "",
				status: "ready",
				audioUrl: "/assets/a2.mp3",
				edit: { ...defaultClipEdit, fadeIn: 0.12, fadeOut: 0.12 },
			},
		]);

		expect(suggestNLEEditPlan(audio).map((proposal) => proposal.id)).toEqual([
			"normalize-audio-fades",
		]);
		expect(suggestNLEEditPlan(audio, "统一音频淡入淡出").map((proposal) => proposal.id)).toEqual([
			"normalize-audio-fades",
		]);
		const mixed = {
			...audio,
			tracks: [...captionEpisode(clips).tracks, ...audio.tracks],
		};
		expect(suggestNLEEditPlan(mixed, "统一音频淡入淡出").map((proposal) => proposal.id)).toEqual([
			"normalize-audio-fades",
		]);

		const ducking = {
			...audio,
			tracks: [
				...audio.tracks,
				{
					id: "music",
					type: "music" as const,
					label: "音乐",
					clips: [
						{
							id: "m1",
							title: "背景音乐 1",
							start: 1,
							end: 3,
							content: "",
							status: "ready" as const,
							audioUrl: "/assets/m1.mp3",
							edit: { ...defaultClipEdit, volume: 1 },
						},
						{
							id: "m2",
							title: "背景音乐 2",
							start: 4,
							end: 5,
							content: "",
							status: "ready" as const,
							audioUrl: "/assets/m2.mp3",
							edit: { ...defaultClipEdit, volume: 0.2 },
						},
					],
				},
			],
		};
		expect(suggestNLEEditPlan(ducking).map((proposal) => proposal.id)).toContain(
			"duck-music-under-voice",
		);
		expect(suggestNLEEditPlan(ducking, "把背景音乐压低").map((proposal) => proposal.id)).toEqual([
			"duck-music-under-voice",
		]);
		const ducked = applyNLEEditProposal(ducking, "duck-music-under-voice");
		const music = ducked.tracks.find((track) => track.type === "music");
		expect(music?.clips[0]?.edit?.volume).toBe(0.35);
		expect(music?.clips[1]?.edit?.volume).toBe(0.2);

		const video = {
			...sampleEpisode,
			tracks: [
				{
					id: "video",
					type: "video" as const,
					label: "视频",
					clips: [
						{
							id: "v1",
							title: "长镜头",
							start: 0,
							end: 10,
							content: "",
							status: "ready" as const,
						},
						{
							id: "v2",
							title: "短镜头",
							start: 10,
							end: 12,
							content: "",
							status: "ready" as const,
						},
					],
				},
			],
		};
		expect(suggestNLEEditPlan(video, "镜头节奏").map((proposal) => proposal.id)).toEqual([
			"trim-long-video-shots",
		]);
		const trimmed = applyNLEEditProposal(video, "trim-long-video-shots");
		expect(trimmed.tracks[0].clips.map((clip) => [clip.start, clip.end])).toEqual([
			[0, 4],
			[4, 6],
		]);
		const fastPlan = suggestNLEEditPlan(video, "镜头节奏", { maxShotSeconds: 2 });
		expect(fastPlan[0]?.description).toContain("2 秒");
		const fastTrimmed = applyNLEEditProposal(video, "trim-long-video-shots", {
			maxShotSeconds: 2,
		});
		expect(fastTrimmed.tracks[0].clips.map((clip) => [clip.start, clip.end])).toEqual([
			[0, 2],
			[2, 4],
		]);
	});
});

describe("applyNLEEditProposal", () => {
	it("unifies all caption styles to the first explicit style", () => {
		const next = applyNLEEditProposal(captionEpisode(clips), "unify-caption-style");
		const captions = next.tracks[0].clips;
		expect(captions.map((clip) => clip.captionStyle)).toEqual([
			{ fontSize: 40, color: "#ffffff" },
			{ fontSize: 40, color: "#ffffff" },
			{ fontSize: 40, color: "#ffffff" },
			{ fontSize: 40, color: "#ffffff" },
		]);
	});

	it("removes only empty captions and keeps other tracks untouched", () => {
		const next = applyNLEEditProposal(captionEpisode(clips), "remove-empty-captions");
		expect(next.tracks[0].clips.map((clip) => clip.id)).toEqual(["c1", "c2", "c4"]);
		expect(next.duration).toBe(sampleEpisode.duration);
	});

	it("tightens pauses without changing caption duration or overlapping neighbors", () => {
		const next = applyNLEEditProposal(
			captionEpisode([clips[0], clips[1], { ...clips[3], start: 7.5, end: 8.5 }]),
			"tighten-caption-pauses",
		);
		const captions = next.tracks[0].clips;
		const last = captions[captions.length - 1];
		expect(last.start).toBeCloseTo(7.1);
		expect(last.end - last.start).toBeCloseTo(1);
		expect(last.start).toBeGreaterThanOrEqual(captions[captions.length - 2].end + 0.5 - 0.001);
	});

	it("returns the same episode when the proposal no longer applies", () => {
		const episode = captionEpisode(clips.filter((clip) => clip.content.trim()));
		expect(applyNLEEditProposal(episode, "remove-empty-captions")).toBe(episode);
	});

	it("normalizes audio fades with the shared edit defaults", () => {
		const audio = audioEpisode([
			{
				id: "a1",
				title: "旁白 1",
				start: 0,
				end: 2,
				content: "",
				status: "ready",
				audioUrl: "/assets/a1.mp3",
			},
			{
				id: "a2",
				title: "旁白 2",
				start: 2,
				end: 2.2,
				content: "",
				status: "ready",
				audioUrl: "/assets/a2.mp3",
				edit: { ...defaultClipEdit, fadeIn: 0.5, fadeOut: 0.5 },
			},
		]);

		const next = applyNLEEditProposal(audio, "normalize-audio-fades");
		expect(next.tracks[0]?.clips[0]?.edit).toMatchObject({
			...defaultClipEdit,
			fadeIn: 0.12,
			fadeOut: 0.12,
		});
		expect(next.tracks[0]?.clips[1]?.edit).toMatchObject({
			sourceIn: 0,
			speed: 1,
			volume: 1,
		});
		expect(next.tracks[0]?.clips[1]?.edit?.fadeIn).toBeCloseTo(0.1);
		expect(next.tracks[0]?.clips[1]?.edit?.fadeOut).toBeCloseTo(0.1);
		expect(applyNLEEditProposal(next, "normalize-audio-fades")).toBe(next);
	});

	it("applies style and empty-caption proposals across every caption track", () => {
		const multi: Episode = {
			...captionEpisode(clips),
			tracks: [
				...captionEpisode(clips).tracks,
				{
					id: "caption-en",
					type: "caption",
					label: "字幕 2",
					clips: [
						{
							id: "e1",
							title: "e1",
							start: 0,
							end: 1,
							content: "",
							status: "ready",
						},
						{
							id: "e2",
							title: "e2",
							start: 1.5,
							end: 2.5,
							content: "Hello",
							status: "ready",
						},
					],
				},
			],
		};
		const styled = applyNLEEditProposal(multi, "unify-caption-style");
		for (const track of styled.tracks) {
			for (const clip of track.clips) {
				expect(clip.captionStyle).toMatchObject({ fontSize: 40, color: "#ffffff" });
			}
		}
		const cleaned = applyNLEEditProposal(multi, "remove-empty-captions");
		expect(cleaned.tracks[0]?.clips.map((clip) => clip.id)).toEqual(["c1", "c2", "c4"]);
		expect(cleaned.tracks[1]?.clips.map((clip) => clip.id)).toEqual(["e2"]);
	});
});
