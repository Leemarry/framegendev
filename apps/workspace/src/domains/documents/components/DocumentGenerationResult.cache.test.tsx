import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SWRConfig, useSWRConfig } from "swr";
import { PhotoProvider } from "react-photo-view";
import {
	getSelectedGenerationAssets,
	deleteSelectedGenerationAsset,
	selectedGenerationAssetsQueryKey,
	updateSelectedGenerationAsset,
	type SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { useSelectedGenerationAssets } from "@/domains/generation/hooks/useSelectedGenerationAssets";
import { DocumentGenerationResult } from "./DocumentGenerationResult";

vi.mock("@/domains/generation/api/generation", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/domains/generation/api/generation")>()),
	getSelectedGenerationAssets: vi.fn(),
	deleteSelectedGenerationAsset: vi.fn(),
	updateSelectedGenerationAsset: vi.fn(),
}));

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
});

it.each(["character", "scene", "prop"] as const)(
	"clears the %s main image without removing history and permits selecting a version again",
	async (resourceType) => {
		let saved: SelectedGenerationAsset | null = { ...original, resourceType };
		vi.mocked(getSelectedGenerationAssets).mockImplementation(async () => ({
			assets: saved ? [saved] : [],
		}));
		vi.mocked(deleteSelectedGenerationAsset).mockImplementation(async () => {
			saved = null;
			return { deleted: true };
		});
		vi.mocked(updateSelectedGenerationAsset).mockImplementation(async () => {
			saved = {
				...original,
				resourceType,
				id: "selected-two",
				taskId: "two",
				assetIndex: 2,
				url: "/two.png",
			};
			return { asset: saved };
		});
		render(
			<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
				<Result resourceType={resourceType} />
			</SWRConfig>,
		);
		await screen.findByText("主图");
		fireEvent.click(screen.getByRole("button", { name: "取消主图" }));
		await waitFor(() =>
			expect(deleteSelectedGenerationAsset).toHaveBeenCalledWith("p", "selected-one"),
		);
		expect(await screen.findByText("暂无主图")).toBeVisible();
		expect(screen.queryByAltText("钱袋")).toBeNull();
		expect(screen.getByRole("button", { name: "查看版本 1" })).toBeVisible();
		expect(screen.getByRole("button", { name: "查看版本 2" })).toBeVisible();
		expect(screen.getByRole("button", { name: "查看版本 1" })).toHaveAttribute(
			"aria-pressed",
			"false",
		);
		expect(screen.getByRole("button", { name: "查看版本 2" })).toHaveAttribute(
			"aria-pressed",
			"false",
		);
		expect(screen.getByRole("button", { name: "设为主图" })).toBeDisabled();
		fireEvent.click(screen.getByRole("button", { name: "查看版本 2" }));
		expect(screen.queryByAltText("钱袋")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "设为主图" }));
		expect(await screen.findByAltText("钱袋")).toHaveAttribute("src", "/two.png");
	},
);

it("shows the empty state when the shared selection is cleared from another view", async () => {
	let saved: SelectedGenerationAsset | null = original;
	vi.mocked(getSelectedGenerationAssets).mockImplementation(async () => ({
		assets: saved ? [saved] : [],
	}));
	const ExternalClear = () => {
		const { mutate } = useSWRConfig();
		return (
			<button
				onClick={() => {
					saved = null;
					void mutate(selectedGenerationAssetsQueryKey("p"));
				}}
			>
				模拟弹窗取消
			</button>
		);
	};
	render(
		<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
			<Result />
			<ExternalClear />
		</SWRConfig>,
	);
	await screen.findByText("主图");
	fireEvent.click(screen.getByRole("button", { name: "模拟弹窗取消" }));
	expect(await screen.findByText("暂无主图")).toBeVisible();
	expect(screen.queryByAltText("钱袋")).toBeNull();
	expect(screen.getByRole("button", { name: "查看版本 1" })).toBeVisible();
});

const original: SelectedGenerationAsset = {
	id: "selected-one",
	kind: "image",
	resourceType: "prop",
	resourceId: "section_a",
	sourceDocumentId: "book",
	taskId: "one",
	assetIndex: 0,
	url: "/one.png",
};

const Result = ({ resourceType = "prop" }: { resourceType?: "character" | "scene" | "prop" }) => {
	const { assets, isLoading } = useSelectedGenerationAssets("p");
	if (isLoading) return null;
	return (
		<PhotoProvider>
			<DocumentGenerationResult
				projectId="p"
				resource={{
					id: "prop:book:section_a",
					blockId: "section_a",
					sectionId: "section_a",
					documentId: "book",
					documentTitle: "道具册",
					title: "钱袋",
					type: resourceType,
					sourceCategory: resourceType,
					canGenerate: true,
					generatedImageCount: 2,
					headingLevel: 2,
					headingOccurrence: 1,
					markdown: "## 钱袋\n皮革",
				}}
				versions={[
					{ key: "one:0", taskId: "one", slotIndex: 0, src: "/one.png" },
					{ key: "two:2", taskId: "two", slotIndex: 2, src: "/two.png" },
				]}
				partialOutputs={[]}
				selectedAssets={assets}
				checked={false}
				onToggleChecked={vi.fn()}
				disabled={false}
				onGenerate={vi.fn()}
			/>
		</PhotoProvider>
	);
};

it("updates the primary image immediately in the page's SWR provider after saving", async () => {
	let saved = original;
	vi.mocked(getSelectedGenerationAssets).mockImplementation(async () => ({ assets: [saved] }));
	vi.mocked(updateSelectedGenerationAsset).mockImplementation(async () => {
		saved = { ...original, id: "selected-two", taskId: "two", assetIndex: 2, url: "/two.png" };
		return { asset: saved };
	});
	render(
		<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
			<Result />
		</SWRConfig>,
	);
	await screen.findByText("主图");
	fireEvent.click(screen.getByRole("button", { name: "查看版本 2" }));
	expect(screen.queryByText("主图")).not.toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "设为主图" }));
	await waitFor(() => expect(updateSelectedGenerationAsset).toHaveBeenCalledTimes(1));
	expect(await screen.findByText("主图")).toBeVisible();
	expect(screen.queryByRole("button", { name: "设为主图" })).not.toBeInTheDocument();
	expect(screen.getByText("版本 2 / 2")).toBeVisible();
	fireEvent.click(screen.getByRole("button", { name: "查看版本 1" }));
	expect(screen.queryByText("主图")).not.toBeInTheDocument();
	expect(screen.getByRole("button", { name: "设为主图" })).toBeEnabled();
});
