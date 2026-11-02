import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BUILTIN_SAMPLES } from "./builtin-samples";
import { getSourcePrompts } from "./prompt-source-fetch";
import { usePromptLibraryStore } from "./prompt-library-store";
import type {
	PromptLibraryEntry,
	PromptLibraryFilter,
	PromptLibraryOriginFilter,
	PromptSource,
} from "./types";

interface SourceHealth {
	count: number;
	error?: string;
	loading: boolean;
}

/** 各来源类型的条目数，用于筛选 chip 上的角标。 */
export type PromptOriginCounts = Record<PromptLibraryOriginFilter, number>;

/** 默认筛选：只看「我的」。用户没主动筛的时候，命中自己建的提示词。 */
export const DEFAULT_PROMPT_FILTER: PromptLibraryFilter = {
	origin: "custom",
	favoriteOnly: false,
	category: "all",
	keyword: "",
	tag: "all",
};

export interface UsePromptLibraryResult {
	loading: boolean;
	entries: PromptLibraryEntry[];
	filtered: PromptLibraryEntry[];
	categories: string[];
	tags: string[];
	originCounts: PromptOriginCounts;
	/** 已收藏且在库里的条目数（用于星标按钮角标 / 提示）。 */
	favoriteCount: number;
	favorites: string[];
	sources: PromptSource[];
	sourceHealth: Record<string, SourceHealth>;
	filter: PromptLibraryFilter;
	setFilter: (patch: Partial<PromptLibraryFilter>) => void;
	resetFilter: () => void;
	refresh: (force?: boolean) => void;
	refreshOne: (id: string, force?: boolean) => void;
	addCustomPrompt: (input: {
		title: string;
		prompt: string;
		tags?: string[];
		category?: string;
		coverUrl?: string;
	}) => string;
	updateCustomPrompt: (
		id: string,
		patch: Partial<Pick<PromptLibraryEntry, "title" | "prompt" | "tags" | "category" | "coverUrl">>,
	) => void;
	removeCustomPrompt: (id: string) => void;
	toggleFavorite: (id: string) => void;
	isFavorite: (id: string) => boolean;
	addSource: (name: string, url: string, homepage?: string) => void;
	updateSource: (id: string, patch: Partial<Omit<PromptSource, "id">>) => void;
	removeSource: (id: string) => void;
	toggleSourceEnabled: (id: string) => void;
}

/** 把一条提示词安全地追加到现有提示词文本后面。 */
export function appendPrompt(prev: string, text: string): string {
	const base = prev.trimEnd();
	const added = text.trim();
	if (!base) return added;
	if (!added) return prev;
	const sep = base.endsWith("\n") || added.startsWith("\n") ? "" : "\n";
	return `${base}${sep}${added}`;
}

const dedupeKey = (entry: PromptLibraryEntry) =>
	`${entry.title.trim().toLowerCase()}|${entry.prompt.trim()}`;

/** 自动刷新检查频率：每 60s 检查一次，缓存 30 分钟，到期才真正联网。 */
const AUTO_REFRESH_CHECK_MS = 60 * 1000;

export interface UsePromptLibraryOptions {
	/** 弹窗未打开时不做网络请求；默认 true。 */
	enabled?: boolean;
}

