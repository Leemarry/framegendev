import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GenerationTargetRail } from "@/shared/components/generation-dialogs/GenerationTargetRail";

describe("GenerationTargetRail", () => {
	afterEach(() => {
		cleanup();
	});

	it("marks a generating target with 生成中 even before the user opens it", () => {
		render(
			<GenerationTargetRail
				kind="image"
				activeId="doc:other"
				targets={[
					{ id: "doc:xiaque", generation: "generating", title: "小缺" },
					{ id: "doc:other", title: "阿蓝" },
				]}
			/>,
		);

		expect(screen.getByText("生成中")).toBeTruthy();
		expect(
			screen.getByRole("button", { name: "切换到素材：小缺" }).getAttribute("data-generation"),
		).toBe("generating");
	});

	it("keeps the generated thumbnail while the target is generating", () => {
		render(
			<GenerationTargetRail
				kind="image"
				targets={[
					{
						id: "doc:xiaque",
						generation: "generating",
						thumbnailUrl: "https://example.test/xiaque.png",
						title: "小缺",
					},
				]}
			/>,
		);

		const thumbnail = document.querySelector("img");
		expect(thumbnail?.getAttribute("src")).toBe("https://example.test/xiaque.png");
		expect(screen.getByText("生成中")).toBeTruthy();
	});

	it("shows the failure state instead of silently looking idle", () => {
		render(
			<GenerationTargetRail
				kind="image"
				targets={[{ id: "doc:xiaque", generation: "failed", title: "小缺" }]}
			/>,
		);

		expect(screen.getByText("生成失败")).toBeTruthy();
	});
});
