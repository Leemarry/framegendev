import { completeEpisodeText } from "./text-completion";

/** Runs a non-persisted text completion for caption translation. */
export async function completeCaptionTranslation(
	prompt: string,
	systemInstruction: string,
): Promise<string> {
	return completeEpisodeText(prompt, systemInstruction);
}
