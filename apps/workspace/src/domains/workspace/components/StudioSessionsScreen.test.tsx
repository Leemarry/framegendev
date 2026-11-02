import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioSessionsScreen } from "./ProjectNavigatorPanels";

vi.mock("@/domains/generation/api/generation", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/domains/generation/api/generation")>();
	return {
		...actual,
		getGenerationConversations: vi.fn(async () => ({ conversations: [] })),
	};
});

describe("StudioSessionsScreen", () => {
	afterEach(() => {
		cleanup();
	});

	it("offers the same global search entry as the project sidebar", async () => {
		const onOpenSearch = vi.fn();

		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<StudioSessionsScreen
					activeConversationId=""
					activeTab="image"
					onOpenSearch={onOpenSearch}
					onOpenSettings={vi.fn()}
					onSelectConversation={vi.fn()}
				/>
			</SWRConfig>,
		);

		fireEvent.click(await screen.findByRole("button", { name: /全局搜索/ }));

		expect(onOpenSearch).toHaveBeenCalledOnce();
	});

	it("keeps the new-conversation action below the search field", async () => {
		render(
			<SWRConfig value={{ provider: () => new Map() }}>
				<StudioSessionsScreen
					activeConversationId=""
					activeTab="image"
					onOpenSettings={vi.fn()}
					onSelectConversation={vi.fn()}
				/>
			</SWRConfig>,
		);

		expect(await screen.findByRole("button", { name: /新建/ })).toBeTruthy();
		expect(screen.queryByRole("button", { name: /全局搜索/ })).toBeNull();
	});
});
