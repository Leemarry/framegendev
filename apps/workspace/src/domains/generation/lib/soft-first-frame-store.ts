import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { SoftFirstFrame } from "./generation-reference-continuity";

/**
 * 软首帧标记按分镜保存。
 *
 * 它只是“哪张参考图是上一镜尾帧”的一条标注，属于界面偏好，不进生成请求、
 * 不进文档正文，所以放本地持久化，和模型选择等偏好同层。scope 用分镜身份
 * （有 sectionId 用 sectionId，画布/工作台等无分镜场景退回 historyScopeId），
 * 这样关掉弹窗再打开还在，换一个分镜又互不影响。
 */
interface SoftFirstFrameStoreState {
	byScope: Record<string, SoftFirstFrame>;
	setSoftFirstFrame: (scope: string, value: SoftFirstFrame | null) => void;
}

const softFirstFrameStoreKey = "generation.soft-first-frame.v1";

export const softFirstFrameScopeKey = ({
	sectionId,
	historyScopeId,
}: {
	sectionId?: string | null;
	historyScopeId?: string | null;
}) => sectionId?.trim() || historyScopeId?.trim() || "";

export const useSoftFirstFrameStore = create<SoftFirstFrameStoreState>()(
	persist(
		(set) => ({
			byScope: {},
			setSoftFirstFrame: (scope, value) =>
				set((state) => {
					const key = scope.trim();
					if (!key) return state;

					const ref = value?.ref.trim() ?? "";
					const next = { ...state.byScope };
					if (!ref) {
						if (!(key in next)) return state;
						delete next[key];
					} else {
						const fromShot = value?.fromShot?.trim();
						const url = value?.url?.trim();
						next[key] = { ref, ...(url ? { url } : {}), ...(fromShot ? { fromShot } : {}) };
					}

					return { ...state, byScope: next };
				}),
		}),
		{
			name: softFirstFrameStoreKey,
			storage: createJSONStorage(() => localStorage),
			version: 1,
			partialize: (state) => ({ byScope: state.byScope }),
			merge: (persisted, current) => ({
				...current,
				byScope: normalizeSoftFirstFrameMap(
					(persisted as { byScope?: unknown } | undefined)?.byScope,
				),
			}),
		},
	),
);

/** 只保留形状正确的条目：坏数据当作没有，不让一条脏记录挡住整个分镜。 */
export const normalizeSoftFirstFrameMap = (value: unknown): Record<string, SoftFirstFrame> => {
	if (!value || typeof value !== "object") return {};

	const result: Record<string, SoftFirstFrame> = {};
	for (const [scope, entry] of Object.entries(value as Record<string, unknown>)) {
		const key = scope.trim();
		if (!key || !entry || typeof entry !== "object") continue;

		const ref = (entry as { ref?: unknown }).ref;
		if (typeof ref !== "string" || !ref.trim()) continue;

		const fromShot = (entry as { fromShot?: unknown }).fromShot;
		const url = (entry as { url?: unknown }).url;
		result[key] = {
			ref: ref.trim(),
			...(typeof url === "string" && url.trim() ? { url: url.trim() } : {}),
			...(typeof fromShot === "string" && fromShot.trim() ? { fromShot: fromShot.trim() } : {}),
		};
	}
	return result;
};
