import type { Episode } from "./sample";
import { getEpisodeVideoClips, mediaAssetIdFromContentURL } from "./media-assets";

/** Values the Jianying export dialog needs to explain why export is blocked. */
export interface EpisodeNLEExportPreflight {
	clipCount: number;
	readyCount: number;
	unsupportedCount: number;
	requireAllClips?: boolean;
}

/**
 * Reads the saved timeline and builds the Jianying export preflight without
 * duplicating the server's clip-selection rules in the dialog.
 */
export function jianyingExportPreflight(episode: Episode): EpisodeNLEExportPreflight {
	const videoClips = getEpisodeVideoClips(episode);
	const readyVideoClips = videoClips.filter(
		(clip) => clip.status === "ready" && clip.videoUrl?.trim(),
	);
	const audioClips = episode.tracks
		.filter((track) => track.type === "voiceover" || track.type === "music")
		.flatMap((track) => track.clips)
		.filter((clip) => clip.audioUrl?.trim());
	const unsupportedCount = [...readyVideoClips, ...audioClips].filter((clip) => {
		const url = clip.videoUrl?.trim() || clip.audioUrl?.trim() || "";
		return !mediaAssetIdFromContentURL(url);
	}).length;

	return {
		clipCount: videoClips.length,
		readyCount: readyVideoClips.length,
		unsupportedCount,
		requireAllClips: episode.editVersion === 1,
	};
}
