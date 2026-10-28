import { useEffect, useState, type RefObject } from "react";
import {
	mapGenerationScrollTop,
	type GenerationScrollAnchor,
} from "@/domains/documents/lib/generation-scroll-sync";
import { normalizeSectionId } from "@/domains/documents/lib/sections";

interface Connection {
	id: string;
	label: string;
	x1: number;
	y1: number;
	x2: number;
	y2: number;
}

interface SectionEntry {
	id: string;
	heading: HTMLElement;
	card: HTMLElement;
}

const entriesFor = (editor: HTMLElement, list: HTMLElement): SectionEntry[] => {
	const cards = new Map(
		[...list.querySelectorAll<HTMLElement>("[data-generation-result]")].flatMap((card) => {
			const id = normalizeSectionId(card.dataset.generationResult);
			return id ? [[id, card] as const] : [];
		}),
	);
	return [...editor.querySelectorAll<HTMLElement>(".tiptap-content h2")].flatMap((heading) => {
		const id = sectionIdForHeading(heading);
		const card = id ? cards.get(id) : undefined;
		return id && card ? [{ id, heading, card }] : [];
	});
};

/** Bottom edge of a sticky toolbar/header, measured from the scroll container's top. */
const stickyTopInset = (container: HTMLElement): number => {
	const containerRect = container.getBoundingClientRect();
	const overlays = [
		...container.querySelectorAll<HTMLElement>(".tiptap-toolbar, .document-resource-top"),
	];
	return overlays.reduce((inset, overlay) => {
		const overlayRect = overlay.getBoundingClientRect();
		return Math.max(inset, overlayRect.bottom - containerRect.top);
	}, 0);
};

/** ScrollTop that puts an anchor's center in the area not covered by sticky UI. */
const anchorScrollTop = (container: HTMLElement, anchor: HTMLElement): number => {
	const containerRect = container.getBoundingClientRect();
	const anchorRect = anchor.getBoundingClientRect();
	const topInset = Math.min(container.clientHeight, Math.max(0, stickyTopInset(container)));
	const visibleCenter =
		containerRect.top + topInset + Math.max(1, container.clientHeight - topInset) / 2;
	return container.scrollTop + anchorRect.top + anchorRect.height / 2 - visibleCenter;
};

/**
 * Resolve the stable section id for the visible H2 that owns a resource card.
 *
 * SectionIdAnchor is rendered as a hidden block immediately before its heading.
 * Reading that relationship from the DOM keeps the overlay independent from
 * selection-mode decorations, which are intentionally absent during browsing.
 */
export const sectionIdForHeading = (heading: HTMLElement): string | null => {
	const decoratedId = normalizeSectionId(heading.dataset.generationHeading);
	if (decoratedId) return decoratedId;

	let sibling = heading.previousElementSibling;
	while (sibling) {
		if (sibling instanceof HTMLElement && sibling.hasAttribute("data-section-id-anchor")) {
			return normalizeSectionId(sibling.dataset.sectionId) || null;
		}
		if (
			!(sibling instanceof HTMLElement) ||
			sibling.tagName !== "P" ||
			sibling.textContent?.trim()
		) {
			return null;
		}
		sibling = sibling.previousElementSibling;
	}
	return null;
};

