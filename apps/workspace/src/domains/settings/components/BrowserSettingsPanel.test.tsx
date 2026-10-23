import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserSettingsPanel } from "./BrowserSettingsPanel";

const browserAPI = vi.hoisted(() => ({
	getBrowserSettings: vi.fn(),
	saveBrowserSettings: vi.fn(),
}));

vi.mock("@/domains/browser/api/browser", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/browser/api/browser")>();
	return { ...actual, ...browserAPI };
});

vi.mock("@/hooks/useToast", () => ({
	useToast: () => ({
		error: vi.fn(),
		info: vi.fn(),
		success: vi.fn(),
		warning: vi.fn(),
	}),
}));

describe("BrowserSettingsPanel", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		browserAPI.getBrowserSettings.mockResolvedValue({
			schemaVersion: 1,
			defaultEngineId: "baidu",
			customEngines: [],
		});
		browserAPI.saveBrowserSettings.mockImplementation(async (settings) => settings);
	});

	it("adds a custom search engine and saves the template", async () => {
		render(
			<MemoryRouter>
				<BrowserSettingsPanel />
			</MemoryRouter>,
		);

		expect(await screen.findByText("默认搜索引擎")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "添加" }));
		fireEvent.change(screen.getByLabelText("自定义搜索引擎 1 名称"), {
			target: { value: "DuckDuckGo" },
		});
		fireEvent.change(screen.getByLabelText("自定义搜索引擎 1 地址模板"), {
			target: { value: "https://duckduckgo.com/?q=%s" },
		});
		fireEvent.click(screen.getByRole("button", { name: "保存浏览器设置" }));

		await waitFor(() => expect(browserAPI.saveBrowserSettings).toHaveBeenCalledTimes(1));
		const saved = browserAPI.saveBrowserSettings.mock.calls[0][0];
		expect(saved.customEngines).toHaveLength(1);
		expect(saved.customEngines[0].name).toBe("DuckDuckGo");
		expect(saved.customEngines[0].urlTemplate).toContain("%s");
	});
});
