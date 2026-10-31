import { describe, expect, it, vi, afterEach } from "vitest";
import { fireEvent, render, cleanup, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { EpisodeNLEPlayer, sourceTimeForClip } from "./EpisodeNLEPlayer";
import { defaultClipEdit } from "../lib/nle-editing";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("NLE source time", () => {
	it("reuses the audio graph during StrictMode effect reconnection", () => {
		const createSource = vi.fn(() => ({ connect: vi.fn() }));
		vi.stubGlobal(
			"AudioContext",
			class {
				createMediaElementSource = createSource;
				createGain = () => ({ connect: vi.fn(), gain: { value: 1 } });
				close = () => Promise.resolve();
			},
		);
		const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
		render(
			<StrictMode>
				<EpisodeNLEPlayer
					episode={{
						id: "a",
						title: "a",
						duration: 4,
						aspectRatio: "16:9",
						sections: [],
						tracks: [
							{
								id: "v",
								type: "video",
								label: "video",
								clips: [
									{
										id: "a",
										title: "a",
										start: 0,
										end: 4,
										content: "",
										status: "ready",
										videoUrl: "/test.mp4",
									},
								],
							},
						],
					}}
				/>
			</StrictMode>,
		);
		expect(createSource).toHaveBeenCalledTimes(1);
		cleanup();
		pause.mockRestore();
		vi.unstubAllGlobals();
	});
	it("maps fractional timeline time through trim and speed within one frame", () => {
		const clip = {
			id: "a",
			title: "a",
			start: 2.5,
			end: 4.2,
			content: "",
			status: "ready" as const,
			edit: { ...defaultClipEdit, sourceIn: 0.5, speed: 1.5 },
		};
		expect(sourceTimeForClip(clip, 2.5)).toBe(0.5);
		expect(sourceTimeForClip(clip, 3.5)).toBe(2);
		expect(sourceTimeForClip(clip, 8)).toBeCloseTo(3.05);
		expect(sourceTimeForClip(clip, 0)).toBe(0.5);
	});
	it("steps one frame and exposes a retry state when media fails", () => {
		const onTimeChange = vi.fn();
		const { container } = render(
			<EpisodeNLEPlayer
				episode={{
					id: "a",
					title: "a",
					duration: 4,
					aspectRatio: "16:9",
					sections: [],
					tracks: [
						{
							id: "v",
							type: "video",
							label: "video",
							clips: [
								{
									id: "a",
									title: "a",
									start: 0,
									end: 4,
									content: "",
									status: "ready",
									videoUrl: "/test.mp4",
									edit: {
										...defaultClipEdit,
										brightness: 0.8,
										contrast: 1.2,
										saturation: 0.5,
										temperature: 1.2,
									},
								},
							],
						},
					],
				}}
				onTimeChange={onTimeChange}
			/>,
		);
		expect(
			(container.querySelector(".nle-player-visual") as HTMLElement | null)?.style.filter,
		).toBe("brightness(0.8) contrast(1.2) saturate(0.5)");
		expect(container.querySelector(".nle-color-temperature")).not.toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "下一帧" }));
		expect(onTimeChange).toHaveBeenLastCalledWith(1 / 30);
		const video = container.querySelector("video");
		if (!video) throw new Error("missing video");
		fireEvent.error(video);
		expect(screen.getByText("预览播放失败")).toBeTruthy();
		expect(screen.getByRole("button", { name: "重试" })).toBeTruthy();
	});
	it("applies caption position and styling in the preview", () => {
		const { container } = render(
			<EpisodeNLEPlayer
				episode={{
					id: "a",
					title: "a",
					duration: 4,
					aspectRatio: "16:9",
					sections: [],
					tracks: [
						{
							id: "v",
							type: "video",
							label: "video",
							clips: [
								{
									id: "a",
									title: "a",
									start: 0,
									end: 4,
									content: "",
									status: "ready",
									videoUrl: "/test.mp4",
								},
							],
						},
						{
							id: "c",
							type: "caption",
							label: "caption",
							clips: [
								{
									id: "c1",
									title: "c1",
									start: 0,
									end: 2,
									content: "顶部字幕",
									status: "ready",
									captionStyle: {
										fontSize: 48,
										color: "#ffcc00",
										position: "top",
										fontFamily: "simhei",
										strokeWidth: 4,
										strokeColor: "#112233",
										backgroundColor: "#000000",
										backgroundOpacity: 50,
									},
								},
							],
						},
						{
							id: "c2",
							type: "caption",
							label: "caption-en",
							clips: [
								{
									id: "c2-1",
									title: "c2-1",
									start: 0,
									end: 2,
									content: "底部字幕",
									status: "ready",
									captionStyle: { position: "bottom" },
								},
							],
						},
					],
				}}
			/>,
		);
		expect(container.querySelector(".nle-player-captions-top")).not.toBeNull();
		expect(container.querySelector(".nle-player-captions-bottom")).not.toBeNull();
		const caption = screen.getByText("顶部字幕");
		expect(caption.getAttribute("style")).toContain("color: rgb(255, 204, 0)");
		expect(caption.getAttribute("style")).toContain("font-size: 48px");
		expect(caption.getAttribute("style")).toContain("SimHei");
		expect(caption.getAttribute("style")).toContain("4px #112233");
		expect(caption.getAttribute("style")).toContain("rgba(0, 0, 0, 0.5)");
	});
	it("stacks same-position caption tracks in one readable group", () => {
		const { container } = render(
			<EpisodeNLEPlayer
				episode={{
					id: "a",
					title: "a",
					duration: 4,
					aspectRatio: "16:9",
					sections: [],
					tracks: [
						{
							id: "v",
							type: "video",
							label: "video",
							clips: [
								{
									id: "a",
									title: "a",
									start: 0,
									end: 4,
									content: "",
									status: "ready",
									videoUrl: "/test.mp4",
								},
							],
						},
						{
							id: "caption-zh",
							type: "caption",
							label: "中文字幕",
							clips: [
								{
									id: "zh",
									title: "zh",
									start: 0,
									end: 2,
									content: "中文字幕",
									status: "ready",
									captionStyle: { position: "bottom" },
								},
							],
						},
						{
							id: "caption-en",
							type: "caption",
							label: "英文字幕",
							clips: [
								{
									id: "en",
									title: "en",
									start: 0,
									end: 2,
									content: "English subtitle",
									status: "ready",
									captionStyle: { position: "bottom" },
								},
							],
						},
					],
				}}
			/>,
		);
		const group = container.querySelector(".nle-player-captions-bottom");
		if (!group) throw new Error("missing bottom caption group");
		expect(group.querySelectorAll("p")).toHaveLength(2);
		expect(within(group as HTMLElement).getByText("中文字幕")).toBeTruthy();
		expect(within(group as HTMLElement).getByText("English subtitle")).toBeTruthy();
	});
	it("automatically continues into the next playable clip", async () => {
		const play = vi
			.spyOn(HTMLMediaElement.prototype, "play")
			.mockImplementation(() => Promise.resolve());
		vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
		const { container } = render(
			<EpisodeNLEPlayer episode={twoClipEpisode({ thirdStatus: "draft" })} />,
		);
		fireEvent.click(screen.getByRole("button", { name: "播放时间轴" }));
		await waitFor(() => expect(play).toHaveBeenCalled());
		const first = container.querySelector("video");
		if (!first) throw new Error("missing first video");
		fireEvent.ended(first);
		await waitFor(() => {
			expect(container.querySelector("video")?.getAttribute("src")).toBe("/clip-b.mp4");
		});
		expect(screen.getByText(/00:00:15:00/)).toBeTruthy();
		await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
	});
	it("stops after the last playable clip instead of erroring on an ungenerated slot", async () => {
		vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
		vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
		const { container } = render(
			<EpisodeNLEPlayer episode={twoClipEpisode({ thirdStatus: "draft" })} />,
		);
		fireEvent.click(screen.getByRole("button", { name: "播放时间轴" }));
		const first = container.querySelector("video");
		if (!first) throw new Error("missing first video");
		fireEvent.ended(first);
		const second = await waitFor(() => {
			const video = container.querySelector("video");
			expect(video?.getAttribute("src")).toBe("/clip-b.mp4");
			return video;
		});
		if (!second) throw new Error("missing second video");
		fireEvent.ended(second);
		await waitFor(() => {
			expect(screen.queryByText("预览播放失败")).toBeNull();
			expect(screen.getByText("已播放到最后一个可预览片段")).toBeTruthy();
			expect(screen.getByRole("button", { name: "播放时间轴" })).toBeTruthy();
		});
	});
	it("plays clips from a second video track in global time order", () => {
		const { container } = render(
			<EpisodeNLEPlayer
				episode={{
					id: "a",
					title: "a",
					duration: 4,
					aspectRatio: "16:9",
					sections: [],
					tracks: [
						{
							id: "v1",
							type: "video",
							label: "video 1",
							clips: [
								{
									id: "a",
									title: "a",
									start: 0,
									end: 2,
									content: "",
									status: "ready",
									videoUrl: "/clip-a.mp4",
								},
							],
						},
						{
							id: "v2",
							type: "video",
							label: "video 2",
							clips: [
								{
									id: "b",
									title: "b",
									start: 2,
									end: 4,
									content: "",
									status: "ready",
									videoUrl: "/clip-b.mp4",
								},
							],
						},
					],
				}}
				seekTime={2.5}
			/>,
		);
		expect(container.querySelector("video")?.getAttribute("src")).toBe("/clip-b.mp4");
	});
});

const twoClipEpisode = ({ thirdStatus }: { thirdStatus: "draft" | "ready" }) => ({
	id: "a",
	title: "a",
	duration: 45,
	aspectRatio: "16:9",
	sections: [],
	tracks: [
		{
			id: "v",
			type: "video" as const,
			label: "video",
			clips: [
				{
					id: "a",
					title: "a",
					start: 0,
					end: 15,
					content: "",
					status: "ready" as const,
					videoUrl: "/clip-a.mp4",
				},
				{
					id: "b",
					title: "b",
					start: 15,
					end: 30,
					content: "",
					status: "ready" as const,
					videoUrl: "/clip-b.mp4",
				},
				{
					id: "c",
					title: "c",
					start: 30,
					end: 45,
					content: "",
					status: thirdStatus,
					videoUrl: thirdStatus === "ready" ? "/clip-c.mp4" : undefined,
				},
			],
		},
	],
});
