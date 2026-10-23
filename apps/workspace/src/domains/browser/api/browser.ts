import httpClient from "@/shared/lib/http";

export interface BrowserSearchEngine {
	id: string;
	name: string;
	urlTemplate: string;
}

export interface BrowserSettings {
	schemaVersion: number;
	defaultEngineId: string;
	customEngines: BrowserSearchEngine[];
}

export interface BrowserBookmark {
	id: string;
	title: string;
	url: string;
	faviconUrl?: string;
	createdAt: string;
	updatedAt: string;
}

export interface BrowserBookmarkInput {
	title: string;
	url: string;
	faviconUrl?: string;
}

export type BrowserDownloadStatus =
	| "pending"
	| "downloading"
	| "completed"
	| "failed"
	| "imported"
	| "cancelled";

export interface BrowserDownload {
	id: string;
	fileName: string;
	sourceUrl?: string;
	mimeType?: string;
	sourcePath?: string;
	status: BrowserDownloadStatus;
	projectId?: string;
	target?: string;
	importedAssetId?: string;
	sizeBytes?: number;
	createdAt: string;
	updatedAt: string;
}

export const browserSettingsKey = "/settings/browser";
export const browserBookmarksKey = "/browser-bookmarks";
export const browserDownloadsKey = "/browser-downloads";

export const getBrowserSettings = async () =>
	(await httpClient.get<BrowserSettings>(browserSettingsKey)).data;

export const saveBrowserSettings = async (settings: BrowserSettings) =>
	(await httpClient.put<BrowserSettings>(browserSettingsKey, settings)).data;

export const getBrowserBookmarks = async () =>
	(await httpClient.get<{ bookmarks: BrowserBookmark[] }>(browserBookmarksKey)).data.bookmarks;

export const createBrowserBookmark = async (input: BrowserBookmarkInput) =>
	(await httpClient.post<BrowserBookmark>(browserBookmarksKey, input)).data;

export const updateBrowserBookmark = async (id: string, title: string) =>
	(
		await httpClient.patch<BrowserBookmark>(`${browserBookmarksKey}/${encodeURIComponent(id)}`, {
			title,
		})
	).data;

export const deleteBrowserBookmark = async (id: string) => {
	await httpClient.delete(`${browserBookmarksKey}/${encodeURIComponent(id)}`);
};

export const reorderBrowserBookmarks = async (ids: string[]) =>
	(
		await httpClient.put<{ bookmarks: BrowserBookmark[] }>(`${browserBookmarksKey}/order`, {
			ids,
		})
	).data.bookmarks;

export const getBrowserDownloads = async () =>
	(await httpClient.get<{ downloads: BrowserDownload[] }>(browserDownloadsKey)).data.downloads;

export const updateBrowserDownloadTarget = async (
	id: string,
	target: { projectId?: string; target?: string },
) =>
	(
		await httpClient.put<BrowserDownload>(
			`${browserDownloadsKey}/${encodeURIComponent(id)}`,
			target,
		)
	).data;

export const importBrowserDownload = async (id: string) =>
	(
		await httpClient.post<BrowserDownload>(
			`${browserDownloadsKey}/${encodeURIComponent(id)}/import`,
		)
	).data;

export const deleteBrowserDownload = async (id: string) => {
	await httpClient.delete(`${browserDownloadsKey}/${encodeURIComponent(id)}`);
};
