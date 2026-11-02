import type { PromptLibraryEntry, PromptSource, RawPrompt } from "./types";

const CACHE_PREFIX = "framegen:prompt-cache:";
/** 与参考项目一致：缓存 30 分钟；定时器每 60s tick，到期才真正联网。 */
const CACHE_TTL_MS = 30 * 60 * 1000;
/**
 * 缓存结构版本：归一化字段（尤其是封面图 coverUrl）发生变更时递增，
 * 让旧缓存自动失效并原地覆盖，避免老数据里没有图片而误判「图片加载失败」。
 */
const CACHE_SCHEMA = 2;

interface SourceCacheRecord {
	schema?: number;
	fetchedAt: number;
	items: PromptLibraryEntry[];
	lastError?: string;
	lastSuccessAt?: number;
	signature: string;
}

const inFlight = new Map<string, Promise<PromptLibraryEntry[]>>();

const sourceSignature = (source: PromptSource) => `${source.name}\n${source.url}`;

function readCache(id: string): SourceCacheRecord | null {
	try {
		const raw = localStorage.getItem(CACHE_PREFIX + id);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as SourceCacheRecord;
		if (parsed.schema !== CACHE_SCHEMA) return null;
		return parsed;
	} catch {
		return null;
	}
}

function writeCache(id: string, record: SourceCacheRecord): void {
	try {
		localStorage.setItem(CACHE_PREFIX + id, JSON.stringify({ ...record, schema: CACHE_SCHEMA }));
	} catch {
		// 缓存写入失败（隐私模式 / 配额）不阻断主流程。
	}
}

const text = (value: unknown): string =>
	typeof value === "string" || typeof value === "number" ? String(value) : "";

const texts = (value: unknown): string[] =>
	Array.isArray(value)
		? value
				.map(text)
				.map((item) => item.trim())
				.filter(Boolean)
		: typeof value === "string"
			? value
					.split(/[,，;；]/)
					.map((item) => item.trim())
					.filter(Boolean)
			: [];

/** 相对图片路径必须基于来源 JSON 的地址解析成绝对地址，否则会 404。 */
function absoluteUrl(base: string, value: string): string {
	if (!value) return "";
	try {
		return new URL(value, base).toString();
	} catch {
		return value;
	}
}

const hashTitle = (value: string): string => {
	let hash = 0;
	for (let i = 0; i < value.length; i += 1) {
		hash = (hash << 5) - hash + value.charCodeAt(i);
		hash |= 0;
	}
	return Math.abs(hash).toString(36);
};

/** 把远程 JSON 的任意字段容错映射成统一的 PromptLibraryEntry。 */
export function normalizeRawPrompt(
	raw: RawPrompt,
	source: PromptSource,
	index: number,
): PromptLibraryEntry | null {
	const title = text(raw.title ?? raw.name ?? raw.title_en ?? raw.title_cn).trim();
	const prompt = text(
		raw.prompt ?? raw.text ?? raw.content ?? raw.prompt_en ?? raw.prompt_cn,
	).trim();
	if (!title || !prompt) return null;

	const referenceImageUrls = texts(raw.referenceImageUrls)
		.map((url) => absoluteUrl(source.url, url))
		.filter(Boolean);
	const coverUrl =
		absoluteUrl(source.url, text(raw.coverUrl ?? raw.cover ?? raw.image ?? raw.thumbnail).trim()) ||
		referenceImageUrls[0] ||
		"";

	const idHint = text(raw.id ?? raw.slug).trim() || `${hashTitle(title)}-${index}`;
	return {
		id: `${source.id}:${idHint}`,
		title,
		prompt,
		description: text(raw.description ?? raw.note ?? raw.summary ?? raw.desc).trim(),
		tags: texts(raw.tags ?? raw.keywords ?? raw.tag),
		category: text(raw.category ?? raw.category_cn ?? raw.categoryCN).trim() || source.name,
		coverUrl: coverUrl || undefined,
		referenceImageUrls,
		sourceId: source.id,
		sourceName: source.name,
		url:
			absoluteUrl(source.url, text(raw.sourceUrl ?? raw.githubUrl ?? raw.url).trim()) || undefined,
		lang: text(raw.lang).trim() || undefined,
		createdAt: text(raw.createdAt ?? raw.updatedAt).trim() || undefined,
		origin: "remote",
	};
}

/** 解析远程 JSON：支持「数组」或「{prompts:[...]} / {data:[...]}」两种外壳。 */
function parseSourcePayload(data: unknown): RawPrompt[] {
	if (Array.isArray(data)) return data as RawPrompt[];
	if (data && typeof data === "object") {
		const obj = data as Record<string, unknown>;
		for (const key of ["prompts", "data", "items", "list"]) {
			if (Array.isArray(obj[key])) return obj[key] as RawPrompt[];
		}
	}
	return [];
}

async function fetchAndNormalize(
	source: PromptSource,
	signal?: AbortSignal,
): Promise<PromptLibraryEntry[]> {
	const response = await fetch(source.url, { cache: "no-store", signal });
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const data = (await response.json()) as unknown;
	const rawList = parseSourcePayload(data);
	const entries = rawList
		.map((raw, index) => normalizeRawPrompt(raw, source, index))
		.filter((entry): entry is PromptLibraryEntry => entry !== null);
	// 同源内按 title+prompt 去重。
	const seen = new Set<string>();
	return entries.filter((entry) => {
		const key = `${entry.title.trim().toLowerCase()}|${entry.prompt.trim()}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/**
 * 读取某个远程源的提示词：命中未过期且签名匹配的缓存直接返回；否则拉取，
 * 拉取失败则回退到上次缓存（若有）。并发请求去重，避免同一次刷新重复拉取。
 */
export async function getSourcePrompts(
	source: PromptSource,
	options: { force?: boolean; signal?: AbortSignal } = {},
): Promise<{ items: PromptLibraryEntry[]; error?: string }> {
	const signature = sourceSignature(source);
	const cached = readCache(source.id);
	const fresh = cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS;
	if (!options.force && cached && cached.signature === signature && fresh) {
		return { items: cached.items };
	}

	if (inFlight.has(source.id)) {
		try {
			const items = await inFlight.get(source.id)!;
			return { items };
		} catch {
			// 并发的那次也失败了，继续下面的兜底。
		}
	}

	const run = (async () => {
		try {
			const items = await fetchAndNormalize(source, options.signal);
			writeCache(source.id, {
				fetchedAt: Date.now(),
				items,
				lastSuccessAt: Date.now(),
				signature,
			});
			return items;
		} catch (caught) {
			const message = caught instanceof Error ? caught.message : "拉取失败";
			// 旧缓存兜底，保证 UI 不空；同时记录错误供状态展示。
			if (cached) {
				writeCache(source.id, {
					...cached,
					// 记录本次尝试时间，避免 60s tick 对坏源反复打请求；30 分钟后再试。
					fetchedAt: Date.now(),
					lastError: message,
					signature,
				});
				return cached.items;
			}
			throw new Error(message);
		} finally {
			inFlight.delete(source.id);
		}
	})();

	inFlight.set(source.id, run);
	try {
		const items = await run;
		return { items };
	} catch (caught) {
		return { items: [], error: caught instanceof Error ? caught.message : "拉取失败" };
	}
}

/** 测试 / 清理用：清空某个源的缓存。 */
export function clearSourceCache(id: string): void {
	try {
		localStorage.removeItem(CACHE_PREFIX + id);
	} catch {
		// 忽略
	}
}
