import httpClient from "@/shared/lib/http";

export type PromptTemplateSource = "official" | "user";

export type PromptTemplateCategory = "agent" | "assistant";

export interface PromptTemplate {
	id: string;
	name: string;
	description?: string;
	content: string;
	source: PromptTemplateSource;
	category?: PromptTemplateCategory;
	overridden?: boolean;
	editable?: boolean;
	injectable?: boolean;
	appliedVersionId?: string;
	versionCount?: number;
}

export interface PromptTemplateVersion {
	id: string;
	templateId: string;
	label: string;
	content: string;
	createdAt: string;
	applied: boolean;
}

export interface PromptTemplateCollection {
	templates: PromptTemplate[];
	versionLimit: number;
}

export const promptTemplatesKey = "/prompt-templates";

export const promptTemplateVersionsKey = (id: string) =>
	`/prompt-templates/${encodeURIComponent(id)}/versions`;

/** 一次取回全部可编辑提示词；系统助手与智能体指令共用同一份缓存。 */
export const listPromptTemplates = async (): Promise<PromptTemplateCollection> => {
	const response = await httpClient.get<PromptTemplateCollection>(promptTemplatesKey);
	return response.data;
};

export const resetPromptTemplate = async (id: string): Promise<PromptTemplate> => {
	const response = await httpClient.post<PromptTemplate>(
		`/prompt-templates/${encodeURIComponent(id)}/reset`,
	);
	return response.data;
};

export const listPromptTemplateVersions = async (id: string): Promise<PromptTemplateVersion[]> => {
	const response = await httpClient.get<{ versions: PromptTemplateVersion[] }>(
		promptTemplateVersionsKey(id),
	);
	return response.data.versions ?? [];
};

export const savePromptTemplateVersion = async (
	id: string,
	payload: { content: string; label?: string },
): Promise<{ template: PromptTemplate; version: PromptTemplateVersion }> => {
	const response = await httpClient.post<{
		template: PromptTemplate;
		version: PromptTemplateVersion;
	}>(promptTemplateVersionsKey(id), payload);
	return response.data;
};

export const applyPromptTemplateVersion = async (
	id: string,
	versionId: string,
): Promise<PromptTemplate> => {
	const response = await httpClient.post<PromptTemplate>(
		`${promptTemplateVersionsKey(id)}/${encodeURIComponent(versionId)}/apply`,
	);
	return response.data;
};

export const deletePromptTemplateVersion = async (
	id: string,
	versionId: string,
): Promise<PromptTemplate> => {
	const response = await httpClient.delete<PromptTemplate>(
		`${promptTemplateVersionsKey(id)}/${encodeURIComponent(versionId)}`,
	);
	return response.data;
};
