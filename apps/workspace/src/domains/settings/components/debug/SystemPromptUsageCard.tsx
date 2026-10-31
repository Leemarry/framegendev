import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowRight, MapPin, MousePointerClick, Sparkles, X } from "lucide-react";
import type React from "react";
import { useState } from "react";
import {
	type SystemPromptUsage,
	type SystemPromptUsageLayout,
	systemPromptUsageFor,
} from "@/domains/settings/lib/system-prompt-usage";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { DialogClose } from "@/shared/components/ui/dialog-dismiss";
import { dialogContentMotion } from "@/shared/components/ui/dialog-motion";
import { cn } from "@/shared/lib/utils";

/**
 * 「这条提示词用在哪里」卡片：一句结论 + 入口 + 触发动作，
 * 需要看画面时点「看示意图」，弹窗里给一张界面示意图。
 *
 * 示意图用纯 CSS 画的，不依赖截图资源，换主题也不会糊。
 */
export const SystemPromptUsageCard: React.FC<{ templateID: string }> = ({ templateID }) => {
	const usage = systemPromptUsageFor(templateID);
	const [previewOpen, setPreviewOpen] = useState(false);

	return (
		<div className="rounded-md border border-border bg-muted/40 p-3">
			<div className="flex flex-wrap items-start justify-between gap-2">
				<div className="min-w-0 flex-1">
					<p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
						<MapPin className="size-3.5 text-muted-foreground" />
						用在哪里
						{usage.automatic ? (
							<Badge variant="outline" className="ml-1 rounded-md font-normal">
								后台自动生效
							</Badge>
						) : null}
					</p>
					<p className="mt-1 text-xs leading-5 text-muted-foreground">{usage.summary}</p>
				</div>
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="shrink-0"
					onClick={() => setPreviewOpen(true)}
				>
					<Sparkles className="size-3.5" />
					<span>看示意图</span>
				</Button>
			</div>
			<dl className="mt-2 grid gap-1 text-[11px] leading-5">
				<div className="flex gap-1.5">
					<dt className="shrink-0 text-muted-foreground">入口</dt>
					<dd className="min-w-0 text-foreground">{usage.scene}</dd>
				</div>
				<div className="flex gap-1.5">
					<dt className="shrink-0 text-muted-foreground">触发</dt>
					<dd className="min-w-0 text-foreground">{usage.trigger}</dd>
				</div>
			</dl>

			<SystemPromptUsageDialog open={previewOpen} usage={usage} onOpenChange={setPreviewOpen} />
		</div>
	);
};

const SystemPromptUsageDialog: React.FC<{
	open: boolean;
	usage: SystemPromptUsage;
	onOpenChange: (open: boolean) => void;
}> = ({ open, usage, onOpenChange }) => (
	<DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
		<DialogPrimitive.Portal>
			<DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/30 backdrop-blur-sm data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 duration-200" />
			<DialogPrimitive.Content
				className={cn(
					"fixed left-1/2 top-1/2 z-50 flex max-h-[min(86vh,40rem)] w-[min(38rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-2xl outline-none",
					dialogContentMotion,
				)}
				aria-describedby="system-prompt-usage-description"
			>
				<header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-3">
					<div className="min-w-0">
						<DialogPrimitive.Title className="text-sm font-semibold text-foreground">
							这条提示词用在哪里
						</DialogPrimitive.Title>
						<DialogPrimitive.Description
							id="system-prompt-usage-description"
							className="mt-1 text-xs text-muted-foreground"
						>
							示意图只标出位置，不会跳转页面，也不会改动任何内容。
						</DialogPrimitive.Description>
					</div>
					<DialogClose asChild>
						<Button type="button" variant="ghost" size="icon" aria-label="关闭用在哪里">
							<X className="size-4" />
						</Button>
					</DialogClose>
				</header>

				<div className="grid min-h-0 flex-1 gap-3 overflow-y-auto p-4">
					<PromptUsageMock usage={usage} />

					<div className="grid gap-2 rounded-md border border-border bg-muted/40 p-3">
						<UsageFact icon={MousePointerClick} label="入口" value={usage.scene} />
						<UsageFact icon={ArrowRight} label="触发" value={usage.trigger} />
						<UsageFact icon={Sparkles} label="改完" value={usage.effect} />
					</div>
				</div>

				<footer className="flex shrink-0 justify-end gap-2 border-t border-border px-4 py-3">
					<DialogClose asChild>
						<Button type="button" variant="outline">
							知道了
						</Button>
					</DialogClose>
				</footer>
			</DialogPrimitive.Content>
		</DialogPrimitive.Portal>
	</DialogPrimitive.Root>
);

const UsageFact: React.FC<{
	icon: React.ComponentType<{ className?: string }>;
	label: string;
	value: string;
}> = ({ icon: Icon, label, value }) => (
	<div className="flex gap-2">
		<Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
		<p className="min-w-0 text-xs leading-5">
			<span className="text-muted-foreground">{label}：</span>
			<span className="text-foreground">{value}</span>
		</p>
	</div>
);

