import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X, Maximize, Minimize } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type React from "react";
import { Button } from "@/shared/components/ui/button";
import { DialogClose } from "@/shared/components/ui/dialog-dismiss";
import { dialogContentMotion } from "@/shared/components/ui/dialog-motion";
import { cn } from "@/shared/lib/utils";

const photoViewPortalSelector = ".PhotoView-Portal";

type DialogOutsideEvent = CustomEvent<{
	originalEvent: PointerEvent | FocusEvent;
}>;

export const isPhotoViewPortalTarget = (target: EventTarget | null) => {
	if (typeof Node === "undefined" || !(target instanceof Node)) return false;

	const element = target instanceof Element ? target : target.parentElement;
	return Boolean(element?.closest(photoViewPortalSelector));
};

export const isPhotoViewPortalOpen = () =>
	typeof document !== "undefined" && Boolean(document.querySelector(photoViewPortalSelector));

const preventPhotoViewPortalDismiss = (event: DialogOutsideEvent) => {
	if (isPhotoViewPortalTarget(event.detail.originalEvent.target)) event.preventDefault();
};

const preventPhotoViewEscapeDismiss = (event: KeyboardEvent) => {
	if (isPhotoViewPortalOpen()) event.preventDefault();
};

export const GenerationModalShell: React.FC<{
	children: React.ReactNode;
	className?: string;
	contentClassName?: string;
	contentLayerClassName?: string;
	titleAside?: React.ReactNode;
	headerActions?: React.ReactNode;
	rightPane?: React.ReactNode;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	/** 打开时就全屏：导演台这类工作台一点开就该占满，不用再多点一次。 */
	initialFullscreen?: boolean;
	/**
	 * 不要弹窗外壳：整屏铺满、无标题栏、无圆角边框阴影。
	 *
	 * 给导演台这种「自己就有一整套顶栏」的工作台用——上游的导演台顶栏就是页面最上层，
	 * 再套一层弹窗标题栏会出现两个标题、两个关闭按钮。`title` 仍必填，裸模式下只作为
	 * 读屏标题渲染（Radix Dialog 需要 Title）。
	 */
	bare?: boolean;
	title: React.ReactNode;
	titleId: string;
}> = ({
	children,
	className,
	contentClassName,
	contentLayerClassName,
	onOpenChange,
	open,
	initialFullscreen = false,
	bare = false,
	title,
	titleAside,
	headerActions,
	rightPane,
}) => {
	const [fullscreen, setFullscreen] = useState(initialFullscreen);
	const fullscreenRef = useRef(fullscreen);
	fullscreenRef.current = fullscreen;
	const contentRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!open) setFullscreen(initialFullscreen);
	}, [open]);

	return (
		<DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Overlay
					className={cn(
						"fixed inset-0 z-50 grid place-items-center data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 duration-200",
						bare ? "bg-background p-0" : "bg-foreground/30 p-4 backdrop-blur-sm",
						className,
					)}
				/>
				<DialogPrimitive.Content
					ref={contentRef}
					aria-describedby={undefined}
					style={bare || fullscreen ? { width: "100vw", maxWidth: "none" } : undefined}
					className={cn(
						"group fixed left-1/2 top-1/2 z-50 w-[calc(100%_-_2rem)] max-w-7xl -translate-x-1/2 -translate-y-1/2 outline-none",
						dialogContentMotion,
						contentLayerClassName,
					)}
					data-agent-mention-popup-root=""
					onEscapeKeyDown={(event) => {
						preventPhotoViewEscapeDismiss(event);
						if (contentRef.current?.querySelector("[data-workflow-popup]")) event.preventDefault();
						if (!event.defaultPrevented && fullscreenRef.current) {
							event.preventDefault();
							setFullscreen(false);
						}
					}}
					onFocusOutside={preventPhotoViewPortalDismiss}
					onPointerDownOutside={preventPhotoViewPortalDismiss}
				>
					<section
						style={bare || fullscreen ? { height: "100dvh", borderRadius: 0 } : undefined}
						className={cn(
							"flex h-[var(--section-generation-dialog-height)] w-full flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-2xl",
							bare && "h-[100dvh] rounded-none border-0 shadow-none",
							contentClassName,
						)}
					>
						{bare ? (
							<DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
						) : (
							<header className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-card px-4 py-3 sm:items-center">
								<div className="flex min-w-0 flex-1 flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
									<DialogPrimitive.Title className="min-w-0 max-w-full [overflow-wrap:anywhere] text-sm font-semibold text-foreground sm:truncate">
										{title}
									</DialogPrimitive.Title>
									{titleAside ? <div className="max-w-full shrink-0">{titleAside}</div> : null}
								</div>
								{headerActions}
								<Button
									variant="ghost"
									size="icon"
									title={fullscreen ? "退出全屏" : "全屏"}
									aria-label={fullscreen ? "退出全屏" : "全屏"}
									aria-pressed={fullscreen}
									onClick={() => setFullscreen(!fullscreen)}
								>
									{fullscreen ? <Minimize /> : <Maximize />}
								</Button>
								<DialogClose asChild>
									<Button
										type="button"
										variant="ghost"
										size="icon"
										className="shrink-0"
										aria-label="关闭弹窗"
									>
										<X />
									</Button>
								</DialogClose>
							</header>
						)}
						<div className="flex min-h-0 flex-1 overflow-hidden">
							<div className="min-h-0 min-w-0 flex-1">{children}</div>
							{rightPane && (
								<aside
									aria-label="生成素材列表"
									className="h-full w-[23%] min-w-32 shrink-0 overflow-y-auto border-l border-border bg-ide-panel"
								>
									{rightPane}
								</aside>
							)}
						</div>
					</section>
				</DialogPrimitive.Content>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
};
