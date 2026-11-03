import type React from "react";
import { useEffect, useLayoutEffect, useRef } from "react";
import useSWR from "swr";
import {
	getProjectAssets,
	projectAssetsKey,
	type ProjectAsset,
} from "@/domains/workspace/api/project-assets";
import {
	createWorkspaceEventSource,
	getWorkspaceDocuments,
	getWorkspaceFolders,
	getWorkspaceState,
	type WorkspaceEventPayload,
	type WorkspaceStatePayload,
	workspaceAssetsChangedEventType,
	workspaceDocumentsChangedEventType,
	workspaceStateKey,
} from "@/domains/workspace/api/workspace";
import type { DocumentFolder, MarkdownDocument } from "@/domains/documents/stores";
import { useDocumentsStore } from "@/domains/documents/stores";

interface DocumentStateSyncProps {
	projectId?: string | null;
}

// Live SSE deltas drive real-time updates, so this full-state poll only acts as a
// slow self-healing reconcile in case an event is missed or the stream reconnects.
export const workspaceStateFallbackRefreshIntervalMs = 60000;

export const DocumentStateSync: React.FC<DocumentStateSyncProps> = ({ projectId }) => {
	const swrKey = projectId ? workspaceStateKey(projectId) : null;
	// 资产列表单独取：它随 work 目录文件数线性增长，塞在状态包里会让每次自愈轮询
	// 多背几百 KB；变化改由 workspace.assets.changed 事件触发刷新。
	const assetsKey = projectId ? projectAssetsKey(projectId) : null;
	const { data, error, isLoading } = useSWR(
		swrKey,
		() => getWorkspaceState(projectId, { includeAssets: false }),
		{
			refreshInterval: workspaceStateFallbackRefreshIntervalMs,
		},
	);
	const {
		data: assetsData,
		error: assetsError,
		mutate: mutateAssets,
	} = useSWR(assetsKey, () => getProjectAssets(projectId as string));

	// 事件回调里要用最新的资产列表，但不想因为资产变化重建 EventSource；
	// 带上 projectId，切项目时旧项目的资产不会被当成新项目的。
	const assetsRef = useRef<{ projectId: string | null; assets?: ProjectAsset[] }>({
		projectId: null,
	});
	useEffect(() => {
		assetsRef.current = { projectId: projectId ?? null, assets: assetsData?.assets };
	}, [assetsData, projectId]);

	useEffect(() => {
		if (!projectId) {
			useDocumentsStore.getState().prepareWorkspaceLoad("请选择一个项目");
			return;
		}
		const currentState = useDocumentsStore.getState();
		if (currentState.projectId !== projectId) {
			currentState.prepareWorkspaceLoad("正在加载项目工作区");
			return;
		}
		if (isLoading && !currentState.workspaceDir) {
			currentState.markWorkspaceSyncStatus("syncing", "正在加载项目工作区");
		}
	}, [isLoading, projectId]);

	useLayoutEffect(() => {
		if (!data) return;
		// 首次进入（或切换项目）时资产请求还没回来，先不灌库，避免树先清空再填回。
		// 请求失败则照常继续：文档比资产重要。
		if (!assetsData && !assetsError) return;
		hydrateWorkspaceStateFromPayload(data, projectId, assetsData?.assets);
	}, [data, assetsData, assetsError, projectId]);

	useEffect(() => {
		if (!error) return;
		useDocumentsStore.getState().markWorkspaceSyncStatus("error", "后端工作区加载失败");
	}, [error]);

	useEffect(() => {
		if (!projectId || typeof EventSource === "undefined") return;

		let closed = false;
		const eventSource = createWorkspaceEventSource(projectId);
		const isStale = () => closed || useDocumentsStore.getState().projectId !== projectId;

		const currentAssets = () =>
			assetsRef.current.projectId === (projectId ?? null) ? assetsRef.current.assets : undefined;

		const refreshFullState = () => {
			void getWorkspaceState(projectId, { includeAssets: false })
				.then((payload) => {
					if (closed) return;
					hydrateWorkspaceStateFromPayload(payload, projectId, currentAssets());
				})
				.catch(() => {
					if (!closed) {
						useDocumentsStore.getState().markWorkspaceSyncStatus("error", "后端工作区加载失败");
					}
				});
		};

		const applyDelta = async (event: WorkspaceEventPayload) => {
			const changedIds = event.changedDocumentIds ?? [];
			const removedIds = event.removedDocumentIds ?? [];
			const structureChanged = Boolean(event.structureChanged);
			if (changedIds.length === 0 && removedIds.length === 0 && !structureChanged) return;
			try {
				let changedDocuments: MarkdownDocument[] = [];
				let folders: DocumentFolder[] | undefined;
				if (changedIds.length > 0) {
					// 增量刷新只用到文档和文件夹，资产列表由独立请求维护。
					const payload = await getWorkspaceDocuments(projectId, changedIds, {
						includeAssets: false,
					});
					if (isStale()) return;
					changedDocuments = payload.documents;
					if (structureChanged) folders = payload.folders;
				} else if (structureChanged) {
					const payload = await getWorkspaceFolders(projectId);
					if (isStale()) return;
					folders = payload.folders;
				}
				if (isStale()) return;
				useDocumentsStore.getState().applyWorkspaceDelta({
					changedDocuments,
					removedDocumentIds: removedIds,
					folders,
				});
			} catch {
				if (!closed) refreshFullState();
			}
		};

		const handleDocumentsChanged = (message: MessageEvent) => {
			const event = parseWorkspaceEvent(message.data);
			if (!event) {
				// Unparseable payload (or legacy event without a delta): reconcile fully.
				refreshFullState();
				return;
			}
			if (event.projectId && event.projectId !== projectId) return;
			if (event.fullReload) {
				refreshFullState();
				return;
			}
			void applyDelta(event);
		};

		const handleAssetsChanged = (message: MessageEvent) => {
			const event = parseWorkspaceEvent(message.data);
			if (event?.projectId && event.projectId !== projectId) return;
			void mutateAssets();
		};

		eventSource.addEventListener(workspaceDocumentsChangedEventType, handleDocumentsChanged);
		eventSource.addEventListener(workspaceAssetsChangedEventType, handleAssetsChanged);
		return () => {
			closed = true;
			eventSource.removeEventListener(workspaceDocumentsChangedEventType, handleDocumentsChanged);
			eventSource.removeEventListener(workspaceAssetsChangedEventType, handleAssetsChanged);
			eventSource.close();
		};
	}, [projectId, mutateAssets]);

	return null;
};

const parseWorkspaceEvent = (raw: unknown): WorkspaceEventPayload | null => {
	if (typeof raw !== "string" || raw.trim() === "") return null;
	try {
		return JSON.parse(raw) as WorkspaceEventPayload;
	} catch {
		return null;
	}
};

const hydrateWorkspaceStateFromPayload = (
	payload: WorkspaceStatePayload,
	projectId?: string | null,
	assets?: ProjectAsset[],
) => {
	if (projectId && payload.projectId && payload.projectId !== projectId) return;
	// Dirty documents are preserved per-document inside hydrateWorkspaceState,
	// so the reconcile no longer needs to skip whole payloads while editing.
	useDocumentsStore.getState().hydrateWorkspaceState(
		payload.documents,
		payload.operationLog,
		payload.workspaceDir,
		payload.projectId ?? projectId,
		// 状态包现在默认不带资产，资产由独立请求提供。
		assets ?? payload.assets,
		payload.folders,
	);
};
