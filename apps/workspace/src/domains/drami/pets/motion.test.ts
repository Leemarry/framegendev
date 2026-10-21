import { describe, expect, it } from "vitest";
import { dramiPoses } from "../pose";
import { kikiPet } from "./builtin/kiki";
import { nomiPet } from "./builtin/nomi";
import { lerpPetFrame, petFrameForPose, petStaticFrame, tentaclePath } from "./motion";
import { builtinPets } from "./registry";

const times = [0, 120, 400, 900, 2600];

describe("pet motion engine", () => {
	it("ships every built-in pet with all six poses", () => {
		expect(builtinPets.map((pet) => pet.id)).toEqual(["nomi", "kiki", "aura", "nene"]);
		for (const pet of builtinPets) {
			for (const pose of dramiPoses) {
				expect(pet.themes[pose]).toBeTruthy();
				expect(pet.motion[pose]).toBeTruthy();
			}
		}
	});

	it.each(builtinPets.map((pet) => [pet.id, pet] as const))(
		"produces finite frames for %s in every pose",
		(_id, pet) => {
			for (const pose of dramiPoses) {
				for (const elapsed of times) {
					const frame = petFrameForPose(pet, pose, elapsed, elapsed);
					const values = [
						frame.body.x,
						frame.body.y,
						frame.body.rotate,
						frame.body.scaleX,
						frame.body.scaleY,
						frame.aura,
						frame.appendage.angle,
						frame.appendage.phase,
						frame.appendage.amplitude,
						frame.ears.left,
						frame.ears.right,
					];
					for (const value of values) expect(Number.isFinite(value)).toBe(true);
				}
			}
		},
	);

	it("lifts the pet during the 完成 jump and settles afterwards", () => {
		const duringIntro = petFrameForPose(nomiPet, "success", 1000, 300);
		expect(duringIntro.body.y).toBeLessThan(0);
		const afterIntro = petFrameForPose(nomiPet, "success", 1000, 900);
		expect(afterIntro.body.y).toBeGreaterThan(-8);
	});

	it("shakes the pet during the 异常 intro", () => {
		const frame = petFrameForPose(kikiPet, "error", 1000, 80);
		expect(Math.abs(frame.body.x)).toBeGreaterThan(0);
		expect(Math.abs(frame.body.rotate)).toBeGreaterThan(0);
	});

	it("keeps the static frame free of oscillation", () => {
		expect(petStaticFrame(nomiPet, "working")).toEqual(petStaticFrame(nomiPet, "working"));
		const staticFrame = petStaticFrame(kikiPet, "waiting");
		expect(staticFrame.body.x).toBe(1);
		expect(staticFrame.ears.left).toBe(8);
		expect(staticFrame.ears.right).toBe(-8);
	});

	it("moves the body once the pose oscillates", () => {
		const a = petFrameForPose(kikiPet, "working", 100, 1000);
		const b = petFrameForPose(kikiPet, "working", 400, 1000);
		expect(a.body.x).not.toBe(b.body.x);
	});

	it("converges a frame towards its target without overshooting", () => {
		const from = petStaticFrame(nomiPet, "idle");
		const to = petStaticFrame(nomiPet, "waiting");
		const middle = lerpPetFrame(from, to, 0.5);
		expect(middle.body.x).toBeCloseTo((from.body.x + to.body.x) / 2, 5);
		expect(lerpPetFrame(from, to, 1).body.rotate).toBe(to.body.rotate);
		expect(lerpPetFrame(from, to, 0).body.rotate).toBe(from.body.rotate);
	});

	it("rebuilds tentacle paths from the wave phase", () => {
		const tentacles = nomiPet.art.appendage;
		expect(tentacles?.kind).toBe("tentacles");
		if (tentacles?.kind !== "tentacles") return;
		expect(tentaclePath(tentacles, 0, 0, 1)).not.toBe(tentaclePath(tentacles, 0, 2, 1));
		expect(tentaclePath(tentacles, 0, 0, 1)).toContain("M 44.0 106.0");
	});
});
