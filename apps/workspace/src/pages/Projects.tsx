import {
	Archive,
	Download,
	FolderOpen,
	ImageIcon,
	ImageOff,
	Loader2,
	MoreVertical,
	Pencil,
	SquarePen,
	Upload,
	RotateCcw,
	Trash2,
	AppWindow,
	type LucideIcon,
} from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import useSWR, { useSWRConfig } from "swr";
import {
	archiveProject,
	createProject,
	openProjectDirectory,
	previewProjectDirectory,
	importProjectPackage,
	previewProjectPackage,
	exportProjectPackage,
	deleteProject,
	getProjects,
	permanentlyDeleteProject,
	type ProjectCover,
	type ProjectStatusFilter,
	projectCoverFromAsset,
	projectsKeyForStatus,
	restoreProject,
	updateProject,
	updateProjectConfig,
	type WorkspaceProject,
} from "@/domains/projects/api/projects";
import { MaterialLibraryImportDialog } from "@/domains/generation/components/MaterialLibraryImportDialog";
import { getMediaAssets, uploadMediaAsset } from "@/domains/workspace/api/media";
import { apiResourceURL } from "@/shared/lib/api-base";
import { openProjectRenameDialog } from "@/domains/projects/components/ProjectRenameDialog";
import { useProjectStore } from "@/domains/projects/stores";
import { agentProjectPath, agentProjectRouteState } from "@/domains/workspace/lib/workbench-route";
import { useDesktopWindowDrag } from "@/domains/workspace/lib/desktop-window-drag";
import { openAgentProjectCreateDialog } from "@/domains/workspace/components/AgentProjectCreateDialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { Button } from "@/shared/components/ui/button";
import { PageIntro } from "@/shared/components/ui/page-intro";
import { confirmDialog } from "@/shared/components/callable/ConfirmDialog";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from "@/shared/components/ui/context-menu";
import { useToast } from "@/hooks/useToast";
import { analytics, AnalyticsEvent } from "@/shared/analytics";
import { cn } from "@/shared/lib/utils";
import {
	openDesktopProjectWindow,
	pickDesktopDirectory,
	pickDesktopFile,
} from "@/shared/desktop/actions";
import { isDesktopRuntime } from "@/shared/desktop/runtime";

type ProjectManagementTab = Exclude<ProjectStatusFilter, "all">;
type ProjectAction = "archive" | "cover" | "trash" | "restore" | "permanent" | "rename" | "window";

const projectTabs: Array<{ label: string; status: ProjectManagementTab }> = [
	{ label: "项目", status: "active" },
	{ label: "归档", status: "archived" },
	{ label: "垃圾箱", status: "trashed" },
];

const tabMeta: Record<
	ProjectManagementTab,
	{
		description: string;
		emptyDescription: string;
		emptyTitle: string;
		icon: LucideIcon;
		statusLabel: string;
	}
> = {
	active: {
		description: "当前项目",
		emptyDescription: "暂无项目。",
		emptyTitle: "还没有项目",
		icon: FolderOpen,
		statusLabel: "项目",
	},
	archived: {
		description: "已归档项目",
		emptyDescription: "暂无归档项目。",
		emptyTitle: "没有归档项目",
		icon: Archive,
		statusLabel: "归档",
	},
	trashed: {
		description: "垃圾箱项目",
		emptyDescription: "暂无垃圾箱项目。",
		emptyTitle: "垃圾箱为空",
		icon: Trash2,
		statusLabel: "垃圾箱",
	},
};

