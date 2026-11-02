import { cleanup, act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePromptOptimize } from "./usePromptOptimize";

const mocks = vi.hoisted(() => ({
	getLocalTextAgents: vi.fn(),
	onOptimized: vi.fn(),
	streamGenerationText: vi.fn(),
}));

vi.mock("@/domains/generation/api/generation", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/generation/api/generation")>();
	return {
		...actual,
		getLocalTextAgents: mocks.getLocalTextAgents,
		streamGenerationText: mocks.streamGenerationText,
	};
});

const Harness = () => {
	const optimizer = usePromptOptimize({
		catalog: { families: [], models: [], providers: [], routes: [], versions: [] },
		onOptimized: vi.fn(),
	});
	return (
		<button
			type="button"
			disabled={!optimizer.canOptimize}
			onClick={() =>
				void optimizer.optimize({
					currentPrompt: "a hero",
					referenceName: "cinematic",
					referencePrompt: "cinematic lighting",
				})
			}
		>
			{optimizer.codexAvailable ? "Codex ready" : "Unavailable"}
		</button>
	);
};

const ConcurrentHarness = () => {
	const optimizer = usePromptOptimize({
		catalog: { families: [], models: [], providers: [], routes: [], versions: [] },
		onOptimized: mocks.onOptimized,
	});
	return (
		<button
			type="button"
			disabled={!optimizer.canOptimize}
			onClick={() =>
				void optimizer.optimize({
					currentPrompt: "a hero",
					referenceName: "cinematic",
					referencePrompt: "cinematic lighting",
				})
			}
		>
			{optimizer.isOptimizing ? "Optimizing" : "Ready"}
		</button>
	);
};

const CatalogHarness = ({ preferCodex }: { preferCodex: boolean }) => {
	const optimizer = usePromptOptimize({
		catalog: {
			families: [{ id: "gpt", kind: "text", label: "GPT" }],
			models: [],
			providers: [],
			routes: [
				{
					adapter: "openai.responses",
					async: false,
					configured: true,
					docUrl: "",
					familyId: "gpt",
					id: "route-gpt",
					kind: "text",
					label: "GPT",
					model: "gpt",
					params: [],
					provider: "openai",
					status: "available",
					supportsReferenceUrls: false,
					versionId: "gpt-v1",
				},
			],
			versions: [
				{
					canonicalModel: "gpt",
					capabilities: { async: false, supportsReferenceUrls: false },
					familyId: "gpt",
					id: "gpt-v1",
					kind: "text",
					label: "GPT",
				},
			],
		},
		onOptimized: vi.fn(),
		preferCodex,
	});
	return (
		<button
			type="button"
			disabled={!optimizer.canOptimize}
			onClick={() =>
				void optimizer.optimize({
					currentPrompt: "a hero",
					referenceName: "cinematic",
					referencePrompt: "cinematic lighting",
				})
			}
		>
			Optimize
		</button>
	);
};

const KindHarness = ({
	promptKind,
	referencePreviousShot,
	documentContext,
	instructions,
}: {
	promptKind: "image" | "video";
	referencePreviousShot?: boolean;
	instructions?: string;
	documentContext?: {
		projectId?: string;
		documentId?: string;
		sectionId?: string;
	};
}) => {
	const optimizer = usePromptOptimize({
		catalog: { families: [], models: [], providers: [], routes: [], versions: [] },
		documentContext,
		onOptimized: vi.fn(),
		promptKind,
	});
	return (
		<button
			type="button"
			disabled={!optimizer.canOptimize}
			onClick={() =>
				void optimizer.optimize({
					currentPrompt: "a hero",
					instructions,
					referenceName: "cinematic",
					referencePreviousShot,
					referencePrompt: "cinematic lighting",
				})
			}
		>
			Optimize {promptKind}
		</button>
	);
};

const PreviewHarness = ({ promptKind }: { promptKind: "image" | "video" }) => {
	const optimizer = usePromptOptimize({
		catalog: { families: [], models: [], providers: [], routes: [], versions: [] },
		onOptimized: mocks.onOptimized,
		promptKind,
	});
	return (
		<button
			type="button"
			disabled={!optimizer.canOptimize}
			onClick={() =>
				void optimizer.optimize({
					currentPrompt: "a hero",
					referenceName: "cinematic",
					referencePrompt: "cinematic lighting",
				})
			}
		>
			Preview {promptKind}
		</button>
	);
};

const CustomInstructionHarness = () => {
	const optimizer = usePromptOptimize({
		buildUserPrompt: (input) => `rewrite:${input.currentPrompt}`,
		catalog: { families: [], models: [], providers: [], routes: [], versions: [] },
		onOptimized: vi.fn(),
		systemInstruction: "custom-system",
	});
	return (
		<button
			type="button"
			disabled={!optimizer.canOptimize}
			onClick={() =>
				void optimizer.optimize({
					currentPrompt: "a hero",
					referenceName: "text",
					referencePrompt: "",
				})
			}
		>
			Rewrite
		</button>
	);
};

