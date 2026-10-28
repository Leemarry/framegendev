import { describe, expect, it } from "vitest";
import { generationHistoryAvailability } from "./generation-history-state";

describe("generationHistoryAvailability", () => {
	it("keeps cached history available while revalidating", () => {
		expect(
			generationHistoryAvailability({
				error: null,
				isLoading: false,
				isValidating: true,
			}),
		).toEqual({ isReading: true, isUnavailable: false });
	});

	it("marks the initial read as unavailable", () => {
		expect(
			generationHistoryAvailability({
				error: null,
				isLoading: true,
				isValidating: true,
			}),
		).toEqual({ isReading: true, isUnavailable: true });
	});

	it("marks a read error as unavailable", () => {
		expect(
			generationHistoryAvailability({
				error: new Error("offline"),
				isLoading: false,
				isValidating: false,
			}),
		).toEqual({ isReading: false, isUnavailable: true });
	});

	it("marks settled history as available", () => {
		expect(
			generationHistoryAvailability({
				error: null,
				isLoading: false,
				isValidating: false,
			}),
		).toEqual({ isReading: false, isUnavailable: false });
	});
});
