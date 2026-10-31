import type { PromptPack, PromptPackContents, PromptPackEntry } from "@/domains/settings/api/packs";
import type { SkillMeta } from "@/domains/settings/api/skills";
import { orderSkillsByPackTag } from "./skill-order";

export interface CatalogSkill extends SkillMeta {
	key: string;
	entry?: PromptPackEntry;
	aliases: string[];
	active: boolean;
	takeoverKey?: string;
}

/** Keep real external entries but hide virtual aliases of disabled default skills in the slash picker. */
export const filterDisabledDefaultAliases = (skills: SkillMeta[], packs: PromptPack[]) => {
	const disabled = new Set(
		packs
			.filter((pack) => pack.source === "default")
			.flatMap((pack) => pack.runtime?.disabledSkills ?? []),
	);
	const byID = new Map(packs.map((pack) => [pack.id, pack]));
	return skills.filter((skill) => {
		if (!disabled.has(skill.name) || !skill.packId) return true;
		const target = byID.get(skill.packId)?.runtime?.overrides?.[skill.name];
		return !target || target === skill.name;
	});
};

/** Management lists stored entries; runtime aliases are metadata, never extra entries. */
export const buildSkillCatalog = (
	packs: PromptPack[],
	contents: PromptPackContents[],
	runtimeSkills: SkillMeta[],
): CatalogSkill[] => {
	const packById = new Map(packs.map((pack) => [pack.id, pack]));
	const runtimeByName = new Map(runtimeSkills.map((skill) => [skill.name, skill]));
	const rows: CatalogSkill[] = contents.flatMap(({ entries }) =>
		entries
			.filter((entry) => entry.kind === "skill" && entry.metadata?.hidden !== true)
			.map((entry) => {
				const pack = packById.get(entry.packId);
				const aliases = Object.entries(pack?.runtime?.overrides ?? {})
					.filter(([alias, target]) => target === entry.slug && alias !== target)
					.map(([alias]) => alias);
				return {
					key: entry.id,
					entry,
					name: entry.slug,
					title: entry.title || entry.name,
					description: entry.description ?? "",
					group: typeof entry.metadata?.group === "string" ? entry.metadata.group : undefined,
					packId: entry.packId,
					source: entry.source,
					overridden: Boolean(entry.overriddenFrom),
					aliases,
					active: Boolean(
						pack?.enabled &&
						!(pack.source === "default" && pack.runtime?.disabledSkills?.includes(entry.slug)),
					),
				};
			}),
	);
	const byIdentity = new Map(rows.map((row) => [`${row.packId}/${row.name}`, row]));
	for (const row of rows) {
		if (!row.packId || !packById.get(row.packId)?.enabled) continue;
		const resolved = runtimeByName.get(row.name);
		if (!resolved?.packId || resolved.packId === row.packId) continue;
		const winner = packById.get(resolved.packId);
		const target = winner?.runtime?.overrides?.[row.name] ?? row.name;
		row.takeoverKey = byIdentity.get(`${resolved.packId}/${target}`)?.key;
	}
	// Protected imported packs remain disabled placeholders from the public runtime index.
	for (const skill of runtimeSkills) {
		const pack = packs.find((item) => item.id === skill.packId);
		if (pack?.source !== "imported") continue;
		rows.push({
			...skill,
			key: `${skill.packId}/skill/${skill.name}`,
			aliases: [],
			active: pack.enabled,
		});
	}
	return orderSkillsByPackTag(rows, packs);
};
