import type {
	GenerationAsset,
	GenerationKind,
	GenerationModelsResponse,
	GenerationParam,
	GenerationProviderInfo,
	GenerationProviderType,
	GenerationRoute,
} from "@/domains/generation/api/generation";
import type { MediaAsset } from "@/domains/workspace/api/media";
import {
	lastUsedCodexModelId,
	type LastUsedModelPurpose,
	readLastUsedModelRouteId,
} from "@/domains/generation/lib/last-used-model";
import { apiResourceURL } from "@/shared/lib/api-base";
import { fallbackCatalog } from "./generationFallbackCatalog";

export { fallbackCatalog } from "./generationFallbackCatalog";

export const defaultFamilyIds: Record<GenerationKind, string> = {
	image: "gpt-image",
	text: "gpt-text",
	video: "seedance",
	audio: "minimax-speech",
};

export const catalogOrFallback = (catalog?: GenerationModelsResponse): GenerationModelsResponse => {
	if (catalog?.families?.length && catalog.versions?.length && catalog.routes?.length) {
		return catalog;
	}

	return fallbackCatalog;
};

export const isConfiguredRoute = (route: GenerationRoute) =>
	route.status === "available" && route.configured === true;

const customRouteSuffixPattern = /-([0-9a-f]{24})$/;

const customRouteSuffix = (routeId: string) =>
	customRouteSuffixPattern.exec(routeId.trim())?.[1] ?? "";

export const isCustomGenerationRouteId = (routeId: string) => routeId.startsWith("custom-");

/** Matches both current route IDs and legacy IDs kept by older cards and presets. */
export const generationRouteMatchesId = (route: GenerationRoute, routeId: string) =>
	route.id === routeId || route.legacyModelId === routeId;

/** Finds a route by current or legacy ID; availability is checked by callers. */
export const findGenerationRoute = (
	routes: GenerationRoute[],
	kind: GenerationRoute["kind"],
	routeId: string,
) => routes.find((route) => route.kind === kind && generationRouteMatchesId(route, routeId));

/**
 * Finds a configured route for a preset. Exact and legacy IDs win. For old
 * custom-provider IDs that disappeared when a connection was recreated, fall
 * back only to the currently selected route when it shares the stable custom
 * route suffix; never guess between multiple other connections.
 */
export const findUsableGenerationRoute = (
	routes: GenerationRoute[],
	kind: GenerationRoute["kind"],
	routeId: string,
	preferredRouteId = "",
) => {
	const normalizedId = routeId.trim();
	if (!normalizedId) return undefined;
	const exact = findGenerationRoute(routes, kind, normalizedId);
	if (exact) return isConfiguredRoute(exact) ? exact : undefined;
	if (!isCustomGenerationRouteId(normalizedId)) return undefined;
	const suffix = customRouteSuffix(normalizedId);
	if (!suffix) return undefined;
	const preferred = routes.find(
		(route) =>
			route.kind === kind &&
			route.id === preferredRouteId &&
			isCustomGenerationRouteId(route.id) &&
			customRouteSuffix(route.id) === suffix &&
			isConfiguredRoute(route),
	);
	return preferred;
};

/** Finds a configured route by current or legacy ID without custom-ID fallback. */
export const findConfiguredGenerationRoute = (
	routes: GenerationRoute[],
	kind: GenerationRoute["kind"],
	routeId: string,
) =>
	routes.find(
		(route) =>
			route.kind === kind && generationRouteMatchesId(route, routeId) && isConfiguredRoute(route),
	);

export const referenceCapabilityOf = (route: GenerationRoute) =>
	route.referenceCapability ?? (route.supportsReferenceUrls ? "supported" : "unsupported");

export const referenceKindsForRoute = (route: GenerationRoute) => {
	if (!route.supportsReferenceUrls) return new Set<MediaAsset["kind"]>();
	if (route.referenceKinds?.length) {
		const kinds = route.referenceKinds.filter(
			(kind) => kind === "image" || kind === "video" || kind === "audio",
		) as MediaAsset["kind"][];
		return new Set(kinds);
	}
	if (route.referenceCapability === "unknown" && route.kind === "video") {
		return new Set<MediaAsset["kind"]>(["image", "video", "audio"]);
	}
	if (route.adapter === "libtv.cli.video" || route.adapter === "pippit.cli.video") {
		return new Set<MediaAsset["kind"]>(["image", "video", "audio"]);
	}
	if (route.adapter === "openrouter.video") {
		return new Set<MediaAsset["kind"]>(["image", "video"]);
	}

	return new Set<MediaAsset["kind"]>(["image"]);
};

export const canUseAssetAsReference = (
	asset: MediaAsset,
	route: GenerationRoute,
	selectableKinds = referenceKindsForRoute(route),
) => route.supportsReferenceUrls && selectableKinds.has(asset.kind);

export const maxReferenceUrlsForRoute = (route: GenerationRoute) =>
	route.supportsReferenceUrls && route.maxReferenceUrls && route.maxReferenceUrls > 0
		? route.maxReferenceUrls
		: undefined;

