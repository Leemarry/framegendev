import { create } from "zustand";
import { reverseStyleFromImage, type StyleReverseRequest } from "../api/style-reverse";
import { parseStyleReverseOutput, type StyleReverseResult } from "./style-reverse";
import { errorMessage } from "@/shared/lib/error-message";

export interface ReverseReference {
	url: string;
	name: string;
	assetId?: string;
}

export interface ReverseSession {
	references: ReverseReference[];
	result: StyleReverseResult | null;
	status: "idle" | "running" | "done" | "error";
	error: string;
	routeId?: string | null;
}

interface ReverseCenter {
	sessions: Record<string, ReverseSession>;
	initialize: (key: string, references: ReverseReference[]) => void;
	update: (key: string, change: (session: ReverseSession) => ReverseSession) => void;
	run: (key: string, request: StyleReverseRequest) => Promise<void>;
}

export const useStyleReverseCenter = create<ReverseCenter>((set, get) => ({
	sessions: {},
	initialize: (key, references) =>
		set((state) =>
			state.sessions[key]
				? state
				: {
						sessions: {
							...state.sessions,
							[key]: { references, result: null, status: "idle", error: "" },
						},
					},
		),
	update: (key, change) =>
		set((state) => {
			const previous = state.sessions[key];
			return previous ? { sessions: { ...state.sessions, [key]: change(previous) } } : state;
		}),
	run: async (key, request) => {
		if (get().sessions[key]?.status === "running") return;
		get().update(key, (session) => ({ ...session, status: "running", error: "" }));
		try {
			const result = parseStyleReverseOutput(await reverseStyleFromImage(request));
			if (!result) throw new Error("模型没有返回可用的结果，换一张图或重试一次。");
			get().update(key, (session) => ({ ...session, status: "done", result }));
		} catch (error) {
			get().update(key, (session) => ({ ...session, status: "error", error: errorMessage(error) }));
		}
	},
}));
