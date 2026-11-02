import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import useSWR, { mutate as mutateSWR } from "swr";
import {
	archiveProject,
	createProject,
	deleteProject,
	getProjects,
	projectsKey,
	projectsKeyForStatus,
	updateProject,
	type WorkspaceProject,
} from "@/domains/projects/api/projects";
import { agentBackendsKey, getAgentBackends } from "@/domains/agent/api/agent";
import { openProjectRenameDialog } from "@/domains/projects/components/ProjectRenameDialog";
import {
	type GenerationSuccessNotification,
	useGenerationNotificationStore,
} from "@/domains/generation/stores/generation-notifications";
import { MediaGenerationDialogHost } from "@/domains/generation/components/MediaGenerationDialogHost";
import { GenerationNotificationSync } from "@/domains/generation/components/GenerationNotificationSync";
import { markGenerationNotificationRead } from "@/domains/generation/api/generation";
import { deleteProjectAsset, uploadProjectAsset } from "@/domains/workspace/api/project-assets";
import { getWorkspaceDocuments, workspaceDocumentsKey } from "@/domains/workspace/api/workspace";
import { useToast } from "@/hooks/useToast";
import {
	type DocumentCategory,
	type MarkdownDocument,
	useDocumentsStore,
} from "@/domains/documents/stores";
import { useProjectStore } from "@/domains/projects/stores";
import { confirmDialog } from "@/shared/components/callable/ConfirmDialog";
import {
	isStudioContentScreen,
	resolveSidebarScreen,
	sidebarStackScreen,
	studioTabFromPath,
	workModeForScreen,
} from "@/domains/workspace/lib/sidebar-navigation";
import {
	sidebarScreenLevel,
	usesProjectSettingsSidebar,
} from "@/domains/workspace/lib/app-route-descriptor";
import {
	agentProjectPath,
	agentProjectRouteState,
	getRouteAgentSessionId,
	getRouteAssetId,
	getRouteDocumentId,
	getRouteProjectId,
	isProjectSettingsRoute,
	settingsPath,
	studioTabPath,
} from "@/domains/workspace/lib/workbench-route";
import { useAgentLayoutStore } from "@/lib/stores/agent-layout";
import {
	projectSettingsSkillsTab,
	resolveProjectSettingsTab,
	useSettingsNavigationStore,
} from "@/lib/stores/settings";
import { useLastDocumentStore } from "@/lib/stores/last-document";
import { resolveSettingsReturn } from "@/domains/workspace/lib/settings-return";
import { useWorkModeStore } from "@/lib/stores/work-mode";
import { openAgentProjectCreateDialog } from "./AgentProjectCreateDialog";
import { openNewDocumentDialog, type NewDocumentDialogChoice } from "./NewDocumentDialog";
import { openNewReferenceDocumentDialog } from "./NewReferenceDocumentDialog";
import { SettingsSidebarPanel, StudioSessionsScreen } from "./ProjectNavigatorPanels";
import {
	GlobalAgentSidebarPanel,
	ProjectSidebarPanel,
	ProjectsSidebarPanel,
} from "./ProjectNavigatorProjectPanels";
import type { StudioTab } from "./ProjectNavigatorTypes";
import { ProjectDocumentSearchDialog } from "./ProjectDocumentSearchDialog";
import { StudioContentSearchDialog } from "./StudioContentSearchDialog";
import { subscribeDesktopMenuCommands } from "@/shared/desktop/actions";
import { SidebarScreenStack } from "./SidebarScreenStack";

interface ProjectNavigatorProps {
	activeProjectId: string | null;
}