const mediaAssetContentPathPattern =
	/\/api(?:\/v1)?\/(?:media\/assets|media-assets)\/[^/?#]+\/content/;

export const generatedAssetsIncludeMediaAssets = (assets: GenerationAsset[] = []) =>
	assets.some((asset) => mediaAssetContentPathPattern.test(generationAssetSource(asset)));

export const preferredRoute = (routes: GenerationRoute[], purpose?: LastUsedModelPurpose) => {
	const remembered = lastUsedRoute(routes, purpose);
	if (remembered) return remembered;

	return (
		preferredTextRoute(routes.filter(isConfiguredRoute)) ??
		routes.find(isConfiguredRoute) ??
		routes[0]
	);
};

/**
 * 用户上次在同类选择器里选过的 route。只在当前目录里找得到且可用时才认，
 * 找不到就当作没记过，交给原来的兜底顺序。
 */
const lastUsedRoute = (routes: GenerationRoute[], purpose?: LastUsedModelPurpose) => {
	const routePurpose = purpose ?? routes[0]?.kind;
	if (!routePurpose) return undefined;

	const remembered = readLastUsedModelRouteId(routePurpose);
	if (!remembered || remembered === lastUsedCodexModelId) return undefined;

	return routes.find((route) => route.id === remembered && isConfiguredRoute(route));
};

const preferredTextRoute = (routes: GenerationRoute[]) => {
	if (!routes.some((route) => route.kind === "text")) return undefined;
	return (
		routes.find(
			(route) => route.kind === "text" && providerTypeOf(route.provider) === "official",
		) ??
		routes.find((route) => route.kind === "text" && route.provider === "openrouter") ??
		routes.find((route) => route.kind === "text" && route.provider === "dmx")
	);
};

const fallbackProviderTypes: Record<string, GenerationProviderType> = {
	openai: "official",
	google: "official",
	volcengine: "official",
	mediago: "aggregator",
	minimax: "official",
	dmx: "aggregator",
	openrouter: "aggregator",
	jimeng: "local",
	libtv: "local",
};

export const providerTypeOf = (
	provider: string,
	providers: GenerationProviderInfo[] = fallbackCatalog.providers,
): GenerationProviderType | undefined =>
	providers.find((item) => item.id === provider)?.providerType ?? fallbackProviderTypes[provider];

export const defaultParamValues = (params: GenerationParam[]) =>
	params.reduce<Record<string, unknown>>((values, param) => {
		if (param.default !== undefined) {
			values[param.name] = param.default;
		}

		return values;
	}, {});

export const routeParamValues = (
	params: GenerationParam[],
	values: Record<string, unknown> | undefined,
) => {
	const result = defaultParamValues(params);
	if (!values) return result;

	const specs = new Map(params.map((param) => [param.name, param]));
	for (const [name, value] of Object.entries(values)) {
		const spec = specs.get(name);
		if (!spec) {
			result[name] = value;
			continue;
		}

		const normalized = normalizeParamValue(spec, value);
		if (normalized !== undefined) result[name] = normalized;
	}

	return result;
};

/**
 * 平台开关参数：只控制「这一项要不要发」，不是上游字段。
 * 它们不在路由声明里，但必须随路由一起保存，否则开关点了不会变。
 */
export const platformSwitchParamNames = ["durationEnabled", "audioEnabled"] as const;
const platformSwitchParamNameSet = new Set<string>(platformSwitchParamNames);

export const declaredRouteParamValues = (
	params: GenerationParam[],
	values: Record<string, unknown> | undefined,
) => {
	if (!values) return routeParamValues(params, values);

	const declaredNames = new Set(params.map((param) => param.name));
	const declaredValues = Object.fromEntries(
		Object.entries(values).filter(
			([name]) => declaredNames.has(name) || platformSwitchParamNameSet.has(name),
		),
	);
	return routeParamValues(params, declaredValues);
};

const normalizeParamValue = (param: GenerationParam, value: unknown) => {
	if (value === undefined || value === null) return undefined;

	switch (param.type) {
		case "select":
			return normalizeSelectParamValue(param, value);
		case "number":
			return normalizeNumberParamValue(param, value);
		case "boolean":
			return normalizeBooleanParamValue(value);
		case "text":
			return typeof value === "string" ? value : undefined;
		default:
			return value;
	}
};

const normalizeSelectParamValue = (param: GenerationParam, value: unknown) => {
	const selected = optionComparableString(value);
	if (!selected) return undefined;

	return param.allowCustom || param.options?.some((option) => option.value === selected)
		? selected
		: undefined;
};

const normalizeNumberParamValue = (param: GenerationParam, value: unknown) => {
	const number = numericParamValue(value);
	if (number === undefined) return undefined;
	if (param.min !== undefined && number < param.min) return undefined;
	if (param.max !== undefined && number > param.max) return undefined;

	return number;
};

const normalizeBooleanParamValue = (value: unknown) => {
	if (typeof value === "boolean") return value;
	if (typeof value !== "string") return undefined;

	switch (value.trim().toLowerCase()) {
		case "true":
		case "1":
		case "yes":
		case "on":
			return true;
		case "false":
		case "0":
		case "no":
		case "off":
			return false;
		default:
			return undefined;
	}
};

const optionComparableString = (value: unknown) => {
	if (typeof value === "string") return value.trim();
	if (typeof value === "number" && Number.isFinite(value)) return String(value);

	return "";
};

const numericParamValue = (value: unknown) => {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value !== "string") return undefined;

	const trimmed = value.trim();
	if (!trimmed) return undefined;
	const number = Number(trimmed);
	return Number.isFinite(number) ? number : undefined;
};

export const generationAssetSource = (asset: GenerationAsset) => {
	if (asset.url) return apiResourceURL(asset.url);
	if (!asset.base64) return "";

	return `data:${asset.mimeType || "image/png"};base64,${asset.base64}`;
};

export const generationAssetPosterSource = (asset: GenerationAsset) =>
	asset.kind === "video" && asset.posterUrl ? apiResourceURL(asset.posterUrl) : "";

export const generationAssetSelectionKey = (asset: GenerationAsset) => {
	const source = generationAssetSource(asset);
	if (!source || (asset.kind !== "image" && asset.kind !== "video" && asset.kind !== "audio")) {
		return null;
	}

	return `${asset.kind}:${source}`;
};
