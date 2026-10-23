import {
	ArrowDown,
	ArrowLeft,
	ArrowUp,
	Bookmark,
	Download,
	ExternalLink,
	Globe,
	Loader2,
	Plus,
	RefreshCw,
	Trash2,
	Upload,
	UserRound,
	X,
} from "lucide-react";
import { type FormEvent, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import useSWR from "swr";
import { useToast } from "@/hooks/useToast";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import {
	type BrowserBookmark,
	type BrowserDownload,
	type BrowserDownloadStatus,
	browserBookmarksKey,
	browserDownloadsKey,
	createBrowserBookmark,
	deleteBrowserBookmark,
	deleteBrowserDownload,
	getBrowserBookmarks,
	getBrowserDownloads,
	importBrowserDownload,
	reorderBrowserBookmarks,
	updateBrowserBookmark,
} from "@/domains/browser/api/browser";

type BrowserTab = "bookmarks" | "downloads" | "profiles" | "windows";

const tabs: Array<{ value: BrowserTab; label: string; icon: typeof Bookmark }> = [
	{ value: "bookmarks", label: "收藏夹", icon: Bookmark },
	{ value: "downloads", label: "下载", icon: Download },
	{ value: "profiles", label: "Profile", icon: UserRound },
	{ value: "windows", label: "子窗口", icon: ExternalLink },
];

const downloadStatusLabels: Record<BrowserDownloadStatus, string> = {
	pending: "等待下载",
	downloading: "下载中",
	completed: "已下载",
	failed: "下载失败",
	imported: "已入库",
	cancelled: "已取消",
};

const errorMessage = (cause: unknown) =>
	cause instanceof Error ? cause.message : "操作失败，请稍后重试。";

const validHTTPURL = (value: string) => {
	try {
		const parsed = new URL(value);
		return parsed.protocol === "http:" || parsed.protocol === "https:";
	} catch {
		return false;
	}
};

const hostOf = (value?: string) => {
	if (!value) return "";
	try {
		return new URL(value).host;
	} catch {
		return value;
	}
};

const formatBytes = (value?: number) => {
	if (!value || value <= 0) return "";
	if (value < 1024) return `${value} B`;
	if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
	return `${(value / (1024 * 1024)).toFixed(1)} MB`;
};

export function BrowserWorkspace() {
	const [tab, setTab] = useState<BrowserTab>("bookmarks");
	const [address, setAddress] = useState("");
	const [notice, setNotice] = useState("");

	const openAddress = (event: FormEvent) => {
		event.preventDefault();
		const value = address.trim();
		if (!value) return;
		if (!validHTTPURL(value)) {
			setNotice("请输入完整的 http(s) 网址；搜索词会由浏览器设置里的默认搜索引擎处理。");
			return;
		}
		setNotice("网页渲染依赖桌面端 WebContentsView；当前已在工作台保留地址栏与标签页结构。");
	};

	return (
		<div className="flex h-full min-h-0 flex-col bg-ide-editor text-ide-editor-foreground">
			<header className="shrink-0 border-b border-border px-5 py-4">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex items-center gap-2">
						<Globe className="size-4 text-muted-foreground" />
						<h1 className="text-sm font-semibold">浏览器</h1>
						<span className="rounded-full bg-ide-sidebar px-2 py-0.5 text-[11px] text-muted-foreground">
							本地工作台
						</span>
					</div>
					<p className="text-xs text-muted-foreground">
						网页渲染与下载事件由桌面端提供；收藏夹、设置和入库接口已本地实现。
					</p>
				</div>
				<form className="mt-4 flex flex-wrap gap-2" onSubmit={openAddress}>
					<Input
						aria-label="地址或搜索内容"
						value={address}
						onChange={(event) => setAddress(event.target.value)}
						placeholder="输入网址或搜索内容"
						className="min-w-0 flex-1 basis-64"
					/>
					<Button type="submit" variant="secondary">
						打开
					</Button>
					<Button
						type="button"
						variant="outline"
						onClick={() => {
							if (validHTTPURL(address.trim())) {
								window.open(address.trim(), "_blank", "noopener,noreferrer");
							}
						}}
						disabled={!validHTTPURL(address.trim())}
					>
						<ExternalLink />
						系统浏览器打开
					</Button>
				</form>
				{notice ? (
					<p role="status" className="mt-2 text-xs text-muted-foreground">
						{notice}
					</p>
				) : null}
			</header>

			<div className="flex shrink-0 gap-1 border-b border-border px-4 pt-2">
				{tabs.map((item) => (
					<button
						key={item.value}
						type="button"
						aria-pressed={tab === item.value}
						onClick={() => setTab(item.value)}
						className={`flex items-center gap-1.5 rounded-t-md border-b-2 px-3 py-2 text-xs ${
							tab === item.value
								? "border-primary bg-ide-sidebar text-foreground"
								: "border-transparent text-muted-foreground hover:text-foreground"
						}`}
					>
						<item.icon className="size-3.5" />
						{item.label}
					</button>
				))}
			</div>

			<main className="min-h-0 flex-1 overflow-y-auto p-5">
				{tab === "bookmarks" ? <BookmarksPanel /> : null}
				{tab === "downloads" ? <DownloadsPanel /> : null}
				{tab === "profiles" ? <ProfilesPanel /> : null}
				{tab === "windows" ? <BrowserWindowsPanel /> : null}
			</main>
		</div>
	);
}

function BookmarksPanel() {
	const toast = useToast();
	const { data, error, isLoading, mutate } = useSWR(browserBookmarksKey, getBrowserBookmarks);
	const [title, setTitle] = useState("");
	const [url, setURL] = useState("");
	const [busy, setBusy] = useState(false);
	const [actionError, setActionError] = useState("");
	const bookmarks = data ?? [];

	const add = async (event: FormEvent) => {
		event.preventDefault();
		if (busy || !url.trim()) return;
		setActionError("");
		setBusy(true);
		try {
			await createBrowserBookmark({ title: title.trim(), url: url.trim() });
			setTitle("");
			setURL("");
			await mutate();
			toast.success("已加入收藏夹");
		} catch (cause) {
			setActionError(errorMessage(cause));
		} finally {
			setBusy(false);
		}
	};

	const move = async (index: number, direction: -1 | 1) => {
		const target = index + direction;
		if (target < 0 || target >= bookmarks.length) return;
		const next = [...bookmarks];
		[next[index], next[target]] = [next[target], next[index]];
		try {
			await reorderBrowserBookmarks(next.map((bookmark) => bookmark.id));
			await mutate(next, false);
		} catch (cause) {
			setActionError(errorMessage(cause));
		}
	};

	const rename = async (bookmark: BrowserBookmark) => {
		const nextTitle = window.prompt("重命名收藏", bookmark.title)?.trim();
		if (!nextTitle || nextTitle === bookmark.title) return;
		try {
			await updateBrowserBookmark(bookmark.id, nextTitle);
			await mutate();
		} catch (cause) {
			setActionError(errorMessage(cause));
		}
	};

	const remove = async (bookmark: BrowserBookmark) => {
		if (!window.confirm(`删除收藏「${bookmark.title}」？`)) return;
		try {
			await deleteBrowserBookmark(bookmark.id);
			await mutate();
		} catch (cause) {
			setActionError(errorMessage(cause));
		}
	};

	return (
		<section className="mx-auto max-w-4xl space-y-4" aria-labelledby="browser-bookmarks-heading">
			<div>
				<h2 id="browser-bookmarks-heading" className="text-sm font-semibold">
					收藏夹
				</h2>
				<p className="mt-1 text-xs text-muted-foreground">
					所有项目共享的常用网页。排序、重命名和删除会立即保存到本地工作区。
				</p>
			</div>

			<form
				onSubmit={(event) => void add(event)}
				className="grid gap-2 rounded-md border border-border bg-ide-sidebar p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]"
			>
				<Input
					aria-label="收藏标题"
					placeholder="标题（留空则用网站名）"
					value={title}
					onChange={(event) => setTitle(event.target.value)}
				/>
				<Input
					aria-label="收藏网址"
					placeholder="https://example.com"
					value={url}
					onChange={(event) => setURL(event.target.value)}
				/>
				<Button type="submit" disabled={busy || !url.trim()}>
					{busy ? <Loader2 className="animate-spin" /> : <Plus />}
					添加
				</Button>
			</form>

			{actionError ? (
				<p role="alert" className="text-xs text-error-foreground">
					{actionError}
				</p>
			) : null}

			{error ? (
				<div role="alert" className="flex items-center gap-2 text-xs text-error-foreground">
					读取收藏夹失败：{errorMessage(error)}
					<Button variant="outline" size="sm" onClick={() => void mutate()}>
						<RefreshCw />
						重试
					</Button>
				</div>
			) : null}

			{isLoading ? (
				<div className="flex items-center gap-2 text-sm text-muted-foreground">
					<Loader2 className="animate-spin" />
					正在读取收藏夹…
				</div>
			) : bookmarks.length === 0 ? (
				<div className="rounded-md border border-dashed border-border px-4 py-10 text-center">
					<Bookmark className="mx-auto size-6 text-muted-foreground" />
					<p className="mt-3 text-sm font-medium">还没有收藏</p>
					<p className="mt-1 text-xs text-muted-foreground">
						在上面的表单里添加网页，所有项目都能看到。
					</p>
				</div>
			) : (
				<ul className="divide-y divide-border rounded-md border border-border">
					{bookmarks.map((bookmark, index) => (
						<li key={bookmark.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
							<div className="min-w-0 flex-1">
								<a
									href={bookmark.url}
									target="_blank"
									rel="noreferrer"
									className="block truncate text-sm font-medium hover:underline"
								>
									{bookmark.title}
								</a>
								<p className="truncate text-xs text-muted-foreground">{bookmark.url}</p>
							</div>
							<div className="flex items-center gap-0.5">
								<Button
									variant="ghost"
									size="icon"
									aria-label={`上移 ${bookmark.title}`}
									disabled={index === 0}
									onClick={() => void move(index, -1)}
								>
									<ArrowUp />
								</Button>
								<Button
									variant="ghost"
									size="icon"
									aria-label={`下移 ${bookmark.title}`}
									disabled={index === bookmarks.length - 1}
									onClick={() => void move(index, 1)}
								>
									<ArrowDown />
								</Button>
								<Button variant="ghost" size="sm" onClick={() => void rename(bookmark)}>
									重命名
								</Button>
								<Button
									variant="ghost"
									size="icon"
									aria-label={`删除 ${bookmark.title}`}
									onClick={() => void remove(bookmark)}
								>
									<Trash2 />
								</Button>
							</div>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

export function DownloadsPanel() {
	const toast = useToast();
	const { data, error, isLoading, mutate } = useSWR(browserDownloadsKey, getBrowserDownloads);
	const [busyID, setBusyID] = useState("");
	const [actionError, setActionError] = useState("");
	const downloads = data ?? [];

	const importOne = async (download: BrowserDownload) => {
		setActionError("");
		setBusyID(download.id);
		try {
			await importBrowserDownload(download.id);
			await mutate();
			toast.success("已导入素材库");
		} catch (cause) {
			setActionError(errorMessage(cause));
		} finally {
			setBusyID("");
		}
	};

	const remove = async (download: BrowserDownload) => {
		if (!window.confirm(`删除下载记录「${download.fileName}」？`)) return;
		try {
			await deleteBrowserDownload(download.id);
			await mutate();
		} catch (cause) {
			setActionError(errorMessage(cause));
		}
	};

	return (
		<section className="mx-auto max-w-4xl space-y-4" aria-labelledby="browser-downloads-heading">
			<div>
				<h2 id="browser-downloads-heading" className="text-sm font-semibold">
					浏览器下载
				</h2>
				<p className="mt-1 text-xs text-muted-foreground">
					桌面端上报的网页图片、视频、音频和文本下载；导入后进入项目或全局素材库。
				</p>
			</div>

			{actionError ? (
				<p role="alert" className="text-xs text-error-foreground">
					{actionError}
				</p>
			) : null}
			{error ? (
				<div role="alert" className="flex items-center gap-2 text-xs text-error-foreground">
					读取下载记录失败：{errorMessage(error)}
					<Button variant="outline" size="sm" onClick={() => void mutate()}>
						<RefreshCw />
						重试
					</Button>
				</div>
			) : null}

			{isLoading ? (
				<div className="flex items-center gap-2 text-sm text-muted-foreground">
					<Loader2 className="animate-spin" />
					正在读取下载记录…
				</div>
			) : downloads.length === 0 ? (
				<div className="rounded-md border border-dashed border-border px-4 py-10 text-center">
					<Download className="mx-auto size-6 text-muted-foreground" />
					<p className="mt-3 text-sm font-medium">还没有浏览器下载</p>
					<p className="mt-1 text-xs text-muted-foreground">
						网页中的下载会出现在这里，并可以直接保存到素材库。
					</p>
				</div>
			) : (
				<ul className="space-y-2">
					{downloads.map((download) => (
						<li
							key={download.id}
							className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-ide-sidebar px-3 py-3"
						>
							<Download className="size-4 shrink-0 text-muted-foreground" />
							<div className="min-w-0 flex-1">
								<p className="truncate text-sm font-medium">{download.fileName}</p>
								<p className="truncate text-xs text-muted-foreground">
									{hostOf(download.sourceUrl) || "网页下载"}
									{download.sizeBytes ? ` · ${formatBytes(download.sizeBytes)}` : ""}
									{download.projectId ? ` · 项目 ${download.projectId}` : " · 全局素材库"}
								</p>
							</div>
							<span className="rounded-full bg-surface-band px-2 py-0.5 text-[11px] text-muted-foreground">
								{downloadStatusLabels[download.status]}
							</span>
							{download.importedAssetId ? (
								<span className="text-[11px] text-success-foreground">已入库</span>
							) : (
								<Button
									size="sm"
									variant="secondary"
									disabled={busyID === download.id || !download.sourcePath}
									onClick={() => void importOne(download)}
									title={download.sourcePath ? "导入素材库" : "等待桌面端下载完成"}
								>
									{busyID === download.id ? <Loader2 className="animate-spin" /> : <Upload />}
									导入素材库
								</Button>
							)}
							<Button
								variant="ghost"
								size="icon"
								aria-label={`删除下载 ${download.fileName}`}
								onClick={() => void remove(download)}
							>
								<Trash2 />
							</Button>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

function ProfilesPanel() {
	return (
		<section className="mx-auto max-w-4xl space-y-4" aria-labelledby="browser-profiles-heading">
			<div>
				<h2 id="browser-profiles-heading" className="text-sm font-semibold">
					Profile
				</h2>
				<p className="mt-1 text-xs text-muted-foreground">
					每个 Profile 拥有独立的 Cookie、缓存和站点数据；创建与清除操作由桌面端会话提供。
				</p>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-ide-sidebar p-4">
				<div>
					<p className="text-sm font-medium">默认 Profile</p>
					<p className="mt-1 text-xs text-muted-foreground">本地工作区默认会话</p>
				</div>
				<span className="text-xs text-warning-foreground">【待接入】桌面端</span>
			</div>
			<div className="flex flex-wrap gap-2">
				<Button variant="outline" disabled>
					<Plus />
					新建 Profile
				</Button>
				<Button variant="outline" disabled>
					清除浏览数据
				</Button>
			</div>
		</section>
	);
}

const browserWindows = [
	{ key: "import", title: "网页截图 / 导入", description: "框选网页区域并导入到 Drama。" },
	{ key: "profiles", title: "浏览器 Profile", description: "选择、新建或清理浏览器会话。" },
	{ key: "upload", title: "上传文件", description: "从本地文件或 Drama 素材库选择文件。" },
	{ key: "bookmark", title: "收藏当前页面", description: "把当前网页加入共享收藏夹。" },
	{ key: "download", title: "保存到素材库", description: "为浏览器下载选择项目和目标文件夹。" },
	{ key: "downloads", title: "浏览器下载", description: "查看下载进度并导入素材库。" },
	{ key: "prompt", title: "插入提示词", description: "把提示词插入当前网页输入框。" },
] as const;

function BrowserWindowsPanel() {
	return (
		<section className="mx-auto max-w-4xl space-y-4" aria-labelledby="browser-windows-heading">
			<div>
				<h2 id="browser-windows-heading" className="text-sm font-semibold">
					浏览器子窗口
				</h2>
				<p className="mt-1 text-xs text-muted-foreground">
					对应官方 `/embedded-browser/*` 的七个窗口；页面结构已注册，真实网页交互依赖 Electron。
				</p>
			</div>
			<div className="grid gap-3 sm:grid-cols-2">
				{browserWindows.map((item) => (
					<a
						key={item.key}
						href={`/embedded-browser/${item.key}`}
						className="rounded-md border border-border bg-ide-sidebar p-4 transition-colors hover:border-primary/50"
					>
						<p className="text-sm font-medium">{item.title}</p>
						<p className="mt-1 text-xs leading-5 text-muted-foreground">{item.description}</p>
					</a>
				))}
			</div>
		</section>
	);
}

const windowConfig: Record<string, { title: string; description: string; icon: typeof Globe }> = {
	import: {
		title: "网页截图 / 导入",
		description: "框选网页区域并导入到 Drama；需要桌面端 WebContentsView 提供截图。",
		icon: Globe,
	},
	profiles: {
		title: "浏览器 Profile",
		description: "Profile 隔离依赖 Electron session；网页端保留窗口结构。",
		icon: UserRound,
	},
	upload: {
		title: "上传文件",
		description: "本地文件选择和 Drama 素材选择器可复用现有素材库接口。",
		icon: Upload,
	},
	bookmark: {
		title: "添加到收藏夹",
		description: "保存当前网页到所有项目共享的收藏夹。",
		icon: Bookmark,
	},
	download: {
		title: "保存到素材库",
		description: "选择下载文件进入哪个项目或全局素材库。",
		icon: Download,
	},
	downloads: {
		title: "浏览器下载",
		description: "查看浏览器下载记录并导入素材库。",
		icon: Download,
	},
	prompt: {
		title: "插入提示词",
		description: "把提示词插入当前网页输入框；需要桌面端注入能力。",
		icon: Globe,
	},
};

export function EmbeddedBrowserWindow() {
	const params = useParams();
	const navigate = useNavigate();
	const windowKey = params.window ?? "";
	const config = windowConfig[windowKey];
	const close = () => {
		if (window.opener) window.close();
		else navigate("/browser");
	};

	if (!config) {
		return (
			<main className="grid min-h-screen place-items-center bg-ide-editor p-6 text-ide-editor-foreground">
				<div className="text-center">
					<p className="text-sm font-medium">未知的浏览器子窗口</p>
					<Button className="mt-4" variant="outline" onClick={close}>
						返回浏览器
					</Button>
				</div>
			</main>
		);
	}

	return (
		<main className="flex min-h-screen flex-col bg-ide-editor text-ide-editor-foreground">
			<header className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-ide-sidebar px-4">
				<div className="flex items-center gap-2">
					<config.icon className="size-4 text-muted-foreground" />
					<h1 className="text-sm font-semibold">{config.title}</h1>
				</div>
				<Button variant="ghost" size="icon" aria-label="关闭子窗口" onClick={close}>
					<X />
				</Button>
			</header>
			<div className="min-h-0 flex-1 overflow-y-auto p-5">
				{windowKey === "bookmark" ? <BookmarkWindow /> : null}
				{windowKey === "downloads" ? <DownloadsPanel /> : null}
				{windowKey === "profiles" ? <ProfilesPanel /> : null}
				{windowKey !== "bookmark" && windowKey !== "downloads" && windowKey !== "profiles" ? (
					<div className="mx-auto max-w-lg rounded-md border border-border bg-ide-sidebar p-5">
						<p className="text-sm leading-6 text-muted-foreground">{config.description}</p>
						<p className="mt-3 text-xs text-warning-foreground">
							【待接入】桌面端 WebContentsView / IPC
						</p>
						<Button className="mt-4" variant="outline" onClick={close}>
							<ArrowLeft />
							返回浏览器
						</Button>
					</div>
				) : null}
			</div>
		</main>
	);
}

function BookmarkWindow() {
	const [searchParams] = useSearchParams();
	const navigate = useNavigate();
	const toast = useToast();
	const [title, setTitle] = useState(searchParams.get("title") ?? "");
	const [url, setURL] = useState(searchParams.get("url") ?? "");
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");

	const save = async (event: FormEvent) => {
		event.preventDefault();
		if (saving || !validHTTPURL(url.trim())) {
			setError("请输入完整的 http(s) 网址。");
			return;
		}
		setError("");
		setSaving(true);
		try {
			await createBrowserBookmark({ title: title.trim(), url: url.trim() });
			toast.success("已加入收藏夹");
			if (window.opener) window.close();
			else navigate("/browser");
		} catch (cause) {
			setError(errorMessage(cause));
		} finally {
			setSaving(false);
		}
	};

	return (
		<form onSubmit={(event) => void save(event)} className="mx-auto max-w-lg space-y-3">
			<label className="block text-sm font-medium" htmlFor="bookmark-window-url">
				网址
			</label>
			<Input
				id="bookmark-window-url"
				value={url}
				onChange={(event) => setURL(event.target.value)}
				placeholder="https://example.com"
			/>
			<label className="block text-sm font-medium" htmlFor="bookmark-window-title">
				标题
			</label>
			<Input
				id="bookmark-window-title"
				value={title}
				onChange={(event) => setTitle(event.target.value)}
				placeholder="留空则使用网站名"
			/>
			{error ? (
				<p role="alert" className="text-xs text-error-foreground">
					{error}
				</p>
			) : null}
			<Button type="submit" disabled={saving}>
				{saving ? <Loader2 className="animate-spin" /> : <Plus />}
				保存到收藏夹
			</Button>
		</form>
	);
}
