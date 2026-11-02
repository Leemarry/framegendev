import { describe, expect, it } from "vitest";
import {
	isRootScreen,
	isStudioContentScreen,
	resolveSidebarScreen,
	sidebarStackScreen,
	studioTabFromPath,
	workModeForScreen,
} from "@/domains/workspace/lib/sidebar-navigation";

describe("sidebar navigation", () => {
	it("resolves the root path to projects regardless of work mode", () => {
		// `/` 永远是项目管理；创作首页只活在 /toolbox，否则两个页面共用一个 URL。
		expect(resolveSidebarScreen("/", "", { workMode: "agent", projectId: null })).toBe("projects");
		expect(resolveSidebarScreen("/", "", { workMode: "studio", projectId: null })).toBe("projects");
		expect(resolveSidebarScreen("/toolbox", "", { workMode: "studio", projectId: null })).toBe(
			"studio-types",
		);
	});

	it("uses the project sidebar for agent project routes", () => {
		expect(resolveSidebarScreen("/projects", "?projectId=project-1", { workMode: "agent" })).toBe(
			"project",
		);
		expect(
			resolveSidebarScreen("/projects", "?projectId=project-1&documentId=doc-1", {
				workMode: "agent",
			}),
		).toBe("project");
	});

	it("uses explicit studio path segments for generation conversations", () => {
		expect(resolveSidebarScreen("/toolbox/image", "", { workMode: "studio" })).toBe("studio-types");
		// 风格反推是创作首页工具区里的独立页，归属 studio 首页这一屏。
		expect(resolveSidebarScreen("/style-reverse", "", { workMode: "studio" })).toBe("studio-types");
		expect(resolveSidebarScreen("/toolbox/audio-transcribe", "", { workMode: "studio" })).toBe(
			"studio-types",
		);
		expect(resolveSidebarScreen("/toolbox/unmapped-tool", "", { workMode: "studio" })).toBe(
			"studio-types",
		);
		expect(studioTabFromPath("/toolbox/video")).toBe("video");
		expect(studioTabFromPath("/toolbox/audio")).toBe("audio");
		expect(studioTabFromPath("/history/image")).toBe("image");
		expect(studioTabFromPath("/history/audio-transcribe")).toBeNull();
	});

	it("splits the library and history screens by project scope", () => {
		expect(resolveSidebarScreen("/library", "", { workMode: "agent", projectId: null })).toBe(
			"asset-library",
		);
		expect(resolveSidebarScreen("/library", "", { workMode: "agent", projectId: "p" })).toBe(
			"project-asset-library",
		);
		expect(resolveSidebarScreen("/history/video", "", { workMode: "agent", projectId: null })).toBe(
			"generation-history",
		);
		expect(resolveSidebarScreen("/history", "", { workMode: "agent", projectId: "p" })).toBe(
			"project-generation-center",
		);
		expect(
			resolveSidebarScreen("/project-settings", "", { workMode: "agent", projectId: "p" }),
		).toBe("project-settings");
		expect(
			resolveSidebarScreen("/project-settings", "", { workMode: "agent", projectId: null }),
		).toBe("projects");
	});

	it("gives the global agent its own screens", () => {
		expect(resolveSidebarScreen("/agent", "", { workMode: "agent" })).toBe("global-agent");
		expect(resolveSidebarScreen("/agent/archived", "", { workMode: "agent" })).toBe(
			"global-agent-archive",
		);
	});

	it("maps work modes for every screen", () => {
		expect(workModeForScreen("asset-library")).toBe("agent");
		expect(workModeForScreen("global-agent-archive")).toBe("agent");
		expect(workModeForScreen("generation-history")).toBe("studio");
		expect(workModeForScreen("settings")).toBeNull();
	});

	it("marks only the level one screens as roots", () => {
		expect(isRootScreen("projects")).toBe(true);
		expect(isRootScreen("studio-types")).toBe(true);
		expect(isRootScreen("asset-library")).toBe(false);
	});

	it("只把创作那一屏的搜索算作创作内容搜索", () => {
		// 创作侧栏的「全局搜索」搜的是生成会话/生成记录，项目侧栏搜的是文档，
		// 同一个按钮在两个域里必须是两份结果。
		expect(isStudioContentScreen("studio-types")).toBe(true);
		expect(isStudioContentScreen("studio-conversations")).toBe(true);
		expect(isStudioContentScreen("projects")).toBe(false);
		expect(isStudioContentScreen("project")).toBe(false);
		expect(isStudioContentScreen("generation-history")).toBe(true);
	});

	it("falls back to a rendered panel for screens that have no panel yet", () => {
		expect(sidebarStackScreen("project-asset-library")).toBe("project");
		expect(sidebarStackScreen("project-settings")).toBe("settings");
		expect(sidebarStackScreen("generation-history")).toBe("studio-types");
		expect(sidebarStackScreen("asset-library")).toBe("projects");
		expect(sidebarStackScreen("project")).toBe("project");
	});

	it("keeps a screen that has its own panel instead of falling back", () => {
		expect(sidebarStackScreen("global-agent")).toBe("global-agent");
		expect(sidebarStackScreen("global-agent-archive")).toBe("global-agent-archive");
	});
});
