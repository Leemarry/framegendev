import { act, cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleEpisode } from "@/domains/episode/lib/sample";
import { defaultClipEdit } from "@/domains/episode/lib/nle-editing";
import { completeCaptionTranslation } from "@/domains/episode/api/caption-translation";
import { completeEpisodeText } from "@/domains/episode/api/text-completion";
import { EpisodeNLEWorkbench } from "./EpisodeNLEWorkbench";

vi.mock("@/domains/episode/api/caption-translation", () => ({
	completeCaptionTranslation: vi.fn(),
}));
vi.mock("@/domains/episode/api/text-completion", () => ({
	completeEpisodeText: vi.fn(),
}));

function dramiCaptionEpisode() {
	const videoTrack = sampleEpisode.tracks.find((track) => track.type === "video");
	if (!videoTrack) throw new Error("missing sample video track");
	return {
		...sampleEpisode,
		tracks: [
			videoTrack,
			{
				id: "caption",
				type: "caption" as const,
				label: "字幕",
				clips: [
					{
						id: "cap-1",
						title: "字幕 1",
						start: 0,
						end: 2,
						content: "第一句",
						status: "ready" as const,
						captionStyle: { fontSize: 40, color: "#ffffff" },
					},
					{
						id: "cap-2",
						title: "字幕 2",
						start: 2.2,
						end: 4,
						content: "第二句",
						status: "ready" as const,
						captionStyle: { fontSize: 48, color: "#ffcc00" },
					},
					{
						id: "cap-empty",
						title: "空字幕",
						start: 4.5,
						end: 5,
						content: "   ",
						status: "ready" as const,
					},
				],
			},
		],
	};
}

afterEach(() => {
	cleanup();
	window.localStorage.clear();
	vi.restoreAllMocks();
	vi.mocked(completeCaptionTranslation).mockReset();
	vi.mocked(completeEpisodeText).mockReset();
});

