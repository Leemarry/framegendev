import { useEffect, useState, type RefObject } from "react";

interface Connection {
	id: string;
	label: string;
	x1: number;
	y1: number;
	x2: number;
	y2: number;
}

const labelOf = (heading: HTMLElement): string => {
	const text = heading.textContent?.trim() ?? "";
	return text.length > 14 ? `${text.slice(0, 14)}…` : text;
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
							label: labelOf(heading),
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
	useEffect(() => {
		const element = root.current;
		if (!element) return;
		const find = (target: EventTarget | null): string | null => {
			if (!(target instanceof Element)) return null;
			const holder = target.closest<HTMLElement>(
				"[data-generation-result], [data-generation-heading]",
			);
			if (!holder) return null;
			return holder.dataset.generationResult ?? holder.dataset.generationHeading ?? null;
		};
		const enter = (event: MouseEvent) => setActiveId(find(event.target));
		const leave = (event: MouseEvent) => {
			if (find(event.relatedTarget)) return;
			setActiveId(null);
		};
		element.addEventListener("mouseover", enter);
		element.addEventListener("mouseout", leave);
		return () => {
			element.removeEventListener("mouseover", enter);
			element.removeEventListener("mouseout", leave);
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
				const midX = (x1 + x2) / 2;
				const midY = (y1 + y2) / 2;
				const labelWidth = label.length * 12 + 18;
				return (
					<g key={id}>
						<path
							d={`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`}
							fill="none"
							stroke="currentColor"
							strokeOpacity={active ? 0.95 : dimmed ? 0.08 : 0.28}
							strokeWidth={active ? 2.6 : 1.4}
							strokeLinecap="round"
						/>
						<circle
							cx={x1}
							cy={y1}
							r={active ? 11 : 9.5}
							fill="var(--background)"
							stroke="currentColor"
							strokeOpacity={active ? 0.9 : dimmed ? 0.08 : 0.25}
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
						{active ? (
							<g>
								<rect
									x={midX - labelWidth / 2}
									y={midY - 11}
									width={labelWidth}
									height={22}
									rx={11}
									fill="var(--background)"
									stroke="currentColor"
									strokeOpacity="0.55"
								/>
								<text
									x={midX}
									y={midY + 4}
									textAnchor="middle"
									fontSize="11"
									fill="currentColor"
									style={{ fontWeight: 500 }}
								>
									{label}
								</text>
							</g>
						) : null}
					</g>
				);
			})}
		</svg>
	);
};
