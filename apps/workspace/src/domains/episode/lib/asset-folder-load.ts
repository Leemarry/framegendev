import type { AssetLibraryFolder } from "@/domains/workspace/api/library-folders";

export interface AssetFolderLoadScope {
	projectId: string;
	projectName: string;
}

export interface AssetFolderLoadFailure {
	projectId: string;
	projectName: string;
}

export interface AssetFolderLoadSummary {
	folders: AssetLibraryFolder[];
	failures: AssetFolderLoadFailure[];
}

/**
 * Merges per-scope folder requests while retaining the exact scopes that failed.
 *
 * Failed scopes are reported by project name so the workbench can show a
 * retryable warning without inventing folder options that never loaded.
 */
export function summarizeAssetFolderLoads(
	scopes: AssetFolderLoadScope[],
	results: PromiseSettledResult<{ folders: AssetLibraryFolder[] }>[],
): AssetFolderLoadSummary {
	const folders: AssetLibraryFolder[] = [];
	const failures: AssetFolderLoadFailure[] = [];
	results.forEach((result, index) => {
		const scope = scopes[index];
		if (result.status === "fulfilled") {
			folders.push(...result.value.folders);
			return;
		}
		if (scope) failures.push({ ...scope });
	});
	return { folders, failures };
}
