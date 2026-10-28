import { Check, ChevronsUpDown } from "lucide-react";
import type React from "react";
import { useNavigate } from "react-router-dom";
import type { WorkspaceProject } from "@/domains/projects/api/projects";
import { useProjectStore } from "@/domains/projects/stores";
import { agentProjectPath, agentProjectRouteState } from "@/domains/workspace/lib/workbench-route";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { cn } from "@/shared/lib/utils";

interface ProjectSwitcherProps {
	/** 当前路由里的项目，用来标记下拉列表里的选中项。 */
	projectId: string;
	/** App 已经通过 SWR 取到项目列表，这里只负责展示，不重复取数。 */
	projects: WorkspaceProject[];
	loading?: boolean;
}

/**
 * 项目切换器：顶栏标题前的一个下拉入口。
 *
 * 只做导航，不改文档数据；选中项目后回到该项目的工作区首页，
 * 与项目列表里点“进入项目”的落点保持一致。
 */
export const ProjectSwitcher: React.FC<ProjectSwitcherProps> = ({
	projectId,
	projects,
	loading = false,
}) => {
	const navigate = useNavigate();
	const setActiveProjectId = useProjectStore((state) => state.setActiveProjectId);

	const selectProject = (project: WorkspaceProject) => {
		if (project.id === projectId) return;
		setActiveProjectId(project.id);
		navigate(agentProjectPath(project.id), {
			state: agentProjectRouteState("document"),
		});
	};

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button
					type="button"
					className="project-header-icon"
					aria-label="切换项目"
					title="切换项目"
				>
					<ChevronsUpDown />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" sideOffset={6} className="max-h-96 w-72 overflow-y-auto">
				<div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">切换项目</div>
				<DropdownMenuSeparator />
				{loading ? (
					<p className="px-2 py-2 text-xs text-muted-foreground">正在加载项目…</p>
				) : projects.length === 0 ? (
					<p className="px-2 py-2 text-xs text-muted-foreground">暂无可切换的项目</p>
				) : (
					projects.map((project) => {
						const current = project.id === projectId;
						return (
							<DropdownMenuItem
								key={project.id}
								aria-current={current ? "true" : undefined}
								onSelect={() => selectProject(project)}
								className={cn("items-start gap-2 py-2", current && "bg-accent")}
							>
								<span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
									{current ? <Check className="size-4" /> : null}
								</span>
								<span className="min-w-0 flex-1">
									<span className="block truncate text-sm text-foreground">
										{project.name || "未命名项目"}
									</span>
									<span className="mt-0.5 block text-xs text-muted-foreground">
										{project.documentCount} 篇文档
									</span>
								</span>
							</DropdownMenuItem>
						);
					})
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
};