describe("EpisodeNLEWorkbench", () => {
	it("adds a second video track from the timeline toolbar", () => {
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId=""
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "新增视频轨" }));
		expect(document.querySelectorAll('[data-nle-track-type="video"]')).toHaveLength(2);
		expect(screen.getByText("视频 2")).toBeTruthy();
	});
	it("adds a valid caption when a legacy planned asset starts beyond the edited duration", () => {
		render(
			<EpisodeNLEWorkbench
				episode={{
					...sampleEpisode,
					duration: 1.7,
					tracks: [
						{
							id: "assets",
							type: "asset",
							label: "素材",
							clips: [
								{
									id: "planned",
									title: "计划",
									content: "",
									start: 24,
									end: 30,
									status: "draft",
								},
							],
						},
					],
				}}
				assets={[]}
				selectedClipId="planned"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "字幕" }));
		fireEvent.click(screen.getByRole("button", { name: "添加字幕" }));
		expect(Number((screen.getByLabelText("开始（秒）") as HTMLInputElement).value)).toBeCloseTo(
			50 / 30,
		);
		expect(Number((screen.getByLabelText("结束（秒）") as HTMLInputElement).value)).toBe(1.7);
	});
	it("reads native duration before inserting an audio asset with unknown API duration", () => {
		const { container } = render(
			<EpisodeNLEWorkbench
				episode={{ ...sampleEpisode, tracks: [sampleEpisode.tracks[0]] }}
				assets={[
					{
						id: "audio",
						kind: "audio",
						filename: "actual.wav",
						mimeType: "audio/wav",
						sizeBytes: 100,
						url: "/actual.wav",
						createdAt: "",
						updatedAt: "",
					},
				]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "音频" }));
		fireEvent.click(screen.getByRole("button", { name: "actual.wav" }));
		expect(screen.getByRole("button", { name: "添加到音轨" })).toBeDisabled();
		const audio = container.ownerDocument.querySelector("audio");
		if (!audio) throw new Error("missing audio preview");
		Object.defineProperty(audio, "duration", { value: 8 });
		fireEvent.loadedMetadata(audio);
		expect(screen.getByRole("button", { name: "添加到音轨" })).not.toBeDisabled();
	});
	it("delegates batch storyboard export when ready videos exist", async () => {
		let resolveExport!: () => void;
		const onExportAllStoryboards = vi.fn(
			() =>
				new Promise<void>((resolve) => {
					resolveExport = resolve;
				}),
		);
		const onExportAllStoryboardsZip = vi.fn().mockResolvedValue(undefined);
		const episode = {
			...sampleEpisode,
			tracks: sampleEpisode.tracks.map((track) =>
				track.type === "video"
					? {
							...track,
							clips: track.clips.map((clip, index) =>
								index === 0 ? { ...clip, videoUrl: "/api/v1/media-assets/demo/content" } : clip,
							),
						}
					: track,
			),
		};
		render(
			<EpisodeNLEWorkbench
				episode={episode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onExportAllStoryboards={onExportAllStoryboards}
				onExportAllStoryboardsZip={onExportAllStoryboardsZip}
				exportAllProgress={{ current: 1, total: 3 }}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "导出全部分镜" }));
		await waitFor(() => expect(onExportAllStoryboards).toHaveBeenCalledTimes(1));
		expect(screen.getByRole("button", { name: "导出中 1/3" })).toBeTruthy();
		resolveExport();
		await waitFor(() => expect(screen.getByRole("button", { name: "导出全部分镜" })).toBeTruthy());
		fireEvent.click(screen.getByRole("button", { name: "打包分镜 ZIP" }));
		await waitFor(() => expect(onExportAllStoryboardsZip).toHaveBeenCalledTimes(1));
	});
	it("ripple-deletes a video clip without leaving a gap", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "删除片段" }));
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0]?.[0] as typeof sampleEpisode;
		const video = saved.tracks.find((track) => track.id === "track-video");
		expect(video?.clips.map((clip) => clip.id)).toEqual([
			"clip-problem",
			"clip-agent-pass",
			"clip-timeline",
			"clip-export",
		]);
		expect(video?.clips[0]?.start).toBe(0);
		for (let index = 1; index < (video?.clips.length ?? 0); index += 1) {
			expect(video?.clips[index]?.start).toBe(video?.clips[index - 1]?.end);
		}
	});
	it("duplicates a selected video clip and saves a contiguous timeline", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "创建副本" }));
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0]?.[0] as typeof sampleEpisode;
		const video = saved.tracks.find((track) => track.id === "track-video");
		expect(video?.clips.map((clip) => clip.id).slice(0, 3)).toEqual([
			"clip-cold-open",
			"clip-cold-open-copy",
			"clip-problem",
		]);
		expect(video?.clips[1]).toMatchObject({ start: 8, end: 16, title: "冷开场 副本" });
		for (let index = 1; index < (video?.clips.length ?? 0); index += 1) {
			expect(video?.clips[index]?.start).toBe(video?.clips[index - 1]?.end);
		}
	});
	it("applies audio fade in and fade out to a selected audio clip", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-bgm"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.change(screen.getByLabelText("淡入（秒）"), { target: { value: "2" } });
		fireEvent.change(screen.getByLabelText("淡出（秒）"), { target: { value: "3" } });
		fireEvent.click(screen.getByRole("button", { name: "应用参数" }));
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0]?.[0] as typeof sampleEpisode;
		const music = saved.tracks.find((track) => track.id === "track-music")?.clips[0];
		expect(music?.edit).toMatchObject({ fadeIn: 2, fadeOut: 3 });
	});
	it("drags audio and video fade handles on the timeline", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-bgm"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		const clipButton = screen.getByRole("button", { name: "音乐：低频脉冲铺底" });
		const track = document.querySelector<HTMLElement>('[data-nle-track-id="track-music"]');
		const fadeInHandle = clipButton.querySelector<HTMLElement>('[data-nle-fade="in"]');
		if (!track || !fadeInHandle) throw new Error("missing audio fade handle");
		Object.defineProperty(track, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		fireEvent.pointerDown(fadeInHandle, { button: 0, clientX: 0, clientY: 10, pointerId: 7 });
		fireEvent.pointerMove(clipButton, { clientX: 100, clientY: 10, pointerId: 7 });
		fireEvent.pointerUp(clipButton, { clientX: 100, clientY: 10, pointerId: 7 });
		const fadeOutHandle = clipButton.querySelector<HTMLElement>('[data-nle-fade="out"]');
		if (!fadeOutHandle) throw new Error("missing audio fade-out handle");
		fireEvent.pointerDown(fadeOutHandle, { button: 0, clientX: 800, clientY: 10, pointerId: 8 });
		fireEvent.pointerMove(clipButton, { clientX: 700, clientY: 10, pointerId: 8 });
		fireEvent.pointerUp(clipButton, { clientX: 700, clientY: 10, pointerId: 8 });
		const videoButton = screen.getByRole("button", { name: "视频：冷开场" });
		const videoTrack = document.querySelector<HTMLElement>('[data-nle-track-id="track-video"]');
		const videoFadeInHandle = videoButton.querySelector<HTMLElement>('[data-nle-fade="in"]');
		if (!videoTrack || !videoFadeInHandle) throw new Error("missing video fade handle");
		Object.defineProperty(videoTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		fireEvent.pointerDown(videoFadeInHandle, {
			button: 0,
			clientX: 0,
			clientY: 10,
			pointerId: 9,
		});
		fireEvent.pointerMove(videoButton, { clientX: 25, clientY: 10, pointerId: 9 });
		fireEvent.pointerUp(videoButton, { clientX: 25, clientY: 10, pointerId: 9 });
		const videoFadeOutHandle = videoButton.querySelector<HTMLElement>('[data-nle-fade="out"]');
		if (!videoFadeOutHandle) throw new Error("missing video fade-out handle");
		fireEvent.pointerDown(videoFadeOutHandle, {
			button: 0,
			clientX: 800,
			clientY: 10,
			pointerId: 10,
		});
		fireEvent.pointerMove(videoButton, { clientX: 775, clientY: 10, pointerId: 10 });
		fireEvent.pointerUp(videoButton, { clientX: 775, clientY: 10, pointerId: 10 });
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0]?.[0] as typeof sampleEpisode;
		const music = saved.tracks.find((track) => track.id === "track-music")?.clips[0];
		expect(music?.edit).toMatchObject({ fadeIn: 12, fadeOut: 12 });
		const video = saved.tracks
			.find((track) => track.id === "track-video")
			?.clips.find((clip) => clip.id === "clip-cold-open");
		expect(video?.edit).toMatchObject({ fadeIn: 3, fadeOut: 3 });
	});
	it("zooms the timeline with buttons and the range control", () => {
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-bgm"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		const zoom = screen.getByLabelText("时间轴缩放") as HTMLInputElement;
		expect(zoom.value).toBe("1");
		fireEvent.click(screen.getByRole("button", { name: "放大时间轴" }));
		expect(zoom.value).toBe("1.25");
		fireEvent.change(zoom, { target: { value: "3" } });
		expect(zoom.value).toBe("3");
		fireEvent.click(screen.getByRole("button", { name: "缩小时间轴" }));
		expect(zoom.value).toBe("2.75");
		expect(screen.getByText("275%")).toBeTruthy();
		const timeline = screen.getByLabelText("剪辑时间轴");
		Object.defineProperty(timeline, "clientWidth", { configurable: true, value: 1000 });
		Object.defineProperty(timeline, "scrollLeft", {
			configurable: true,
			writable: true,
			value: 200,
		});
		Object.defineProperty(timeline, "getBoundingClientRect", {
			configurable: true,
			value: () => ({
				left: 0,
				right: 1000,
				top: 0,
				bottom: 500,
				width: 1000,
				height: 500,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		fireEvent.click(screen.getByRole("button", { name: "放大时间轴" }));
		expect(zoom.value).toBe("3");
		expect(timeline.scrollLeft).toBe(254);
		fireEvent.change(zoom, { target: { value: "2.75" } });
		expect(timeline.scrollLeft).toBe(200);
		fireEvent.wheel(timeline, { deltaY: -100, ctrlKey: true, clientX: 500 });
		expect(zoom.value).toBe("2.85");
		expect(timeline.scrollLeft).toBe(221);
		fireEvent.wheel(timeline, { deltaY: 100, ctrlKey: true, clientX: 500 });
		expect(zoom.value).toBe("2.75");
		expect(window.localStorage.getItem("nle-timeline-zoom.v1")).toBe("2.75");
		cleanup();
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-bgm"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		expect((screen.getByLabelText("时间轴缩放") as HTMLInputElement).value).toBe("2.75");
	});
	it("restores a trimmed video clip to its full source duration", async () => {
		const videoTrack = sampleEpisode.tracks.find((track) => track.type === "video");
		if (!videoTrack) throw new Error("missing sample video track");
		const first = videoTrack.clips[0];
		const second = videoTrack.clips[1];
		const episode = {
			...sampleEpisode,
			tracks: [
				{
					...videoTrack,
					clips: [
						{
							...first,
							id: "clip-trimmed",
							start: 0,
							end: 4,
							videoUrl: "/clip.mp4",
							edit: { ...defaultClipEdit, sourceIn: 2, speed: 2, volume: 1 },
						},
						{
							...second,
							start: 4,
							end: 12,
						},
					],
				},
			],
		};
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={episode}
				assets={[
					{
						id: "asset-clip",
						kind: "video",
						filename: "clip.mp4",
						mimeType: "video/mp4",
						sizeBytes: 100,
						url: "/clip.mp4",
						durationSeconds: 10,
						createdAt: "",
						updatedAt: "",
					},
				]}
				selectedClipId="clip-trimmed"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "恢复原始时长" }));
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
		const saved = onSave.mock.calls[0]?.[0] as typeof episode;
		expect(saved.tracks[0].clips[0]).toMatchObject({
			start: 0,
			end: 10,
			edit: { sourceIn: 0, speed: 1 },
		});
		expect(saved.tracks[0].clips[1]).toMatchObject({ start: 10, end: 18 });
	});
	it("snaps a right-trimmed video clip back to its original duration", async () => {
		const videoTrack = sampleEpisode.tracks.find((track) => track.type === "video");
		if (!videoTrack) throw new Error("missing sample video track");
		const first = videoTrack.clips[0];
		const episode = {
			...sampleEpisode,
			duration: 8,
			tracks: [{ ...videoTrack, clips: [{ ...first, videoUrl: "/clip.mp4" }] }],
		};
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={episode}
				assets={[
					{
						id: "asset-clip",
						kind: "video",
						filename: "clip.mp4",
						mimeType: "video/mp4",
						sizeBytes: 100,
						url: "/clip.mp4",
						durationSeconds: 10,
						createdAt: "",
						updatedAt: "",
					},
				]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		const videoTrackElement = document.querySelector(".nle-track-clips");
		if (!(videoTrackElement instanceof HTMLElement)) throw new Error("missing video track");
		Object.defineProperty(videoTrackElement, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		const firstButton = within(videoTrackElement).getAllByRole("button")[0];
		const handle = firstButton.querySelector('[data-nle-trim="end"]');
		if (!(handle instanceof HTMLElement)) throw new Error("missing trim handle");
		fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 8 });
		fireEvent.pointerMove(firstButton, { clientX: 298, pointerId: 8 });
		expect(document.querySelector(".nle-snap-guide")).not.toBeNull();
		fireEvent.pointerUp(firstButton, { clientX: 298, pointerId: 8 });
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
		const saved = onSave.mock.calls[0]?.[0] as typeof episode;
		expect(saved.tracks[0].clips[0]).toMatchObject({ start: 0, end: 10 });
		expect(saved.duration).toBe(10);
	});
	it("supports keyboard shortcuts for editing and playback", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		const play = vi
			.spyOn(HTMLMediaElement.prototype, "play")
			.mockImplementation(() => Promise.resolve());
		const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
		const videoTrack = sampleEpisode.tracks.find((track) => track.type === "video");
		if (!videoTrack) throw new Error("missing sample video track");
		const keyboardEpisode = {
			...sampleEpisode,
			tracks: sampleEpisode.tracks.map((track) =>
				track.type === "video"
					? {
							...track,
							clips: track.clips.map((clip) => ({
								...clip,
								status: "ready" as const,
								videoUrl: "/clip.mp4",
							})),
						}
					: track,
			),
		};
		render(
			<EpisodeNLEWorkbench
				episode={keyboardEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		const saveButton = screen.getByRole("button", { name: "保存草稿" });
		const saveAndWait = async (count: number) => {
			fireEvent.click(saveButton);
			await waitFor(() => expect(onSave).toHaveBeenCalledTimes(count));
			await waitFor(() => expect(screen.queryByText("保存中")).toBeNull());
		};
		fireEvent.keyDown(document.body, { key: "d", ctrlKey: true });
		await saveAndWait(1);
		const duplicated = onSave.mock.calls[0]?.[0] as typeof sampleEpisode;
		expect(
			duplicated.tracks
				.find((track) => track.id === "track-video")
				?.clips.some((clip) => clip.id === "clip-cold-open-copy"),
		).toBe(true);

		fireEvent.keyDown(document.body, { key: "Delete" });
		await saveAndWait(2);
		const deleted = onSave.mock.calls[1]?.[0] as typeof sampleEpisode;
		expect(
			deleted.tracks
				.find((track) => track.id === "track-video")
				?.clips.some((clip) => clip.id === "clip-cold-open-copy"),
		).toBe(false);

		fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
		await saveAndWait(3);
		const restored = onSave.mock.calls[2]?.[0] as typeof sampleEpisode;
		expect(
			restored.tracks
				.find((track) => track.id === "track-video")
				?.clips.some((clip) => clip.id === "clip-cold-open-copy"),
		).toBe(true);

		fireEvent.keyDown(document.body, { key: "z", ctrlKey: true, shiftKey: true });
		await saveAndWait(4);
		const redone = onSave.mock.calls[3]?.[0] as typeof sampleEpisode;
		expect(
			redone.tracks
				.find((track) => track.id === "track-video")
				?.clips.some((clip) => clip.id === "clip-cold-open-copy"),
		).toBe(false);
		fireEvent.keyDown(document.body, { key: " ", code: "Space" });
		await waitFor(() => expect(screen.getByRole("button", { name: "暂停时间轴" })).toBeTruthy());
		fireEvent.keyDown(document.body, { key: " ", code: "Space" });
		await waitFor(() => expect(screen.getByRole("button", { name: "播放时间轴" })).toBeTruthy());
		fireEvent.keyDown(document.body, { key: "ArrowRight" });
		expect(screen.getAllByText(/00:00:00:01/).length).toBeGreaterThan(0);
		play.mockRestore();
		pause.mockRestore();
	});
	it("generates a local Drami plan and applies a caption proposal", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		const episode = dramiCaptionEpisode();
		render(
			<EpisodeNLEWorkbench
				episode={episode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "生成剪辑方案" }));
		expect(screen.getByText("统一字幕样式")).toBeTruthy();
		expect(screen.getByText("删除空字幕")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "应用删除空字幕" }));
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
		const saved = onSave.mock.calls[0]?.[0] as typeof episode;
		expect(saved.tracks.find((track) => track.type === "caption")?.clips).toHaveLength(2);

		fireEvent.click(screen.getByRole("button", { name: "取消应用删除空字幕" }));
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
		const reverted = onSave.mock.calls[1]?.[0] as typeof episode;
		expect(reverted.tracks.find((track) => track.type === "caption")?.clips).toHaveLength(3);
	});
	it("lets the model filter and order local Drami proposals", async () => {
		vi.mocked(completeEpisodeText).mockResolvedValue(
			JSON.stringify({
				summary: "先删除空字幕，再统一字幕样式",
				proposals: [
					{ id: "remove-empty-captions", reason: "空字幕没有信息量" },
					{ id: "unify-caption-style", reason: "统一后便于阅读" },
				],
			}),
		);
		const episode = dramiCaptionEpisode();
		render(
			<EpisodeNLEWorkbench
				episode={episode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.change(screen.getByLabelText("Drami 剪辑指令"), {
			target: { value: "把字幕整理干净" },
		});
		fireEvent.click(screen.getByRole("button", { name: "生成剪辑方案" }));
		await waitFor(() => expect(screen.getByText("模型筛选")).toBeTruthy());
		const plan = screen.getByRole("region", { name: "剪辑方案" });
		expect(
			within(plan)
				.getAllByRole("group")
				.map((group) => group.getAttribute("aria-label")),
		).toEqual(["删除空字幕", "统一字幕样式"]);
		expect(within(plan).getByText("先删除空字幕，再统一字幕样式")).toBeTruthy();
		expect(within(plan).getByText("空字幕没有信息量")).toBeTruthy();
		expect(within(plan).getByText("统一后便于阅读")).toBeTruthy();
		expect(completeEpisodeText).toHaveBeenCalledTimes(1);
		const [prompt, systemInstruction] = vi.mocked(completeEpisodeText).mock.calls[0] ?? [];
		expect(prompt).toContain("用户指令：把字幕整理干净");
		expect(prompt).toContain("id=remove-empty-captions");
		expect(systemInstruction).toContain("只能使用候选中的 id");
	});
	it("keeps the local Drami plan when the model is unavailable", async () => {
		vi.mocked(completeEpisodeText).mockRejectedValue(new Error("model unavailable"));
		render(
			<EpisodeNLEWorkbench
				episode={dramiCaptionEpisode()}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.change(screen.getByLabelText("Drami 剪辑指令"), {
			target: { value: "把字幕整理干净" },
		});
		fireEvent.click(screen.getByRole("button", { name: "生成剪辑方案" }));
		await waitFor(() =>
			expect(screen.getByText("模型未返回可用方案，已保留本地规则方案")).toBeTruthy(),
		);
		expect(screen.getByText("本地规则")).toBeTruthy();
		expect(screen.getByText("统一字幕样式")).toBeTruthy();
		expect(screen.queryByText("删除空字幕")).toBeNull();
	});
	it("switches asset view, filters assets and previews them full screen", () => {
		render(
			<EpisodeNLEWorkbench
				episode={{ ...sampleEpisode, tracks: [sampleEpisode.tracks[0]] }}
				assets={[
					{
						id: "audio",
						kind: "audio",
						filename: "actual.wav",
						mimeType: "audio/wav",
						sizeBytes: 100,
						url: "/actual.wav",
						createdAt: "",
						updatedAt: "",
					},
					{
						id: "audio-2",
						kind: "audio",
						filename: "other.wav",
						mimeType: "audio/wav",
						sizeBytes: 100,
						url: "/other.wav",
						createdAt: "",
						updatedAt: "",
					},
					{
						id: "image",
						kind: "image" as const,
						filename: "still.png",
						mimeType: "image/png",
						sizeBytes: 100,
						url: "/still.png",
						createdAt: "",
						updatedAt: "",
					},
				]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "音频" }));
		fireEvent.click(screen.getByRole("button", { name: "列表视图" }));
		expect(document.querySelector(".nle-bin-items")?.classList.contains("nle-bin-list")).toBe(true);
		fireEvent.change(screen.getByLabelText("筛选素材"), { target: { value: "used" } });
		expect(screen.queryByRole("button", { name: "actual.wav" })).toBeNull();
		fireEvent.change(screen.getByLabelText("筛选素材"), { target: { value: "unused" } });
		fireEvent.click(screen.getByRole("button", { name: "actual.wav" }));
		fireEvent.click(screen.getByRole("button", { name: "全屏预览" }));
		const preview = screen.getByRole("dialog", { name: "素材全屏预览" });
		expect(preview).toBeTruthy();
		expect(screen.getByText("1 / 2")).toBeTruthy();
		fireEvent.keyDown(window, { key: "ArrowRight" });
		expect(screen.getByText("2 / 2")).toBeTruthy();
		expect(preview.textContent).toContain("other.wav");
		fireEvent.keyDown(window, { key: " " });
		expect(screen.queryByRole("dialog", { name: "素材全屏预览" })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "全屏预览" }));
		fireEvent.keyDown(document, { key: "Escape" });
		expect(screen.queryByRole("dialog", { name: "素材全屏预览" })).toBeNull();
		expect(screen.getByText("剪辑工作台")).toBeTruthy();
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "素材" }));
		fireEvent.click(screen.getByRole("button", { name: "still.png" }));
		fireEvent.click(screen.getByRole("button", { name: "全屏预览" }));
		const imagePreview = screen.getByRole("dialog", { name: "素材全屏预览" });
		expect(within(imagePreview).getByText("100%")).toBeTruthy();
		fireEvent.click(within(imagePreview).getByRole("button", { name: "放大预览" }));
		expect(within(imagePreview).getByText("125%")).toBeTruthy();
		fireEvent.click(within(imagePreview).getByRole("button", { name: "原始尺寸" }));
		expect(
			within(imagePreview).getByRole("button", { name: "原始尺寸" }).getAttribute("aria-pressed"),
		).toBe("true");
		fireEvent.click(within(imagePreview).getByRole("button", { name: "适应窗口" }));
		expect(within(imagePreview).getByText("100%")).toBeTruthy();
		const download = within(imagePreview).getByRole("link", { name: "下载当前素材" });
		expect(download.getAttribute("href")).toBe("/still.png");
		expect(download.getAttribute("download")).toBe("still.png");
	});
	it("filters assets by kind, source, rating, favorite and folder", () => {
		const asset = (
			id: string,
			kind: "video" | "image",
			source: "upload" | "generation",
			extra: { rating?: number; favorite?: boolean; folderId?: string } = {},
		) => ({
			id,
			kind,
			filename: `${id}.${kind === "video" ? "mp4" : "png"}`,
			mimeType: kind === "video" ? "video/mp4" : "image/png",
			sizeBytes: 100,
			url: `/${id}`,
			source,
			...extra,
			createdAt: "",
			updatedAt: "",
		});
		render(
			<EpisodeNLEWorkbench
				episode={{ ...sampleEpisode, tracks: [sampleEpisode.tracks[0]] }}
				assets={[
					asset("local-video", "video", "upload", { rating: 4, folderId: "folder-a" }),
					asset("generated-image", "image", "generation", {
						rating: 5,
						favorite: true,
						folderId: "folder-b",
					}),
					asset("generated-video", "video", "generation", { rating: 2 }),
				]}
				folders={[
					{
						id: "folder-a",
						projectId: "project-a",
						parentId: "",
						name: "角色",
						createdAt: "",
						updatedAt: "",
					},
					{
						id: "folder-b",
						projectId: "project-a",
						parentId: "folder-a",
						name: "主角",
						createdAt: "",
						updatedAt: "",
					},
				]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "素材" }));
		fireEvent.change(screen.getByLabelText("筛选素材类型"), { target: { value: "video" } });
		expect(screen.queryByRole("button", { name: "generated-image.png" })).toBeNull();
		expect(screen.getByRole("button", { name: "local-video.mp4" })).toBeTruthy();
		fireEvent.change(screen.getByLabelText("筛选素材来源"), {
			target: { value: "generation" },
		});
		expect(screen.queryByRole("button", { name: "local-video.mp4" })).toBeNull();
		expect(screen.getByRole("button", { name: "generated-video.mp4" })).toBeTruthy();
		fireEvent.change(screen.getByLabelText("筛选素材来源"), { target: { value: "upload" } });
		expect(screen.getByRole("button", { name: "local-video.mp4" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "generated-video.mp4" })).toBeNull();
		fireEvent.change(screen.getByLabelText("筛选素材来源"), { target: { value: "all" } });
		fireEvent.change(screen.getByLabelText("筛选素材类型"), { target: { value: "all" } });
		fireEvent.change(screen.getByLabelText("筛选素材评分"), { target: { value: "4" } });
		expect(screen.getByRole("button", { name: "local-video.mp4" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "generated-image.png" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "generated-video.mp4" })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "仅看收藏" }));
		expect(screen.getByRole("button", { name: "generated-image.png" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "local-video.mp4" })).toBeNull();
		fireEvent.change(screen.getByLabelText("筛选素材评分"), { target: { value: "all" } });
		fireEvent.click(screen.getByRole("button", { name: "仅看收藏" }));
		fireEvent.change(screen.getByLabelText("筛选素材文件夹"), { target: { value: "folder-b" } });
		expect(screen.getByRole("button", { name: "generated-image.png" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "local-video.mp4" })).toBeNull();
		expect(screen.queryByRole("button", { name: "generated-video.mp4" })).toBeNull();
		fireEvent.change(screen.getByLabelText("筛选素材文件夹"), { target: { value: "root" } });
		expect(screen.getByRole("button", { name: "generated-video.mp4" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "generated-image.png" })).toBeNull();
	});
	it("filters assets across projects with each project's folders", () => {
		const onRetryAllFolders = vi.fn();
		const currentAsset = {
			id: "current-asset",
			kind: "image" as const,
			filename: "current.png",
			mimeType: "image/png",
			sizeBytes: 100,
			url: "/current.png",
			projectId: "project-a",
			folderId: "folder-a",
			createdAt: "",
			updatedAt: "",
		};
		const otherAsset = {
			id: "other-asset",
			kind: "image" as const,
			filename: "other.png",
			mimeType: "image/png",
			sizeBytes: 100,
			url: "/other.png",
			projectId: "project-b",
			folderId: "folder-b",
			createdAt: "",
			updatedAt: "",
		};
		render(
			<EpisodeNLEWorkbench
				episode={{ ...sampleEpisode, tracks: [sampleEpisode.tracks[0]] }}
				assets={[currentAsset]}
				allAssets={[currentAsset, otherAsset]}
				assetProjects={[
					{ id: "project-a", name: "项目甲" },
					{ id: "project-b", name: "项目乙" },
				]}
				folders={[
					{
						id: "folder-a",
						projectId: "project-a",
						parentId: "",
						name: "角色",
						createdAt: "",
						updatedAt: "",
					},
				]}
				allFolders={[
					{
						id: "folder-a",
						projectId: "project-a",
						parentId: "",
						name: "角色",
						createdAt: "",
						updatedAt: "",
					},
					{
						id: "folder-b",
						projectId: "project-b",
						parentId: "",
						name: "场景",
						createdAt: "",
						updatedAt: "",
					},
				]}
				allFoldersFailures={[{ projectId: "project-c", projectName: "项目丙" }]}
				onRetryAllFolders={onRetryAllFolders}
				projectId="project-a"
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "素材" }));
		expect(screen.getByRole("button", { name: "current.png" })).toBeTruthy();
		expect(screen.getByText(/部分文件夹未加载（1）：\s*项目丙/)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "重试加载文件夹" }));
		expect(onRetryAllFolders).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole("button", { name: "other.png" })).toBeNull();

		fireEvent.change(screen.getByLabelText("筛选素材项目"), { target: { value: "project-b" } });
		expect(screen.getByRole("button", { name: "other.png" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "current.png" })).toBeNull();
		fireEvent.change(screen.getByLabelText("筛选素材文件夹"), { target: { value: "folder-b" } });
		expect(screen.getByRole("button", { name: "other.png" })).toBeTruthy();
		fireEvent.change(screen.getByLabelText("筛选素材文件夹"), { target: { value: "root" } });
		expect(screen.queryByRole("button", { name: "other.png" })).toBeNull();

		fireEvent.change(screen.getByLabelText("筛选素材项目"), { target: { value: "all" } });
		expect(screen.getByRole("button", { name: "current.png" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "other.png" })).toBeTruthy();
		fireEvent.change(screen.getByLabelText("筛选素材文件夹"), { target: { value: "folder-a" } });
		expect(screen.getByRole("button", { name: "current.png" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "other.png" })).toBeNull();
		fireEvent.change(screen.getByLabelText("筛选素材文件夹"), { target: { value: "folder-b" } });
		expect(screen.queryByRole("button", { name: "current.png" })).toBeNull();
		expect(screen.getByRole("button", { name: "other.png" })).toBeTruthy();
	});
	it("keeps edits on save failure, supports undo redo and canceling discard", async () => {
		const onSave = vi
			.fn()
			.mockRejectedValueOnce({ message: "disk unavailable" })
			.mockResolvedValue(undefined);
		const onClose = vi.fn();
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={onClose}
				onSave={onSave}
			/>,
		);
		fireEvent.change(screen.getByLabelText("时长（秒）"), { target: { value: "1.7" } });
		fireEvent.change(screen.getByLabelText("亮度"), { target: { value: "0.8" } });
		fireEvent.change(screen.getByLabelText("对比度"), { target: { value: "1.2" } });
		fireEvent.change(screen.getByLabelText("饱和度"), { target: { value: "0.5" } });
		fireEvent.change(screen.getByLabelText("色温（冷↔暖）"), { target: { value: "1.2" } });
		fireEvent.click(screen.getByRole("button", { name: "应用参数" }));
		fireEvent.click(screen.getByRole("button", { name: "撤销" }));
		expect((screen.getByLabelText("时长（秒）") as HTMLInputElement).value).toBe("8");
		fireEvent.click(screen.getByRole("button", { name: "重做" }));
		expect((screen.getByLabelText("时长（秒）") as HTMLInputElement).value).toBe("1.7");
		expect((screen.getByLabelText("亮度") as HTMLInputElement).value).toBe("0.8");
		fireEvent.click(screen.getByRole("button", { name: "关闭剪辑工作台" }));
		fireEvent.click(screen.getByRole("button", { name: "继续编辑" }));
		expect(onClose).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() =>
			expect(screen.getByRole("alert").textContent).toContain("disk unavailable"),
		);
		expect((screen.getByLabelText("时长（秒）") as HTMLInputElement).value).toBe("1.7");
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(screen.getByRole("status").textContent).toBe("已保存"));
		expect(onSave.mock.calls[1][0].editVersion).toBe(1);
		expect(onSave.mock.calls[1][0].tracks[0].clips[0].edit).toMatchObject({
			brightness: 0.8,
			contrast: 1.2,
			saturation: 0.5,
			temperature: 1.2,
		});
		expect(sampleEpisode.tracks[0].clips[0].end).toBe(8);
	});
	it("auto-saves after debounce and does not retry automatically after a failure", async () => {
		vi.useFakeTimers();
		try {
			const onSave = vi
				.fn()
				.mockResolvedValueOnce(undefined)
				.mockRejectedValueOnce({ message: "disk full" });
			render(
				<EpisodeNLEWorkbench
					episode={sampleEpisode}
					assets={[]}
					selectedClipId="clip-cold-open"
					onSelectClip={vi.fn()}
					onClose={vi.fn()}
					onSave={onSave}
				/>,
			);
			fireEvent.change(screen.getByLabelText("时长（秒）"), { target: { value: "1.7" } });
			fireEvent.click(screen.getByRole("button", { name: "应用参数" }));
			await act(async () => {
				await vi.advanceTimersByTimeAsync(1200);
			});
			expect(onSave).toHaveBeenCalledTimes(1);
			expect(onSave.mock.calls[0][0].editVersion).toBe(1);
			expect(screen.getByRole("status").textContent).toBe("已保存");

			fireEvent.change(screen.getByLabelText("时长（秒）"), { target: { value: "2.1" } });
			fireEvent.click(screen.getByRole("button", { name: "应用参数" }));
			await act(async () => {
				await vi.advanceTimersByTimeAsync(1200);
			});
			expect(onSave).toHaveBeenCalledTimes(2);
			expect(screen.getByRole("alert").textContent).toContain("自动保存失败");
			await act(async () => {
				await vi.advanceTimersByTimeAsync(2000);
			});
			expect(onSave).toHaveBeenCalledTimes(2);

			fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
			await act(async () => {
				await vi.advanceTimersByTimeAsync(0);
			});
			expect(onSave).toHaveBeenCalledTimes(3);
		} finally {
			vi.useRealTimers();
		}
	});
	it("shares selection from bins and timeline and searches actual clips", () => {
		const onSelectClip = vi.fn();
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={onSelectClip}
				onClose={vi.fn()}
			/>,
		);
		const bin = screen.getByLabelText("剪辑素材区");
		fireEvent.click(within(bin).getByRole("button", { name: /问题铺垫/ }));
		expect(onSelectClip).toHaveBeenLastCalledWith("clip-problem");
		fireEvent.click(screen.getByRole("button", { name: "字幕：剧本优先" }));
		expect(onSelectClip).toHaveBeenLastCalledWith("clip-caption-one");
		fireEvent.change(screen.getByLabelText("搜索剪辑素材"), {
			target: { value: "does-not-exist" },
		});
		expect(within(bin).queryByRole("button", { name: /冷开场/ })).toBeNull();
		expect(screen.getByText("没有匹配的片段")).toBeTruthy();
	});
	it("shows truthful empty/error states and closes without a persistence action", () => {
		const onClose = vi.fn();
		const props = {
			episode: sampleEpisode,
			selectedClipId: "clip-cold-open",
			onSelectClip: vi.fn(),
			onClose,
		};
		const { rerender } = render(<EpisodeNLEWorkbench {...props} assets={[]} />);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "音频" }));
		expect(screen.getByText("暂无音频")).toBeTruthy();
		rerender(<EpisodeNLEWorkbench {...props} assetsError />);
		expect(screen.getByRole("alert").textContent).toContain("素材读取失败");
		fireEvent.click(screen.getByRole("button", { name: "关闭剪辑工作台" }));
		expect(onClose).toHaveBeenCalledOnce();
		expect(props.onSelectClip).not.toHaveBeenCalled();
	});
	it("imports SRT cues into the caption track", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "字幕" }));
		const file = new File(["1\n00:00:01,000 --> 00:00:02,500\nHello SRT\n"], "captions.srt", {
			type: "application/x-subrip",
		});
		Object.defineProperty(file, "text", {
			value: async () => "1\n00:00:01,000 --> 00:00:02,500\nHello SRT\n",
		});
		fireEvent.change(screen.getByLabelText("选择 SRT 字幕文件"), {
			target: { files: [file] },
		});
		await waitFor(() => expect(screen.getAllByText("Hello SRT").length).toBeGreaterThan(0));
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0][0] as typeof sampleEpisode;
		const caption = saved.tracks
			.find((track) => track.type === "caption")
			?.clips.find((clip) => clip.content === "Hello SRT");
		expect(caption).toMatchObject({ start: 1, end: 2.5, status: "ready" });
	});
	it("creates a second caption track and adds a subtitle to it", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "字幕" }));
		fireEvent.click(screen.getByRole("button", { name: "新增字幕轨" }));
		await waitFor(() => {
			const selector = screen.getByLabelText("当前字幕轨") as HTMLSelectElement;
			expect(selector.value).toBe("track-caption-2");
		});
		fireEvent.change(screen.getByLabelText("字幕轨默认样式"), {
			target: { value: "clean-white" },
		});
		fireEvent.click(screen.getByRole("button", { name: "添加字幕" }));
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0][0] as typeof sampleEpisode;
		const captionTracks = saved.tracks.filter((track) => track.type === "caption");
		expect(captionTracks).toHaveLength(2);
		expect(captionTracks[1]?.captionStyle?.fontSize).toBe(42);
		expect(captionTracks[1]?.clips).toHaveLength(1);
		expect(captionTracks[1]?.clips[0]?.content).toBe("新字幕");
		expect(captionTracks[1]?.clips[0]?.captionStyle?.fontSize).toBe(42);
	});
	it("duplicates the active caption track and selects the copy", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "字幕" }));
		fireEvent.click(screen.getByRole("button", { name: "复制字幕轨" }));
		await waitFor(() => {
			const selector = screen.getByLabelText("当前字幕轨") as HTMLSelectElement;
			expect(selector.value).toBe("track-caption-2");
			expect(selector.options).toHaveLength(2);
		});
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0][0] as typeof sampleEpisode;
		const captionTracks = saved.tracks.filter((track) => track.type === "caption");
		expect(captionTracks).toHaveLength(2);
		expect(captionTracks[0]?.clips).toHaveLength(4);
		expect(captionTracks[1]?.clips.map((clip) => clip.id)).toEqual([
			"clip-caption-one-copy",
			"clip-caption-two-copy",
			"clip-caption-three-copy",
			"clip-caption-four-copy",
		]);
	});
	it("translates the active caption track into a new language track", async () => {
		vi.mocked(completeCaptionTranslation).mockResolvedValue(
			JSON.stringify([
				{ id: "clip-caption-one", text: "Start with Markdown." },
				{ id: "clip-caption-two", text: "Let the agent suggest edits." },
				{ id: "clip-caption-three", text: "Review every track in context." },
				{ id: "clip-caption-four", text: "Deliver the first cut." },
			]),
		);
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "字幕" }));
		expect((screen.getByLabelText("字幕翻译目标语言") as HTMLSelectElement).value).toBe("英文");
		fireEvent.click(screen.getByRole("button", { name: "翻译当前字幕轨" }));
		await waitFor(() => {
			const selector = screen.getByLabelText("当前字幕轨") as HTMLSelectElement;
			expect(selector.value).toBe("track-caption-2");
		});
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		expect(completeCaptionTranslation).toHaveBeenCalledTimes(1);
		const saved = onSave.mock.calls[0][0] as typeof sampleEpisode;
		const translatedTrack = saved.tracks.find((track) => track.id === "track-caption-2");
		expect(translatedTrack?.language).toBe("英文");
		expect(translatedTrack?.clips.map((clip) => clip.content)).toEqual([
			"Start with Markdown.",
			"Let the agent suggest edits.",
			"Review every track in context.",
			"Deliver the first cut.",
		]);
		expect(saved.tracks.find((track) => track.id === "track-caption")?.clips).toHaveLength(4);
	});
	it("moves an existing caption clip between caption tracks", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		const episode = {
			...sampleEpisode,
			tracks: [
				...sampleEpisode.tracks,
				{
					id: "track-caption-2",
					type: "caption" as const,
					label: "字幕 2",
					clips: [],
				},
			],
		};
		render(
			<EpisodeNLEWorkbench
				episode={episode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "字幕" }));
		fireEvent.click(screen.getByRole("button", { name: "字幕：剧本优先" }));
		fireEvent.change(screen.getByLabelText("移动字幕到轨"), {
			target: { value: "track-caption-2" },
		});
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0]?.[0] as typeof episode;
		expect(
			saved.tracks
				.find((track) => track.id === "track-caption")
				?.clips.some((clip) => clip.id === "clip-caption-one"),
		).toBe(false);
		expect(
			saved.tracks
				.find((track) => track.id === "track-caption-2")
				?.clips.find((clip) => clip.id === "clip-caption-one"),
		).toMatchObject({ start: 2, end: 8 });
	});
	it("drags a caption clip across caption tracks", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		const episode = {
			...sampleEpisode,
			tracks: [
				...sampleEpisode.tracks,
				{
					id: "track-caption-2",
					type: "caption" as const,
					label: "字幕 2",
					clips: [],
				},
			],
		};
		render(
			<EpisodeNLEWorkbench
				episode={episode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		const caption = screen.getByRole("button", { name: "字幕：剧本优先" });
		const sourceTrack = caption.closest(".nle-track-clips");
		const targetTrack = document.querySelector<HTMLElement>(
			'[data-nle-track-id="track-caption-2"]',
		);
		if (!(sourceTrack instanceof HTMLElement) || !targetTrack) {
			throw new Error("missing caption tracks");
		}
		Object.defineProperty(sourceTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		Object.defineProperty(targetTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 60,
				bottom: 110,
				width: 800,
				height: 50,
				x: 0,
				y: 60,
				toJSON: () => ({}),
			}),
		});
		fireEvent.pointerDown(caption, { button: 0, clientX: 0, clientY: 10, pointerId: 4 });
		fireEvent.pointerMove(caption, { clientX: 0, clientY: 80, pointerId: 4 });
		fireEvent.pointerUp(caption, { clientX: 0, clientY: 80, pointerId: 4 });
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0]?.[0] as typeof episode;
		expect(
			saved.tracks
				.find((track) => track.id === "track-caption")
				?.clips.some((clip) => clip.id === "clip-caption-one"),
		).toBe(false);
		expect(
			saved.tracks
				.find((track) => track.id === "track-caption-2")
				?.clips.find((clip) => clip.id === "clip-caption-one"),
		).toMatchObject({ start: 2, end: 8 });
	});
	it("drags an audio clip across audio tracks", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		const episode = {
			...sampleEpisode,
			tracks: [
				...sampleEpisode.tracks,
				{ id: "track-music-2", type: "music" as const, label: "音乐 2", clips: [] },
			],
		};
		render(
			<EpisodeNLEWorkbench
				episode={episode}
				assets={[]}
				selectedClipId="clip-vo-hook"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		const audio = screen.getByRole("button", { name: "旁白：旁白钩子" });
		const sourceTrack = audio.closest(".nle-track-clips");
		const targetTrack = document.querySelector<HTMLElement>('[data-nle-track-id="track-music-2"]');
		if (!(sourceTrack instanceof HTMLElement) || !targetTrack) {
			throw new Error("missing audio tracks");
		}
		Object.defineProperty(sourceTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		Object.defineProperty(targetTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 60,
				bottom: 110,
				width: 800,
				height: 50,
				x: 0,
				y: 60,
				toJSON: () => ({}),
			}),
		});
		fireEvent.pointerDown(audio, { button: 0, clientX: 0, clientY: 10, pointerId: 6 });
		fireEvent.pointerMove(audio, { clientX: 0, clientY: 80, pointerId: 6 });
		fireEvent.pointerUp(audio, { clientX: 0, clientY: 80, pointerId: 6 });
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0]?.[0] as typeof episode;
		expect(
			saved.tracks
				.find((track) => track.id === "track-voiceover")
				?.clips.some((clip) => clip.id === "clip-vo-hook"),
		).toBe(false);
		expect(
			saved.tracks
				.find((track) => track.id === "track-music-2")
				?.clips.find((clip) => clip.id === "clip-vo-hook"),
		).toMatchObject({ start: 1, end: 15 });
	});
	it("drags a video clip across video tracks", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		const episode = {
			...sampleEpisode,
			tracks: [
				...sampleEpisode.tracks,
				{ id: "track-video-2", type: "video" as const, label: "视频 2", clips: [] },
			],
		};
		render(
			<EpisodeNLEWorkbench
				episode={episode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		const video = screen.getByRole("button", { name: "视频：冷开场" });
		const sourceTrack = video.closest(".nle-track-clips");
		const targetTrack = document.querySelector<HTMLElement>('[data-nle-track-id="track-video-2"]');
		if (!(sourceTrack instanceof HTMLElement) || !targetTrack) {
			throw new Error("missing video tracks");
		}
		Object.defineProperty(sourceTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		Object.defineProperty(targetTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 60,
				bottom: 110,
				width: 800,
				height: 50,
				x: 0,
				y: 60,
				toJSON: () => ({}),
			}),
		});
		fireEvent.pointerDown(video, { button: 0, clientX: 0, clientY: 10, pointerId: 8 });
		fireEvent.pointerMove(video, { clientX: 0, clientY: 80, pointerId: 8 });
		fireEvent.pointerUp(video, { clientX: 0, clientY: 80, pointerId: 8 });
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0]?.[0] as typeof episode;
		expect(
			saved.tracks
				.find((track) => track.id === "track-video")
				?.clips.some((clip) => clip.id === "clip-cold-open"),
		).toBe(false);
		expect(
			saved.tracks
				.find((track) => track.id === "track-video-2")
				?.clips.find((clip) => clip.id === "clip-cold-open"),
		).toMatchObject({ start: 0, end: 8 });
	});
	it("marks caption track language and applies a style to the track", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		fireEvent.click(within(screen.getByLabelText("素材分类")).getByRole("tab", { name: "字幕" }));
		fireEvent.click(screen.getByRole("button", { name: "字幕：剧本优先" }));
		fireEvent.click(screen.getByRole("button", { name: "应用字幕预设：清爽白字" }));
		fireEvent.click(screen.getByRole("button", { name: "应用样式到本轨" }));
		fireEvent.change(screen.getByLabelText("字幕轨语言"), { target: { value: "英文" } });
		const languageStyleButton = screen.getByRole("button", {
			name: "应用样式到同语言字幕轨",
		}) as HTMLButtonElement;
		expect(languageStyleButton.disabled).toBe(false);
		fireEvent.click(languageStyleButton);
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0]?.[0] as typeof sampleEpisode;
		const captionTrack = saved.tracks.find((track) => track.type === "caption");
		expect(captionTrack?.language).toBe("英文");
		expect(
			captionTrack?.clips.every(
				(clip) => clip.captionStyle?.fontSize === 42 && clip.captionStyle.color === "#ffffff",
			),
		).toBe(true);
	});
	it("drags a video clip to reorder the contiguous video track", () => {
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		const videoTrack = document.querySelector(".nle-track-clips");
		if (!(videoTrack instanceof HTMLElement)) throw new Error("missing video track");
		Object.defineProperty(videoTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		const buttons = within(videoTrack).getAllByRole("button");
		const firstLabel = buttons[0].getAttribute("aria-label");
		const secondLabel = buttons[1].getAttribute("aria-label");
		fireEvent.pointerDown(buttons[0], { button: 0, clientX: 0, pointerId: 1 });
		fireEvent.pointerMove(buttons[0], { clientX: 100, pointerId: 1 });
		fireEvent.pointerUp(buttons[0], { clientX: 100, pointerId: 1 });
		const reordered = within(videoTrack).getAllByRole("button");
		expect(reordered[0].getAttribute("aria-label")).toBe(secondLabel);
		expect(reordered[1].getAttribute("aria-label")).toBe(firstLabel);
	});
	it("stacks overlapping captions into separate lanes", () => {
		const captionTrack = sampleEpisode.tracks.find((track) => track.type === "caption");
		if (!captionTrack) throw new Error("missing sample caption track");
		const [first, second] = captionTrack.clips;
		if (!first || !second) throw new Error("missing sample caption clips");
		render(
			<EpisodeNLEWorkbench
				episode={{
					...sampleEpisode,
					duration: 20,
					tracks: [
						{
							...captionTrack,
							clips: [
								{ ...first, id: "cap-a", title: "A", content: "A", start: 0, end: 10 },
								{ ...second, id: "cap-b", title: "B", content: "B", start: 5, end: 15 },
							],
						},
					],
				}}
				assets={[]}
				selectedClipId="cap-a"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		expect(screen.getByRole("button", { name: "字幕：A" }).style.top).toBe("0px");
		expect(screen.getByRole("button", { name: "字幕：B" }).style.top).toBe("24px");
	});
	it("slides a caption clip in time without reordering the video track", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		const caption = screen.getByRole("button", { name: "字幕：剧本优先" });
		const captionTrack = caption.closest(".nle-track-clips");
		if (!(captionTrack instanceof HTMLElement)) throw new Error("missing caption track");
		Object.defineProperty(captionTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		fireEvent.pointerDown(caption, { button: 0, clientX: 0, pointerId: 2 });
		fireEvent.pointerMove(caption, { clientX: 100, pointerId: 2 });
		fireEvent.pointerUp(caption, { clientX: 100, pointerId: 2 });
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0][0] as typeof sampleEpisode;
		expect(
			saved.tracks
				.find((track) => track.type === "caption")
				?.clips.find((clip) => clip.id === "clip-caption-one"),
		).toMatchObject({ start: 14, end: 20 });
		expect(saved.tracks[0].clips[0].start).toBe(sampleEpisode.tracks[0].clips[0].start);
	});
	it("trims a caption clip in place without moving the video track", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		const caption = screen.getByRole("button", { name: "字幕：剧本优先" });
		const captionTrack = caption.closest(".nle-track-clips");
		if (!(captionTrack instanceof HTMLElement)) throw new Error("missing caption track");
		Object.defineProperty(captionTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		const handle = caption.querySelector('[data-nle-trim="end"]');
		if (!(handle instanceof HTMLElement)) throw new Error("missing caption trim handle");
		fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 3 });
		fireEvent.pointerMove(caption, { clientX: 66.67, pointerId: 3 });
		fireEvent.pointerUp(caption, { clientX: 66.67, pointerId: 3 });
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0][0] as typeof sampleEpisode;
		expect(
			saved.tracks
				.find((track) => track.type === "caption")
				?.clips.find((clip) => clip.id === "clip-caption-one"),
		).toMatchObject({ start: 2, end: 4 });
		expect(saved.tracks[0].clips[0].start).toBe(sampleEpisode.tracks[0].clips[0].start);
	});
	it("snaps a trim edge to a nearby clip boundary and shows the guide", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		const videoTrack = sampleEpisode.tracks[0];
		const captionTrack = sampleEpisode.tracks.find((track) => track.type === "caption");
		if (!captionTrack) throw new Error("missing sample caption track");
		const videoClip = videoTrack.clips[0];
		const captionClip = captionTrack.clips[0];
		if (!videoClip || !captionClip) throw new Error("missing sample clips");
		render(
			<EpisodeNLEWorkbench
				episode={{
					...sampleEpisode,
					duration: 20,
					tracks: [
						{
							...videoTrack,
							clips: [{ ...videoClip, id: "video-a", start: 0, end: 10, videoUrl: "/video.mp4" }],
						},
						{
							...captionTrack,
							clips: [{ ...captionClip, id: "cap-a", start: 15, end: 18 }],
						},
					],
				}}
				assets={[]}
				selectedClipId="video-a"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		const videoTrackElement = document.querySelector(".nle-track-clips");
		if (!(videoTrackElement instanceof HTMLElement)) throw new Error("missing video track");
		Object.defineProperty(videoTrackElement, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		const clipButton = within(videoTrackElement).getAllByRole("button")[0];
		const handle = clipButton.querySelector('[data-nle-trim="end"]');
		if (!(handle instanceof HTMLElement)) throw new Error("missing trim handle");
		fireEvent.pointerDown(handle, { button: 0, clientX: 0, pointerId: 5 });
		fireEvent.pointerMove(clipButton, { clientX: 197, pointerId: 5 });
		expect(document.querySelector(".nle-snap-guide")).not.toBeNull();
		fireEvent.pointerUp(clipButton, { clientX: 197, pointerId: 5 });
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0][0] as typeof sampleEpisode;
		expect(saved.tracks[0].clips[0].end).toBe(15);
	});
	it("trims a video clip from its right edge and ripples following clips", () => {
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		const videoTrack = document.querySelector(".nle-track-clips");
		if (!(videoTrack instanceof HTMLElement)) throw new Error("missing video track");
		Object.defineProperty(videoTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		const first = within(videoTrack).getAllByRole("button")[0];
		const handle = first.querySelector('[data-nle-trim="end"]');
		if (!(handle instanceof HTMLElement)) throw new Error("missing trim handle");
		fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 2 });
		fireEvent.pointerMove(first, { clientX: 66.67, pointerId: 2 });
		fireEvent.pointerUp(first, { clientX: 66.67, pointerId: 2 });
		expect(within(videoTrack).getAllByRole("button")[0].getAttribute("title")).toContain("4.00s");
	});
	it("trims a video clip from its left edge and advances sourceIn with ripple", async () => {
		const onSave = vi.fn().mockResolvedValue(undefined);
		render(
			<EpisodeNLEWorkbench
				episode={sampleEpisode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
				onSave={onSave}
			/>,
		);
		const videoTrack = document.querySelector(".nle-track-clips");
		if (!(videoTrack instanceof HTMLElement)) throw new Error("missing video track");
		Object.defineProperty(videoTrack, "getBoundingClientRect", {
			value: () => ({
				left: 0,
				right: 800,
				top: 0,
				bottom: 50,
				width: 800,
				height: 50,
				x: 0,
				y: 0,
				toJSON: () => ({}),
			}),
		});
		const first = within(videoTrack).getAllByRole("button")[0];
		const handle = first.querySelector('[data-nle-trim="start"]');
		if (!(handle instanceof HTMLElement)) throw new Error("missing start trim handle");
		fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 3 });
		fireEvent.pointerMove(first, { clientX: 133.33, pointerId: 3 });
		fireEvent.pointerUp(first, { clientX: 133.33, pointerId: 3 });
		fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = onSave.mock.calls[0][0] as typeof sampleEpisode;
		expect(saved.tracks[0].clips[0]).toMatchObject({
			start: 0,
			end: 4,
			edit: { sourceIn: 4 },
		});
		expect(saved.tracks[0].clips[1].start).toBe(4);
	});
	it("splits at the playhead, toggles snapping and opens the frame capture dialog", () => {
		const episode = {
			...sampleEpisode,
			tracks: sampleEpisode.tracks.map((track) =>
				track.type === "video"
					? {
							...track,
							clips: track.clips.map((clip, index) =>
								index === 0 ? { ...clip, videoUrl: "/clip.mp4" } : clip,
							),
						}
					: track,
			),
		};
		render(
			<EpisodeNLEWorkbench
				episode={episode}
				assets={[]}
				selectedClipId="clip-cold-open"
				onSelectClip={vi.fn()}
				onClose={vi.fn()}
			/>,
		);
		fireEvent.change(screen.getByLabelText("时间轴播放位置"), { target: { value: "4" } });
		const split = screen.getByRole("button", { name: "分割片段" });
		expect(split).not.toBeDisabled();
		fireEvent.click(split);
		expect(screen.getAllByRole("button", { name: "视频：冷开场" })).toHaveLength(2);
		const snap = screen.getByRole("button", { name: "吸附" });
		expect(snap).toHaveAttribute("aria-pressed", "true");
		fireEvent.click(snap);
		expect(snap).toHaveAttribute("aria-pressed", "false");
		const capture = screen.getByRole("button", { name: "截帧" });
		expect(capture).not.toBeDisabled();
		fireEvent.click(capture);
		expect(screen.getByRole("dialog", { name: "截帧" })).toBeTruthy();
	});
});
