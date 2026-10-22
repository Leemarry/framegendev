import { describe, expect, it } from "vitest";
import {
	automationKindForCategory,
	automationProfileForCategory,
	isActionableAutomationStage,
	isSettledAutomationStage,
	sectionAutomationStages,
} from "./automation-stages";

describe("automationKindForCategory", () => {
	it.each([
		["character", "catalog"],
		["prop", "catalog"],
		["scene", "catalog"],
		["storyboard", "sequence"],
		["screenplay", "source"],
	])("maps %s to %s", (category, kind) => {
		expect(automationKindForCategory(category as never)).toBe(kind);
	});

	it("treats uncategorized documents as source text", () => {
		expect(automationKindForCategory(undefined)).toBe("source");
		expect(automationKindForCategory(null)).toBe("source");
	});
});

describe("automationProfileForCategory", () => {
	it("gives catalogs image output and sequences video output", () => {
		expect(automationProfileForCategory("prop")).toMatchObject({
			generates: true,
			outputKind: "image",
		});
		expect(automationProfileForCategory("storyboard")).toMatchObject({
			generates: true,
			outputKind: "video",
		});
	});

	it("keeps screenplay as a non-generating source stage", () => {
		expect(automationProfileForCategory("screenplay")).toMatchObject({
			generates: false,
			outputKind: null,
		});
	});
});

describe("sectionAutomationStages", () => {
	it("only treats not_started and failed as actionable", () => {
		expect(sectionAutomationStages.filter(isActionableAutomationStage)).toEqual([
			"not_started",
			"failed",
		]);
	});

	it("only treats succeeded and failed as settled", () => {
		expect(sectionAutomationStages.filter(isSettledAutomationStage)).toEqual([
			"succeeded",
			"failed",
		]);
	});
});
