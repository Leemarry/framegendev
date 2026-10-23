import httpClient from "@/shared/lib/http";

export type RuntimeSourceFieldType = "url-list" | "text" | "readonly" | "select" | "switch";

export interface RuntimeSourceOption {
	value: string;
	label: string;
}

export interface RuntimeSourceField {
	id: string;
	label: string;
	type: RuntimeSourceFieldType;
	required?: boolean;
	placeholder?: string;
	options?: RuntimeSourceOption[];
}

export interface RuntimeSourceGroup {
	id: string;
	label: string;
	fields: RuntimeSourceField[];
}

export type RuntimeSourceValue = string | string[] | boolean;

export interface RuntimeSourceSection {
	id: string;
	label: string;
	groups: RuntimeSourceGroup[];
	profileValues: Record<string, Record<string, RuntimeSourceValue>>;
}

export interface RuntimeSourceProfile {
	id: string;
	label: string;
}

export interface RuntimeSourceSettings {
	schemaVersion: number;
	activeProfile: string;
	officialFallback: boolean;
	profiles: RuntimeSourceProfile[];
	sections: RuntimeSourceSection[];
}

export interface RuntimeWorkspaceSettings {
	path: string;
	custom: boolean;
	canChange: boolean;
	blockReason?: string;
	blockReasonCode?: string;
}

export const runtimeSourceSettingsKey = "/settings/runtime/source-settings";
export const runtimeWorkspaceKey = "/settings/runtime/workspace";

export const getRuntimeSourceSettings = async () =>
	(await httpClient.get<RuntimeSourceSettings>(runtimeSourceSettingsKey)).data;

export const saveRuntimeSourceSection = async (
	sectionID: string,
	profileID: string,
	values: Record<string, RuntimeSourceValue>,
) =>
	(
		await httpClient.put<RuntimeSourceSection>(
			`${runtimeSourceSettingsKey}/${encodeURIComponent(sectionID)}`,
			{ profileId: profileID, values },
		)
	).data;

export const setRuntimeActiveProfile = async (profileID: string) =>
	(
		await httpClient.patch<RuntimeSourceSettings>(`${runtimeSourceSettingsKey}/active-profile`, {
			profileId: profileID,
		})
	).data;

export const setRuntimeOfficialFallback = async (enabled: boolean) =>
	(
		await httpClient.patch<RuntimeSourceSettings>(`${runtimeSourceSettingsKey}/official-fallback`, {
			enabled,
		})
	).data;

export const resetRuntimeSourceSettings = async () =>
	(await httpClient.post<RuntimeSourceSettings>(`${runtimeSourceSettingsKey}/reset`)).data;

export const getRuntimeWorkspace = async () =>
	(await httpClient.get<RuntimeWorkspaceSettings>(runtimeWorkspaceKey)).data;

export const saveRuntimeWorkspace = async (path: string) =>
	(await httpClient.put<RuntimeWorkspaceSettings>(runtimeWorkspaceKey, { path })).data;

export const resetRuntimeWorkspace = async () =>
	(await httpClient.delete<RuntimeWorkspaceSettings>(runtimeWorkspaceKey)).data;
