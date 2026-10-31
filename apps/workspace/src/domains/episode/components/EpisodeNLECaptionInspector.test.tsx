import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EpisodeNLECaptionInspector } from "./EpisodeNLECaptionInspector";

afterEach(cleanup);

it("edits Unicode text and frame-aligned bounds, retains invalid draft for correction", () => {
	const apply = vi.fn();
	render(
		<EpisodeNLECaptionInspector
			clip={{ id: "c", title: "c", content: "原文", start: 0, end: 2, status: "ready" }}
			onApply={apply}
		/>,
	);
	fireEvent.change(screen.getByLabelText("字幕文字"), { target: { value: "你好，世界" } });
	fireEvent.change(screen.getByLabelText("开始（秒）"), { target: { value: "2.5" } });
	fireEvent.click(screen.getByText("应用字幕"));
	expect(apply).not.toHaveBeenCalled();
	expect(screen.getByRole("alert")).toBeTruthy();
	fireEvent.change(screen.getByLabelText("结束（秒）"), { target: { value: "4.2" } });
	fireEvent.change(screen.getByLabelText("字幕字号"), { target: { value: "52" } });
	fireEvent.change(screen.getByLabelText("字幕颜色"), { target: { value: "#ffcc00" } });
	fireEvent.change(screen.getByLabelText("字幕位置"), { target: { value: "top" } });
	fireEvent.change(screen.getByLabelText("字幕字体"), { target: { value: "simsun" } });
	fireEvent.change(screen.getByLabelText("字幕描边粗细"), { target: { value: "4" } });
	fireEvent.change(screen.getByLabelText("字幕描边颜色"), { target: { value: "#112233" } });
	fireEvent.change(screen.getByLabelText("字幕背景颜色"), { target: { value: "#000000" } });
	fireEvent.change(screen.getByLabelText("字幕背景不透明度"), { target: { value: "60" } });
	fireEvent.click(screen.getByText("应用字幕"));
	expect(apply).toHaveBeenCalledWith(
		expect.objectContaining({
			content: "你好，世界",
			start: 2.5,
			end: 4.2,
			captionStyle: {
				fontSize: 52,
				color: "#ffcc00",
				position: "top",
				fontFamily: "simsun",
				strokeWidth: 4,
				strokeColor: "#112233",
				backgroundColor: "#000000",
				backgroundOpacity: 60,
			},
		}),
	);
});

it("applies a caption style preset to the current draft", () => {
	const apply = vi.fn();
	render(
		<EpisodeNLECaptionInspector
			clip={{ id: "c", title: "c", content: "原文", start: 0, end: 2, status: "ready" }}
			onApply={apply}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "应用字幕预设：黄黑强调" }));
	fireEvent.click(screen.getByText("应用字幕"));
	expect(apply).toHaveBeenCalledWith(
		expect.objectContaining({
			captionStyle: {
				fontSize: 54,
				color: "#ffd400",
				position: "bottom",
				fontFamily: "microsoft-yahei",
				strokeWidth: 6,
				strokeColor: "#000000",
				backgroundColor: "#000000",
				backgroundOpacity: 0,
			},
		}),
	);
});
