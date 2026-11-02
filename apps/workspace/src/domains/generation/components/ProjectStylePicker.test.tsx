import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { expect, it, vi } from "vitest";
import { ProjectStylePicker } from "./ProjectStylePicker";

vi.mock("@/domains/projects/api/projects", () => ({
	projectConfigKey: (id: string) => `/projects/${id}/config`,
	formatProjectStyleVersion: (version: string) => version,
	getProjectConfig: async () => ({
		projectStyleSupported: true,
		styleVersions: [
			{ version: "v1", name: "手绘", prompt: "柔和描线", referenceAssetIds: ["asset-1"] },
		],
	}),
}));

it("shows the project style, warns about a duplicate and allows a one-time opt out", async () => {
	Element.prototype.scrollIntoView = vi.fn();
	const onChange = vi.fn();
	render(
		<SWRConfig value={{ provider: () => new Map() }}>
			<ProjectStylePicker
				projectId="p"
				value={{ mode: "current" }}
				onChange={onChange}
				supportsReferences={false}
				supplements={[{ referencePrompt: "柔和描线" }]}
			/>
		</SWRConfig>,
	);
	await waitFor(() => expect(screen.getByText(/追加提示词与项目风格完全相同/)).toBeTruthy());
	expect(screen.getByText(/当前模型未确认支持/)).toBeTruthy();
	fireEvent.click(screen.getByLabelText("项目风格"));
	fireEvent.keyDown(await screen.findByRole("option", { name: "本次不使用项目风格" }), {
		key: "Enter",
	});
	expect(onChange).toHaveBeenCalledWith({ mode: "none", useReference: undefined });
});
