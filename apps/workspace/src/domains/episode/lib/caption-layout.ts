import type { TimelineClip } from "./sample";

/**
 * Assigns overlapping caption clips to the first free lane so the caption
 * track can render concurrent subtitles without one hiding another.
 */
export function captionLaneMap(
	clips: Pick<TimelineClip, "id" | "start" | "end">[],
): Map<string, number> {
	const sorted = [...clips].sort((a, b) => a.start - b.start || a.end - b.end);
	const laneEnds: number[] = [];
	const lanes = new Map<string, number>();
	for (const clip of sorted) {
		const lane = laneEnds.findIndex((end) => end <= clip.start);
		if (lane === -1) {
			laneEnds.push(clip.end);
			lanes.set(clip.id, laneEnds.length - 1);
		} else {
			laneEnds[lane] = clip.end;
			lanes.set(clip.id, lane);
		}
	}
	return lanes;
}