export const Projects: React.FC = () => {
	const startWindowDrag = useDesktopWindowDrag();
	const navigate = useNavigate();
	const toast = useToast();
	const { mutate } = useSWRConfig();
	const setActiveProjectId = useProjectStore((state) => state.setActiveProjectId);
	const [activeTab, setActiveTab] = useState<ProjectManagementTab>("active");
	const [action, setAction] = useState<{ kind: ProjectAction; projectId: string } | null>(null);
	const [isCreating, setIsCreating] = useState(false);
	const [isOpeningDirectory, setIsOpeningDirectory] = useState(false);
	const [isExporting, setIsExporting] = useState<string | null>(null);
	// 一键清空垃圾箱的进度；null 表示空闲。
	const [emptyTrashProgress, setEmptyTrashProgress] = useState<{
		done: number;
		total: number;
	} | null>(null);
	// 正在为哪个项目选封面；null 表示关闭。项目对象一并留存，弹窗才知道 projectId。
	const [coverTarget, setCoverTarget] = useState<WorkspaceProject | null>(null);
	const [isSavingCover, setIsSavingCover] = useState(false);
	const swrKey = projectsKeyForStatus(activeTab);
	const {
		data,
		error,
		isLoading,
		mutate: revalidateProjects,
	} = useSWR(swrKey, () => getProjects(activeTab));
	const projects = useMemo(
		() => [...(data?.projects ?? [])].sort(compareProjectsByUpdatedAtDesc),
		[data?.projects],
	);
	// 只在封面弹窗打开时为该项目拉一次图片素材，和编辑器图片弹窗同一套取数方式。
	const { data: coverCandidates, mutate: revalidateCoverCandidates } = useSWR(
		coverTarget ? ["project-cover-assets", coverTarget.id] : null,
		() => getMediaAssets({ kind: "image", projectId: coverTarget?.id }),
	);
	const meta = tabMeta[activeTab];
	const projectCount = projects.length;
	const projectSummary = (() => {
		if (activeTab !== "active") {
			return projectCount ? `共 ${projectCount} 个${meta.statusLabel}项目` : meta.emptyDescription;
		}
		if (!projectCount) {
			return "创建你的第一个项目，开始写剧本、建角色、生成素材。";
		}
		const latest = projects[0];
		const latestTimestamp = latest.updatedAt || latest.createdAt;
		return latestTimestamp
			? `共 ${projectCount} 个项目 · 最近更新 ${formatProjectTimestamp(latestTimestamp)}`
			: `共 ${projectCount} 个项目`;
	})();

	const openProject = (project: WorkspaceProject) => {
		analytics.track(AnalyticsEvent.OpenProject, {
			document_count: project.documentCount,
			project_id: project.id,
			status: project.status,
		});
		setActiveProjectId(project.id);
		navigate(agentProjectPath(project.id), {
			state: agentProjectRouteState("document"),
		});
	};

	const refreshProjectLists = async () => {
		await Promise.all([
			mutate(projectsKeyForStatus("active")),
			mutate(projectsKeyForStatus("archived")),
			mutate(projectsKeyForStatus("trashed")),
		]);
	};

	const openProjectWindow = async (project: WorkspaceProject) => {
		if (action) return;
		setAction({ kind: "window", projectId: project.id });
		try {
			const current = await getProjects();
			if (!current.projects.some((item) => item.id === project.id))
				throw new Error("项目已归档、移到垃圾箱或不可用，请刷新项目列表。");
			await openDesktopProjectWindow(project.id);
		} catch (error) {
			toast.error("打开项目新窗口失败", {
				description: projectManagementErrorMessage(error, "请重试。"),
			});
		} finally {
			setAction(null);
		}
	};

	const createNewProject = async () => {
		if (isCreating) return;
		setIsCreating(true);
		try {
			const name = await openAgentProjectCreateDialog();
			if (!name) return;
			const project = await createProject({ name });
			await refreshProjectLists();
			openProject(project);
		} catch (err) {
			toast.error("创建项目失败", {
				description: projectManagementErrorMessage(err, "创建项目失败。"),
			});
		} finally {
			setIsCreating(false);
		}
	};

	const openExistingDirectory = async () => {
		if (isOpeningDirectory || action) return;
		setIsOpeningDirectory(true);
		try {
			const directory = await pickDesktopDirectory("打开已有项目目录");
			if (!directory) return;
			const preview = await previewProjectDirectory(directory);
			const confirmed = await confirmDialog({
				title: preview.registered ? "项目已打开" : "确认打开项目目录？",
				description: preview.registered
					? `“${preview.project.name}”已登记，将直接进入项目。`
					: `将登记“${preview.project.name}”，读取 ${preview.project.documentCount} 个文档。原目录文件不会被改写。`,
				confirmLabel: preview.registered ? "进入项目" : "确认打开",
				confirmIcon: <FolderOpen />,
				variant: "default",
			});
			if (!confirmed) return;
			const project = preview.registered
				? preview.project
				: await openProjectDirectory(directory, preview.fingerprint);
			await refreshProjectLists();
			openProject(project);
		} catch (err) {
			toast.error("打开项目目录失败", {
				description: projectManagementErrorMessage(err, "请确认目录包含有效的项目配置。"),
			});
		} finally {
			setIsOpeningDirectory(false);
		}
	};

	const importProject = async () => {
		if (isOpeningDirectory || action) return;
		setIsOpeningDirectory(true);
		try {
			const archive = await pickDesktopFile({
				title: "选择 MediaGo 项目包",
				filters: [{ name: "MediaGo 项目包", extensions: ["zip"] }],
			});
			if (!archive) return;
			const destination = await pickDesktopDirectory("选择项目导入目录");
			if (!destination) return;
			const preview = await previewProjectPackage(archive);
			const confirmed = await confirmDialog({
				title: "确认导入项目？",
				description: `将导入“${preview.project.name}”，包含 ${preview.fileCount} 个文件。原项目包不会被改写。`,
				confirmLabel: "确认导入",
				confirmIcon: <Upload />,
			});
			if (!confirmed) return;
			const project = await importProjectPackage(archive, destination, preview.fingerprint);
			await refreshProjectLists();
			openProject(project);
		} catch (err) {
			toast.error("导入项目失败", {
				description: projectManagementErrorMessage(err, "请确认项目包格式并重试。"),
			});
		} finally {
			setIsOpeningDirectory(false);
		}
	};

	const exportProject = async (project: WorkspaceProject) => {
		if (isExporting || action) return;
		const destination = await pickDesktopDirectory("选择项目导出目录");
		if (!destination) return;
		setIsExporting(project.id);
		try {
			const path = await exportProjectPackage(project.id, destination);
			toast.success("项目已导出", { description: path });
		} catch (err) {
			toast.error("导出项目失败", { description: projectManagementErrorMessage(err, "请重试。") });
		} finally {
			setIsExporting(null);
		}
	};

	const restoreCurrentProject = async (project: WorkspaceProject) => {
		if (action || emptyTrashProgress) return;

		setAction({ kind: "restore", projectId: project.id });
		try {
			const restored = await restoreProject(project.id);
			await refreshProjectLists();
			toast.success("项目已恢复", { description: restored.name || project.name });
		} catch (err) {
			toast.error("恢复项目失败", {
				description: projectManagementErrorMessage(err, "恢复项目失败。"),
			});
		} finally {
			setAction(null);
		}
	};

	const archiveCurrentProject = async (project: WorkspaceProject) => {
		if (action) return;

		setAction({ kind: "archive", projectId: project.id });
		try {
			await archiveProject(project.id);
			await refreshProjectLists();
			toast.success("项目已归档", { description: project.name });
		} catch (err) {
			toast.error("归档项目失败", {
				description: projectManagementErrorMessage(err, "归档项目失败。"),
			});
		} finally {
			setAction(null);
		}
	};

	const renameCurrentProject = (project: WorkspaceProject) => {
		if (action) return;
		void (async () => {
			const nextName = await openProjectRenameDialog({ projectName: project.name });
			if (!nextName || nextName === project.name.trim()) return;

			setAction({ kind: "rename", projectId: project.id });
			try {
				const renamed = await updateProject(project.id, { name: nextName });
				await refreshProjectLists();
				toast.success("项目已重命名", { description: renamed.name });
			} catch (err) {
				toast.error("重命名项目失败", {
					description: projectManagementErrorMessage(err, "重命名项目失败。"),
				});
			} finally {
				setAction(null);
			}
		})();
	};

	const saveProjectCover = async (project: WorkspaceProject, cover?: ProjectCover) => {
		if (action) return false;

		setAction({ kind: "cover", projectId: project.id });
		try {
			// 传空字段对象表示清除封面，服务端按同一规则判定。
			await updateProjectConfig(project.id, {
				cover: cover ?? { assetId: "", url: "", relativePath: "" },
			});
			await refreshProjectLists();
			toast.success(cover ? "项目封面已更新" : "项目封面已移除", { description: project.name });
			return true;
		} catch (err) {
			toast.error("设置项目封面失败", {
				description: projectManagementErrorMessage(err, "请重试。"),
			});
			return false;
		} finally {
			setAction(null);
		}
	};

	const confirmRemoveProjectCover = (project: WorkspaceProject) => {
		void confirmDialog({
			title: "移除项目封面？",
			description: "只清除封面设置，项目文件和素材库中的图片都不会被删除。",
			confirmLabel: "移除封面",
			confirmIcon: <ImageOff />,
			onConfirm: () => saveProjectCover(project),
		});
	};

	const deleteCurrentProject = async (project: WorkspaceProject) => {
		if (action) return false;

		setAction({ kind: "trash", projectId: project.id });
		try {
			await deleteProject(project.id);
			await refreshProjectLists();
			toast.success("项目已移到垃圾箱", { description: project.name });
			return true;
		} catch (err) {
			toast.error("移到垃圾箱失败", {
				description: projectManagementErrorMessage(err, "移到垃圾箱失败。"),
			});
			return false;
		} finally {
			setAction(null);
		}
	};

	const confirmDeleteProject = (project: WorkspaceProject) => {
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
			onConfirm: () => deleteCurrentProject(project),
		});
	};

	const permanentlyDeleteCurrentProject = async (project: WorkspaceProject) => {
		if (action || emptyTrashProgress) return false;

		setAction({ kind: "permanent", projectId: project.id });
		try {
			await permanentlyDeleteProject(project.id);
			await refreshProjectLists();
			toast.success("项目已永久删除", { description: project.name });
			return true;
		} catch (err) {
			toast.error("永久删除失败", {
				description: projectManagementErrorMessage(err, "永久删除项目失败。"),
			});
			return false;
		} finally {
			setAction(null);
		}
	};

	const confirmPermanentlyDeleteProject = (project: WorkspaceProject) => {
		void confirmDialog({
			title: "永久删除项目？",
			description:
				"永久删除后，垃圾箱中的项目文件夹和 MediaGo Drama 中的项目记录都会被清除，无法恢复。",
			confirmLabel: "永久删除",
			confirmIcon: <Trash2 />,
			onConfirm: () => permanentlyDeleteCurrentProject(project),
		});
	};

	/**
	 * 清空垃圾箱：对当前列表里的项目逐个永久删除。
	 * 限并发（最多 4 个），单个项目失败不阻断其余项目，最后统一汇报结果。
	 */
	const emptyTrash = async () => {
		if (emptyTrashProgress || action) return;
		const targets = [...projects];
		if (targets.length === 0) return;

		setEmptyTrashProgress({ done: 0, total: targets.length });
		const failed: string[] = [];
		let cursor = 0;
		let done = 0;
		const worker = async () => {
			while (cursor < targets.length) {
				const project = targets[cursor];
				cursor += 1;
				try {
					await permanentlyDeleteProject(project.id);
				} catch {
					failed.push(project.name);
				} finally {
					done += 1;
					setEmptyTrashProgress({ done, total: targets.length });
				}
			}
		};

		try {
			const workers = Math.min(4, targets.length);
			await Promise.all(Array.from({ length: workers }, () => worker()));
			await refreshProjectLists();
		} finally {
			setEmptyTrashProgress(null);
		}

		const deleted = targets.length - failed.length;
		if (failed.length === 0) {
			toast.success("垃圾箱已清空", { description: `已永久删除 ${deleted} 个项目` });
			return;
		}
		const names = failed.slice(0, 3).join("、");
		if (deleted === 0) {
			toast.error("清空垃圾箱失败", {
				description: `${failed.length} 个项目未能删除：${names}`,
			});
			return;
		}
		toast.error("部分项目未清理", {
			description: `已删除 ${deleted} 个，失败 ${failed.length} 个：${names}`,
		});
	};

	const confirmEmptyTrash = () => {
		if (emptyTrashProgress || action) return;
		const count = projects.length;
		void confirmDialog({
			title: "清空垃圾箱？",
			description: (
				<>
					将永久删除垃圾箱中的 {count} 个项目，项目文件夹会从磁盘移除，无法恢复。
					如果还想保留其中某个项目，请先单独「恢复」。
				</>
			),
			confirmLabel: `永久删除 ${count} 个项目`,
			confirmIcon: <Trash2 />,
			onConfirm: () => {
				void emptyTrash();
				return true;
			},
		});
	};

	const pageActions =
		activeTab === "active" ? (
			<>
				<Button
					type="button"
					variant="secondary"
					size="sm"
					disabled={isOpeningDirectory}
					onClick={() => void importProject()}
					aria-label="导入项目"
					title="导入 .mediago-project 项目包"
				>
					<Upload className="size-4" />
					<span>导入项目</span>
				</Button>
				<Button
					type="button"
					variant="ghost"
					size="sm"
					disabled={isOpeningDirectory}
					onClick={() => void openExistingDirectory()}
					aria-label="打开已有项目目录"
				>
					<FolderOpen className="size-4" />
					<span>打开已有项目目录</span>
				</Button>
			</>
		) : activeTab === "trashed" && projectCount > 0 ? (
			<Button
				type="button"
				variant="destructive"
				size="sm"
				disabled={Boolean(emptyTrashProgress)}
				onClick={confirmEmptyTrash}
				aria-label={`清空垃圾箱，永久删除全部 ${projectCount} 个项目`}
				title="永久删除垃圾箱中的全部项目"
			>
				{emptyTrashProgress ? (
					<Loader2 className="size-4 animate-spin" />
				) : (
					<Trash2 className="size-4" />
				)}
				<span>
					{emptyTrashProgress
						? `清理中 ${emptyTrashProgress.done}/${emptyTrashProgress.total}`
						: "清空垃圾箱"}
				</span>
			</Button>
		) : undefined;

	return (
		<div className="flex h-full min-h-0 flex-col overflow-hidden bg-ide-editor text-ide-editor-foreground">
			<header
				className="relative flex h-11 shrink-0 items-center justify-between gap-3 border-b border-divider-subtle bg-ide-toolbar px-3 text-ide-toolbar-foreground"
				data-desktop-drag-region
				onPointerDown={startWindowDrag}
			>
				<h1 className="min-w-0 truncate text-sm font-semibold">项目管理</h1>
				<div
					className="inline-grid grid-cols-3 rounded-sm border border-divider-subtle bg-surface-interactive p-0.5"
					aria-label="项目状态"
					data-desktop-no-drag
					data-testid="project-management-tabs"
					role="group"
				>
					{projectTabs.map((tab) => (
						<button
							key={tab.status}
							type="button"
							aria-pressed={activeTab === tab.status}
							className={cn(
								"h-7 min-w-16 cursor-pointer rounded-sm px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
								activeTab === tab.status
									? "bg-surface-section text-foreground shadow-sm"
									: "text-muted-foreground hover:bg-ide-list-hover hover:text-foreground",
							)}
							onClick={() => setActiveTab(tab.status)}
						>
							{tab.label}
						</button>
					))}
				</div>
			</header>
			<div className="min-h-0 flex-1 overflow-auto bg-background">
				<div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-6 py-6">
					<PageIntro
						actions={pageActions}
						description={projectSummary}
						eyebrow={meta.description}
						title={activeTab === "active" ? "全部项目" : meta.description}
					/>
					{isLoading && projects.length === 0 ? (
						<ProjectManagementCenterState icon={Loader2} title="加载项目列表" spin />
					) : null}
					{!isLoading && error && projects.length === 0 ? (
						<ProjectManagementCenterState
							icon={FolderOpen}
							title="项目列表加载失败"
							description="请确认本地服务已启动。"
							action={
								<Button type="button" variant="secondary" onClick={() => void revalidateProjects()}>
									<RotateCcw />
									<span>重试</span>
								</Button>
							}
						/>
					) : null}
					{!isLoading && !error && projects.length === 0 && activeTab !== "active" ? (
						<div className="flex min-h-80 flex-col items-center justify-center gap-6 rounded-xl border border-dashed border-border bg-surface-subtle/30 py-12 text-center">
							<img
								className="size-[180px] object-contain opacity-90"
								src={
									activeTab === "archived" ? "/parity/archive-empty.png" : "/parity/trash-empty.png"
								}
								alt=""
								width="180"
								height="180"
							/>
							<div>
								<p className="text-sm font-semibold text-foreground">{meta.emptyTitle}</p>
								<p className="mt-1 text-xs text-muted-foreground">{meta.emptyDescription}</p>
							</div>
						</div>
					) : null}
					{projects.length > 0 || (!isLoading && !error && activeTab === "active") ? (
						<div
							className="grid w-full grid-cols-[repeat(auto-fill,minmax(min(100%,11.5rem),1fr))] gap-4"
							data-testid="project-management-grid"
						>
							{activeTab === "active" ? (
								<div className="relative min-w-0" data-testid="project-create-card">
									<button
										type="button"
										aria-busy={isCreating}
										className="group relative flex aspect-[3/4] w-full cursor-pointer flex-col overflow-hidden rounded-lg border border-dashed border-border bg-surface-subtle/30 text-foreground transition-[border-color,background-color,box-shadow] duration-200 hover:border-primary/40 hover:bg-primary/5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-wait motion-reduce:transition-none"
										aria-label="创建新项目"
										disabled={isCreating}
										onClick={() => void createNewProject()}
									>
										<span className="relative flex size-full flex-col items-center justify-center px-5 text-center">
											<span className="grid size-12 place-items-center rounded-xl border border-primary/25 bg-primary/10 text-primary shadow-sm">
												{isCreating ? (
													<Loader2 className="size-5 animate-spin" />
												) : (
													<SquarePen className="size-5" />
												)}
											</span>
											<span className="mt-4 text-sm font-semibold">创建新项目</span>
											<span className="mt-1 text-xs text-muted-foreground">从空白项目开始</span>
										</span>
									</button>
								</div>
							) : null}
							{projects.map((project) => (
								<ProjectManagementRow
									key={project.id}
									action={action}
									activeTab={activeTab}
									project={project}
									onArchive={() => void archiveCurrentProject(project)}
									onRequestDelete={() => confirmDeleteProject(project)}
									onOpen={openProject}
									onOpenWindow={() => void openProjectWindow(project)}
									onExport={() => void exportProject(project)}
									onRename={() => renameCurrentProject(project)}
									onRestore={() => void restoreCurrentProject(project)}
									onSetCover={() => setCoverTarget(project)}
									onRemoveCover={() => confirmRemoveProjectCover(project)}
									onRequestPermanentDelete={() => confirmPermanentlyDeleteProject(project)}
								/>
							))}
						</div>
					) : null}
				</div>
			</div>
			<MaterialLibraryImportDialog
				open={Boolean(coverTarget)}
				assetKind="image"
				confirming={isSavingCover}
				confirmLabel="设为项目封面"
				description="从项目素材库选择一张图片，或上传本地图片作为封面。"
				mediaAssets={coverCandidates?.assets ?? []}
				projectId={coverTarget?.id ?? undefined}
				selectionMode="single"
				selectedAssetIds={coverTarget?.cover?.assetId ? [coverTarget.cover.assetId] : []}
				onOpenChange={(open) => {
					if (!open) setCoverTarget(null);
				}}
				onRefreshAssets={() => void revalidateCoverCandidates()}
				onUploadAsset={(file, folderId) => uploadMediaAsset(file, coverTarget?.id ?? "", folderId)}
				onConfirmSelection={async (assets) => {
					const target = coverTarget;
					const asset = assets[0];
					if (!target || !asset) return;
					setIsSavingCover(true);
					const saved = await saveProjectCover(target, projectCoverFromAsset(asset));
					setIsSavingCover(false);
					if (saved) setCoverTarget(null);
				}}
			/>
		</div>
	);
};

