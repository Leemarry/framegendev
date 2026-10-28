import { describe, expect, it } from "vitest";
import {
	collectSkillGroups,
	filterSkillsByGroup,
	skillGroupAll,
	skillGroupOf,
	skillGroupUngrouped,
} from "@/domains/settings/lib/skill-group";

const skill = (name: string, group?: string) => ({ name, group });

describe("skillGroupOf", () => {
	it("falls back to the ungrouped bucket when group is missing or blank", () => {
		expect(skillGroupOf(skill("a"))).toBe(skillGroupUngrouped);
		expect(skillGroupOf(skill("a", "   "))).toBe(skillGroupUngrouped);
	});

	it("trims the declared group", () => {
		expect(skillGroupOf(skill("a", " 写作 "))).toBe("写作");
	});
});

describe("collectSkillGroups", () => {
	it("keeps first-seen order and does not duplicate groups", () => {
		const groups = collectSkillGroups([
			skill("screenplay-writer", "写作"),
			skill("character-image", "出图规范"),
			skill("character-writer", "写作"),
			skill("auto-mention-resolver", "工具"),
		]);

		expect(groups).toEqual(["写作", "出图规范", "工具"]);
	});

	it("puts skills without a group into the ungrouped bucket", () => {
		expect(collectSkillGroups([skill("bazong-a"), skill("bazong-b")])).toEqual([
			skillGroupUngrouped,
		]);
	});
});

describe("filterSkillsByGroup", () => {
	const skills = [
		skill("screenplay-writer", "写作"),
		skill("character-image", "出图规范"),
		skill("legacy-skill"),
	];

	it("returns every skill for the all-group sentinel", () => {
		expect(filterSkillsByGroup(skills, skillGroupAll)).toHaveLength(skills.length);
	});

	it("returns only matching skills for a concrete group", () => {
		expect(filterSkillsByGroup(skills, "写作").map((item) => item.name)).toEqual([
			"screenplay-writer",
		]);
	});

	it("matches ungrouped skills through the ungrouped bucket", () => {
		expect(filterSkillsByGroup(skills, skillGroupUngrouped).map((item) => item.name)).toEqual([
			"legacy-skill",
		]);
	});

	it("does not mutate the source list", () => {
		filterSkillsByGroup(skills, "写作");
		expect(skills).toHaveLength(3);
	});
});
