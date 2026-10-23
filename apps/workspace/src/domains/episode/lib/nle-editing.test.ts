import { describe, expect, it } from "vitest";
import { sampleEpisode } from "./sample";
import {
	clipAtTime,
	defaultClipEdit,
	formatFrameTime,
	frameTime,
	replaceNLEClip,
	snapTimelineTime,
	splitNLEClip,
	timelineSnapPoints,
	validateClipEdit,
} from "./nle-editing";

describe("NLE edits", () => {
	it("rounds fractional timing to frames and ripples only following video clips", () => {
		const edited = replaceNLEClip(sampleEpisode, "clip-cold-open", { end: 1.7 });
		expect(edited.tracks[0].clips[0].end).toBe(1.7);
		expect(edited.tracks[0].clips[1].start).toBe(1.7);
		expect(edited.tracks[1]).toBe(sampleEpisode.tracks[1]);
		expect(sampleEpisode.tracks[0].clips[0].end).toBe(8);
		expect(formatFrameTime(frameTime(1.71))).toBe("00:00:01:21");
	});
	it("rejects invalid edits and ranges beyond real source, preserving zero volume/opacity", () => {
		const clip = {
			...sampleEpisode.tracks[0].clips[0],
			edit: { ...defaultClipEdit, volume: 0, opacity: 0 },
		};
		expect(validateClipEdit(clip, 8).volume).toBe(0);
		expect(() => validateClipEdit({ ...clip, edit: { ...clip.edit, speed: 2 } }, 8)).toThrow(
			"超出素材",
		);
		expect(() => validateClipEdit({ ...clip, end: Number.NaN })).toThrow("有效数字");
		expect(() => validateClipEdit({ ...clip, end: 0 })).toThrow("一帧");
	});
	it("splits a clip at the playhead and advances sourceIn on the right half", () => {
		const result = splitNLEClip(sampleEpisode, "clip-cold-open", 4, "clip-cold-open-right");
		const clips = result.episode.tracks[0].clips;
		expect(clips).toHaveLength(6);
		expect(clips[0]).toMatchObject({ id: "clip-cold-open", start: 0, end: 4 });
		expect(clips[1]).toMatchObject({
			id: "clip-cold-open-right",
			start: 4,
			end: 8,
			edit: { sourceIn: 4 },
		});
		expect(clips[2].start).toBe(8);
		expect(result.episode.duration).toBe(sampleEpisode.duration);
	});
	it("carries trim and speed into the right half, and rejects boundary cuts", () => {
		const withEdit = {
			...sampleEpisode,
			tracks: sampleEpisode.tracks.map((track) =>
				track.type === "video"
					? {
							...track,
							clips: track.clips.map((clip) =>
								clip.id === "clip-problem"
									? {
											...clip,
											edit: { ...defaultClipEdit, sourceIn: 0.5, speed: 1.5 },
										}
									: clip,
							),
						}
					: track,
			),
		};
		const result = splitNLEClip(withEdit, "clip-problem", 12, "clip-problem-right");
		expect(result.episode.tracks[0].clips[2]).toMatchObject({
			id: "clip-problem-right",
			start: 12,
			end: 16,
			edit: { sourceIn: 6.5, speed: 1.5 },
		});
		expect(() => splitNLEClip(sampleEpisode, "clip-cold-open", 0, "x")).toThrow("内部");
		expect(() => splitNLEClip(sampleEpisode, "missing", 4, "x")).toThrow("不存在");
	});
	it("snaps only inside the threshold and exposes clip boundaries", () => {
		expect(snapTimelineTime(2.1, [0, 2, 5])).toBe(2);
		expect(snapTimelineTime(3, [0, 2, 5])).toBe(3);
		expect(snapTimelineTime(2.5, [2], 0.01)).toBe(2.5);
		const points = timelineSnapPoints(sampleEpisode, [10]);
		expect(points).toContain(0);
		expect(points).toContain(10);
		expect(points).toContain(8);
		expect(clipAtTime(sampleEpisode, "video", 8)?.id).toBe("clip-problem");
		expect(clipAtTime(sampleEpisode, "video", 0)?.id).toBe("clip-cold-open");
	});
});