interface ProjectMenuAction {
	destructive?: boolean;
	disabled?: boolean;
	icon: LucideIcon;
	label: string;
	run: () => void;
}

/**
 * 项目菜单的唯一渲染入口：下拉菜单和右键菜单共用。
 *
 * 尺寸只在这里定义。卡片上的动作菜单贴着卡片弹出，需要比通用下拉菜单更紧凑，
 * 所以覆盖掉原子组件的默认间距、字号和图标尺寸；`cn` 走 tailwind-merge，
 * 后传的类会正确覆盖原子组件里的同名工具类。
 */
const PROJECT_MENU_CONTENT_CLASS = "min-w-0 p-0.5";
const PROJECT_MENU_ITEM_CLASS = "gap-1.5 px-1.5 py-1 text-[11px] leading-4";
const PROJECT_MENU_ICON_CLASS = "size-3.5";

const ProjectMenuActions: React.FC<{
	actions: ProjectMenuAction[];
	disabled: boolean;
	ItemComponent: React.ComponentType<{
		children?: React.ReactNode;
		className?: string;
		disabled?: boolean;
		onSelect?: (event: Event) => void;
	}>;
}> = ({ actions, disabled, ItemComponent }) => (
	<>
		{actions.map(({ label, icon: Icon, run, destructive, disabled: actionDisabled }) => (
			<ItemComponent
				key={label}
				disabled={disabled || actionDisabled}
				onSelect={run}
				className={cn(PROJECT_MENU_ITEM_CLASS, destructive && "text-destructive")}
			>
				<Icon className={PROJECT_MENU_ICON_CLASS} />
				<span>{label}</span>
			</ItemComponent>
		))}
	</>
);

