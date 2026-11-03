/**
 * The two panes that are kept scroll-aligned: the document body and the
 * generated-results rail.
 */
export type SyncedScrollPane = "editor" | "list";

/** Keys that scroll a container on their own. Space is typing, not paging. */
export const syncedScrollKeyNames: ReadonlySet<string> = new Set([
	"PageUp",
	"PageDown",
	"Home",
	"End",
	"ArrowUp",
	"ArrowDown",
]);

export interface ScrollSyncDriver {
	/** Record an input gesture on `pane`, making it the pane the user drives. */
	mark: (pane: SyncedScrollPane) => void;
	/** True while the user's most recent gesture targets `pane`. */
	isDriven: (pane: SyncedScrollPane) => boolean;
}

/**
 * Which pane is the user currently scrolling?
 *
 * A `scroll` event never answers that by itself. Typing moves the caret,
 * paragraphs reflow, images load, and the paired pane is moved programmatically
 * — all of those fire `scroll` too. Treating any of them as "the user scrolled"
 * lets the two panes push each other: the body scrolls, the rail follows, the
 * rail's own movement pushes the body again, and the whole workspace visibly
 * jumps once per keystroke.
 *
 * So a pane only ever drives the other right after a real input gesture on it.
 * Gestures are recorded by the caller (wheel, scrollbar/touch drag, paging keys)
 * and remembered for a short window, because the resulting `scroll` event lands
 * a frame or two later.
 */
export const createScrollSyncDriver = ({ windowMs = 260 } = {}): ScrollSyncDriver => {
	const drivenAt: Record<SyncedScrollPane, number> = { editor: 0, list: 0 };

	return {
		mark: (pane) => {
			drivenAt[pane] = Date.now();
		},
		isDriven: (pane) => Date.now() - drivenAt[pane] < windowMs,
	};
};
