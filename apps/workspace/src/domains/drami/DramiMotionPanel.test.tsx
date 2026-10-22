import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kikiPet } from "./pets/builtin/kiki";
import { defaultPetId } from "./pets/registry";
import { dramiPoses } from "./pose";
import { useDramiPetStore } from "./store";
import { DramiMotionPanel } from "./DramiMotionPanel";

vi.mock("@/hooks/useToast", () => ({
	useToast: () => ({ error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() }),
}));

const impersonatedPet = () =>
	JSON.stringify({ ...JSON.parse(JSON.stringify(kikiPet)), id: "mika", name: "Mika" });

describe("DramiMotionPanel", () => {
	beforeEach(() => {
		useDramiPetStore.setState({ activePetId: defaultPetId, importedPets: [] });
	});

	afterEach(() => {
		cleanup();
		vi.useRealTimers();
	});

	it("previews every pose and switches on click", () => {
		render(<DramiMotionPanel />);
		expect(screen.getByRole("heading", { name: "Drami 动效" })).toBeInTheDocument();

		const sequence = screen.getByRole("region", { name: "姿态控制" });
		const poseButtons = within(sequence).getAllByRole("button");
		expect(poseButtons).toHaveLength(dramiPoses.length);
		expect(screen.getByRole("heading", { name: "执行" })).toBeInTheDocument();

		fireEvent.click(within(sequence).getByRole("button", { name: /完成/ }));
		expect(screen.getByRole("heading", { name: "完成" })).toBeInTheDocument();
		expect(within(sequence).getByRole("button", { name: /完成/ })).toHaveAttribute(
			"aria-pressed",
			"true",
		);
	});

	it("previews the new 「通知」 pose without altering the other six", () => {
		render(<DramiMotionPanel />);

		const sequence = screen.getByRole("region", { name: "姿态控制" });
		fireEvent.click(within(sequence).getByRole("button", { name: /通知/ }));
		expect(screen.getByRole("heading", { name: "通知" })).toBeInTheDocument();
		expect(within(sequence).getByRole("button", { name: /通知/ })).toHaveAttribute(
			"aria-pressed",
			"true",
		);
	});

	it("steps through poses with the previous and next buttons", () => {
		render(<DramiMotionPanel />);
		fireEvent.click(screen.getByRole("button", { name: "下一个姿态" }));
		expect(screen.getByRole("heading", { name: "等待" })).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "上一个姿态" }));
		expect(screen.getByRole("heading", { name: "执行" })).toBeInTheDocument();
	});

	it("advances the preview while autoplay is on and stops when switched off", () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
		render(<DramiMotionPanel />);
		expect(screen.getByRole("heading", { name: "执行" })).toBeInTheDocument();

		act(() => {
			vi.advanceTimersByTime(5200);
		});
		expect(screen.getByRole("heading", { name: "等待" })).toBeInTheDocument();

		fireEvent.click(screen.getByRole("switch", { name: "自动播放姿态" }));
		act(() => {
			vi.advanceTimersByTime(10_400);
		});
		expect(screen.getByRole("heading", { name: "等待" })).toBeInTheDocument();
	});

	it("renders the three production sizes", () => {
		render(<DramiMotionPanel />);
		for (const label of ["24 px", "40 px", "64 px"]) {
			expect(screen.getByText(label)).toBeInTheDocument();
		}
	});

	it("switches the primary pet", () => {
		render(<DramiMotionPanel />);
		const pets = screen.getByRole("region", { name: "电子小宠物" });
		expect(within(pets).getByText("Nomi")).toBeInTheDocument();
		fireEvent.click(within(pets).getByRole("radio", { name: /Kiki/ }));
		expect(useDramiPetStore.getState().activePetId).toBe("kiki");
		expect(within(pets).getByText("主使用")).toBeInTheDocument();
	});

	it("imports a new pet package and selects it", () => {
		render(<DramiMotionPanel />);
		const pets = screen.getByRole("region", { name: "电子小宠物" });
		fireEvent.click(within(pets).getByRole("button", { name: /导入新宠物/ }));
		fireEvent.change(screen.getByLabelText("粘贴宠物包 JSON"), {
			target: { value: impersonatedPet() },
		});
		fireEvent.click(screen.getByRole("button", { name: "导入" }));

		expect(useDramiPetStore.getState().activePetId).toBe("mika");
		expect(within(pets).getByText("Mika")).toBeInTheDocument();
	});

	it("keeps the dialog open and explains an invalid package", () => {
		render(<DramiMotionPanel />);
		fireEvent.click(screen.getByRole("button", { name: /导入新宠物/ }));
		fireEvent.change(screen.getByLabelText("粘贴宠物包 JSON"), {
			target: { value: '{"schemaVersion":1,"id":"mika"}' },
		});
		fireEvent.click(screen.getByRole("button", { name: "导入" }));

		expect(screen.getByRole("alert")).toHaveTextContent("name");
		expect(useDramiPetStore.getState().importedPets).toHaveLength(0);
	});
});