/**
 * 画布区背景：有封面时铺封面图，并用渐变过渡到界面背景保证名称和时间可读；
 * 没有封面时用项目首字的渐变底，避免整张卡片变成一块空洞的深色矩形。
 */
const ProjectCardBackdrop: React.FC<{ project: WorkspaceProject }> = ({ project }) => {
	const coverURL = project.cover?.url ? apiResourceURL(project.cover.url) : "";
	if (!coverURL) {
		return (
			<span
				aria-hidden="true"
				className="project-cover-fallback"
				data-tone={projectCoverTone(project.id)}
			>
				<span className="project-cover-fallback__glow" />
				<span className="project-cover-fallback__mark">{projectInitial(project.name)}</span>
			</span>
		);
	}
	return (
		<>
			<img
				alt=""
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 size-full object-cover"
				src={coverURL}
			/>
			<span
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 bg-gradient-to-t from-background via-background/55 to-transparent"
			/>
		</>
	);
};

const projectCoverTones = ["info", "success", "warning", "accent"] as const;

const projectCoverTone = (projectID: string) => {
	let hash = 0;
	for (const character of projectID) {
		hash = (hash * 31 + character.codePointAt(0)!) | 0;
	}
	return projectCoverTones[Math.abs(hash) % projectCoverTones.length];
};

