import httpClient from "@/shared/lib/http";

export interface APIKeyProvider {
	id: string;
	label: string;
	description: string;
	configured: boolean;
	source: "settings" | "none";
	masked?: string;
	credentialLabel?: string;
	placeholder?: string;
	help?: string;
	credentialKind?: "apiKey" | "oauth" | string;
	capabilities?: string[];
	status?: string;
	runtime?: CLIProviderRuntime;
}

export interface CLIProviderRuntime {
	binaryPath: string;
	version?: string;
	source: "packaged" | "configured" | "path" | string;
	available: boolean;
	message?: string;
}

export interface APIKeyListResponse {
	providers: APIKeyProvider[];
}

export interface ModelPlatform {
	id: string;
	label: string;
	kind: "unified" | "custom" | string;
	description: string;
	apiKeyProviderId: string;
	modelGroups?: ModelPlatformModelGroup[];
}

export interface ModelPlatformModelGroup {
	label: string;
	models: string[];
}

export interface ModelPlatformsResponse {
	platforms: ModelPlatform[];
}

export interface GenerationProvider extends APIKeyProvider {
	kind: "cli" | "official" | "aggregator" | string;
	status: string;
	settings?: Record<string, string>;
}

export interface GenerationProvidersResponse {
	providers: GenerationProvider[];
	platforms: ModelPlatform[];
}

export interface GenerationProviderSettingsMutation {
	revision?: string;
	values: Record<string, string>;
}

export interface APIKeyLoginChallenge {
	status: "pending" | "completed" | string;
	verificationUri?: string;
	userCode?: string;
	deviceCode?: string;
	message?: string;
}

export interface APIKeyLoginResponse extends APIKeyListResponse {
	login: APIKeyLoginChallenge;
}

export interface AgentModelProfileAPIKeyStatus {
	configured: boolean;
	source: "settings" | "none" | string;
	masked?: string;
}

export interface AgentModelProfile {
	id: string;
	name: string;
	providerId: string;
	providerLabel: string;
	baseURL: string;
	model: string;
	modelDisplayName: string;
	enabled: boolean;
	isDefault: boolean;
	supportsImages: boolean;
	supportsTools: boolean;
	contextWindow?: number;
	maxOutputTokens?: number;
	temperature?: number;
	apiKey: AgentModelProfileAPIKeyStatus;
}

export interface AgentModelProfileTemplate {
	id: string;
	name: string;
	providerId: string;
	providerLabel: string;
	baseURL: string;
	model: string;
	modelDisplayName: string;
	supportsImages: boolean;
	supportsTools: boolean;
	contextWindow?: number;
	maxOutputTokens?: number;
	temperature?: number;
}

export interface AgentModelProfilesResponse {
	profiles: AgentModelProfile[];
	defaultProfileId?: string;
	templates: AgentModelProfileTemplate[];
}

export type CodexRelayProtocol = "responses" | "chatCompletions";

export interface CodexRelayAPIKeyStatus {
	configured: boolean;
	source: "settings" | "none" | string;
	masked?: string;
}

export interface CodexRelayProfile {
	id: string;
	name: string;
	baseURL: string;
	model: string;
	protocol: CodexRelayProtocol;
	enabled: boolean;
	apiKey: CodexRelayAPIKeyStatus;
}

export interface CodexRelaySettingsResponse {
	enabled: boolean;
	activeProfileId?: string;
	profiles: CodexRelayProfile[];
}

export interface CodexRelayCheckResponse {
	ok: boolean;
	profileId: string;
	baseURL: string;
	statusCode: number;
	models: string[];
}

export interface CodexRelayCheckRequest {
	profileId?: string;
}

export interface CodexRelayProfileMutation {
	id: string;
	name: string;
	baseURL: string;
	model: string;
	protocol: CodexRelayProtocol;
	enabled: boolean;
}

export interface CodexRelaySettingsMutation {
	enabled: boolean;
	activeProfileId: string;
	profiles: CodexRelayProfileMutation[];
}

export interface CodexAccountStatus {
	status: "loggedIn" | "notLoggedIn" | "unavailable" | string;
	email?: string;
	planType?: string;
	codexHome: string;
	shared: boolean;
}

export interface CodexLoginAttempt {
	loginId: string;
	authUrl?: string;
	status: "pending" | "completed" | "failed" | "canceled" | "expired" | string;
	error?: string;
}

export interface JianyingDraftSettings {
	draftsRoot: string;
}