export const usePromptLibrary = (options: UsePromptLibraryOptions = {}): UsePromptLibraryResult => {
	const enabled = options.enabled ?? true;
	const sources = usePromptLibraryStore((state) => state.sources);
	const customPrompts = usePromptLibraryStore((state) => state.customPrompts);
	const addCustomPrompt = usePromptLibraryStore((state) => state.addCustomPrompt);
	const updateCustomPrompt = usePromptLibraryStore((state) => state.updateCustomPrompt);
	const removeCustomPrompt = usePromptLibraryStore((state) => state.removeCustomPrompt);
	const toggleFavorite = usePromptLibraryStore((state) => state.toggleFavorite);
	// 必须订阅 favorites 本身：只订阅 toggleFavorite 的话，点星后组件不会重渲染，
	// 实心/空心状态要等别的状态变化才刷新（看起来「收藏没生效」）。
	const favorites = usePromptLibraryStore((state) => state.favorites);
	const addSource = usePromptLibraryStore((state) => state.addSource);
	const updateSource = usePromptLibraryStore((state) => state.updateSource);
	const removeSource = usePromptLibraryStore((state) => state.removeSource);
	const toggleSourceEnabled = usePromptLibraryStore((state) => state.toggleSourceEnabled);

	const [remote, setRemote] = useState<
		Record<string, { items: PromptLibraryEntry[]; error?: string }>
	>({});
	const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());
	const [filter, setFilterState] = useState<PromptLibraryFilter>(DEFAULT_PROMPT_FILTER);
	const forceRef = useRef(false);
	const [refreshTick, setRefreshTick] = useState(0);

	const fetchSource = useCallback(async (source: PromptSource, force: boolean) => {
		setLoadingIds((prev) => new Set(prev).add(source.id));
		try {
			const { items, error } = await getSourcePrompts(source, { force });
			setRemote((prev) => ({ ...prev, [source.id]: { items, error } }));
		} finally {
			setLoadingIds((prev) => {
				const next = new Set(prev);
				next.delete(source.id);
				return next;
			});
		}
	}, []);

	useEffect(() => {
		if (!enabled) return;
		const activeSources = sources.filter((source) => source.enabled);
		const force = forceRef.current;
		forceRef.current = false;
		activeSources.forEach((source) => {
			void fetchSource(source, force);
		});
		// 仅在开关/源列表/手动刷新变化时重新拉取；remote 不在依赖里，避免循环。
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [enabled, sources, refreshTick, fetchSource]);

	// 打开期间每 60s 检查一次；缓存 30 分钟内直接命中，不会重复联网。
	useEffect(() => {
		if (!enabled) return;
		const timer = window.setInterval(
			() => setRefreshTick((tick) => tick + 1),
			AUTO_REFRESH_CHECK_MS,
		);
		return () => window.clearInterval(timer);
	}, [enabled]);

	const refresh = useCallback((force = false) => {
		forceRef.current = force;
		setRefreshTick((tick) => tick + 1);
	}, []);

	const refreshOne = useCallback(
		(id: string, force = true) => {
			const source = sources.find((item) => item.id === id);
			if (!source) return;
			void fetchSource(source, force);
		},
		[sources, fetchSource],
	);

	const entries = useMemo(() => {
		// 排序：我的 → 远程源 → 内置示例。
		// 「我的」必须排最前：自建提示词刚保存就要能看见，不能被上千条远程数据挤到后面
		// （列表是分批加载的，排在 1700 条之后等于「搜不到」）。
		const all: PromptLibraryEntry[] = [
			...customPrompts,
			...Object.values(remote).flatMap((record) => record.items),
			...BUILTIN_SAMPLES,
		];
		const seen = new Set<string>();
		const out: PromptLibraryEntry[] = [];
		for (const entry of all) {
			const key = dedupeKey(entry);
			if (seen.has(key)) continue;
			seen.add(key);
			out.push(entry);
		}
		return out;
	}, [customPrompts, remote]);

	const originCounts = useMemo<PromptOriginCounts>(() => {
		const counts: PromptOriginCounts = { all: entries.length, builtin: 0, remote: 0, custom: 0 };
		for (const entry of entries) counts[entry.origin] += 1;
		return counts;
	}, [entries]);

	const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

	const isFavorite = useCallback((id: string) => favoriteSet.has(id), [favoriteSet]);

	const favoriteCount = useMemo(
		() => entries.reduce((total, entry) => (favoriteSet.has(entry.id) ? total + 1 : total), 0),
		[entries, favoriteSet],
	);

	/** 先按来源类型（内置示例 / 远程源 / 我的）切一刀，后面的分类、标签都在这之内算。 */
	const originMatched = useMemo(
		() =>
			filter.origin === "all" ? entries : entries.filter((entry) => entry.origin === filter.origin),
		[entries, filter.origin],
	);

	// 分类 chip 只列当前来源类型下真实存在的分类，避免点进去必然空列表。
	const categories = useMemo(() => {
		const set = new Set<string>();
		originMatched.forEach((entry) => set.add(entry.category));
		return Array.from(set);
	}, [originMatched]);

	const keywordMatched = useMemo(() => {
		const keyword = filter.keyword.trim().toLowerCase();
		return originMatched.filter((entry) => {
			if (filter.category !== "all" && entry.category !== filter.category) return false;
			if (!keyword) return true;
			const haystack = `${entry.title} ${entry.prompt} ${(entry.tags ?? []).join(" ")} ${
				entry.description ?? ""
			}`.toLowerCase();
			return haystack.includes(keyword);
		});
	}, [originMatched, filter.keyword, filter.category]);

	// 收藏是跨来源的开关：先在当前来源内筛出已收藏的，再算标签和最终列表。
	const favoriteMatched = useMemo(
		() =>
			filter.favoriteOnly
				? keywordMatched.filter((entry) => favoriteSet.has(entry.id))
				: keywordMatched,
		[keywordMatched, filter.favoriteOnly, favoriteSet],
	);

	// 标签面板要基于「忽略已选标签」的集合计算，否则多选时标签会自我塌缩。
	const tags = useMemo(() => {
		const set = new Set<string>();
		favoriteMatched.forEach((entry) => (entry.tags ?? []).forEach((tag) => set.add(tag)));
		return Array.from(set).sort((a, b) => a.localeCompare(b, "zh-Hans-CN"));
	}, [favoriteMatched]);

	const filtered = useMemo(
		() =>
			favoriteMatched.filter(
				(entry) => filter.tag === "all" || (entry.tags ?? []).includes(filter.tag),
			),
		[favoriteMatched, filter.tag],
	);

	const sourceHealth = useMemo(() => {
		const health: Record<string, SourceHealth> = {};
		for (const source of sources) {
			const record = remote[source.id];
			health[source.id] = {
				count: record?.items.length ?? 0,
				error: record?.error,
				loading: loadingIds.has(source.id),
			};
		}
		return health;
	}, [sources, remote, loadingIds]);

	const setFilter = useCallback((patch: Partial<PromptLibraryFilter>) => {
		setFilterState((prev) => {
			const next = { ...prev, ...patch };
			// 切换来源类型时，原分类/标签大概率在新来源里不存在，会直接空列表；
			// 除非调用方显式指定，否则一律清回「全部」。
			if (patch.origin !== undefined && patch.origin !== prev.origin) {
				if (patch.category === undefined) next.category = "all";
				if (patch.tag === undefined) next.tag = "all";
			}
			return next;
		});
	}, []);

	const resetFilter = useCallback(() => {
		// 重置回默认态，而不是「全部」——用户的心智默认是「我的」。
		setFilterState(DEFAULT_PROMPT_FILTER);
	}, []);

	return {
		loading: loadingIds.size > 0,
		entries,
		filtered,
		categories,
		tags,
		originCounts,
		favoriteCount,
		favorites,
		sources,
		sourceHealth,
		filter,
		setFilter,
		resetFilter,
		refresh,
		refreshOne,
		addCustomPrompt,
		updateCustomPrompt,
		removeCustomPrompt,
		toggleFavorite,
		isFavorite,
		addSource,
		updateSource,
		removeSource,
		toggleSourceEnabled,
	};
};