const projectInitial = (name: string) => Array.from(name.trim())[0] ?? "项";

const ProjectManagementRow: React.FC<{
	action: { kind: ProjectAction; projectId: string } | null;
	activeTab: ProjectManagementTab;
	onArchive: () => void;
	onOpen: (project: WorkspaceProject) => void;
	onOpenWindow: () => void;
	onExport: () => void;
	onRename: () => void;
	onRequestDelete: () => void;
	onRequestPermanentDelete: () => void;
	onRestore: () => void;
	onRemoveCover: () => void;
	onSetCover: () => void;
	project: WorkspaceProject;
}> = ({
	action,
	activeTab,
	onArchive,
	onOpen,
	onOpenWindow,
	onExport,
	onRename,
	onRequestDelete,
	onRequestPermanentDelete,
	onRestore,
	onRemoveCover,
	onSetCover,
	project,
}) => {
	const hasAction = Boolean(action);
	const busy = action?.projectId === project.id;
	const canOpen = activeTab === "active";
	const timestamp =
		projectLifecycleTimestamp(project, activeTab)?.value ??
		formatProjectTimestamp(project.updatedAt || project.createdAt);
	const menuActions: ProjectMenuAction[] = canOpen
		? [
				{ label: "打开", icon: FolderOpen, run: () => onOpen(project) },
				{
					label: isDesktopRuntime() ? "在新窗口中打开" : "在新窗口中打开（仅桌面端）",
					icon: AppWindow,
					run: onOpenWindow,
					disabled: !isDesktopRuntime(),
				},
				{ label: "设置项目封面", icon: ImageIcon, run: onSetCover },
				...(project.cover ? [{ label: "移除项目封面", icon: ImageOff, run: onRemoveCover }] : []),
				{ label: "重命名", icon: Pencil, run: onRename },
				{ label: "导出项目", icon: Download, run: onExport },
				{ label: "归档", icon: Archive, run: onArchive },
				{ label: "移到垃圾箱", icon: Trash2, run: onRequestDelete, destructive: true },
			]
		: [
				{ label: "恢复", icon: RotateCcw, run: onRestore },
				...(activeTab === "trashed"
					? [{ label: "永久删除", icon: Trash2, run: onRequestPermanentDelete, destructive: true }]
					: []),
			];
	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>
				<div className="relative min-w-0">
					<article
						aria-busy={busy}
						className="group relative flex aspect-[3/4] min-w-0 flex-col overflow-hidden rounded-lg border border-divider-subtle bg-card text-foreground shadow-sm transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lg motion-reduce:transition-none"
					>
						{canOpen ? (
							<button
								type="button"
								className="relative z-[1] flex flex-1 cursor-pointer flex-col text-left disabled:cursor-wait"
								aria-label={project.name}
								disabled={hasAction}
								onClick={() => onOpen(project)}
							>
								<ProjectCardBackdrop project={project} />
								<span className="pointer-events-none absolute bottom-3 left-3 right-3 z-[3]">
									<strong
										className="line-clamp-2 min-w-0 text-sm font-semibold leading-5"
										title={project.name}
									>
										{project.name}
									</strong>
									<time className="mt-1 block truncate text-[11px] text-muted-foreground">
										{timestamp}
									</time>
								</span>
							</button>
						) : (
							<>
								<ProjectCardBackdrop project={project} />
								<div className="absolute bottom-3 left-3 right-3 z-[3]">
									<strong
										className="line-clamp-2 min-w-0 text-sm font-semibold leading-5"
										title={project.name}
									>
										{project.name}
									</strong>
									<time className="mt-1 block truncate text-[11px] text-muted-foreground">
										{timestamp}
									</time>
									<div className="mt-3 flex flex-wrap gap-2">
										<Button
											type="button"
											variant="secondary"
											onClick={onRestore}
											disabled={hasAction}
										>
											<RotateCcw />
											<span>恢复</span>
										</Button>
										{activeTab === "trashed" ? (
											<Button
												type="button"
												variant="destructive"
												onClick={onRequestPermanentDelete}
												disabled={hasAction}
											>
												<Trash2 />
												<span>永久删除</span>
											</Button>
										) : null}
									</div>
								</div>
							</>
						)}
						<span className="pointer-events-none absolute left-3 top-3 z-[3] rounded-full border border-border/60 bg-background/70 px-2 py-0.5 text-[11px] font-medium text-muted-foreground backdrop-blur-sm">
							{project.documentCount > 0 ? `${project.documentCount} 个文档` : "新项目"}
						</span>
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<button
									type="button"
									className="absolute right-2 top-2 z-[4] grid size-7 place-items-center rounded-sm border border-divider-subtle bg-ide-toolbar text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait"
									aria-label={`项目操作：${project.name}`}
									title="项目操作"
									disabled={hasAction}
								>
									{busy ? (
										<Loader2 className="size-4 animate-spin" />
									) : (
										<MoreVertical className="size-4" />
									)}
								</button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" className={PROJECT_MENU_CONTENT_CLASS}>
								<ProjectMenuActions
									actions={menuActions}
									disabled={hasAction}
									ItemComponent={DropdownMenuItem}
								/>
							</DropdownMenuContent>
						</DropdownMenu>
					</article>
				</div>
			</ContextMenuTrigger>
			<ContextMenuContent className={PROJECT_MENU_CONTENT_CLASS}>
				<ProjectMenuActions
					actions={menuActions}
					disabled={hasAction}
					ItemComponent={ContextMenuItem}
				/>
			</ContextMenuContent>
		</ContextMenu>
	);
};