/**
 * 画布节点管理：只记被禁用的能力标识。
 *
 * 清单本身以能力表（`workflow-node-capabilities.ts`）为准，服务端不存副本，
 * 因此新增能力不会要求迁移，也不会出现「表里有、设置里没有」的漂移。
 */
export interface CanvasNodeSettings {
	disabled: string[];
}

export interface AgentModelProfileMutation {
	templateId?: string;
	name?: string;
	providerId?: string;
	providerLabel?: string;
	baseURL?: string;
	model?: string;
	modelDisplayName?: string;
	enabled?: boolean;
	isDefault?: boolean;
	supportsImages?: boolean;
	supportsTools?: boolean;
	contextWindow?: number;
	maxOutputTokens?: number;
	temperature?: number;
}

export const apiKeysKey = "/settings/api-keys";
export const modelPlatformsKey = "/settings/model-platforms";
export const agentModelProfilesKey = "/settings/agent-model-profiles";
export const codexRelaySettingsKey = "/settings/codex-relay";
export const codexAccountKey = "/settings/codex-account";
export const generationProvidersKey = "/settings/generation/providers";
export const jianyingDraftSettingsKey = "/settings/jianying-draft";
export const canvasNodeSettingsKey = "/settings/canvas-nodes";

export const getAPIKeys = async () => {
	const response = await httpClient.get<APIKeyListResponse>(apiKeysKey);
	return response.data;
};

export const getModelPlatforms = async () => {
	const response = await httpClient.get<ModelPlatformsResponse>(modelPlatformsKey);
	return response.data;
};

export const getGenerationProviders = async () => {
	const response = await httpClient.get<GenerationProvidersResponse>(generationProvidersKey);
	return response.data;
};

export const saveGenerationProviderSettings = async (
	providerID: string,
	input: GenerationProviderSettingsMutation,
) => {
	const response = await httpClient.put<GenerationProvidersResponse>(
		`${generationProvidersKey}/${encodeURIComponent(providerID)}`,
		input,
	);
	return response.data;
};

export const getJianyingDraftSettings = async () => {
	const response = await httpClient.get<JianyingDraftSettings>(jianyingDraftSettingsKey);
	return response.data;
};

export const saveJianyingDraftSettings = async (draftsRoot: string) => {
	const response = await httpClient.put<JianyingDraftSettings>(jianyingDraftSettingsKey, {
		draftsRoot,
	});
	return response.data;
};

export const getCanvasNodeSettings = async () => {
	const response = await httpClient.get<CanvasNodeSettings>(canvasNodeSettingsKey);
	return response.data;
};

export const saveCanvasNodeSettings = async (disabled: string[]) => {
	const response = await httpClient.put<CanvasNodeSettings>(canvasNodeSettingsKey, { disabled });
	return response.data;
};

export const saveAPIKey = async (providerID: string, apiKey: string) => {
	const response = await httpClient.put<APIKeyListResponse>(
		`/settings/api-keys/${encodeURIComponent(providerID)}`,
		{ apiKey },
	);
	return response.data;
};

export const beginProviderLogin = async (providerID: string, force = false) => {
	const response = await httpClient.post<APIKeyLoginResponse>(
		`/settings/api-keys/${encodeURIComponent(providerID)}/login`,
		{ force },
		{ timeout: 120000 },
	);
	return response.data;
};

export const completeProviderLogin = async (providerID: string, deviceCode: string) => {
	const response = await httpClient.post<APIKeyLoginResponse>(
		`/settings/api-keys/${encodeURIComponent(providerID)}/login/check`,
		{ deviceCode },
		{ timeout: 120000 },
	);
	return response.data;
};

export const getAgentModelProfiles = async () => {
	const response = await httpClient.get<AgentModelProfilesResponse>(agentModelProfilesKey);
	return response.data;
};

export const getCodexRelaySettings = async () => {
	const response = await httpClient.get<CodexRelaySettingsResponse>(codexRelaySettingsKey);
	return response.data;
};

export const saveCodexRelaySettings = async (input: CodexRelaySettingsMutation) => {
	const response = await httpClient.put<CodexRelaySettingsResponse>(codexRelaySettingsKey, input);
	return response.data;
};

export const checkCodexRelaySettings = async (input: CodexRelayCheckRequest = {}) => {
	const response = await httpClient.post<CodexRelayCheckResponse>(
		`${codexRelaySettingsKey}/check`,
		input,
	);
	return response.data;
};

export type CodexRelayChannelMutation = { type: "official" } | { type: "relay"; profileId: string };

export const activateCodexRelayChannel = async (input: CodexRelayChannelMutation) => {
	const response = await httpClient.put<CodexRelaySettingsResponse>(
		`${codexRelaySettingsKey}/channel`,
		input,
	);
	return response.data;
};

