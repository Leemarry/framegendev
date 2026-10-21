import type { BlockRange } from "./types";

export const supportsBlockImageGeneration = (range: BlockRange): boolean =>
	range.nodeType === "heading" && range.headingLevel === 2;
