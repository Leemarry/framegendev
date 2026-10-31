import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SWRConfig } from "swr";
import { PhotoProvider } from "react-photo-view";
import {
	getSelectedGenerationAssets,
	updateSelectedGenerationAsset,
	type SelectedGenerationAsset,
} from "@/domains/generation/api/generation";
import { useSelectedGenerationAssets } from "@/domains/generation/hooks/useSelectedGenerationAssets";
import { DocumentGenerationResult } from "./DocumentGenerationResult";

vi.mock("@/domains/generation/api/generation", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/domains/generation/api/generation")>()),
	getSelectedGenerationAssets: vi.fn(),
	updateSelectedGenerationAsset: vi.fn(),
}));

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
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

const Result = () => {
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
					type: "prop",
					sourceCategory: "prop",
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
