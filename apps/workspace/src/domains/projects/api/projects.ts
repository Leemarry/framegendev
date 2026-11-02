import httpClient from "@/shared/lib/http";
import type { PromptPresetCategory } from "@/domains/generation/api/prompt-presets";
import type { GenerationProjectStyleSnapshot } from "@/api/types/generation";
import type {
	CreateWorkspaceProjectRequest as GeneratedCreateWorkspaceProjectRequest,
	ProjectBrief,
	ProjectBriefPatch,
} from "@/api/types/documents";

// 项目每个提示词分类的默认预设：分类 → 预设 id。
export type ProjectCategoryDefaults = Partial<Record<PromptPresetCategory, string>>;

export const projectsKey = "/projects";

export type ProjectStatus = "active" | "archived" | "trashed";
export type ProjectStatusFilter = ProjectStatus | "all";

export interface ProjectCover {
	assetId?: string;
	url?: string;
	relativePath?: string;
}

export interface WorkspaceProject {
	id: string;
	name: string;
	description: string;
	status?: ProjectStatus;
	projectDir?: string;
	relativeDir: string;
	documentCount: number;
	cover?: ProjectCover;
	createdAt: string;
	updatedAt: string;
	archivedAt?: string;
	trashedAt?: string;
	originalProjectDir?: string;
	trashProjectDir?: string;
}

export interface WorkspaceProjectsPayload {
	workspaceDir: string;
	databasePath: string;
	projects: WorkspaceProject[];
}

export interface ProjectDirectoryPreview {
	project: WorkspaceProject;
	fingerprint: string;
	registered: boolean;
}

export interface ProjectPackagePreview {
	project: WorkspaceProject;
	archive: string;
	fingerprint: string;
	fileCount: number;
	totalBytes: number;
}

export interface ProjectOverviewConfig {
	categoryDefaults?: ProjectCategoryDefaults;
}

export interface ProjectConfig {
	schemaVersion: 1;
	projectId: string;
	name: string;
	description: string;
	overview: ProjectOverviewConfig;
	cover?: ProjectCover;
	styleVersions?: ProjectStyleVersion[];
	projectStyleSupported?: boolean;
	projectStyleDeleteSupported?: boolean;
	createdAt: string;
}

export type ProjectStyleVersion = GenerationProjectStyleSnapshot;

export const formatProjectStyleVersion = (version: string) => {
	const date = new Date(version);
	return Number.isNaN(date.getTime()) ? version : date.toLocaleString();
};

export interface ProjectOverviewConfigPatch {
	categoryDefaults?: ProjectCategoryDefaults | null;
}

export interface ProjectConfigPatch {
	overview?: ProjectOverviewConfigPatch | null;
	/** 省略表示保持原封面；所有字段为空的对象表示清除封面。 */
	cover?: ProjectCover | null;
	style?: { name: string; prompt: string; referenceAssetIds?: string[] };
	deleteStyleVersion?: string;
}

export interface ProjectConfigMutationResult {
	config: ProjectConfig;
	changed: boolean;
}

export type { ProjectBrief, ProjectBriefPatch } from "@/api/types/documents";

export type CreateWorkspaceProjectRequest = Partial<GeneratedCreateWorkspaceProjectRequest>;

export interface UpdateWorkspaceProjectRequest {
	name: string;
}

export const projectsKeyForStatus = (status: ProjectStatusFilter = "active") =>
	status === "active" ? projectsKey : `${projectsKey}?status=${encodeURIComponent(status)}`;

export const getProjects = async (status: ProjectStatusFilter = "active") => {
	const response =
		status === "active"
			? await httpClient.get<WorkspaceProjectsPayload>(projectsKey)
			: await httpClient.get<WorkspaceProjectsPayload>(projectsKey, { params: { status } });
	return response.data;
};

export const createProject = async (payload: CreateWorkspaceProjectRequest) => {
	const response = await httpClient.post<WorkspaceProject>(projectsKey, payload);
	return response.data;
};

export const previewProjectDirectory = async (directory: string) => {
	const response = await httpClient.post<ProjectDirectoryPreview>(`${projectsKey}/open/preview`, {
		directory,
	});
	return response.data;
};

export const openProjectDirectory = async (directory: string, fingerprint: string) => {
	const response = await httpClient.post<WorkspaceProject>(`${projectsKey}/open`, {
		directory,
		fingerprint,
	});
	return response.data;
};

export const previewProjectPackage = async (archive: string) => {
	const response = await httpClient.post<ProjectPackagePreview>(`${projectsKey}/packages/preview`, {
		archive,
	});
	return response.data;
};

export const importProjectPackage = async (
	archive: string,
	destination: string,
	fingerprint: string,
) => {
	const response = await httpClient.post<WorkspaceProject>(`${projectsKey}/packages/import`, {
		archive,
		destination,
		fingerprint,
	});
	return response.data;
};

export const exportProjectPackage = async (projectId: string, destination: string) => {
	const response = await httpClient.post<{ path: string }>(
		`${projectsKey}/${encodeURIComponent(projectId)}/package/export`,
		{ destination },
	);
	return response.data.path;
};

export const updateProject = async (projectId: string, payload: UpdateWorkspaceProjectRequest) => {
	const response = await httpClient.patch<WorkspaceProject>(
		`${projectsKey}/${encodeURIComponent(projectId)}`,
		payload,
	);
	return response.data;
};

export const projectConfigKey = (projectId: string) =>
	`${projectsKey}/${encodeURIComponent(projectId)}/config`;

