import { describe, expect, it } from "vitest";
import type { PromptPack, PromptPackContents } from "@/domains/settings/api/packs";
import type { SkillMeta } from "@/domains/settings/api/skills";
import { buildSkillCatalog, filterDisabledDefaultAliases } from "./skill-catalog";

describe("catalog capability resolution", () => {
	it("shows the actual external winner for any package name", () => {
		const builtin: PromptPack = {
			id: "builtin",
			name: "默认",
			source: "default",
			version: "1",
			enabled: true,
			runtime: { disabledSkills: ["writer"] },
		};
		const external: PromptPack = {
			id: "vendor.my-choice",
			name: "我的自定义包",
			source: "local",
			version: "1",
			enabled: true,
			runtime: { overrides: { writer: "advanced-writer" } },
		};
		const contents: PromptPackContents[] = [
			{
				pack: builtin,
				entries: [
					{
						id: "builtin/skill/writer",
						packId: "builtin",
						kind: "skill",
						slug: "writer",
						name: "writer",
						body: "默认",
						source: "pack",
					},
				],
			},
			{
				pack: external,
				entries: [
					{
						id: "vendor.my-choice/skill/advanced-writer",
						packId: external.id,
						kind: "skill",
						slug: "advanced-writer",
						name: "advanced-writer",
						body: "外置",
						source: "pack",
					},
				],
			},
		];
		const runtime: SkillMeta[] = [
			{ name: "writer", packId: external.id, source: "pack", description: "" },
		];
		const catalog = buildSkillCatalog([builtin, external], contents, runtime);
		const base = catalog.find((row) => row.packId === builtin.id);
		const winner = catalog.find((row) => row.packId === external.id);
		expect(base?.active).toBe(false);
		expect(base?.takeoverKey).toBe(winner?.key);
		expect(winner?.aliases).toEqual(["writer"]);
		expect(catalog).toHaveLength(2);
	});
});

describe("slash picker and disabled default skills", () => {
	it("hides a disabled default alias while retaining the external skill itself", () => {
		const packs: PromptPack[] = [
			{
				id: "builtin",
				name: "默认",
				source: "default",
				version: "1",
				enabled: true,
				runtime: { disabledSkills: ["writer"] },
			},
			{
				id: "user-kit",
				name: "任意外置包",
				source: "local",
				version: "1",
				enabled: true,
				runtime: { overrides: { writer: "my-writer" } },
			},
		];
		const skills: SkillMeta[] = [
			{ name: "writer", packId: "user-kit", source: "pack", description: "兼容名称" },
			{ name: "my-writer", packId: "user-kit", source: "pack", description: "外置实体" },
		];
		expect(filterDisabledDefaultAliases(skills, packs).map((item) => item.name)).toEqual([
			"my-writer",
		]);
		expect(filterDisabledDefaultAliases(skills, [{ ...packs[0], runtime: {} }, packs[1]])).toEqual(
			skills,
		);
	});

	it("retains an actual external skill with the same name, not a virtual alias", () => {
		const packs: PromptPack[] = [
			{
				id: "builtin",
				name: "默认",
				source: "default",
				version: "1",
				enabled: true,
				runtime: { disabledSkills: ["writer"] },
			},
			{ id: "own-kit", name: "我的包", source: "local", version: "1", enabled: true },
		];
		const skills: SkillMeta[] = [
			{ name: "writer", packId: "own-kit", source: "pack", description: "外置实体" },
		];
		expect(filterDisabledDefaultAliases(skills, packs)).toEqual(skills);
	});
});
