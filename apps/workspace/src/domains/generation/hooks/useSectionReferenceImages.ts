import { useCallback, useMemo } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
	getSectionReferenceImages,
	putSectionReferenceImages,
	sectionReferenceImagesQueryKey,
	type SectionReferenceImage,
} from "@/domains/generation/api/generation";

export const useSectionReferenceImages = (
	projectId?: string | null,
	documentId?: string | null,
) => {
	const { mutate: mutateCache } = useSWRConfig();
	const normalizedProjectId = projectId?.trim() ?? "";
	const normalizedDocumentId = documentId?.trim() ?? "";
	const key = normalizedProjectId
		? sectionReferenceImagesQueryKey(normalizedProjectId, normalizedDocumentId)
		: null;
	const { data, error, isLoading, mutate } = useSWR(key, () =>
		getSectionReferenceImages(normalizedProjectId, normalizedDocumentId),
	);

	const assets = useMemo(() => data?.assets ?? [], [data?.assets]);
	const assetsBySection = useMemo(() => {
		const groups = new Map<string, SectionReferenceImage[]>();
		for (const asset of assets) {
			const group = groups.get(asset.sectionId) ?? [];
			group.push(asset);
			groups.set(asset.sectionId, group);
		}
		for (const group of groups.values()) {
			group.sort((left, right) => left.sortOrder - right.sortOrder);
		}
		return groups;
	}, [assets]);

	const replaceSectionReferences = useCallback(
		async (sectionId: string, assetIds: string[]) => {
			if (!normalizedProjectId || !normalizedDocumentId) return;
			await putSectionReferenceImages(
				normalizedProjectId,
				normalizedDocumentId,
				sectionId,
				assetIds,
			);
			await mutateCache(
				(cacheKey) =>
					Array.isArray(cacheKey) &&
					cacheKey[0] === sectionReferenceImagesQueryKey()[0] &&
					cacheKey[1] === normalizedProjectId,
			);
		},
		[mutateCache, normalizedDocumentId, normalizedProjectId],
	);

	return {
		assets,
		assetsBySection,
		error,
		isLoading,
		mutate,
		replaceSectionReferences,
	};
};
