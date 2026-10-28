import type {
	GenerationReferenceBinding,
	GenerationReferenceMedia,
	ParamSpec,
} from "@/api/types/generation";
import type { MediaAsset } from "@/domains/workspace/api/media";
import { isWorkflowVideoFrameMode, workflowVideoModes } from "./workflow-video-frames";

type ReferenceSource = Omit<GenerationReferenceMedia, "kind" | "role"> & {
	kind: string;
	role?: GenerationReferenceMedia["role"];
};

/** Build request-only metadata from known media types; legacy URL arrays remain untouched. */
export function buildGenerationReferenceMedia({
	referenceUrls = [],
	referenceAssetIds = [],
	mediaAssets = [],
	sources = [],
	referenceBindings = [],
	kind,
	params = [],
	videoMode,
}: {
	referenceUrls?: readonly string[];
	referenceAssetIds?: readonly string[];
	mediaAssets?: readonly Pick<MediaAsset, "id" | "url" | "sourceUrl" | "kind" | "mimeType">[];
	sources?: readonly ReferenceSource[];
	referenceBindings?: readonly GenerationReferenceBinding[];
	kind?: string;
	params?: ParamSpec[];
	videoMode?: unknown;
}): GenerationReferenceMedia[] {
	const byURL = new Map(
		mediaAssets.flatMap((asset) => [
			[asset.url, asset] as const,
			...(asset.sourceUrl ? [[asset.sourceUrl, asset] as const] : []),
		]),
	);
	const byID = new Map(mediaAssets.map((asset) => [asset.id, asset]));
	const referenceNamesBySource = new Map<string, string>();
	const boundReferenceURLs = new Set<string>();
	for (const binding of referenceBindings) {
		if (binding.url?.trim()) boundReferenceURLs.add(binding.url.trim());
		const boundAsset = binding.assetId ? byID.get(binding.assetId) : undefined;
		if (boundAsset) {
			boundReferenceURLs.add(boundAsset.url);
			if (boundAsset.sourceUrl) boundReferenceURLs.add(boundAsset.sourceUrl);
		}
		const name = binding.referenceName?.trim();
		if (!name) continue;
		if (binding.url?.trim()) referenceNamesBySource.set(binding.url.trim(), name);
		if (binding.assetId) {
			const asset = byID.get(binding.assetId);
			if (asset) {
				referenceNamesBySource.set(asset.url, name);
				if (asset.sourceUrl) referenceNamesBySource.set(asset.sourceUrl, name);
			}
		}
	}
	const candidates: ReferenceSource[] = [...sources];
	const explicitURLs = new Set(sources.flatMap((source) => (source.url ? [source.url] : [])));
	for (const url of referenceUrls) {
		const asset = byURL.get(url);
		if (explicitURLs.has(url)) continue;
		candidates.push({
			kind: asset?.kind ?? "image",
			url,
			...(asset?.mimeType ? { mimeType: asset.mimeType } : {}),
		});
	}
	for (const id of referenceAssetIds) {
		const asset = byID.get(id);
		if (asset && !explicitURLs.has(asset.url))
			candidates.push({
				kind: asset.kind,
				url: asset.url,
				...(asset.mimeType ? { mimeType: asset.mimeType } : {}),
			});
	}
	const seen = new Set<string>();
	const references: GenerationReferenceMedia[] = [];
	for (const source of candidates) {
		if (!["image", "video", "audio"].includes(source.kind) || (!source.url && !source.base64))
			continue;
		const role = source.role ?? "reference";
		const referenceName =
			source.referenceName?.trim() ||
			(source.url ? referenceNamesBySource.get(source.url.trim()) : undefined);
		const identity = JSON.stringify([
			source.kind,
			role,
			referenceName,
			source.url,
			source.base64,
			source.mimeType,
		]);
		if (seen.has(identity)) continue;
		seen.add(identity);
		references.push({
			...source,
			...(referenceName ? { referenceName } : {}),
			kind: source.kind as GenerationReferenceMedia["kind"],
			role,
		});
	}
	const selectedMode = videoMode ?? params.find((param) => param.name === "videoMode")?.default;
	const mode =
		kind === "video"
			? workflowVideoModes(params).find((candidate) => candidate === selectedMode)
			: undefined;
	if (!mode || !isWorkflowVideoFrameMode(mode)) return references;
	const hasExplicitRole = (reference: GenerationReferenceMedia) =>
		Boolean(reference.referenceName || (reference.url && boundReferenceURLs.has(reference.url))) ||
		sources.some(
			(source) =>
				source.role !== undefined &&
				source.kind === reference.kind &&
				source.url === reference.url &&
				source.base64 === reference.base64,
		);
	const images = references.filter(
		(reference) => reference.kind === "image" && !hasExplicitRole(reference),
	);
	let imageIndex = 0;
	return references.map((reference) => {
		if (reference.kind !== "image" || hasExplicitRole(reference)) return reference;
		const index = imageIndex++;
		if (reference.role !== "reference" || index > 1) return reference;
		const role =
			mode === "startFrameOptional" && images.length === 1
				? "lastFrame"
				: index === 0
					? "firstFrame"
					: "lastFrame";
		return { ...reference, role };
	});
}
