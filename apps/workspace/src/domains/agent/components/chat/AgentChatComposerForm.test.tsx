import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentChatComposerForm } from "./AgentChatComposerForm";

vi.mock("@/domains/agent/components/AgentComposer", () => ({ AgentComposer: () => <div /> }));
vi.mock("@/domains/agent/components/chat/AgentRuntimeConfigControls", () => ({
	AgentRuntimeConfigControls: () => <div />,
}));

const props = (): ComponentProps<typeof AgentChatComposerForm> => ({
	attachments: [],
	canSubmit: true,
	composerContext: "default",
	composerRef: createRef(),
	disabled: false,
	fileInputRef: createRef(),
	isRuntimeConfigLoading: false,
	isSkillsLoading: false,
	isStopping: false,
	openComments: [],
	permissionValue: "",
	reasoningValue: "",
	speedValue: "",
	runtimeConfigErrorMessage: "",
	selectedModel: "",
	skillItems: [],
	skillsErrorMessage: "",
	sopMode: false,
	sopAvailable: true,
	sopLoading: false,
	sopLocked: false,
	sopUsedThisTurn: false,
	onSopModeChange: vi.fn(),
	onAttachFiles: vi.fn(),
	onComposerChange: vi.fn(),
	onModelChange: vi.fn(),
	onOpenRuntimeSettings: vi.fn(),
	onPermissionChange: vi.fn(),
	onReasoningChange: vi.fn(),
	onSpeedChange: vi.fn(),
	onRemoveAttachment: vi.fn(),
	onRemoveComment: vi.fn(),
	onRetryRuntimeConfig: vi.fn(),
	onRunPrompt: vi.fn(),
	onStopRun: vi.fn(),
	onSubmit: vi.fn(),
});

describe("SOP composer control", () => {
	afterEach(cleanup);
	it("shows and toggles the session mode", () => {
		const input = props();
		const view = render(<AgentChatComposerForm {...input} />);
		const enable = screen.getByRole("button", { name: "开启 SOP 会话模式" });
		expect(enable.getAttribute("aria-pressed")).toBe("false");
		fireEvent.click(enable);
		expect(input.onSopModeChange).toHaveBeenCalledWith(true);
		view.rerender(<AgentChatComposerForm {...input} sopMode />);
		const disable = screen.getByRole("button", { name: "关闭 SOP 会话模式" });
		expect(disable.getAttribute("aria-pressed")).toBe("true");
		expect(disable.textContent).toContain("SOP 已开启");
		fireEvent.click(disable);
		expect(input.onSopModeChange).toHaveBeenLastCalledWith(false);
	});

	it("does not claim availability when the skill is missing", () => {
		const input = props();
		const view = render(<AgentChatComposerForm {...input} sopAvailable={false} />);
		expect(screen.getByRole("button", { name: "开启 SOP 会话模式" })).toBeDisabled();
		view.rerender(<AgentChatComposerForm {...input} sopMode sopAvailable={false} />);
		expect(screen.getByRole("button", { name: "关闭 SOP 会话模式" }).textContent).toContain(
			"SOP 不可用",
		);
	});

	it("shows a completed SOP load without turning on session mode", () => {
		render(<AgentChatComposerForm {...props()} sopUsedThisTurn />);
		const button = screen.getByRole("button", { name: "开启 SOP 会话模式" });
		expect(button.getAttribute("aria-pressed")).toBe("false");
		expect(button.textContent).toContain("SOP 已使用");
	});

	it("keeps the project-only mode out of global chat", () => {
		render(<AgentChatComposerForm {...props()} globalScope />);
		expect(screen.queryByRole("button", { name: /SOP 会话模式/ })).toBeNull();
	});
});
