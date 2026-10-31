import useSWR from "swr";
import { codexRuntimeKey, getCodexRuntime } from "@/domains/settings/api/settings";

export const useCodexTextAvailability = () => {
	const { data, error } = useSWR(codexRuntimeKey, getCodexRuntime, { shouldRetryOnError: false });
	return !error && data?.state === "ok";
};
