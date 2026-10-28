import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GenerationParam } from "../api/generation";
import { routeParamValues } from "../hooks/generationCatalog";
import { resolveWorkflowModelParams } from "../lib/workflow-model-params";
import { PrimaryParamControl, SecondaryParamSettings } from "./MediaGenerationDialogs";
import { WorkflowGenerationOptionFields } from "./canvas/WorkflowGenerationOptionFields";
import { resolveImageGenerationSpec } from "./imageGenerationSpec";

const duration: GenerationParam = {
	name: "duration",
	label: "时长",
	type: "select",
	allowCustom: true,
	default: "5",
	options: [{ value: "5", label: "5 秒" }],
};
afterEach(cleanup);
describe("custom parameter suggestions", () => {
	it("keeps custom selections in both request normalization paths", () => {
		expect(routeParamValues([duration], { duration: "7" })).toEqual({ duration: "7" });
		expect(resolveWorkflowModelParams({ params: [duration] }, { duration: "7" }).params).toEqual({
			duration: "7",
		});
		expect(routeParamValues([{ ...duration, allowCustom: false }], { duration: "7" })).toEqual({
			duration: "5",
		});
	});
	it("still enforces explicit parameter combination constraints", () => {
		expect(
			resolveWorkflowModelParams(
				{ params: [duration], paramCombos: [{ params: ["duration"], allowed: [["5"]] }] },
				{ duration: "7" },
			).params,
		).toEqual({ duration: "5" });
	});
	it.each(["primary", "secondary"])(
		"lets the %s control accept a value outside suggestions",
		(surface) => {
			const onChange = vi.fn();
			render(
				surface === "primary" ? (
					<PrimaryParamControl param={duration} value="7" onChange={onChange} />
				) : (
					<SecondaryParamSettings
						params={[duration]}
						values={{ duration: "7" }}
						onChange={onChange}
					/>
				),
			);
			const input = screen.getByRole("combobox", { name: "时长" });
			expect(input.tagName).toBe("INPUT");
			expect(input).toHaveValue("7");
			fireEvent.change(input, { target: { value: "12" } });
			expect(onChange).toHaveBeenLastCalledWith(
				...(surface === "primary" ? ["12"] : ["duration", "12"]),
			);
		},
	);
	it("lets canvas controls accept custom values without rewriting the saved model", () => {
		const onChange = vi.fn();
		render(
			<WorkflowGenerationOptionFields
				kind="video"
				route={{ params: [duration] }}
				config={{ modelId: "custom-route", params: { duration: "7" } }}
				onChange={onChange}
			/>,
		);
		const input = screen.getByRole("combobox", { name: "视频时长" });
		expect(input.tagName).toBe("INPUT");
		fireEvent.change(input, { target: { value: "12" } });
		expect(onChange).toHaveBeenLastCalledWith({
			modelId: "custom-route",
			params: { duration: "12" },
		});
	});
	it("leaves freely editable image parameters in the generic controls", () => {
		expect(
			resolveImageGenerationSpec(
				[
					{ ...duration, name: "aspectRatio", options: [{ value: "1:1", label: "1:1" }] },
					{
						...duration,
						name: "resolution",
						allowCustom: false,
						options: [{ value: "2K", label: "2K" }],
					},
				],
				{ aspectRatio: "7:3" },
			),
		).toBeNull();
	});
});