const ProjectManagementCenterState: React.FC<{
	action?: React.ReactNode;
	description?: string;
	icon: LucideIcon;
	spin?: boolean;
	title: string;
}> = ({ action, description, icon: Icon, spin = false, title }) => (
	<div className="grid h-full min-h-64 place-items-center p-6 text-center">
		<div>
			<Icon className={cn("mx-auto size-8 text-muted-foreground", spin && "animate-spin")} />
			<p className="mt-3 text-sm font-medium text-foreground">{title}</p>
			{description ? <p className="mt-1 text-xs text-muted-foreground">{description}</p> : null}
			{action ? <div className="mt-4 flex justify-center">{action}</div> : null}
		</div>
	</div>
);

const compareProjectsByUpdatedAtDesc = (left: WorkspaceProject, right: WorkspaceProject) => {
	const leftTime = getProjectTimestamp(left.updatedAt || left.createdAt);
	const rightTime = getProjectTimestamp(right.updatedAt || right.createdAt);

	if (rightTime !== leftTime) return rightTime - leftTime;

	return left.id.localeCompare(right.id);
};

const getProjectTimestamp = (timestamp: string) => {
	const time = Date.parse(timestamp);
	return Number.isFinite(time) ? time : 0;
};

const projectLifecycleTimestamp = (project: WorkspaceProject, status: ProjectManagementTab) => {
	if (status === "archived" && project.archivedAt) {
		return { label: "归档时间", value: formatProjectTimestamp(project.archivedAt) };
	}
	if (status === "trashed" && project.trashedAt) {
		return { label: "移入时间", value: formatProjectTimestamp(project.trashedAt) };
	}
	return null;
};

const formatProjectTimestamp = (value: string) => {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return value;

	return new Intl.DateTimeFormat("zh-CN", {
		dateStyle: "medium",
		timeStyle: "short",
	}).format(date);
};

const projectManagementErrorMessage = (err: unknown, fallback: string) => {
	if (err instanceof Error) return err.message;
	if (err && typeof err === "object" && "message" in err) {
		const message = (err as { message?: unknown }).message;
		if (typeof message === "string" && message.trim()) return message;
	}
	return fallback;
};
