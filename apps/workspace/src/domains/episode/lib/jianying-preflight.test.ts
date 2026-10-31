import { describe, expect, it } from "vitest";
import type { Episode, TimelineClip, TimelineTrack } from "./sample";
import { jianyingExportPreflight } from "./jianying-preflight";

const clip = (overrides: Partial<TimelineClip> = {}): TimelineClip => ({
	id: crypto.randomUUID(),
	title: "片段",
	start: 0,
	end: 1,
	content: "",
	status: "ready",
	...overrides,
});

const episode = (tracks: TimelineTrack[], editVersion?: 1): Episode => ({
	id: "episode",
	title: "测试",
	duration: 10,
	aspectRatio: "16:9",
	sections: [],
	tracks,
	...(editVersion ? { editVersion } : {}),
});

describe("jianyingExportPreflight", () => {
	it("counts ready videos and unsupported local media across video and audio tracks", () => {
		const preflight = jianyingExportPreflight(
			episode(
				[
					{
						id: "video",
						type: "video",
						label: "视频",
						clips: [
							clip({ videoUrl: "/api/v1/media-assets/video-a/content" }),
							clip({ status: "draft", videoUrl: "/api/v1/media-assets/video-b/content" }),
						],
					},
					{
						id: "voice",
						type: "voiceover",
						label: "旁白",
						clips: [clip({ audioUrl: "/api/v1/media-assets/voice/content" })],
					},
					{
						id: "music",
						type: "music",
						label: "音乐",
						clips: [clip({ audioUrl: "https://cdn.example.test/music.mp3" })],
					},
				],
				1,
			),
		);
		expect(preflight).toEqual({
			clipCount: 2,
			readyCount: 1,
			unsupportedCount: 1,
			requireAllClips: true,
		});
	});
	it("allows legacy timelines to skip missing clips and has no media counts without tracks", () => {
		expect(jianyingExportPreflight(episode([]))).toEqual({
			clipCount: 0,
			readyCount: 0,
			unsupportedCount: 0,
			requireAllClips: false,
		});
	});
});
