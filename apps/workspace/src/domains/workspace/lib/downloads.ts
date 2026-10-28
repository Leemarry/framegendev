import { copyDesktopFileToDirectory, pickDesktopDirectory } from "@/shared/desktop/actions";
import { isElectronRuntime } from "@/shared/desktop/runtime";

export type DownloadFileKind = "image" | "video" | "audio" | "text" | "binary" | string;

export interface DownloadFilenameOptions {
	fallback?: string;
	kind?: DownloadFileKind | null;
	mimeType?: string | null;
	prefix?: string;
	suffix?: string;
	title?: string | null;
}

export interface DownloadLocalFileOptions extends DownloadFilenameOptions {
	directory?: string | null;
	sourcePath?: string | null;
}

export const pickDownloadDirectory = () => pickDesktopDirectory("选择下载位置");

export const copyLocalFileToDirectory = async ({
	directory,
	sourcePath,
	...filenameOptions
}: DownloadLocalFileOptions) => {
	const cleanSourcePath = sourcePath?.trim();
	if (!cleanSourcePath) {
		throw new Error("当前文件缺少本地路径，无法复制到下载位置。");
	}
	const cleanDirectory = directory?.trim();
	if (!cleanDirectory) {
		throw new Error("缺少下载位置，无法复制文件。");
	}

	const filename = downloadFilename(filenameOptions);
	const result = await copyDesktopFileToDirectory({
		directory: cleanDirectory,
		filename,
		sourcePath: cleanSourcePath,
	});
	if (!result) throw new Error("复制到下载位置失败。");
	return result;
};

export const downloadLocalFileWithDirectoryPicker = async ({
	sourcePath,
	...filenameOptions
}: DownloadLocalFileOptions) => {
	const directory = await pickDownloadDirectory();
	if (!directory) return null;
	return copyLocalFileToDirectory({ ...filenameOptions, directory, sourcePath });
};

/**
 * Hand a generated file to the browser's own download flow.
 *
 * Desktop builds copy files through the native directory picker instead; this is
 * the path used by the browser runtime, which has no directory picker at all.
 */
export const saveFileToBrowserDownload = (file: File) => {
	if (typeof document === "undefined") throw new Error("当前运行环境不支持下载文件。");
	const url = URL.createObjectURL(file);
	const link = document.createElement("a");
	link.href = url;
	link.download = file.name;
	link.rel = "noopener";
	link.style.display = "none";
	document.body.appendChild(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
	return file.name;
};

/**
 * Download a file by its reachable URL. The bytes are fetched into a `File` first,
 * which keeps `data:` sources and cross-origin responses on the same path as
 * locally produced files.
 */
export const downloadURLToBrowser = async (url: string, filename: string) => {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`文件下载失败：${response.status}`);
	const blob = await response.blob();
	return saveFileToBrowserDownload(
		new File([blob], filename, { type: blob.type || "application/octet-stream" }),
	);
};

export interface SaveDownloadedFileOptions extends DownloadLocalFileOptions {
	/** Reachable URL used by the browser runtime, which has no directory picker. */
	sourceURL?: string | null;
}

/**
 * Save a file for the user, picking the right strategy per runtime.
 *
 * Desktop copies the local file into a directory the user picks and reports the
 * written path. The browser has no directory picker, so the asset URL goes
 * through the browser's own download flow instead of silently doing nothing.
 *
 * Returns `null` only when the user cancels the directory picker; every other
 * failure throws so the caller can surface it.
 */
export const saveDownloadedFile = async ({
	sourceURL,
	sourcePath,
	...filenameOptions
}: SaveDownloadedFileOptions) => {
	const filename = downloadFilename(filenameOptions);
	if (sourcePath?.trim() && isElectronRuntime()) {
		const directory = await pickDownloadDirectory();
		if (!directory) return null;
		const saved = await copyLocalFileToDirectory({ ...filenameOptions, directory, sourcePath });
		return { filename: saved.filename?.trim() || filename, path: saved.path };
	}

	const url = sourceURL?.trim();
	if (!url) throw new Error("当前文件缺少可下载地址，无法下载。");
	await downloadURLToBrowser(url, filename);
	return { filename };
};

export const downloadFilename = ({
	fallback = "download",
	kind,
	mimeType,
	prefix = "",
	suffix = "",
	title,
}: DownloadFilenameOptions) => {
	const cleanTitle = sanitizeDownloadTitle(title || fallback);
	const { extension: titleExtension, stem } = splitFilename(cleanTitle);
	const extension = titleExtension || extensionForMimeType(mimeType, kind);
	const base = `${prefix}${truncateFilenameStem(stem || sanitizeDownloadTitle(fallback))}${suffix}`;
	return `${base || "download"}${extension}`;
};

export const sanitizeDownloadTitle = (value: string) => {
	const sanitized = value
		.replace(/[\\/:*?"<>|#%{}^~[\]`]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	return sanitized || "download";
};

const truncateFilenameStem = (value: string) => {
	const maxLength = 80;
	return value.length <= maxLength ? value : value.slice(0, maxLength).trim() || "download";
};

const splitFilename = (filename: string) => {
	const extensionMatch = filename.match(/(\.[a-z0-9]{2,5})$/iu);
	const extension = extensionMatch?.[1] ?? "";
	const stem = extension ? filename.slice(0, -extension.length) : filename;
	return { extension, stem };
};

const extensionForMimeType = (mimeType?: string | null, kind?: DownloadFileKind | null) => {
	const normalized = mimeType?.toLowerCase() ?? "";
	if (normalized.includes("png")) return ".png";
	if (normalized.includes("webp")) return ".webp";
	if (normalized.includes("gif")) return ".gif";
	if (normalized.includes("jpeg") || normalized.includes("jpg")) return ".jpg";
	if (normalized.includes("quicktime")) return ".mov";
	if (normalized.includes("webm")) return ".webm";
	if (normalized.includes("mp4")) return ".mp4";
	if (normalized.includes("mpeg") || normalized.includes("mp3")) return ".mp3";
	if (normalized.includes("wav")) return ".wav";
	if (normalized.includes("flac")) return ".flac";
	if (normalized.includes("markdown")) return ".md";
	if (normalized.includes("plain") || normalized.includes("text")) return ".txt";
	if (normalized.includes("pdf")) return ".pdf";
	if (kind === "video") return ".mp4";
	if (kind === "audio") return ".mp3";
	if (kind === "text") return ".txt";
	if (kind === "binary") return ".bin";
	return ".png";
};