describe("usePromptOptimize", () => {
	afterEach(cleanup);
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.getLocalTextAgents.mockResolvedValue([{ id: "codex", name: "Codex", models: [] }]);
		mocks.streamGenerationText.mockImplementation(async (_request, handlers) => {
			handlers.onDone?.({ text: "optimized", status: "completed" });
		});
	});

	it.each(["codebuddy", "dsh"])(
		"submits the discovered %s model without a Codex dependency",
		async (id) => {
			mocks.getLocalTextAgents.mockResolvedValue([
				{ id, name: id, models: [{ id: "relay/model", name: "Detected model" }] },
			]);
			render(
				<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
					<Harness />
				</SWRConfig>,
			);
			const button = screen.getByRole("button", { name: "Unavailable" });
			await waitFor(() => expect(button).not.toBeDisabled());
			fireEvent.click(button);
			await waitFor(() => expect(mocks.streamGenerationText).toHaveBeenCalledTimes(1));
			expect(mocks.streamGenerationText.mock.calls[0][0]).toMatchObject({
				routeId: `local-agent/${id}/relay/model`,
				model: "relay/model",
			});
		},
	);

	it("uses Codex when no configured text route exists", async () => {
		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<Harness />
			</SWRConfig>,
		);

		const button = await screen.findByRole("button", { name: "Codex ready" });
		fireEvent.click(button);

		await waitFor(() => expect(mocks.streamGenerationText).toHaveBeenCalledTimes(1));
		expect(mocks.streamGenerationText.mock.calls[0]?.[0]).toMatchObject({
			kind: "text",
			model: "",
			prompt: "a hero",
			routeId: "",
			textExecutor: "codex",
			promptOptimization: {
				referenceName: "cinematic",
				referencePrompt: "cinematic lighting",
				targetKind: "image",
			},
		});
	});

	it("keeps the newer request active when an aborted request finishes", async () => {
		const finish: Array<() => void> = [];
		mocks.streamGenerationText.mockImplementation(
			() => new Promise<void>((resolve) => finish.push(resolve)),
		);
		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<ConcurrentHarness />
			</SWRConfig>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Ready" }));
		await waitFor(() => expect(finish).toHaveLength(1));
		fireEvent.click(screen.getByRole("button", { name: "Optimizing" }));
		await waitFor(() => expect(finish).toHaveLength(2));
		await act(async () => finish[0]?.());
		expect(screen.getByRole("button", { name: "Optimizing" })).toBeTruthy();
		await act(async () => finish[1]?.());
		expect(screen.getByRole("button", { name: "Ready" })).toBeTruthy();
	});

	it("uses Codex when it is preferred even if a configured text route exists", async () => {
		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<CatalogHarness preferCodex />
			</SWRConfig>,
		);

		fireEvent.click(await screen.findByRole("button", { name: "Optimize" }));

		await waitFor(() => expect(mocks.streamGenerationText).toHaveBeenCalledTimes(1));
		expect(mocks.streamGenerationText.mock.calls[0]?.[0]).toMatchObject({
			routeId: "",
			textExecutor: "codex",
		});
	});

	it("sends custom rewrite instructions through the same streaming path", async () => {
		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<CustomInstructionHarness />
			</SWRConfig>,
		);

		fireEvent.click(await screen.findByRole("button", { name: "Rewrite" }));

		await waitFor(() => expect(mocks.streamGenerationText).toHaveBeenCalledTimes(1));
		expect(mocks.streamGenerationText.mock.calls[0]?.[0]).toMatchObject({
			prompt: "rewrite:a hero",
			params: { system_instruction: "custom-system" },
		});
		expect(mocks.streamGenerationText.mock.calls[0]?.[0].promptOptimization).toBeUndefined();
	});

	it("leaves the video instruction to the server and forwards the previous-shot switch", async () => {
		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<KindHarness
					documentContext={{
						documentId: "doc-storyboard",
						projectId: "project-a",
						sectionId: "section-2",
					}}
					instructions="保留风铃声音"
					promptKind="video"
					referencePreviousShot={false}
				/>
			</SWRConfig>,
		);

		fireEvent.click(await screen.findByRole("button", { name: "Optimize video" }));

		await waitFor(() => expect(mocks.streamGenerationText).toHaveBeenCalledTimes(1));
		const request = mocks.streamGenerationText.mock.calls[0]?.[0];
		expect(request.prompt).toBe("a hero");
		expect(request.documentContext).toEqual({
			documentId: "doc-storyboard",
			projectId: "project-a",
			sectionId: "section-2",
		});
		expect(request.params?.system_instruction).toBeUndefined();
		expect(request.promptOptimization).toMatchObject({
			instructions: "保留风铃声音",
			targetKind: "video",
			referencePreviousShot: false,
		});
	});

	it("does not stream partial storyboard video output into the editor", async () => {
		mocks.streamGenerationText.mockImplementation(async (_request, handlers) => {
			handlers.onDelta?.("## 镜02 partial");
			handlers.onDone?.({ status: "completed", text: "## 镜02 final" });
		});
		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<PreviewHarness promptKind="video" />
			</SWRConfig>,
		);

		fireEvent.click(await screen.findByRole("button", { name: "Preview video" }));

		await waitFor(() => expect(mocks.onOptimized).toHaveBeenCalledWith("## 镜02 final"));
		expect(mocks.onOptimized).toHaveBeenCalledTimes(1);
	});

	it("keeps the shared instruction for image generation", async () => {
		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<KindHarness promptKind="image" />
			</SWRConfig>,
		);

		fireEvent.click(await screen.findByRole("button", { name: "Optimize image" }));

		await waitFor(() => expect(mocks.streamGenerationText).toHaveBeenCalledTimes(1));
		const instruction = mocks.streamGenerationText.mock.calls[0]?.[0].params?.system_instruction;
		expect(instruction).toContain("你是提示词优化助手");
		expect(instruction).not.toContain("视频提示词优化助手");
	});
});
