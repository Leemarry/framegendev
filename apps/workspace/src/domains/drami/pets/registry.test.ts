import { describe, expect, it } from "vitest";
import { kikiPet } from "./builtin/kiki";
import { builtinPets, findPet, importPetJson, parsePetDefinition, resolvePets } from "./registry";

const petJson = (patch: Record<string, unknown> = {}, id = "kiki-copy") => {
	const base = JSON.parse(JSON.stringify(kikiPet)) as Record<string, unknown>;
	return JSON.stringify({ ...base, id, name: "Kiki 副本", ...patch });
};

describe("pet registry", () => {
	it("lists the built-in pets and falls back to the first one", () => {
		expect(builtinPets.map((pet) => pet.id)).toEqual(["nomi", "kiki", "aura", "nene"]);
		expect(findPet("nomi", builtinPets).id).toBe("nomi");
		expect(findPet("missing", builtinPets).id).toBe("nomi");
		expect(findPet(null, builtinPets).id).toBe("nomi");
	});

	it("accepts a valid pet package and keeps unknown fields", () => {
		const text = petJson({ futureField: { keep: true } });
		const result = importPetJson(text, builtinPets);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.pet.id).toBe("kiki-copy");
		expect((result.pet as unknown as { futureField: unknown }).futureField).toEqual({
			keep: true,
		});
	});

	it("rejects broken JSON with a readable message", () => {
		const result = importPetJson("{ not json", builtinPets);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toContain("JSON");
	});

	it.each([
		["schemaVersion", { schemaVersion: 2 }, "schemaVersion"],
		["id", { id: "Bad Id" }, "id"],
		["name", { name: "" }, "name"],
		["art", { art: null }, "art"],
	])("rejects an invalid %s field", (_label, patch, expected) => {
		const parsed = parsePetDefinition(JSON.parse(petJson(patch)));
		expect(parsed.ok).toBe(false);
		if (parsed.ok) return;
		expect(parsed.error).toContain(expected);
	});

	it("rejects a package missing one pose palette", () => {
		const raw = JSON.parse(petJson()) as Record<string, unknown>;
		const themes = { ...(raw.themes as Record<string, unknown>) };
		delete themes.success;
		const parsed = parsePetDefinition({ ...raw, themes });
		expect(parsed.ok).toBe(false);
		if (parsed.ok) return;
		expect(parsed.error).toContain("success");
	});

	it("rejects a duplicate id", () => {
		const result = importPetJson(petJson({}, "nomi"), builtinPets);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toContain("nomi");
	});

	it("keeps unreadable imports instead of silently dropping them", () => {
		const valid = JSON.parse(petJson()) as unknown;
		const { pets, invalidCount } = resolvePets([valid, { id: "broken" }, valid]);
		expect(pets.map((pet) => pet.id)).toEqual(["nomi", "kiki", "aura", "nene", "kiki-copy"]);
		expect(invalidCount).toBe(2);
	});
});
