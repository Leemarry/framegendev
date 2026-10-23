import { createContext, useContext, type ReactNode } from "react";

const AgentSurfaceLayerContext = createContext(false);

export function AgentSurfaceLayerProvider({ children }: { children: ReactNode }) {
	return <AgentSurfaceLayerContext.Provider value>{children}</AgentSurfaceLayerContext.Provider>;
}

export function useAgentSurfaceLayer(props: object) {
	const inAgentSurface = useContext(AgentSurfaceLayerContext);
	return inAgentSurface || "data-agent-surface-layer" in props ? "" : undefined;
}