/** 纯 CSS 界面示意图：灰色骨架负责「像某个页面」，高亮区才是这条提示词的位置。 */
const PromptUsageMock: React.FC<{ usage: SystemPromptUsage }> = ({ usage }) => (
	<figure className="grid gap-2" aria-hidden="true">
		<div className="overflow-hidden rounded-md border border-border bg-background">
			<div className="flex items-center gap-1.5 border-b border-border bg-muted/60 px-2 py-1.5">
				<span className="size-1.5 rounded-full bg-muted-foreground/40" />
				<span className="size-1.5 rounded-full bg-muted-foreground/40" />
				<span className="size-1.5 rounded-full bg-muted-foreground/40" />
				<span className="ml-2 truncate text-[10px] text-muted-foreground">{usage.scene}</span>
			</div>
			<div className="p-3">{mockBody(usage.layout)}</div>
		</div>
		<figcaption className="text-[11px] leading-5 text-muted-foreground">
			<span className="mr-1 inline-block size-1.5 rounded-full bg-primary align-middle" />
			{usage.callout}
		</figcaption>
	</figure>
);

const mockBody = (layout: SystemPromptUsageLayout) => {
	switch (layout) {
		case "composer":
			return (
				<div className="grid grid-cols-[3.5rem_1fr] gap-2">
					<div className="grid content-start gap-1 rounded-sm border border-border p-1">
						<div className="aspect-square rounded-sm bg-muted" />
						<div className="aspect-square rounded-sm bg-muted" />
						<div className="aspect-square rounded-sm bg-muted" />
					</div>
					<div className="grid content-start gap-1.5">
						<div className="flex gap-1.5">
							<Chip className="w-10" />
							<Chip className="w-14" />
							<Chip className="w-8" />
						</div>
						<Spot>
							<div className="grid gap-1.5 rounded-sm border border-input bg-card p-2">
								<Line className="w-4/5" />
								<Line className="w-3/5" />
								<Line className="w-2/5" />
							</div>
						</Spot>
						<div className="flex items-center justify-between gap-1.5">
							<div className="flex gap-1.5">
								<Chip className="w-6" />
								<Chip className="w-6" />
								<Chip className="w-9" />
							</div>
							<div className="h-3 w-12 rounded-sm bg-foreground/70" />
						</div>
					</div>
				</div>
			);
		case "dialog":
			return (
				<div className="relative h-28 rounded-sm bg-foreground/10 p-4">
					<div className="grid h-full gap-2 rounded-sm border border-border bg-card p-2 shadow-sm">
						<Line className="w-1/3" />
						<Spot className="self-end">
							<div className="h-7 rounded-sm border border-input bg-background" />
						</Spot>
						<div className="flex justify-end gap-1.5">
							<Chip className="w-8" />
							<Chip className="w-10 bg-foreground/70" />
						</div>
					</div>
				</div>
			);
		case "editor":
			return (
				<div className="grid grid-cols-[4.5rem_1fr] gap-2">
					<div className="grid gap-1 rounded-sm border border-border p-1.5">
						<Chip className="w-full" />
						<Chip className="w-3/4" />
						<Chip className="w-4/5" />
					</div>
					<Spot className="self-start">
						<div className="grid gap-1.5 rounded-sm border border-border p-2">
							<Line className="w-1/2" />
							<Line className="w-full" />
							<Line className="w-5/6" />
							<Line className="w-2/3" />
						</div>
					</Spot>
				</div>
			);
		case "timeline":
			return (
				<div className="grid gap-1.5">
					<div className="flex gap-1.5">
						<Chip className="w-8" />
						<Chip className="w-12" />
					</div>
					<Spot>
						<div className="grid gap-1 rounded-sm border border-border p-1.5">
							<div className="flex gap-1.5">
								<div className="h-6 flex-1 rounded-sm bg-muted" />
								<div className="h-6 flex-1 rounded-sm bg-muted" />
								<div className="h-6 flex-1 rounded-sm bg-muted" />
							</div>
							<div className="flex gap-1.5">
								<div className="h-2 flex-1 rounded-sm bg-muted-foreground/25" />
								<div className="h-2 flex-1 rounded-sm bg-muted-foreground/25" />
							</div>
						</div>
					</Spot>
				</div>
			);
		default:
			return (
				<div className="grid gap-2">
					<div className="flex gap-2">
						<div className="size-5 shrink-0 rounded-full bg-muted" />
						<div className="grid flex-1 gap-1 rounded-sm bg-muted/60 p-2">
							<Line className="w-4/5" />
							<Line className="w-2/5" />
						</div>
					</div>
					<Spot className="ml-7">
						<div className="grid gap-1 rounded-sm border border-border bg-card p-2">
							<Line className="w-full" />
							<Line className="w-3/4" />
						</div>
					</Spot>
					<div className="ml-7 flex items-center gap-1.5 rounded-sm border border-input p-1.5">
						<Line className="w-1/2" />
						<div className="ml-auto h-3 w-8 rounded-sm bg-foreground/70" />
					</div>
				</div>
			);
	}
};

const Line: React.FC<{ className?: string }> = ({ className }) => (
	<div className={cn("h-1 rounded-full bg-muted-foreground/25", className)} />
);

const Chip: React.FC<{ className?: string }> = ({ className }) => (
	<div className={cn("h-3 rounded-sm bg-muted-foreground/25", className)} />
);

/** 高亮区：一圈描边 + 一个会呼吸的圆点，代替动图告诉用户「就是这里」。 */
const Spot: React.FC<{ children: React.ReactNode; className?: string }> = ({
	children,
	className,
}) => (
	<div
		className={cn(
			"relative rounded-sm ring-2 ring-primary/60 ring-offset-1 ring-offset-background",
			className,
		)}
	>
		<span className="absolute -left-1 -top-1 flex size-2">
			<span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-75 motion-reduce:hidden" />
			<span className="relative inline-flex size-2 rounded-full bg-primary" />
		</span>
		{children}
	</div>
);
