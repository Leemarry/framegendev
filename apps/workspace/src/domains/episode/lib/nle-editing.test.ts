import { describe, expect, it } from "vitest";
import { sampleEpisode } from "./sample";
import {
	addCaptionTrack,
	addNLEClip,
	addVideoTrack,
	applyCaptionStyleToLanguage,
	applyCaptionStyleToTrack,
	clipAtTime,
	defaultClipEdit,
	duplicateCaptionTrack,
	duplicateNLEClip,
	formatFrameTime,
	frameTime,
	moveNLEClip,
	moveNLEClipToTrack,
	nleFadeGain,
	removeNLEClip,
	replaceNLEClip,
	restoreNLEClipSource,
	setCaptionTrackDefaultStyle,
	setCaptionTrackLanguage,
	slideNLEClip,
	snapTimelineTime,
	splitNLEClip,
	timelineSnapPoints,
	trimNLEClip,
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
		expect(validateClipEdit(clip, 8)).toMatchObject({
			brightness: 1,
			contrast: 1,
			saturation: 1,
		});
		expect(() => validateClipEdit({ ...clip, edit: { ...clip.edit, brightness: 2.1 } })).toThrow(
			"有效范围",
		);
		expect(() => validateClipEdit({ ...clip, edit: { ...clip.edit, contrast: 0.05 } })).toThrow(
			"有效范围",
		);
		expect(() => validateClipEdit({ ...clip, edit: { ...clip.edit, temperature: 1.6 } })).toThrow(
			"有效范围",
		);
		expect(() => validateClipEdit({ ...clip, edit: { ...clip.edit, speed: 2 } }, 8)).toThrow(
			"超出素材",
		);
		expect(() => validateClipEdit({ ...clip, end: Number.NaN })).toThrow("有效数字");
		expect(() => validateClipEdit({ ...clip, end: 0 })).toThrow("一帧");
	});
	it("restores a trimmed and sped-up clip to its full source duration", () => {
		const trimmed = replaceNLEClip(
			sampleEpisode,
			"clip-cold-open",
			{
				end: 4,
				edit: { ...defaultClipEdit, sourceIn: 2, speed: 2, volume: 0.5, opacity: 0.6 },
			},
			10,
		);
		const restored = restoreNLEClipSource(trimmed, "clip-cold-open", 10);
		expect(restored.tracks[0].clips[0]).toMatchObject({
			start: 0,
			end: 10,
			edit: { sourceIn: 0, speed: 1, volume: 0.5, opacity: 0.6 },
		});
		expect(restored.tracks[0].clips[1]).toMatchObject({ start: 10, end: 18 });
		expect(() => restoreNLEClipSource(trimmed, "clip-cold-open", 0)).toThrow("原始时长");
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
	it("reorders video clips without leaving gaps and leaves other tracks alone", () => {
		const clips = sampleEpisode.tracks[0].clips;
		const moved = moveNLEClip(sampleEpisode, clips[0].id, 1);
		expect(moved.tracks[0].clips[0].id).toBe(clips[1].id);
		expect(moved.tracks[0].clips[1].id).toBe(clips[0].id);
		expect(moved.tracks[0].clips[0].start).toBe(0);
		expect(moved.tracks[0].clips[0].end).toBe(clips[1].end - clips[1].start);
		expect(moved.tracks[0].clips[1].start).toBe(clips[1].end - clips[1].start);
		expect(moved.tracks[0].clips[1].end).toBe(clips[1].end);
		expect(moved.duration).toBe(sampleEpisode.duration);
		expect(moved.tracks[1]).toBe(sampleEpisode.tracks[1]);
		expect(sampleEpisode.tracks[0].clips[0].id).toBe(clips[0].id);
	});
	it("slides caption clips in time without rippling the video track", () => {
		const moved = slideNLEClip(sampleEpisode, "clip-caption-one", 20);
		const caption = moved.tracks
			.find((track) => track.type === "caption")
			?.clips.find((clip) => clip.id === "clip-caption-one");
		expect(caption).toMatchObject({ start: 20, end: 26 });
		expect(moved.tracks[0].clips[0].start).toBe(sampleEpisode.tracks[0].clips[0].start);
		expect(moved.duration).toBe(sampleEpisode.duration);
	});
	it("trims captions and audio in place without moving the video track", () => {
		const captionStart = trimNLEClip(sampleEpisode, "clip-caption-one", "start", 3);
		const caption = captionStart.tracks
			.find((track) => track.type === "caption")
			?.clips.find((clip) => clip.id === "clip-caption-one");
		expect(caption).toMatchObject({ start: 3, end: 8 });
		expect(captionStart.tracks[0].clips[0].start).toBe(0);

		const captionEnd = trimNLEClip(sampleEpisode, "clip-caption-one", "end", 7);
		expect(
			captionEnd.tracks
				.find((track) => track.type === "caption")
				?.clips.find((clip) => clip.id === "clip-caption-one"),
		).toMatchObject({ start: 2, end: 7 });

		const audio = trimNLEClip(sampleEpisode, "clip-bgm", "start", 2);
		expect(
			audio.tracks
				.find((track) => track.type === "music")
				?.clips.find((clip) => clip.id === "clip-bgm"),
		).toMatchObject({ start: 2, end: 96, edit: { sourceIn: 2 } });
		expect(audio.tracks[0].clips[0].start).toBe(0);
		expect(() => trimNLEClip(sampleEpisode, "clip-cold-open", "end", 4)).toThrow();
	});
	it("adds independent caption tracks and targets the requested track", () => {
		const added = addCaptionTrack(sampleEpisode);
		const captionTracks = added.episode.tracks.filter((track) => track.type === "caption");
		expect(captionTracks).toHaveLength(2);
		expect(captionTracks[1]).toMatchObject({ id: added.trackId, label: "字幕 2", clips: [] });

		const clip = {
			id: "caption-new",
			title: "新字幕",
			content: "Hello",
			start: 1,
			end: 2,
			status: "ready" as const,
		};
		const next = addNLEClip(added.episode, "caption", clip, added.trackId);
		expect(next.tracks.find((track) => track.id === added.trackId)?.clips).toEqual([clip]);
		expect(next.tracks.find((track) => track.id === "track-caption")?.clips).toHaveLength(4);
		expect(addCaptionTrack(added.episode).episode.tracks.at(-1)?.label).toBe("字幕 3");
		expect(() => addNLEClip(added.episode, "caption", clip, "missing")).toThrow();

		const styled = applyCaptionStyleToTrack(sampleEpisode, "track-caption", {
			fontSize: 42,
			color: "#ffffff",
			position: "bottom",
		});
		const inherited = addNLEClip(styled, "caption", { ...clip, id: "caption-inherited" });
		expect(
			inherited.tracks.find((track) => track.id === "track-caption")?.clips.at(-1)?.captionStyle,
		).toEqual({ fontSize: 42, color: "#ffffff", position: "bottom" });

		const defaulted = addCaptionTrack(sampleEpisode, "", { fontSize: 30 });
		const withDefault = addNLEClip(defaulted.episode, "caption", clip, defaulted.trackId);
		const defaultedTrack = withDefault.tracks.find((track) => track.id === defaulted.trackId);
		expect(defaultedTrack?.captionStyle).toEqual({ fontSize: 30 });
		expect(defaultedTrack?.clips[0]?.captionStyle).toEqual({ fontSize: 30 });

		const cleared = setCaptionTrackDefaultStyle(withDefault, defaulted.trackId, undefined);
		expect(
			cleared.tracks.find((track) => track.id === defaulted.trackId)?.captionStyle,
		).toBeUndefined();
	});
	it("moves a caption clip to another caption track while preserving its time", () => {
		const added = addCaptionTrack(sampleEpisode);
		const moved = moveNLEClipToTrack(added.episode, "clip-caption-one", added.trackId);
		expect(
			moved.tracks
				.find((track) => track.id === "track-caption")
				?.clips.some((clip) => clip.id === "clip-caption-one"),
		).toBe(false);
		expect(moved.tracks.find((track) => track.id === added.trackId)?.clips).toEqual([
			expect.objectContaining({ id: "clip-caption-one", start: 2, end: 8 }),
		]);
		expect(moved.tracks[0]?.clips[0]?.start).toBe(0);
		expect(() => moveNLEClipToTrack(sampleEpisode, "clip-caption-one", "track-video")).toThrow();
	});
	it("moves an audio clip between audio tracks while preserving its time", () => {
		const episode = {
			...sampleEpisode,
			tracks: [
				...sampleEpisode.tracks,
				{ id: "track-music-2", type: "music" as const, label: "音乐 2", clips: [] },
			],
		};
		const moved = moveNLEClipToTrack(episode, "clip-vo-hook", "track-music-2", 20);
		expect(
			moved.tracks
				.find((track) => track.id === "track-voiceover")
				?.clips.some((clip) => clip.id === "clip-vo-hook"),
		).toBe(false);
		expect(moved.tracks.find((track) => track.id === "track-music-2")?.clips).toEqual([
			expect.objectContaining({ id: "clip-vo-hook", start: 20, end: 34 }),
		]);
		expect(moved.tracks[0]?.clips[0]?.start).toBe(0);
		expect(() => moveNLEClipToTrack(episode, "clip-vo-hook", "track-caption")).toThrow(
			"仅支持音频",
		);
		expect(() => moveNLEClipToTrack(episode, "clip-cold-open", "track-music-2")).toThrow(
			"视频片段",
		);
	});
	it("adds a sequential video track and moves video clips without changing timing", () => {
		const added = addVideoTrack(sampleEpisode);
		const videoTracks = added.episode.tracks.filter((track) => track.type === "video");
		expect(videoTracks).toHaveLength(2);
		expect(added.episode.tracks.slice(0, 2).map((track) => track.type)).toEqual(["video", "video"]);
		expect(videoTracks[1]).toMatchObject({
			id: added.trackId,
			label: "视频 2",
			clips: [],
		});

		const moved = moveNLEClipToTrack(added.episode, "clip-problem", added.trackId);
		expect(
			moved.tracks
				.find((track) => track.id === "track-video")
				?.clips.some((clip) => clip.id === "clip-problem"),
		).toBe(false);
		expect(moved.tracks.find((track) => track.id === added.trackId)?.clips).toEqual([
			expect.objectContaining({ id: "clip-problem", start: 8, end: 16 }),
		]);
		expect(moved.duration).toBe(sampleEpisode.duration);
		expect(
			addVideoTrack(added.episode)
				.episode.tracks.filter((track) => track.type === "video")
				.at(-1)?.label,
		).toBe("视频 3");
	});
	it("rejects a video move into an occupied interval on the target track", () => {
		const occupied = {
			...sampleEpisode.tracks[0]!.clips[0]!,
			id: "clip-occupied",
			start: 4,
			end: 12,
		};
		const episode = {
			...sampleEpisode,
			tracks: [
				...sampleEpisode.tracks,
				{ id: "track-video-2", type: "video" as const, label: "视频 2", clips: [occupied] },
			],
		};
		expect(() => moveNLEClipToTrack(episode, "clip-cold-open", "track-video-2")).toThrow(
			"目标视频轨在该时间段已有片段",
		);
	});
	it("marks and clears a caption track language", () => {
		const added = addCaptionTrack(sampleEpisode, "英文");
		expect(added.episode.tracks.at(-1)?.language).toBe("英文");
		const marked = setCaptionTrackLanguage(added.episode, added.trackId, "English");
		expect(marked.tracks.at(-1)?.language).toBe("English");
		const cleared = setCaptionTrackLanguage(marked, added.trackId, "");
		expect(cleared.tracks.at(-1)?.language).toBeUndefined();
		expect(() => setCaptionTrackLanguage(sampleEpisode, "track-video", "中文")).toThrow();
	});
	it("duplicates a caption track with independent clips, timing and style", () => {
		const episode = {
			...sampleEpisode,
			tracks: sampleEpisode.tracks.map((track) =>
				track.id === "track-caption"
					? {
							...track,
							language: "中文",
							clips: track.clips.map((clip, index) =>
								index === 0
									? {
											...clip,
											captionStyle: {
												fontSize: 32,
												color: "#ffffff",
												position: "bottom" as const,
											},
										}
									: clip,
							),
						}
					: track,
			),
		};
		const duplicated = duplicateCaptionTrack(episode, "track-caption");
		const source = episode.tracks.find((track) => track.id === "track-caption");
		const copy = duplicated.episode.tracks.find((track) => track.id === duplicated.trackId);
		expect(duplicated.trackId).toBe("track-caption-2");
		expect(copy).toMatchObject({ label: "字幕 2", language: "中文" });
		expect(copy?.clips).toHaveLength(4);
		expect(copy?.clips.map((clip) => clip.id)).toEqual([
			"clip-caption-one-copy",
			"clip-caption-two-copy",
			"clip-caption-three-copy",
			"clip-caption-four-copy",
		]);
		expect(copy?.clips[0]).toMatchObject({
			title: "剧本优先",
			content: "从 Markdown 开始。",
			start: 2,
			end: 8,
			status: "ready",
		});
		expect(copy?.clips[0]?.captionStyle).toEqual(source?.clips[0]?.captionStyle);
		expect(copy?.clips[0]?.captionStyle).not.toBe(source?.clips[0]?.captionStyle);

		const second = duplicateCaptionTrack(duplicated.episode, duplicated.trackId);
		expect(second.trackId).toBe("track-caption-3");
		expect(second.episode.tracks.find((track) => track.id === second.trackId)?.clips[0]?.id).toBe(
			"clip-caption-one-copy-copy",
		);
		expect(() => duplicateCaptionTrack(sampleEpisode, "track-video")).toThrow("仅字幕轨");
		expect(() => duplicateCaptionTrack(sampleEpisode, "missing")).toThrow("轨道不存在");
	});
	it("applies a caption style across tracks with the same language only", () => {
		let episode = setCaptionTrackLanguage(sampleEpisode, "track-caption", "英文");
		const duplicated = duplicateCaptionTrack(episode, "track-caption");
		episode = duplicated.episode;
		const styled = applyCaptionStyleToLanguage(episode, "英文", {
			fontSize: 42,
			color: "#ffffff",
			position: "bottom",
		});
		const englishTracks = styled.tracks.filter((track) => track.type === "caption");
		expect(englishTracks).toHaveLength(2);
		for (const track of englishTracks) {
			expect(
				track.clips.every(
					(clip) => clip.captionStyle?.fontSize === 42 && clip.captionStyle.color === "#ffffff",
				),
			).toBe(true);
		}

		const chineseCopy = duplicateCaptionTrack(styled, "track-caption");
		const chineseEpisode = setCaptionTrackLanguage(
			chineseCopy.episode,
			chineseCopy.trackId,
			"中文",
		);
		const restyled = applyCaptionStyleToLanguage(chineseEpisode, "英文", { fontSize: 30 });
		const englishTracksAfter = restyled.tracks.filter(
			(track) => track.type === "caption" && track.language === "英文",
		);
		expect(
			englishTracksAfter.every((track) =>
				track.clips.every((clip) => clip.captionStyle?.fontSize === 30),
			),
		).toBe(true);
		const chineseTrack = restyled.tracks.find((track) => track.id === chineseCopy.trackId);
		expect(chineseTrack?.clips.every((clip) => clip.captionStyle?.fontSize === 42)).toBe(true);
		expect(() => applyCaptionStyleToLanguage(episode, " ", { fontSize: 30 })).toThrow(
			"请先设置字幕轨语言",
		);
	});
	it("ripple-deletes a video clip and leaves non-video clips untouched", () => {
		const removed = removeNLEClip(sampleEpisode, "clip-problem");
		const video = removed.tracks.find((track) => track.id === "track-video");
		expect(video?.clips.map((clip) => clip.id)).toEqual([
			"clip-cold-open",
			"clip-agent-pass",
			"clip-timeline",
			"clip-export",
		]);
		for (let index = 1; index < (video?.clips.length ?? 0); index += 1) {
			expect(video?.clips[index]?.start).toBe(video?.clips[index - 1]?.end);
		}
		expect(video?.clips[1]).toMatchObject({ start: 8, end: 30 });
		expect(removed.duration).toBe(88);
		expect(removed.tracks.find((track) => track.id === "track-caption")?.clips[0]).toMatchObject({
			start: 2,
			end: 8,
		});
		expect(() => removeNLEClip(sampleEpisode, "missing-clip")).toThrow();
	});
	it("duplicates video clips with ripple and appends caption copies without moving video", () => {
		const duplicated = duplicateNLEClip(sampleEpisode, "clip-problem");
		expect(duplicated.newId).toBe("clip-problem-copy");
		const video = duplicated.episode.tracks.find((track) => track.id === "track-video");
		expect(video?.clips.map((clip) => clip.id)).toEqual([
			"clip-cold-open",
			"clip-problem",
			"clip-problem-copy",
			"clip-agent-pass",
			"clip-timeline",
			"clip-export",
		]);
		expect(video?.clips[2]).toMatchObject({ start: 16, end: 24, title: "问题铺垫 副本" });
		expect(video?.clips[3]?.start).toBe(24);
		expect(duplicated.episode.duration).toBe(104);
		expect(sampleEpisode.tracks[0]?.clips).toHaveLength(5);

		const captionTrack = sampleEpisode.tracks.find((track) => track.type === "caption");
		const firstCaption = captionTrack?.clips[0];
		if (!firstCaption) throw new Error("missing sample caption");
		const captionCopy = duplicateNLEClip(sampleEpisode, firstCaption.id);
		const copiedCaption = captionCopy.episode.tracks
			.find((track) => track.type === "caption")
			?.clips.find((clip) => clip.id === captionCopy.newId);
		expect(copiedCaption).toMatchObject({
			start: firstCaption.end,
			end: firstCaption.end + (firstCaption.end - firstCaption.start),
			title: `${firstCaption.title} 副本`,
		});
		expect(captionCopy.episode.tracks.find((track) => track.type === "video")?.clips).toEqual(
			sampleEpisode.tracks.find((track) => track.type === "video")?.clips,
		);
		expect(duplicateNLEClip(duplicated.episode, "clip-problem").newId).toBe("clip-problem-copy-2");
	});
	it("clamps fade gain and rejects fades longer than the clip", () => {
		expect(nleFadeGain(1, 0, 10, 2, 2)).toBe(0);
		expect(nleFadeGain(1, 1, 10, 2, 2)).toBe(0.5);
		expect(nleFadeGain(1, 5, 10, 2, 2)).toBe(1);
		expect(nleFadeGain(1, 9, 10, 2, 2)).toBe(0.5);
		const video = sampleEpisode.tracks.find((track) => track.id === "track-video")?.clips[0];
		if (!video) throw new Error("missing sample video");
		expect(
			validateClipEdit({ ...video, edit: { ...defaultClipEdit, fadeIn: 4, fadeOut: 4 } }),
		).toMatchObject({ fadeIn: 4, fadeOut: 4 });
		expect(() =>
			validateClipEdit({ ...video, edit: { ...defaultClipEdit, fadeIn: 5, fadeOut: 4 } }),
		).toThrow();
	});
});
