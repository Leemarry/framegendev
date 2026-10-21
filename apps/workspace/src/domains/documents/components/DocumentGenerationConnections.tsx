import { useEffect, useState, type RefObject } from "react";

interface Connection {
	id: string;
	x1: number;
	y1: number;
	x2: number;
	y2: number;
}

// Geometry is a view of the existing section IDs, never part of the document.
export const DocumentGenerationConnections = ({
	root,
}: {
	root: RefObject<HTMLDivElement | null>;
}) => {
	const [connections, setConnections] = useState<Connection[]>([]);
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
			const cards = new Map(
				[...element.querySelectorAll<HTMLElement>("[data-generation-result]")].map((card) => [
					card.dataset.generationResult,
					card,
				]),
			);
			const next = [...editor.querySelectorAll<HTMLElement>("[data-generation-heading]")].flatMap(
				(heading) => {
					const id = heading.dataset.generationHeading;
					const card = cards.get(id);
					if (!id || !card) return [];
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
							x1: Math.min(start.right + 15, editorBounds.right - 10) - bounds.left,
							y1: y1 - bounds.top,
							x2: end.left - bounds.left,
							y2: y2 - bounds.top,
						},
					];
				},
			);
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
				.querySelectorAll("[data-generation-result], [data-generation-heading], .tiptap-toolbar")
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
	return (
		<svg
			aria-hidden="true"
			data-generation-connections=""
			className="pointer-events-none absolute inset-0 z-20 hidden h-full w-full overflow-hidden md:block"
			style={{ color: "var(--primary)" }}
		>
			{connections.map(({ id, x1, y1, x2, y2 }) => {
				const bend = Math.max(24, (x2 - x1) * 0.48);
				return (
					<g key={id}>
						<path
							d={`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`}
							fill="none"
							stroke="currentColor"
							strokeOpacity="0.35"
							strokeWidth="1.4"
						/>
						<circle
							cx={x1}
							cy={y1}
							r="9.5"
							fill="var(--background)"
							stroke="currentColor"
							strokeOpacity="0.25"
						/>
						<circle
							cx={x1}
							cy={y1}
							r="4.5"
							fill="currentColor"
							stroke="var(--background)"
							strokeWidth="2"
						/>
						<circle
							cx={x2}
							cy={y2}
							r="3.5"
							fill="var(--background)"
							stroke="currentColor"
							strokeWidth="2"
						/>
					</g>
				);
			})}
		</svg>
	);
};
