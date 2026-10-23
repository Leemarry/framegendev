import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DirectorModelThumb } from "./DirectorModelThumb";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("模型缩略图", () => {
	// 无头环境没有 WebGL：渲染管线会返回 null，卡片必须留在图标上，不能空白。
	it("渲染不出来时退回图标", async () => {
		const { container } = render(
			<DirectorModelThumb assetId="asset_01" fileName="robot.obj" load={async () => null} />,
		);
		await waitFor(() => expect(container.querySelector("img")).toBeNull());
		expect(container.querySelector("svg")).toBeTruthy();
	});

	it("文件名不是模型格式时不尝试渲染", () => {
		const load = vi.fn(async () => new ArrayBuffer(8));
		const { container } = render(
			<DirectorModelThumb assetId="asset_02" fileName="notes.txt" load={load} />,
		);
		expect(load).not.toHaveBeenCalled();
		expect(container.querySelector("svg")).toBeTruthy();
	});
});
