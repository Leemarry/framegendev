export interface GenerationScrollAnchor {
	/** Source-pane scrollTop at which this anchor sits on the shared reference line. */
	source: number;
	/** Target-pane scrollTop at which the paired anchor sits on the reference line. */
	target: number;
}

/**
 * Maps a scroll position in one pane to the paired pane by interpolating
 * between H2/card anchor pairs. Between anchors the panes move proportionally;
 * before the first and after the last anchor they move 1:1 so short lead-ins
 * and trailing content still track each other.
 */
export const mapGenerationScrollTop = (
	sourceScrollTop: number,
	anchors: GenerationScrollAnchor[],
	maxTargetScrollTop: number,
): number | null => {
	if (!anchors.length) return null;
	const sorted = [...anchors].sort((a, b) => a.source - b.source);
	const clamp = (value: number) => Math.max(0, Math.min(maxTargetScrollTop, value));
	const first = sorted[0];
	const last = sorted[sorted.length - 1];

	if (sourceScrollTop <= first.source) {
		return clamp(first.target - (first.source - sourceScrollTop));
	}
	if (sourceScrollTop >= last.source) {
		return clamp(last.target + (sourceScrollTop - last.source));
	}

	for (let index = 0; index < sorted.length - 1; index += 1) {
		const from = sorted[index];
		const to = sorted[index + 1];
		if (sourceScrollTop < from.source || sourceScrollTop > to.source) continue;
		const span = to.source - from.source;
		if (span <= 0) return clamp(to.target);
		return clamp(
			from.target + ((sourceScrollTop - from.source) / span) * (to.target - from.target),
		);
	}

	return clamp(last.target);
};
