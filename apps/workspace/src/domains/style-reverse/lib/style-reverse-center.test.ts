import { beforeEach, expect, it, vi } from "vitest";
import { useStyleReverseCenter } from "./style-reverse-center";

const mocks = vi.hoisted(() => ({ reverse: vi.fn() }));
vi.mock("../api/style-reverse", () => ({ reverseStyleFromImage: mocks.reverse }));

beforeEach(() => {
	useStyleReverseCenter.setState({ sessions: {} });
	vi.resetAllMocks();
});

it("finishes after a view unsubscribes and restores the result for its project", async () => {
	let finish!: (value: string) => void;
	mocks.reverse.mockReturnValue(
		new Promise<string>((resolve) => {
			finish = resolve;
		}),
	);
	const center = useStyleReverseCenter.getState();
	center.initialize("project:a", [{ name: "image", url: "/image" }]);
	const unsubscribe = useStyleReverseCenter.subscribe(() => {});
	const run = center.run("project:a", { imageUrls: ["/image"], systemInstruction: "style" });
	unsubscribe();
	expect(useStyleReverseCenter.getState().sessions["project:a"].status).toBe("running");
	finish('{"name":"风格","stylePrompt":"柔和描线"}');
	await run;
	center.initialize("project:a", []);
	expect(useStyleReverseCenter.getState().sessions["project:a"].result?.stylePrompt).toBe(
		"柔和描线",
	);
	expect(useStyleReverseCenter.getState().sessions["project:a"].references).toHaveLength(1);
	expect(useStyleReverseCenter.getState().sessions["project:b"]).toBeUndefined();
});