// Geometry is a view of the existing section IDs, never part of the document.
export const DocumentGenerationConnections = ({
	root,
}: {
	root: RefObject<HTMLDivElement | null>;
}) => {
	const [connections, setConnections] = useState<Connection[]>([]);
	const [activeId, setActiveId] = useState<string | null>(null);
	useEffect(() => {
		const element = root.current;
		if (!element) return;
		let frame = 0;
		const update = () => {
			const bounds = element.getBoundingClientRect();
			const editor = element.querySelector<HTMLElement>("[data-document-scroll-container]");
			const list = element.querySelector<HTMLElement>("[data-generation-results-scroll]");
			if (!editor || !list) {
				setConnections([]);
				return;
			}
			const editorBounds = editor.getBoundingClientRect();
			const listBounds = list.getBoundingClientRect();
			const toolbarBottom =
				element.querySelector(".tiptap-toolbar")?.getBoundingClientRect().bottom ??
				editorBounds.top;
			const next = entriesFor(editor, list).flatMap(({ id, heading, card }) => {
				const start = heading.getBoundingClientRect();
				const end = card.getBoundingClientRect();
				const y1 = start.top + start.height / 2;
				const y2 = end.top + 52;
				if (
					end.left < editorBounds.right ||
					y1 < toolbarBottom ||
					y1 > editorBounds.bottom ||
					y2 < listBounds.top ||
					y2 > listBounds.bottom
				)
					return [];
				return [
					{
						id,
						label: heading.textContent?.trim() ?? "",
						x1: Math.min(start.right + 15, editorBounds.right - 10) - bounds.left,
						y1: y1 - bounds.top,
						x2: end.left - bounds.left,
						y2: y2 - bounds.top,
					},
				];
			});
			setConnections((previous) =>
				JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
			);
		};
		const schedule = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(update);
		};
		const resize = new ResizeObserver(schedule);
		const observe = () => {
			resize.disconnect();
			resize.observe(element);
			element
				.querySelectorAll(
					"[data-generation-result], [data-generation-heading], .tiptap-content h2, .tiptap-toolbar",
				)
				.forEach((item) => resize.observe(item));
			schedule();
		};
		const mutation = new MutationObserver((changes) => {
			if (changes.some((change) => !(change.target instanceof SVGElement))) observe();
		});
		mutation.observe(element, { childList: true, subtree: true });
		element.addEventListener("scroll", schedule, true);
		window.addEventListener("resize", schedule);
		observe();
		return () => {
			cancelAnimationFrame(frame);
			resize.disconnect();
			mutation.disconnect();
			element.removeEventListener("scroll", schedule, true);
			window.removeEventListener("resize", schedule);
		};
	}, [root]);
	useEffect(() => {
		const element = root.current;
		if (!element) return;
		const editor = element.querySelector<HTMLElement>("[data-document-scroll-container]");
		const list = element.querySelector<HTMLElement>("[data-generation-results-scroll]");
		if (!editor || !list) return;
		const applied = new WeakMap<HTMLElement, number>();
		const consumeApplied = (element: HTMLElement): boolean => {
			const expected = applied.get(element);
			if (expected === undefined) return false;
			applied.delete(element);
			return Math.abs(element.scrollTop - expected) < 1;
		};
		const setScrollTop = (element: HTMLElement, value: number) => {
			const maxTop = Math.max(0, element.scrollHeight - element.clientHeight);
			const top = Math.max(0, Math.min(maxTop, value));
			if (Math.abs(element.scrollTop - top) < 0.5) return;
			applied.set(element, top);
			element.scrollTop = top;
			// The browser may clamp or round the assigned value; remember the
			// resulting position so the echo scroll event is ignored.
			applied.set(element, element.scrollTop);
		};
		const normalizeAnchors = (
			anchors: GenerationScrollAnchor[],
			maxTarget: number,
		): GenerationScrollAnchor[] => {
			const sorted = [...anchors].sort((a, b) => a.source - b.source);
			let floor = 0;
			return sorted.map(({ source, target }) => {
				const nextTarget = Math.max(floor, Math.max(0, Math.min(maxTarget, target)));
				floor = nextTarget;
				return { source, target: nextTarget };
			});
		};
		const sync = (source: "editor" | "list") => {
			const from = source === "editor" ? editor : list;
			if (consumeApplied(from)) return;
			const to = source === "editor" ? list : editor;
			const entries = entriesFor(editor, list);
			if (!entries.length) return;
			const editorMax = Math.max(0, editor.scrollHeight - editor.clientHeight);
			const listMax = Math.max(0, list.scrollHeight - list.clientHeight);
			const pairs = entries.map(({ heading, card }) => ({
				source: Math.max(0, Math.min(editorMax, anchorScrollTop(editor, heading))),
				target: Math.max(0, Math.min(listMax, anchorScrollTop(list, card))),
			}));
			// Keep both ends aligned even when the last card cannot reach the
			// reference line: top maps to top and bottom maps to bottom.
			const anchors = normalizeAnchors(
				[{ source: 0, target: 0 }, ...pairs, { source: editorMax, target: listMax }],
				listMax,
			);
			const activeAnchors =
				source === "editor"
					? anchors
					: normalizeAnchors(
							anchors.map(({ source: editorTop, target: listTop }) => ({
								source: listTop,
								target: editorTop,
							})),
							editorMax,
						);
			const maxTarget = source === "editor" ? listMax : editorMax;
			const next = mapGenerationScrollTop(from.scrollTop, activeAnchors, maxTarget);
			if (next === null) return;
			setScrollTop(to, next);
		};
		const onEditorScroll = () => sync("editor");
		const onListScroll = () => sync("list");
		editor.addEventListener("scroll", onEditorScroll, { passive: true });
		list.addEventListener("scroll", onListScroll, { passive: true });
		return () => {
			editor.removeEventListener("scroll", onEditorScroll);
			list.removeEventListener("scroll", onListScroll);
		};
	}, [root]);
	useEffect(() => {
		const element = root.current;
		if (!element) return;
		const editor = element.querySelector<HTMLElement>("[data-document-scroll-container]");
		const list = element.querySelector<HTMLElement>("[data-generation-results-scroll]");
		if (!editor || !list) return;
		const find = (event: MouseEvent): string | null => {
			const target = event.target;
			if (!(target instanceof Element)) return null;
			const card = target.closest<HTMLElement>("[data-generation-result]");
			const cardId = card ? normalizeSectionId(card.dataset.generationResult) : null;
			if (cardId && list.contains(card)) return cardId;
			const content = target.closest<HTMLElement>(".tiptap-content");
			if (!content || !editor.contains(content)) return null;
			const bounds = content.getBoundingClientRect();
			if (event.clientX < bounds.left || event.clientX > bounds.right) return null;
			const headings = [...content.querySelectorAll<HTMLElement>("h2")];
			// Include the margins between blocks in the same section. DOM mouseout
			// targets become the editor itself in these gaps, not a paragraph.
			for (const [index, heading] of headings.entries()) {
				const next = headings[index + 1];
				const top = heading.getBoundingClientRect().top;
				const bottom =
					next?.getBoundingClientRect().top ??
					content.lastElementChild?.getBoundingClientRect().bottom ??
					bounds.bottom;
				if (event.clientY >= top && event.clientY < bottom) return sectionIdForHeading(heading);
			}
			return null;
		};
		const enter = (event: MouseEvent) => setActiveId(find(event));
		const leave = () => setActiveId(null);
		element.addEventListener("mouseover", enter);
		element.addEventListener("mousemove", enter);
		element.addEventListener("mouseleave", leave);
		return () => {
			element.removeEventListener("mouseover", enter);
			element.removeEventListener("mousemove", enter);
			element.removeEventListener("mouseleave", leave);
			setActiveId(null);
		};
	}, [root]);
	return (
		<svg
			aria-hidden="true"
			data-generation-connections=""
			className="pointer-events-none absolute inset-0 z-20 hidden h-full w-full overflow-hidden md:block"
			style={{ color: "var(--primary)" }}
		>
			{connections.map(({ id, label, x1, y1, x2, y2 }) => {
				const bend = Math.max(24, (x2 - x1) * 0.48);
				const active = activeId === id;
				const dimmed = activeId !== null && !active;
				const caption = label.length > 14 ? `${label.slice(0, 14)}…` : label;
				const labelWidth = caption.length * 12 + 18;
				const midX = (x1 + x2) / 2;
				const midY = (y1 + y2) / 2;
				return (
					<g key={id}>
						<path
							d={`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`}
							fill="none"
							stroke="currentColor"
							strokeOpacity={active ? 0.95 : dimmed ? 0.18 : 0.62}
							strokeWidth={active ? 2.6 : 1.4}
							strokeLinecap="round"
						/>
						<circle
							cx={x1}
							cy={y1}
							r={active ? 11 : 9.5}
							fill="var(--background)"
							stroke="currentColor"
							strokeOpacity={active ? 0.9 : dimmed ? 0.18 : 0.5}
						/>
						<circle
							cx={x1}
							cy={y1}
							r={active ? 5.5 : 4.5}
							fill="currentColor"
							fillOpacity={dimmed ? 0.2 : 1}
							stroke="var(--background)"
							strokeWidth="2"
						/>
						<circle
							cx={x2}
							cy={y2}
							r={active ? 4.5 : 3.5}
							fill="var(--background)"
							stroke="currentColor"
							strokeOpacity={active ? 0.9 : dimmed ? 0.08 : 1}
							strokeWidth="2"
						/>
						{active && caption ? (
							<g>
								<rect
									x={midX - labelWidth / 2}
									y={midY - 11}
									width={labelWidth}
									height={22}
									rx={11}
									fill="var(--background)"
									stroke="currentColor"
									strokeOpacity={0.55}
								/>
								<text
									x={midX}
									y={midY + 4}
									textAnchor="middle"
									fontSize={11}
									fill="currentColor"
									fontWeight={500}
								>
									{caption}
								</text>
							</g>
						) : null}
					</g>
				);
			})}
		</svg>
	);
};