export const saveCodexRelayProfileAPIKey = async (profileID: string, apiKey: string) => {
	const response = await httpClient.put<CodexRelaySettingsResponse>(
		`${codexRelaySettingsKey}/profiles/${encodeURIComponent(profileID)}/api-key`,
		{ apiKey },
	);
	return response.data;
};

export const clearCodexRelayProfileAPIKey = async (profileID: string) => {
	const response = await httpClient.delete<CodexRelaySettingsResponse>(
		`${codexRelaySettingsKey}/profiles/${encodeURIComponent(profileID)}/api-key`,
	);
	return response.data;
};

export const getCodexAccount = async () => {
	const response = await httpClient.get<CodexAccountStatus>(codexAccountKey);
	return response.data;
};

export const importLocalCodex = async () => {
	const response = await httpClient.post<CodexRelaySettingsResponse>(`${codexAccountKey}/import`);
	return response.data;
};

export const beginCodexAccountLogin = async (forceBrowser = false) => {
	const suffix = forceBrowser ? "?forceBrowser=true" : "";
	const response = await httpClient.post<CodexLoginAttempt>(`${codexAccountKey}/login${suffix}`);
	return response.data;
};

export const getCodexAccountLogin = async (loginID: string) => {
	const response = await httpClient.get<CodexLoginAttempt>(
		`${codexAccountKey}/login/${encodeURIComponent(loginID)}`,
	);
	return response.data;
};

export const cancelCodexAccountLogin = async (loginID: string) => {
	const response = await httpClient.delete<CodexLoginAttempt>(
		`${codexAccountKey}/login/${encodeURIComponent(loginID)}`,
	);
	return response.data;
};

export const logoutCodexAccount = async () => {
	const response = await httpClient.delete<CodexAccountStatus>(codexAccountKey);
	return response.data;
};

export const createAgentModelProfile = async (input: AgentModelProfileMutation) => {
	const response = await httpClient.post<AgentModelProfilesResponse>(agentModelProfilesKey, input);
	return response.data;
};

export const updateAgentModelProfile = async (
	profileID: string,
	input: AgentModelProfileMutation,
) => {
	const response = await httpClient.patch<AgentModelProfilesResponse>(
		`${agentModelProfilesKey}/${encodeURIComponent(profileID)}`,
		input,
	);
	return response.data;
};

export const deleteAgentModelProfile = async (profileID: string) => {
	const response = await httpClient.delete<AgentModelProfilesResponse>(
		`${agentModelProfilesKey}/${encodeURIComponent(profileID)}`,
	);
	return response.data;
};

export const setDefaultAgentModelProfile = async (profileID: string) => {
	const response = await httpClient.put<AgentModelProfilesResponse>(
		`${agentModelProfilesKey}/${encodeURIComponent(profileID)}/default`,
	);
	return response.data;
};

export const saveAgentModelProfileAPIKey = async (profileID: string, apiKey: string) => {
	const response = await httpClient.put<AgentModelProfilesResponse>(
		`${agentModelProfilesKey}/${encodeURIComponent(profileID)}/api-key`,
		{ apiKey },
	);
	return response.data;
};

export const clearAgentModelProfileAPIKey = async (profileID: string) => {
	const response = await httpClient.delete<AgentModelProfilesResponse>(
		`${agentModelProfilesKey}/${encodeURIComponent(profileID)}/api-key`,
	);
	return response.data;
};

export const clearAPIKey = async (providerID: string) => {
	const response = await httpClient.delete<APIKeyListResponse>(
		`/settings/api-keys/${encodeURIComponent(providerID)}`,
		{ timeout: 45000 },
	);
	return response.data;
};

// Native Codex runtime selection is independent of managed login and relay channels.
export interface CodexRuntimeSettings {
	mode: "local" | "managed";
	executable?: string;
	home?: string;
}
export interface CodexRuntimeStatus {
	settings: CodexRuntimeSettings;
	state: "ok" | "error";
	stage: string;
	detail: string;
	executable?: string;
	home?: string;
	source?: string;
	version?: string;
	model?: string;
	modelVerified: boolean;
}
export const codexRuntimeKey = "/settings/codex-runtime";
export const getCodexRuntime = async () =>
	(await httpClient.get<CodexRuntimeStatus>(codexRuntimeKey, { timeout: 30000 })).data;
export const saveCodexRuntime = async (input: CodexRuntimeSettings) =>
	(await httpClient.put<CodexRuntimeSettings>(codexRuntimeKey, input)).data;
