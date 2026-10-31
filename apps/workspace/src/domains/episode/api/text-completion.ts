import httpClient from "@/shared/lib/http";

interface EpisodeTextCompletionResponse {
	text: string;
}

/**
 * Runs one non-persisted text completion for an episode workbench tool.
 *
 * The server reuses the configured text model and does not create a generation
 * task or history record.
 */
export async function completeEpisodeText(
	prompt: string,
	systemInstruction: string,
	signal?: AbortSignal,
): Promise<string> {
	const response = await httpClient.post<EpisodeTextCompletionResponse>(
		"/generation/text/complete",
		{ prompt, systemInstruction },
		{ timeout: 120_000, signal },
	);
	return response.data.text;
}