export const ProjectNavigator: React.FC<ProjectNavigatorProps> = ({ activeProjectId }) => {
	const navigate = useNavigate();
	const location = useLocation();
	const toast = useToast();
	const setActiveProjectId = useProjectStore((state) => state.setActiveProjectId);
	const { data, error, isLoading, mutate } = useSWR(projectsKey, getProjects);
	const { data: agentBackends } = useSWR(agentBackendsKey, getAgentBackends);
	const createDocument = useDocumentsStore((state) => state.createDocument);
	const deleteDocument = useDocumentsStore((state) => state.deleteDocument);
	const documentsProjectId = useDocumentsStore((state) => state.projectId);
	const prepareWorkspaceLoad = useDocumentsStore((state) => state.prepareWorkspaceLoad);
	const activeDocumentId = useDocumentsStore((state) => state.activeDocumentId);
	const activeAssetId = useDocumentsStore((state) => state.activeAssetId);
	const selectDocument = useDocumentsStore((state) => state.selectDocument);
	const selectAsset = useDocumentsStore((state) => state.selectAsset);
	const activeSettingsTab = useSettingsNavigationStore((state) => state.activeTab);
	const setActiveSettingsTab = useSettingsNavigationStore((state) => state.setActiveTab);
	const requestOpenGenerationNotification = useGenerationNotificationStore(
		(state) => state.requestOpenNotification,
	);
	const agentLayoutTab = useAgentLayoutStore((state) => state.tab);
	const setAgentLayoutTab = useAgentLayoutStore((state) => state.setTab);
	const workMode = useWorkModeStore((state) => state.mode);
	const setWorkMode = useWorkModeStore((state) => state.setMode);
	const [isCreating, setIsCreating] = useState(false);
	const [projectAction, setProjectAction] = useState<{
		kind: "archive" | "trash" | "rename";
		projectId: string;
	} | null>(null);
	const [isSearchOpen, setIsSearchOpen] = useState(false);
	const [searchScope, setSearchScope] = useState<"global" | "project">("global");
	// 「全局搜索」在两个域里搜的东西不同：项目侧栏搜文档，创作侧栏搜生成内容。
	const [searchDomain, setSearchDomain] = useState<"documents" | "studio">("documents");
	const [displayProjectId, setDisplayProjectId] = useState(activeProjectId);

	const projects = useMemo(
		() => [...(data?.projects ?? [])].sort(compareProjectsByCreatedAtDesc),
		[data?.projects],
	);
	const visibleProjects = projects;
	const isProjectMode = Boolean(activeProjectId);
	const visibleProjectId = activeProjectId ?? displayProjectId;
	const displayProject = visibleProjects.find((project) => project.id === visibleProjectId) ?? null;
	const searchProjects =
		searchScope === "project" ? (displayProject ? [displayProject] : []) : visibleProjects;
	const projectSettingsPath = settingsPath(visibleProjectId);
	const activeScreen = resolveSidebarScreen(location.pathname, location.search, {
		projectId: activeProjectId,
		workMode,
	});
	const stackScreen = sidebarStackScreen(activeScreen);
	const studioContentScreen = isStudioContentScreen(activeScreen);
	const isProjectSettingsMode = isProjectSettingsRoute(location.pathname, location.search);
	const routeWorkMode = workModeForScreen(activeScreen);
	const studioSearchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
	const activeStudioTab = studioTabFromPath(location.pathname);
	const activeStudioConversationId = studioSearchParams.get("conversation") ?? "";
	const routeDocumentId = getRouteDocumentId(location.search);
	const routeAssetId = getRouteAssetId(location.search);
	const isOverviewActive = !routeDocumentId && !routeAssetId;
	const showProjectSidebarActiveSelection = agentLayoutTab === "document";
	const settingsScreenIsProjectSettings = usesProjectSettingsSidebar(
		activeScreen,
		isProjectSettingsMode,
	);
	const settingsScreenLevel = sidebarScreenLevel("settings");

	const openSearch = useCallback((scope: "global" | "project") => {
		setSearchDomain("documents");
		setSearchScope(scope);
		setIsSearchOpen(true);
	}, []);

	/** 创作侧栏的搜索：搜生成会话与生成记录，不搜项目文档。 */
	const openStudioSearch = useCallback(() => {
		setSearchDomain("studio");
		setIsSearchOpen(true);
	}, []);

	const refreshProjectLists = useCallback(async () => {
		await Promise.all([
			mutate(),
			mutateSWR(projectsKeyForStatus("archived")),
			mutateSWR(projectsKeyForStatus("trashed")),
		]);
	}, [mutate]);

	const leaveProjectIfHidden = useCallback(
		(projectId: string) => {
			const routeProjectId = getRouteProjectId(location.search);
			const shouldLeave =
				activeProjectId === projectId ||
				displayProjectId === projectId ||
				routeProjectId === projectId;
			if (!shouldLeave) return;

			setActiveProjectId(null);
			setDisplayProjectId(null);
			prepareWorkspaceLoad("请选择一个项目");
			navigate("/", { replace: true });
		},
		[
			activeProjectId,
			displayProjectId,
			location.search,
			navigate,
			prepareWorkspaceLoad,
			setActiveProjectId,
		],
	);

	const showDocumentPane = useCallback(() => {
		setAgentLayoutTab("document");
	}, [setAgentLayoutTab]);

	const openProject = useCallback(
		(project: WorkspaceProject) => {
			showDocumentPane();
			setActiveProjectId(project.id);
			navigate(agentProjectPath(project.id), {
				state: agentProjectRouteState("document"),
			});
		},
		[navigate, setActiveProjectId, showDocumentPane],
	);

	const archiveSidebarProject = useCallback(
		async (project: WorkspaceProject) => {
			if (projectAction) return;

			setProjectAction({ kind: "archive", projectId: project.id });
			try {
				await archiveProject(project.id);
				await refreshProjectLists();
				leaveProjectIfHidden(project.id);
				toast.success("项目已归档", { description: project.name });
			} catch (err) {
				const message = err instanceof Error ? err.message : "归档项目失败。";
				toast.error("归档项目失败", { description: message });
			} finally {
				setProjectAction(null);
			}
		},
		[leaveProjectIfHidden, projectAction, refreshProjectLists, toast],
	);

	const renameSidebarProject = useCallback(
		(project: WorkspaceProject) => {
			if (projectAction) return;
			void (async () => {
				const nextName = await openProjectRenameDialog({ projectName: project.name });
				if (!nextName || nextName === project.name.trim()) return;

				setProjectAction({ kind: "rename", projectId: project.id });
				try {
					const renamed = await updateProject(project.id, { name: nextName });
					await refreshProjectLists();
					toast.success("项目已重命名", { description: renamed.name });
				} catch (err) {
					const message = err instanceof Error ? err.message : "重命名项目失败。";
					toast.error("重命名项目失败", { description: message });
				} finally {
					setProjectAction(null);
				}
			})();
		},
		[projectAction, refreshProjectLists, toast],
	);

	const trashSidebarProject = useCallback(
		async (project: WorkspaceProject) => {
			if (projectAction) return false;

			setProjectAction({ kind: "trash", projectId: project.id });
			try {
				await deleteProject(project.id);
				await refreshProjectLists();
				leaveProjectIfHidden(project.id);
				toast.success("项目已移到垃圾箱", { description: project.name });
				return true;
			} catch (err) {
				const message = err instanceof Error ? err.message : "移到垃圾箱失败。";
				toast.error("移到垃圾箱失败", { description: message });
				return false;
			} finally {
				setProjectAction(null);
			}
		},
		[leaveProjectIfHidden, projectAction, refreshProjectLists, toast],
	);

	const requestTrashSidebarProject = useCallback(
		(project: WorkspaceProject) => {
			void confirmDialog({
				title: "移到垃圾箱？",
				description: (
					<>
						确定要将“{project.name}”移到垃圾箱吗？项目文件夹会移动到
						.mediago-drama/trash，之后可以在垃圾箱中恢复。
					</>
				),
				confirmLabel: "移到垃圾箱",
				confirmIcon: <Trash2 />,
				onConfirm: () => trashSidebarProject(project),
			});
		},
		[trashSidebarProject],
	);

	const openDocument = useCallback(
		(project: WorkspaceProject, documentId: string) => {
			showDocumentPane();
			setActiveProjectId(project.id);
			selectDocument(documentId);
			navigate(agentProjectPath(project.id, { documentId }), {
				state: agentProjectRouteState("document"),
			});
		},
		[navigate, selectDocument, setActiveProjectId, showDocumentPane],
	);

	const openAsset = useCallback(
		(project: WorkspaceProject, assetId: string) => {
			showDocumentPane();
			setActiveProjectId(project.id);
			selectAsset(assetId);
			navigate(agentProjectPath(project.id, { assetId }), {
				state: agentProjectRouteState("document"),
			});
		},
		[navigate, selectAsset, setActiveProjectId, showDocumentPane],
	);

	const openGenerationNotification = useCallback(
		(notification: GenerationSuccessNotification) => {
			requestOpenGenerationNotification(notification.id);
			void markGenerationNotificationRead(notification.id);
		},
		[requestOpenGenerationNotification],
	);

	const openOverview = useCallback(
		(project: WorkspaceProject) => {
			showDocumentPane();
			setActiveProjectId(project.id);
			navigate(agentProjectPath(project.id), {
				state: agentProjectRouteState("overview"),
			});
		},
		[navigate, setActiveProjectId, showDocumentPane],
	);

	const deleteProjectDocument = useCallback(
		(project: WorkspaceProject, document: MarkdownDocument, deletedIds: string[]) => {
			if (documentsProjectId !== project.id) {
				toast.info("文档库加载中", { description: "稍等片刻再删除文档。" });
				return;
			}

			const deletedIdSet = new Set(deletedIds);
			deleteDocument(document.id);
			void mutateSWR(projectsKey);

			if (
				location.pathname === "/projects" &&
				getRouteProjectId(location.search) === project.id &&
				deletedIdSet.has(activeDocumentId)
			) {
				navigate(agentProjectPath(project.id), {
					state: agentProjectRouteState("overview"),
				});
			}

			const documentTitle = document.title || "未命名文档";
			toast.success("文档已删除", {
				description:
					deletedIds.length > 1
						? `已删除“${documentTitle}”及 ${deletedIds.length - 1} 篇子文档。`
						: `已删除“${documentTitle}”。`,
			});
		},
		[
			activeDocumentId,
			deleteDocument,
			documentsProjectId,
			location.pathname,
			location.search,
			navigate,
			toast,
		],
	);

	const deleteProjectAssetRecord = useCallback(
		async (project: WorkspaceProject, assetId: string, filename: string) => {
			if (documentsProjectId !== project.id) {
				toast.info("素材库加载中", { description: "稍等片刻再删除素材。" });
				return;
			}

			try {
				await deleteProjectAsset(project.id, assetId);
				const state = await getWorkspaceDocuments(project.id);
				useDocumentsStore.getState().hydrateWorkspaceDocuments(state);
				await mutateSWR(workspaceDocumentsKey(project.id));
				if (activeAssetId === assetId) {
					navigate(agentProjectPath(project.id), {
						state: agentProjectRouteState("overview"),
					});
				}
				toast.success("素材已删除", { description: filename || "未命名文件" });
			} catch (err) {
				const message = err instanceof Error ? err.message : "删除素材失败。";
				toast.error("删除素材失败", { description: message });
			}
		},
		[activeAssetId, documentsProjectId, navigate, toast],
	);

	const returnToProjects = useCallback(() => {
		setActiveProjectId(null);
		navigate("/");
	}, [navigate, setActiveProjectId]);

	const openGlobalSession = useCallback(
		(sessionId: string) => {
			navigate(sessionId ? `/agent?agentSessionId=${encodeURIComponent(sessionId)}` : "/agent");
		},
		[navigate],
	);

	const returnFromSettings = useCallback(() => {
		const target = resolveSettingsReturn(
			location.state,
			isProjectSettingsMode ? visibleProjectId : null,
			visibleProjectId ? useLastDocumentStore.getState().getLastDocumentId(visibleProjectId) : null,
		);
		navigate(target.path, { state: target.state });
	}, [location.state, isProjectSettingsMode, navigate, visibleProjectId]);
	const settingsReturnState = {
		settingsReturn: { path: location.pathname + location.search, state: location.state },
	};

	const openGlobalSettings = useCallback(() => {
		setActiveSettingsTab("appearance");
		navigate("/settings", { state: settingsReturnState });
	}, [navigate, setActiveSettingsTab, location.pathname, location.search, location.state]);
	useEffect(
		() =>
			subscribeDesktopMenuCommands((command) => {
				setActiveSettingsTab(command === "settings" ? "appearance" : command);
				if (location.pathname !== "/settings" || isProjectSettingsMode) {
					navigate("/settings", {
						state: {
							settingsReturn: { path: location.pathname + location.search, state: location.state },
						},
					});
				}
			}),
		[
			navigate,
			setActiveSettingsTab,
			location.pathname,
			location.search,
			location.state,
			isProjectSettingsMode,
		],
	);
	const openGlobalSkills = useCallback(() => {
		setActiveSettingsTab("prompt-packs");
		navigate("/settings", { state: settingsReturnState });
	}, [navigate, setActiveSettingsTab, location.pathname, location.search, location.state]);

	const openProjectSettings = useCallback(() => {
		setActiveSettingsTab(projectSettingsSkillsTab);
		navigate(projectSettingsPath, { state: settingsReturnState });
	}, [
		navigate,
		projectSettingsPath,
		setActiveSettingsTab,
		location.pathname,
		location.search,
		location.state,
	]);

	const selectStudioConversation = useCallback(
		(kind: StudioTab, conversationId: string) => {
			setWorkMode("studio");
			navigate(studioTabPath(kind, { conversationId }));
		},
		[navigate, setWorkMode],
	);

	const createDocumentFromTemplate = useCallback(
		(choice: NewDocumentDialogChoice) => {
			if (!displayProject) return;
			if (documentsProjectId !== displayProject.id) {
				toast.info("文档库加载中", { description: "稍等片刻再操作素材库。" });
				return;
			}

			if (choice.kind === "upload") {
				void (async () => {
					try {
						const asset = await uploadProjectAsset(displayProject.id, choice.file);
						const state = await getWorkspaceDocuments(displayProject.id);
						useDocumentsStore.getState().hydrateWorkspaceDocuments(state);
						await mutateSWR(workspaceDocumentsKey(displayProject.id));
						showDocumentPane();
						setActiveProjectId(displayProject.id);
						selectAsset(asset.id);
						navigate(agentProjectPath(displayProject.id, { assetId: asset.id }), {
							state: agentProjectRouteState("document"),
						});
						toast.success("素材已上传", { description: asset.filename || choice.file.name });
					} catch (err) {
						const message = err instanceof Error ? err.message : "上传文件失败。";
						toast.error("上传失败", { description: message });
					}
				})();
				return;
			}

			const document = createDocument({
				category: choice.category,
			});
			if (!document) {
				toast.error("创建失败", { description: "无法创建该类型的文档。" });
				return;
			}

			showDocumentPane();
			setActiveProjectId(displayProject.id);
			selectDocument(document.id);
			navigate(agentProjectPath(displayProject.id, { documentId: document.id }), {
				state: agentProjectRouteState("document"),
			});
			toast.success("文档已创建", { description: document.title || "未命名文档" });
		},
		[
			createDocument,
			displayProject,
			documentsProjectId,
			navigate,
			selectAsset,
			selectDocument,
			setActiveProjectId,
			showDocumentPane,
			toast,
		],
	);

	const requestNewDocument = useCallback(
		async (category?: DocumentCategory) => {
			const choice =
				category === "reference"
					? await openNewReferenceDocumentDialog()
					: await openNewDocumentDialog({
							initialCategory: category ?? null,
							showReferenceHandoff: true,
						});
			if (!choice) return;

			const finalChoice =
				choice.kind === "reference" ? await openNewReferenceDocumentDialog() : choice;
			if (!finalChoice) return;
			createDocumentFromTemplate(finalChoice);
		},
		[createDocumentFromTemplate],
	);

	const createProjectFromName = useCallback(
		async (name: string) => {
			if (isCreating) return;
			const projectName = name.trim() || "未命名项目";

			setIsCreating(true);
			try {
				const project = await createProject({ name: projectName });
				await mutate();
				await mutateSWR(projectsKey);
				showDocumentPane();
				setActiveProjectId(project.id);
				navigate(agentProjectPath(project.id), {
					state: agentProjectRouteState("document"),
				});
				toast.success("项目已创建", { description: project.name });
			} catch (err) {
				const message = err instanceof Error ? err.message : "创建项目失败。";
				toast.error("创建项目失败", { description: message });
			} finally {
				setIsCreating(false);
			}
		},
		[isCreating, mutate, navigate, setActiveProjectId, showDocumentPane, toast],
	);

	const openAgentCreateDialog = useCallback(() => {
		void (async () => {
			const projectName = await openAgentProjectCreateDialog();
			if (!projectName) return;
			await createProjectFromName(projectName);
		})();
	}, [createProjectFromName]);

	useEffect(() => {
		if (activeProjectId) setDisplayProjectId(activeProjectId);
	}, [activeProjectId]);

	useEffect(() => {
		if (!routeWorkMode || routeWorkMode === workMode) return;
		setWorkMode(routeWorkMode);
	}, [routeWorkMode, setWorkMode, workMode]);

	useEffect(() => {
		const createOnShortcut = (event: KeyboardEvent) => {
			if (!event.metaKey && !event.ctrlKey) return;
			const key = event.key.toLowerCase();
			if (key === "n") {
				event.preventDefault();
				openAgentCreateDialog();
			} else if (key === "k") {
				event.preventDefault();
				if (studioContentScreen) openStudioSearch();
				else openSearch(isProjectMode ? "project" : "global");
			}
		};

		window.addEventListener("keydown", createOnShortcut);
		return () => window.removeEventListener("keydown", createOnShortcut);
	}, [isProjectMode, openAgentCreateDialog, openSearch, openStudioSearch, studioContentScreen]);

	useEffect(() => {
		if (isProjectSettingsMode) setActiveSettingsTab(resolveProjectSettingsTab(location.search));
	}, [isProjectSettingsMode, location.search, setActiveSettingsTab]);

	return (
		<>
			<GenerationNotificationSync />
			<MediaGenerationDialogHost />
			<div className="flex h-full min-h-0 flex-col overflow-hidden text-ide-sidebar-foreground">
				<div className="relative min-h-0 flex-1 overflow-hidden">
					<SidebarScreenStack
						activeId={stackScreen}
						screens={[
							{
								id: "projects",
								level: sidebarScreenLevel("projects"),
								node: (
									<ProjectsSidebarPanel
										error={error}
										isCreating={isCreating}
										isLoading={isLoading}
										locationPathname={location.pathname}
										projects={visibleProjects}
										projectAction={projectAction}
										onArchiveProject={(project) => void archiveSidebarProject(project)}
										onCreateProject={openAgentCreateDialog}
										onRequestDeleteProject={requestTrashSidebarProject}
										onRenameProject={renameSidebarProject}
										onOpenGenerationNotification={openGenerationNotification}
										onOpenGlobalAgent={() => navigate("/agent")}
										onOpenProject={openProject}
										onOpenSearch={openSearch}
										onOpenSettings={openGlobalSettings}
										onOpenSkills={openGlobalSkills}
										onOpenProjects={() => {
											setWorkMode("agent");
											navigate("/");
										}}
										onOpenToolbox={() => {
											setWorkMode("studio");
											navigate("/toolbox");
										}}
										onRetry={() => void mutate()}
									/>
								),
							},
							{
								id: "project",
								level: sidebarScreenLevel("project"),
								node: (
									<ProjectSidebarPanel
										displayProject={displayProject}
										documentsProjectId={documentsProjectId}
										error={error}
										isLoading={isLoading}
										locationPathname={location.pathname}
										isOverviewActive={isOverviewActive}
										locationSearch={location.search}
										showActiveSelection={showProjectSidebarActiveSelection}
										onBack={returnToProjects}
										onDeleteDocument={deleteProjectDocument}
										onDeleteAsset={deleteProjectAssetRecord}
										onOpenDocument={openDocument}
										onOpenGenerationNotification={openGenerationNotification}
										onOpenAsset={openAsset}
										onCreateDocumentInCategory={(category) =>
											createDocumentFromTemplate({ kind: "document", category })
										}
										onOpenNewDocument={requestNewDocument}
										onOpenOverview={openOverview}
										onOpenSearch={openSearch}
										onOpenSettings={openProjectSettings}
										onOpenGlobalSettings={openGlobalSettings}
										onOpenSkills={openGlobalSkills}
									/>
								),
							},
							{
								id: "studio-types",
								level: sidebarScreenLevel("studio-types"),
								node: (
									<StudioSessionsScreen
										activeConversationId={activeStudioConversationId}
										activeTab={activeStudioTab}
										onOpenSearch={openStudioSearch}
										onOpenSettings={() =>
											isProjectMode && activeProjectId
												? openProjectSettings()
												: openGlobalSettings()
										}
										onOpenGenerationNotification={openGenerationNotification}
										onSelectConversation={selectStudioConversation}
									/>
								),
							},
							{
								id: "studio-conversations",
								level: sidebarScreenLevel("studio-conversations"),
								node: null,
							},
							{
								id: "global-agent",
								level: sidebarScreenLevel("global-agent"),
								node: (
									<GlobalAgentSidebarPanel
										activeSessionId={getRouteAgentSessionId(location.search)}
										onBack={returnToProjects}
										onOpenArchive={() => navigate("/agent/archived")}
										onOpenSession={openGlobalSession}
									/>
								),
							},
							{
								id: "global-agent-archive",
								level: sidebarScreenLevel("global-agent-archive"),
								node: (
									<GlobalAgentSidebarPanel
										activeSessionId={getRouteAgentSessionId(location.search)}
										archived
										onBack={() => navigate("/agent")}
										onOpenSession={openGlobalSession}
									/>
								),
							},
							{
								id: "settings",
								level: settingsScreenLevel,
								node: (
									<SettingsSidebarPanel
										activeAgentBackendId={agentBackends?.activeId ?? "codex"}
										activeTab={
											isProjectSettingsMode
												? resolveProjectSettingsTab(location.search)
												: activeSettingsTab
										}
										isProjectSettings={settingsScreenIsProjectSettings}
										onBack={returnFromSettings}
										onOpenGenerationNotification={openGenerationNotification}
										onOpenGlobalSettings={openGlobalSettings}
										onOpenSkills={openGlobalSkills}
										onSelectTab={(tab) => {
											setActiveSettingsTab(tab);
											if (isProjectSettingsMode) {
												const params = new URLSearchParams(location.search);
												params.set("tab", tab);
												navigate(`/settings?${params}`, { replace: true, state: location.state });
											}
										}}
									/>
								),
							},
						]}
					/>
				</div>
			</div>
			{searchDomain === "studio" ? (
				<StudioContentSearchDialog
					open={isSearchOpen}
					onOpenChange={setIsSearchOpen}
					onOpenConversation={selectStudioConversation}
				/>
			) : (
				<ProjectDocumentSearchDialog
					open={isSearchOpen}
					onOpenChange={setIsSearchOpen}
					projects={searchProjects}
					onOpenDocument={openDocument}
					scopeLabel={searchScope === "project" ? "当前项目" : "所有项目"}
				/>
			)}
		</>
	);
};

const compareProjectsByCreatedAtDesc = (left: WorkspaceProject, right: WorkspaceProject) => {
	const leftTime = getProjectCreatedAtTime(left);
	const rightTime = getProjectCreatedAtTime(right);

	if (rightTime !== leftTime) return rightTime - leftTime;

	return left.id.localeCompare(right.id);
};

const getProjectCreatedAtTime = (project: WorkspaceProject) => {
	const timestamp = Date.parse(project.createdAt);
	return Number.isFinite(timestamp) ? timestamp : 0;
};
