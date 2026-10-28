export interface GenerationHistoryAvailabilityInput {
	error: unknown;
	isLoading: boolean;
	isValidating: boolean;
}

export interface GenerationHistoryAvailability {
	/** A read is in flight, either initial or background revalidation. */
	isReading: boolean;
	/** No usable history can be rendered; cached entries must not be shown. */
	isUnavailable: boolean;
}

/**
 * Background revalidation keeps the previous task data in SWR. Treat only the
 * initial read (no data yet) or a read error as unavailable so a refresh does
 * not unmount the result grid and replace it with a loading placeholder.
 */
export const generationHistoryAvailability = ({
	error,
	isLoading,
	isValidating,
}: GenerationHistoryAvailabilityInput): GenerationHistoryAvailability => ({
	isReading: isLoading || isValidating,
	isUnavailable: isLoading || Boolean(error),
});
