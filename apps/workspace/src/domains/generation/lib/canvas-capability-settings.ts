import { create } from "zustand";
import { getCanvasNodeSettings } from "@/domains/settings/api/settings";

/**
 * 画布能力的启用状态。
 *
 * 只存「用户关掉了什么」：清单以能力表为准，所以新增工具不需要迁移，
 * 也不会出现「能力表里有、设置里没有」的漂移。默认全开——读不到设置时
 * 宁可让工具照常出现，也不要因为一次网络失败把功能藏起来。
 */
interface CanvasCapabilitySettingsState {
	disabled: string[];
	/** 是否已经从服务端取过一次；取过之后画布不再重复请求。 */
	hydrated: boolean;
	/** 读取失败的原因，设置页据此给出提示；画布侧不显示错误条。 */
	error?: string;
	setDisabled: (ids: string[]) => void;
	hydrate: () => Promise<void>;
}

let inFlight: Promise<void> | undefined;

export const useCanvasCapabilitySettings = create<CanvasCapabilitySettingsState>()((set, get) => ({
	disabled: [],
	hydrated: false,
	error: undefined,
	setDisabled: (ids) => set({ disabled: ids, error: undefined }),
	hydrate: async () => {
		if (get().hydrated) return;
		inFlight ??= getCanvasNodeSettings()
			.then((settings) => {
				set({ disabled: settings.disabled ?? [], hydrated: true, error: undefined });
			})
			.catch((cause: unknown) => {
				// 失败保持全开，并把原因留给设置页；不静默当成「没有禁用项」写回服务端。
				set({
					hydrated: true,
					error: cause instanceof Error ? cause.message : String(cause),
				});
			})
			.finally(() => {
				inFlight = undefined;
			});
		await inFlight;
	},
}));

/** 该能力是否被用户禁用；画布用它决定工具按钮是否出现。 */
export const isCapabilityDisabled = (disabled: string[], id: string) => disabled.includes(id);