export const getProjectConfig = async (projectId: string) => {
	const response = await httpClient.get<ProjectConfig>(projectConfigKey(projectId));
	return normalizeProjectConfig(response.data);
};

export const updateProjectConfig = async (projectId: string, payload: ProjectConfigPatch) => {
	const response = await httpClient.patch<ProjectConfigMutationResult>(
		projectConfigKey(projectId),
		payload,
	);
	return {
		...response.data,
		config: normalizeProjectConfig(response.data.config),
	};
};

/** Re-registers verified packaged reference images without changing their files. */
export const restoreProjectStyleReferences = async (projectId: string) => {
	const response = await httpClient.post<{ assetIds: Record<string, string> }>(
		`${projectsKey}/${encodeURIComponent(projectId)}/style-references/restore`,
	);
	return response.data.assetIds;
};

export const projectBriefKey = (projectId: string) =>
	`${projectsKey}/${encodeURIComponent(projectId)}/brief`;

export const getProjectBrief = async (projectId: string) => {
	const response = await httpClient.get<ProjectBrief>(projectBriefKey(projectId));
	return normalizeProjectBrief(response.data);
};

export const updateProjectBrief = async (projectId: string, payload: ProjectBriefPatch) => {
	const response = await httpClient.put<ProjectBrief>(projectBriefKey(projectId), payload);
	return normalizeProjectBrief(response.data);
};

export const deleteProject = async (projectId: string) => {
	const response = await httpClient.delete<WorkspaceProject>(
		`${projectsKey}/${encodeURIComponent(projectId)}`,
	);
	return response.data;
};

export const archiveProject = async (projectId: string) => {
	const response = await httpClient.post<WorkspaceProject>(
		`${projectsKey}/${encodeURIComponent(projectId)}/archive`,
	);
	return response.data;
};

export const restoreProject = async (projectId: string) => {
	const response = await httpClient.post<WorkspaceProject>(
		`${projectsKey}/${encodeURIComponent(projectId)}/restore`,
	);
	return response.data;
};

export const permanentlyDeleteProject = async (projectId: string) => {
	const response = await httpClient.delete<WorkspaceProject>(
		`${projectsKey}/${encodeURIComponent(projectId)}/permanent`,
	);
	return response.data;
};

const normalizeProjectBrief = (brief: Partial<ProjectBrief> | undefined): ProjectBrief => ({
	medium: brief?.medium ?? "",
	genre: brief?.genre ?? "",
	pacing: brief?.pacing ?? "",
	audience: brief?.audience ?? "",
	tone: brief?.tone ?? "",
	references: brief?.references ?? "",
	notes: brief?.notes ?? "",
	updatedAt: brief?.updatedAt ?? "",
});

const normalizeProjectConfig = (config: Partial<ProjectConfig> | undefined): ProjectConfig => ({
	schemaVersion: 1,
	projectId: config?.projectId ?? "",
	name: config?.name ?? "",
	description: config?.description ?? "",
	overview: {
		categoryDefaults: config?.overview?.categoryDefaults ?? {},
	},
	cover: normalizeProjectCover(config?.cover),
	styleVersions: normalizeProjectStyleVersions(config?.styleVersions),
	projectStyleSupported: config?.projectStyleSupported === true,
	projectStyleDeleteSupported: config?.projectStyleDeleteSupported === true,
	createdAt: config?.createdAt ?? "",
});

/** Invalid stored versions must be reported, never replaced by an empty list. */
const normalizeProjectStyleVersions = (value: unknown): ProjectStyleVersion[] | undefined => {
	if (value === undefined) return undefined;
	if (!Array.isArray(value)) throw new Error("项目风格版本数据无效");
	const versions = new Set<string>();
	for (const item of value) {
		if (!item || typeof item !== "object" || Array.isArray(item))
			throw new Error("项目风格版本数据无效");
		const record = item as Record<string, unknown>;
		if (
			typeof record.version !== "string" ||
			!record.version.trim() ||
			versions.has(record.version) ||
			typeof record.name !== "string" ||
			typeof record.prompt !== "string" ||
			!record.prompt.trim() ||
			(record.deleted !== undefined && typeof record.deleted !== "boolean") ||
			(record.referenceAssetIds !== undefined &&
				(!Array.isArray(record.referenceAssetIds) ||
					record.referenceAssetIds.some((id) => typeof id !== "string" || !id.trim())))
		) {
			throw new Error("项目风格版本数据无效");
		}
		versions.add(record.version);
	}
	return value.filter((item) => !(item as { deleted?: boolean }).deleted) as ProjectStyleVersion[];
};

/** 封面只有全部字段为空时才视为未设置，和服务端保持同一判定。 */
export const normalizeProjectCover = (cover?: ProjectCover | null): ProjectCover | undefined => {
	if (!cover) return undefined;
	const normalized: ProjectCover = {
		assetId: cover.assetId?.trim() || undefined,
		url: cover.url?.trim() || undefined,
		relativePath: cover.relativePath?.trim() || undefined,
	};
	if (!normalized.assetId && !normalized.url && !normalized.relativePath) return undefined;
	return normalized;
};

/** 由素材库素材生成封面记录；结构类型避免 projects 域依赖 workspace 域。 */
export const projectCoverFromAsset = (asset: {
	id: string;
	url: string;
	relativePath?: string;
}): ProjectCover =>
	normalizeProjectCover({
		assetId: asset.id,
		url: asset.url,
		relativePath: asset.relativePath,
	}) ?? {};
