import { ArrowUpRight, Loader2, Palette, Plus } from "lucide-react";
import type React from "react";
import { useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import useSWR from "swr";
import {
	defaultGenerationConversationScopeId,
	generationConversationsQueryKey,
	getGenerationConversations,
} from "@/domains/generation/api/generation";
import { useCreateGenerationConversation } from "@/domains/generation/hooks/useCreateGenerationConversation";
import {
	defaultStudioConversationKind,
	studioKindMetas,
} from "@/domains/generation/lib/studio-kinds";
import { GenerationWorkspace } from "@/domains/generation/components/GenerationWorkspace";
import { studioTabPath } from "@/domains/workspace/lib/workbench-route";
import { StudioBackLink } from "@/domains/workspace/components/StudioBackLink";
import type { StudioTab } from "@/domains/workspace/components/ProjectNavigatorTypes";
import { PageIntro } from "@/shared/components/ui/page-intro";
import { Button } from "@/shared/components/ui/button";
import { useWorkModeStore } from "@/lib/stores/work-mode";

const studioKindAccents: Record<StudioTab, string> = {
	video: "border-info-border/60 bg-info-surface text-info-foreground",
	image: "border-success-border/60 bg-success-surface text-success-foreground",
	text: "border-warning-border/60 bg-warning-surface text-warning-foreground",
	audio: "border-border/70 bg-surface-section text-muted-foreground",
};

export const StudioHome: React.FC = () => {
	useStudioMode();
	const navigate = useNavigate();
	const { isCreating, openCreateDialog } = useCreateGenerationConversation({
		onCreated: (kind, conversationId) => navigate(studioTabPath(kind, { conversationId })),
	});

	return (
		<div className="h-full overflow-y-auto bg-background text-foreground">
			<div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
				<StudioBackLink to="projects" />
				<PageIntro
					actions={
						<Button
							type="button"
							disabled={isCreating}
							onClick={() => void openCreateDialog(defaultStudioConversationKind)}
						>
							{isCreating ? <Loader2 className="animate-spin" /> : <Plus />}
							<span>新建生成</span>
						</Button>
					}
					description="选择一种生成类型新建会话；左侧会保留所有历史会话，随时可以回来继续。"
					eyebrow="生成工作台"
					title="开始一次创作"
				/>
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
					{studioKindMetas.map((meta) => {
						const Icon = meta.icon;
						return (
							<button
								key={meta.kind}
								type="button"
								className="group flex min-h-40 cursor-pointer flex-col rounded-xl border border-border bg-card p-5 text-left transition-[border-color,background-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60 motion-reduce:transition-none"
								disabled={isCreating}
								onClick={() => void openCreateDialog(meta.kind)}
							>
								<span className="flex items-start justify-between gap-3">
									<span
										className={`grid size-11 place-items-center rounded-lg border ${studioKindAccents[meta.kind]}`}
									>
										<Icon className="size-5" />
									</span>
									<ArrowUpRight className="size-4 text-muted-foreground/50 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
								</span>
								<span className="mt-7 block">
									<span className="block text-base font-semibold text-foreground">
										{meta.label}
									</span>
									<span className="mt-1 block min-h-10 text-xs leading-5 text-muted-foreground">
										{meta.description}
									</span>
								</span>
							</button>
						);
					})}
				</div>
				<section className="flex flex-col gap-3">
					<div className="flex flex-wrap items-baseline gap-3">
						<h2 className="text-sm font-semibold text-foreground">工具</h2>
						<span className="text-[11px] text-muted-foreground">
							不新建生成会话，单独使用的辅助能力
						</span>
					</div>
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
						<Link
							className="group flex min-h-40 flex-col rounded-xl border border-border bg-card p-5 text-left transition-[border-color,background-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
							to="/style-reverse"
						>
							<span className="flex items-start justify-between gap-3">
								<span className="grid size-11 place-items-center rounded-lg border border-border/70 bg-surface-section text-muted-foreground">
									<Palette className="size-5" />
								</span>
								<ArrowUpRight className="size-4 text-muted-foreground/50 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground" />
							</span>
							<span className="mt-7 block">
								<span className="block text-base font-semibold text-foreground">风格反推</span>
								<span className="mt-1 block min-h-10 text-xs leading-5 text-muted-foreground">
									上传一到四张图，反推它们共同的画风、渲染与镜头语言，存成可复用的风格条目。
								</span>
							</span>
						</Link>
					</div>
				</section>
				<div className="rounded-xl border border-border/70 bg-surface-subtle/50 px-5 py-4">
					<p className="text-xs leading-5 text-muted-foreground">
						生成过程中可以随时切到其它页面继续工作；每张图片或视频完成都会单独通知，全部完成后还会再汇总一次。
					</p>
				</div>
			</div>
		</div>
	);
};

export const StudioImage: React.FC = () => <StudioGenerationPage kind="image" />;

export const StudioVideo: React.FC = () => <StudioGenerationPage kind="video" />;

export const StudioText: React.FC = () => <StudioGenerationPage kind="text" />;

export const StudioAudio: React.FC = () => <StudioGenerationPage kind="audio" />;

export const StudioNovelUnderstand: React.FC = () => <StudioComingSoonPage title="小说理解" />;

export const StudioVideoUnderstand: React.FC = () => <StudioComingSoonPage title="视频理解" />;

export const StudioAudioTranscribe: React.FC = () => <StudioComingSoonPage title="音频转录" />;

const StudioGenerationPage: React.FC<{ kind: StudioTab }> = ({ kind }) => {
	useStudioMode();
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const conversationId = searchParams.get("conversation");
	const { data } = useSWR(
		generationConversationsQueryKey(kind, defaultGenerationConversationScopeId, {
			allScopes: true,
		}),
		() =>
			getGenerationConversations(kind, defaultGenerationConversationScopeId, { allScopes: true }),
	);
	const latestConversationId = data?.conversations[0]?.id ?? "";
	const activeConversation = data?.conversations.find(
		(conversation) => conversation.id === conversationId,
	);

	useEffect(() => {
		if (conversationId || !latestConversationId) return;
		navigate(studioTabPath(kind, { conversationId: latestConversationId }), { replace: true });
	}, [conversationId, kind, latestConversationId, navigate]);

	if (!conversationId) {
		return (
			<div className="flex h-full min-h-0 flex-col overflow-hidden bg-ide-editor text-ide-editor-foreground" />
		);
	}

	return (
		<div className="flex h-full min-h-0 flex-col overflow-hidden bg-ide-editor text-ide-editor-foreground">
			<GenerationWorkspace
				conversationId={conversationId}
				conversationScopeId={activeConversation?.scopeId ?? defaultGenerationConversationScopeId}
				initialKind={kind}
				lockKind
				projectHistory={false}
				requireConversation
				uploadIdPrefix={`studio-${kind}-generation`}
			/>
		</div>
	);
};

const StudioComingSoonPage: React.FC<{ title: string }> = ({ title }) => {
	useStudioMode();

	return (
		<div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
			<div className="min-h-0 flex-1 overflow-y-auto px-6 py-8">
				<div className="mx-auto flex max-w-3xl flex-col gap-4">
					<StudioBackLink />
					<section className="rounded-xl border border-border bg-card px-6 py-8">
						<div className="flex flex-wrap items-center justify-between gap-3">
							<h1 className="text-base font-semibold">{title}</h1>
							<span className="rounded-full border border-border bg-surface-section px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
								Coming soon
							</span>
						</div>
						<p className="mt-2 text-xs leading-5 text-muted-foreground">
							该能力暂未开放，当前仅保留前端入口状态。
						</p>
					</section>
				</div>
			</div>
		</div>
	);
};

const useStudioMode = () => {
	const setWorkMode = useWorkModeStore((state) => state.setMode);

	useEffect(() => {
		setWorkMode("studio");
	}, [setWorkMode]);
};
