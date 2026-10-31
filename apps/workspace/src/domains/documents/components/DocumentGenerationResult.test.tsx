import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PhotoProvider } from "react-photo-view";
import { updateSelectedGenerationAsset } from "@/domains/generation/api/generation";
import { DocumentGenerationResult } from "./DocumentGenerationResult";

vi.mock("@/domains/generation/api/generation", () => ({ updateSelectedGenerationAsset: vi.fn() }));
vi.mock("@/domains/generation/lib/refresh-selected-assets", () => ({
	refreshSelectedGenerationAssetDependents: vi.fn(),
}));
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});
const show = () =>
	render(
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
				selectedAssets={[
					{
						id: "selected",
						kind: "image",
						resourceType: "prop",
						resourceId: "section_a",
						sourceDocumentId: "book",
						taskId: "one",
						assetIndex: 0,
						url: "/one.png",
					},
				]}
				checked={false}
				onToggleChecked={vi.fn()}
				disabled={false}
				onGenerate={vi.fn()}
			/>
		</PhotoProvider>,
	);

it("changes preview independently and persists the original slot with precise book identity", async () => {
	vi.mocked(updateSelectedGenerationAsset).mockResolvedValue({
		asset: { id: "new", kind: "image", resourceType: "prop", assetIndex: 2 },
	});
	show();
	expect(screen.getByText("版本 1 / 2")).toBeVisible();
	fireEvent.click(screen.getByRole("button", { name: "查看版本 2" }));
	expect(screen.getByText("版本 2 / 2")).toBeVisible();
	expect(updateSelectedGenerationAsset).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "设为主图" }));
	await waitFor(() =>
		expect(updateSelectedGenerationAsset).toHaveBeenCalledWith(
			"p",
			expect.objectContaining({
				taskId: "two",
				assetIndex: 2,
				sourceDocumentId: "book",
				resourceId: "section_a",
				sourceAssetIndex: 2,
			}),
		),
	);
});
it("keeps the previous selection and candidate preview when the selection write fails", async () => {
	vi.mocked(updateSelectedGenerationAsset).mockRejectedValue(new Error("保存失败"));
	show();
	fireEvent.click(screen.getByRole("button", { name: "查看版本 2" }));
	fireEvent.click(screen.getByRole("button", { name: "设为主图" }));
	expect(await screen.findByRole("alert")).toHaveTextContent("保存失败");
	expect(screen.getByText("版本 2 / 2")).toBeVisible();
	fireEvent.click(screen.getByRole("button", { name: "查看版本 1" }));
	expect(screen.getByText("主图")).toBeVisible();
	expect(screen.queryByRole("button", { name: "设为主图" })).toBeNull();
});
