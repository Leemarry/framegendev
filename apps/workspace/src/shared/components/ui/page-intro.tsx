import type React from "react";
import { cn } from "@/shared/lib/utils";

interface PageIntroProps {
	actions?: React.ReactNode;
	className?: string;
	description?: React.ReactNode;
	eyebrow?: React.ReactNode;
	title: React.ReactNode;
}

/**
 * PageIntro is the content-level page heading. The app shell already owns the
 * window chrome and route title; this component adds hierarchy inside a page
 * without duplicating the shell header.
 */
export const PageIntro: React.FC<PageIntroProps> = ({
	actions,
	className,
	description,
	eyebrow,
	title,
}) => (
	<div className={cn("flex flex-wrap items-end justify-between gap-4", className)}>
		<div className="min-w-0 max-w-2xl">
			{eyebrow ? (
				<p className="text-[11px] font-medium tracking-[0.14em] text-muted-foreground">{eyebrow}</p>
			) : null}
			<h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground">{title}</h2>
			{description ? (
				<p className="mt-1.5 text-xs leading-5 text-muted-foreground">{description}</p>
			) : null}
		</div>
		{actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
	</div>
);
