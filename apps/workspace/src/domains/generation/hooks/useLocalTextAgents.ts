import useSWR from "swr";
import {
	getLocalTextAgents,
	localTextAgentsKey,
	type LocalTextAgent,
} from "@/domains/generation/api/generation";

const emptyAgents: LocalTextAgent[] = [];
/** Installation, account setup and model discovery come from the server registry. */
export const useLocalTextAgents = () => {
	const { data, error, isLoading, mutate } = useSWR(localTextAgentsKey, getLocalTextAgents, {
		shouldRetryOnError: false,
		revalidateOnFocus: true,
		dedupingInterval: 15000,
	});
	return { agents: error ? emptyAgents : (data ?? emptyAgents), isLoading, error, refresh: mutate };
};
