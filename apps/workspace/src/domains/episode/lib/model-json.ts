/**
 * Extracts the first JSON payload from a text-model response.
 *
 * Models sometimes wrap JSON in a Markdown fence or add a short preamble; the
 * workbench parsers still validate the full payload after extraction.
 */
export function extractJsonPayload(raw: string): string {
	const trimmed = raw.trim();
	const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
	const candidate = fenced?.[1]?.trim() ?? trimmed;
	const arrayStart = candidate.indexOf("[");
	const objectStart = candidate.indexOf("{");
	if (arrayStart >= 0 && (objectStart < 0 || arrayStart < objectStart)) {
		const arrayEnd = candidate.lastIndexOf("]");
		if (arrayEnd > arrayStart) return candidate.slice(arrayStart, arrayEnd + 1);
	}
	if (objectStart >= 0) {
		const objectEnd = candidate.lastIndexOf("}");
		if (objectEnd > objectStart) return candidate.slice(objectStart, objectEnd + 1);
	}
	return candidate;
}
