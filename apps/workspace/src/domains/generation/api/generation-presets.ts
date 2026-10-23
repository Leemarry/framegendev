import httpClient from "@/shared/lib/http";
import type { GenerationSettingsKind } from "@/domains/generation/components/generationSettingsValue";

/** 服务端保存的一条生成预设；payload 是整表单快照，字段随版本演进只增不减。 */
export interface GenerationPresetRecord {
	createdAt?: string;
	id: string;
	kind: GenerationSettingsKind;
	name: string;
	payload: Record<string, unknown>;
	projectId: string;
	updatedAt?: string;
}

export const generationPresetsKey = "/generation/projects";

export const generationPresetListKey = (projectId: string, kind: GenerationSettingsKind) =>
	["generation-presets", projectId, kind] as const;

const presetURL = (projectId: string) =>
	`${generationPresetsKey}/${encodeURIComponent(projectId)}/presets`;

export const listGenerationPresets = async (
	projectId: string,
	kind: GenerationSettingsKind,
): Promise<GenerationPresetRecord[]> => {
	const response = await httpClient.get<GenerationPresetRecord[]>(presetURL(projectId), {
		params: { kind },
	});
	return (response.data ?? []).map(normalizeGenerationPresetRecord);
};

export const putGenerationPreset = async (
	projectId: string,
	request: Pick<GenerationPresetRecord, "kind" | "name" | "payload">,
): Promise<GenerationPresetRecord> => {
	const response = await httpClient.put<GenerationPresetRecord>(presetURL(projectId), request);
	return normalizeGenerationPresetRecord(response.data);
};

export const deleteGenerationPresetRequest = async (projectId: string, presetId: string) => {
	await httpClient.delete(`${presetURL(projectId)}/${encodeURIComponent(presetId)}`);
};

const normalizeGenerationPresetRecord = (
	record: GenerationPresetRecord & { payload?: unknown },
): GenerationPresetRecord => ({
	...record,
	payload:
		typeof record.payload === "object" && record.payload !== null && !Array.isArray(record.payload)
			? (record.payload as Record<string, unknown>)
			: {},
});
