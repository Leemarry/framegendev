import { useLocalTextAgents } from "./useLocalTextAgents";

export const useCodexTextAvailability = () => {
	const { agents } = useLocalTextAgents();
	return agents.some((agent) => agent.id === "codex");
};
