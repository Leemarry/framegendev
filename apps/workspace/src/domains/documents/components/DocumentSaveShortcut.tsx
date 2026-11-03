import type React from "react";
import { useEffect } from "react";
import { getEditorHandle } from "@/domains/documents/lib/editor-registry";
import { useDocumentsStore } from "@/domains/documents/stores";
import { toast } from "@/shared/lib/toast";

/**
 * Ctrl/⌘ + S = 保存当前文档。
 *
 * 浏览器把这个组合键当成「保存网页」，会弹出系统级的保存文件对话框；而在本产品里，
 * 用户只要光标落在编辑器上按它，意图永远只有「保存这份文档」。所以这里在捕获阶段
 * 统一拦掉默认行为，再走项目自己的保存链路：
 *
 * 1. 先把编辑器里还没序列化的输入冲进 store（正文序列化是防抖的，直接发 PATCH
 *    会把最后几个字丢掉）；
 * 2. 立刻排队一次保存，不等自动保存的防抖窗口。
 *
 * 只挂一次（见 `main.tsx`），不依赖编辑器是否挂载，所以没有编辑器时也照样屏蔽掉
 * 浏览器的保存网页行为。
 */
export const DocumentSaveShortcut: React.FC = () => {
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (!isSaveShortcut(event)) return;

			// 先拦默认行为：即使后面没文档可存，也不能让浏览器弹保存对话框。
			event.preventDefault();

			const before = useDocumentsStore.getState();
			const activeDocument = before.documents.find((item) => item.id === before.activeDocumentId);
			if (!activeDocument) {
				toast.info("当前没有打开的文档");
				return;
			}

			// 冲掉编辑器里的待写内容，它自己会触发一次「发现改动 → 排队保存」。
			getEditorHandle()?.flushPendingChange();

			const current = useDocumentsStore.getState();
			const latest = current.documents.find((item) => item.id === current.activeDocumentId);
			if (latest?.saveConflict) {
				toast.warning("这份文档存在版本冲突，请先处理冲突再保存");
				return;
			}

			if (current.saveActiveDocumentNow()) {
				toast.success("已保存");
				return;
			}
			toast.info("没有需要保存的改动");
		};

		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, []);

	return null;
};

/** Ctrl+S / ⌘+S；带 Alt 或 Shift 的组合留给系统（另存为等），不去抢。 */
const isSaveShortcut = (event: KeyboardEvent) =>
	(event.metaKey || event.ctrlKey) &&
	!event.altKey &&
	!event.shiftKey &&
	event.key.toLowerCase() === "s";
