import { useMediaGenerationStore } from "@/domains/generation/stores/media-generation";
import { useEffect, useMemo, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { useDocumentsStore, type MarkdownDocument } from "@/domains/documents/stores";
import {
	documentGenerationScope,
	emptyDocumentGenerationSelection,
	useDocumentGenerationStore,
} from "@/domains/documents/stores/document-generation";
import {
	documentGenerationPreflight,
	documentResourceDrift,
} from "@/domains/documents/lib/document-generation-preflight";
import { createSectionGenerationPrompt } from "@/domains/documents/lib/section-generation-prompt";
import {
	getWorkspaceDocumentResources,
	workspaceDocumentResourcesKey,
} from "@/domains/workspace/api/workspace";
import {
	projectGenerationConversation,
	sendGenerationBatch,
} from "@/domains/generation/api/generation";
import type { BatchGenerationSettings } from "@/domains/generation/components/BatchGenerationSettingsDialog";
import { useGenerationSettingsForm } from "@/domains/generation/hooks/useGenerationSettingsForm";
import { useSelectedGenerationAssets } from "@/domains/generation/hooks/useSelectedGenerationAssets";
import { useSectionReferenceImages } from "@/domains/generation/hooks/useSectionReferenceImages";
import { useBatchGenerationSettingsPreferenceStore } from "@/domains/generation/stores/batch-generation-settings";
import { sectionBatchGenerationItems } from "@/domains/generation/lib/section-batch-requests";
import { rememberedImageBatchSettings } from "@/domains/generation/lib/remembered-batch-settings";
import {
	applyBatchGenerationReceipt,
	markBatchGenerationSubmitFailed,
	markBatchGenerationSubmitting,
	pruneSettledOptimisticStatuses,
} from "@/domains/generation/lib/batch-generation-status";
import { loadDocumentGenerationHistory } from "@/domains/generation/lib/document-generation-history";
import {
	generationStatusForSection,
	pendingResourceGenerationStatus,
	hasPendingGenerationTasks,
	type ResourceGenerationStatus,
} from "@/domains/generation/lib/resource-generation-status";
import { refreshSelectedGenerationAssetDependents } from "@/domains/generation/lib/refresh-selected-assets";
import { generationPreferenceCategory } from "@/domains/generation/lib/generation-preference-category";

export const useDocumentGeneration = (projectId: string, document: MarkdownDocument) => {
	const { mutate } = useSWRConfig();
	const scope = documentGenerationScope(projectId, document.id);
	const state = useDocumentGenerationStore(
		(store) => store.scopes[scope] ?? emptyDocumentGenerationSelection,
	);
	const patch = (update: Partial<typeof state>) =>
		useDocumentGenerationStore.getState().patch(scope, update);
	const feed = useSWR(workspaceDocumentResourcesKey(projectId), () =>
		getWorkspaceDocumentResources(projectId),
	);
	const refreshResources = feed.mutate;
	useEffect(() => {
		void refreshResources((data) => data, { throwOnError: false });
	}, [document.version, refreshResources]);
	const history = useSWR(
		["document-generation-history", projectId],
		() => loadDocumentGenerationHistory(projectId),
		{
			refreshInterval: (data) =>
				state.submitting || (data && hasPendingGenerationTasks(data)) ? 3000 : 15000,
		},
	);
	const selected = useSelectedGenerationAssets(projectId);
	const sectionReferences = useSectionReferenceImages(projectId);
	const preferenceCategory = generationPreferenceCategory(document.category);
	const settingsForm = useGenerationSettingsForm({
		kind: "image",
		persist: false,
		preferenceCategory,
		projectId,
	});
	const remembered = useBatchGenerationSettingsPreferenceStore((store) =>
		preferenceCategory
			? store.settingsByCategory[preferenceCategory]?.image
			: store.settingsByKind.image,
	);
	const [settingsOnly, setSettingsOnly] = useState(false);
	const optimistic = useMediaGenerationStore((store) => store.optimisticStatuses);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [intent, setIntent] = useState<{ ids: string[]; instruction: string }>({
		ids: [],
		instruction: "",
	});
	const resources = useMemo(
		() => (feed.data?.resources ?? []).filter((resource) => resource.documentId === document.id),
		[feed.data, document.id],
	);
	const diagnostics = useMemo(
		() => documentGenerationPreflight(document, resources),
		[document, resources],
	);
	const tasks = history.data ?? [];
	const statusFor = (sectionId: string) => {
		const resource = resources.find((item) => item.blockId === sectionId);
		const server = generationStatusForSection(tasks, document.id, sectionId);
		const pending = resource ? optimistic[resource.id] : undefined;
		if (
			pending?.kind === "pending" &&
			(!server || (pending.updatedAt ?? "") > (server.updatedAt ?? ""))
		)
			return pending;
		const item = state.receipts
			.flatMap((receipt) => receipt.items)
			.find(
				(item) =>
					item.id === resource?.id &&
					item.taskId &&
					!state.observedTaskIds.includes(item.taskId) &&
					!tasks.some((task) => task.id === item.taskId),
			);
		return item?.taskId
			? pendingResourceGenerationStatus({ taskId: item.taskId, message: "任务已受理，等待执行" })
			: server;
	};
	const waiting = (sectionId: string) => statusFor(sectionId)?.kind === "pending";
	// 能不能生成只看「服务端数据和段落内容对不对得上」，不看 isDirty：
	// 自动保存期间 isDirty 会为 true 几百毫秒，把它算进来会让整列卡片的勾选和按钮
	// 在打字时反复变色。真正的正文漂移由 diagnostics 按段落比对负责。
	const eligible = resources
		.filter(
			(resource) =>
				!feed.error &&
				!history.error &&
				!!history.data &&
				!selected.error &&
				!selected.isLoading &&
				!sectionReferences.error &&
				!sectionReferences.isLoading &&
				!document.saveConflict &&
				!diagnostics.get(resource.blockId) &&
				!waiting(resource.blockId),
		)
		.map((resource) => resource.blockId);
	const eligibleKey = JSON.stringify(eligible);
	useEffect(() => {
		useDocumentGenerationStore.getState().activate(scope, JSON.parse(eligibleKey) as string[]);
		return () => {
			if (useDocumentGenerationStore.getState().activeScope === scope)
				useDocumentGenerationStore.getState().activate(null);
		};
	}, [scope, eligibleKey]);
	const observedKey = JSON.stringify(
		tasks
			.map((task) => task.id)
			.filter((id) =>
				state.receipts.some((receipt) => receipt.items.some((item) => item.taskId === id)),
			),
	);
	useEffect(() => {
		const store = useDocumentGenerationStore.getState();
		const current = store.scopes[scope];
		if (!current) return;
		const next = [
			...new Set([...current.observedTaskIds, ...(JSON.parse(observedKey) as string[])]),
		];
		if (next.length !== current.observedTaskIds.length)
			store.patch(scope, { observedTaskIds: next });
	}, [scope, observedKey]);
	const completedKey = tasks
		.filter((task) => task.documentId === document.id)
		.map((task) => `${task.id}:${task.status}:${task.assets.length}`)
		.join("|");
	useEffect(() => {
		refreshSelectedGenerationAssetDependents(projectId, undefined, mutate);
	}, [projectId, completedKey, mutate]);
	// 服务端任务状态到达后，把同资源的乐观「生成中」清掉，避免旧状态常驻。
	useEffect(() => {
		const realStatuses = new Map<string, ResourceGenerationStatus>();
		for (const resource of resources) {
			const status = generationStatusForSection(tasks, document.id, resource.sectionId);
			if (status) realStatuses.set(resource.id, status);
		}
		pruneSettledOptimisticStatuses(realStatuses);
	}, [document.id, resources, tasks]);

	const submit = async (
		settings: BatchGenerationSettings,
		ids = intent.ids,
		instruction = intent.instruction,
	) => {
		const latestState = useDocumentGenerationStore.getState().scopes[scope];
		if (latestState?.submitting || latestState?.uncertain) return;
		patch({ submitting: true, error: undefined });
		setSettingsOpen(false);
		let sent = false;
		let targetIds: string[] = [];
		try {
			const snapshot = document.content;
			if (
				history.error ||
				!history.data ||
				selected.error ||
				selected.isLoading ||
				sectionReferences.error ||
				sectionReferences.isLoading
			)
				throw new Error("任务历史或参考素材尚未读取成功，请重试");
			const fresh = await feed.mutate();
			const current = useDocumentsStore
				.getState()
				.documents.find((item) => item.id === document.id);
			if (useDocumentsStore.getState().projectId !== projectId || !current)
				throw new Error("项目或文档已切换，请重新选择要生成的段落");
			if (current.saveConflict) throw new Error("文档存在保存冲突，请先处理冲突");
			// 生成读的是服务端的段落快照，所以这里必须等自动保存落盘；这是点击时的
			// 一次性拒绝，不再参与 eligibility，否则整列按钮会随打字反复变色。
			if (current.isDirty) throw new Error("正文尚未保存成功，请稍后重试或先处理保存失败");
			if (current.content !== snapshot)
				throw new Error("正文在提交前又改了，请重新选择要生成的段落");
			const all = (fresh?.resources ?? []).filter(
				(resource) => resource.documentId === document.id,
			);
			// 提交才是判定「正文与资源快照是否一致」的时机：资源栏本身不渲染它。
			const checks = new Map([
				...documentGenerationPreflight(current, all),
				...documentResourceDrift(current, all),
			]);
			const targets = all.filter((resource) => ids.includes(resource.blockId));
			if (!targets.length || targets.length !== new Set(ids).size || targets.length > 50)
				throw new Error("所选章节已变化，请重新选择");
			for (const resource of targets) {
				const error = checks.get(resource.blockId);
				if (error || waiting(resource.blockId))
					throw new Error(`${resource.title}：${error || "已有任务等待完成"}`);
			}
			// 先把本次要提交的段落全部占位，资源栏立刻显示「生成中」。
			// 服务端只受理排队（优化+提交在后台逐项跑），占位不再等回执，
			// 回执回来后按 batch item 状态收敛。
			targetIds = targets.map((resource) => resource.id);
			markBatchGenerationSubmitting(targetIds, "正在排队生成任务");
			const context = useDocumentsStore.getState();
			const items = sectionBatchGenerationItems(
				{
					kind: "image",
					resources: targets.map((resource) => ({
						...resource,
						prompt: [createSectionGenerationPrompt(resource.markdown), instruction.trim()]
							.filter(Boolean)
							.join("\n\n"),
					})),
				},
				settings,
				projectId,
				{
					allAssets: context.assets,
					allDocuments: context.documents,
					documentVersions: { [document.id]: current.version },
					sectionReferenceImages: sectionReferences.assets,
					selectedGenerationAssets: selected.assets,
				},
			);
			const conversation = projectGenerationConversation(projectId, "image");
			sent = true;
			const receipt = await sendGenerationBatch({
				concurrency: settings.concurrency,
				kind: "image",
				projectId,
				sessionId: conversation?.conversationId,
				scopeId: conversation?.conversationScopeId,
				conversationTitle: conversation?.conversationTitle,
				items,
			});
			const previous =
				useDocumentGenerationStore.getState().scopes[scope] ?? emptyDocumentGenerationSelection;
			applyBatchGenerationReceipt(receipt);
			patch({ receipts: [...previous.receipts, receipt], submitting: false });
			void history.mutate((data) => data, { throwOnError: false });
		} catch (error) {
			const message =
				error && typeof error === "object" && "message" in error
					? String(error.message)
					: "生成请求失败";
			markBatchGenerationSubmitFailed(targetIds, message, { uncertain: sent });
			patch({
				submitting: false,
				uncertain: sent,
				error: sent ? `${message}。提交结果未知，请核对创作台任务，勿直接重复提交。` : message,
			});
		}
	};
	const start = (ids: string[], instruction = "") => {
		setSettingsOnly(false);
		setIntent({ ids, instruction });
		if (!remembered || Object.keys(remembered).length === 0) {
			setSettingsOpen(true);
			return;
		}
		if (!settingsForm.isReady) {
			patch({ error: "生成设置仍在加载，请稍后重试" });
			return;
		}
		const settings = rememberedImageBatchSettings(
			settingsForm.catalog,
			remembered,
			settingsForm.promptInsertItems,
		);
		if (!settings) {
			patch({ error: "记忆设置中的模型或提示词已失效，请点击设置调整" });
			return;
		}
		void submit(settings, ids, instruction);
	};
	return {
		scope,
		state,
		patch,
		resources,
		diagnostics,
		tasks,
		eligible,
		feed,
		history,
		selected,
		sectionReferences,
		settingsOpen,
		setSettingsOpen,
		intent,
		start,
		submit,
		settingsForm,
		settingsOnly,
		statusFor,
		adjust: () => {
			setSettingsOnly(true);
			setIntent({ ids: state.checked.filter((id) => eligible.includes(id)), instruction: "" });
			setSettingsOpen(true);
		},
	};
};
