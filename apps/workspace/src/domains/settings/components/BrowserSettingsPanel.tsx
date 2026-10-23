import { ArrowRight, Globe, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import useSWR from "swr";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/hooks/useToast";
import {
	type BrowserSearchEngine,
	type BrowserSettings,
	browserSettingsKey,
	getBrowserSettings,
	saveBrowserSettings,
} from "@/domains/browser/api/browser";
import { SettingsPanelLayout } from "./SettingsPanelLayout";

const builtinEngines: BrowserSearchEngine[] = [
	{ id: "baidu", name: "百度", urlTemplate: "https://www.baidu.com/s?wd=%s" },
	{ id: "google", name: "Google", urlTemplate: "https://www.google.com/search?q=%s" },
];

const newEngineID = () =>
	typeof crypto !== "undefined" && "randomUUID" in crypto
		? `custom-${crypto.randomUUID()}`
		: `custom-${Date.now()}`;

const errorMessage = (cause: unknown) =>
	cause instanceof Error ? cause.message : "操作失败，请稍后重试。";

export function BrowserSettingsPanel() {
	const toast = useToast();
	const navigate = useNavigate();
	const { data, error, isLoading, mutate } = useSWR(browserSettingsKey, getBrowserSettings);
	const [draft, setDraft] = useState<BrowserSettings | null>(null);
	const [saving, setSaving] = useState(false);
	const [saveError, setSaveError] = useState("");

	useEffect(() => {
		if (data) setDraft(data);
	}, [data]);

	const engines = useMemo(
		() => [...builtinEngines, ...(draft?.customEngines ?? [])],
		[draft?.customEngines],
	);

	const updateCustom = (index: number, patch: Partial<BrowserSearchEngine>) => {
		setDraft((current) => {
			if (!current) return current;
			const customEngines = current.customEngines.map((engine, engineIndex) =>
				engineIndex === index ? { ...engine, ...patch } : engine,
			);
			return { ...current, customEngines };
		});
	};

	const addCustom = () => {
		setDraft((current) => {
			if (!current) return current;
			if (current.customEngines.length >= 20) return current;
			return {
				...current,
				customEngines: [
					...current.customEngines,
					{ id: newEngineID(), name: "", urlTemplate: "https://example.com/search?q=%s" },
				],
			};
		});
	};

	const removeCustom = (index: number) => {
		setDraft((current) => {
			if (!current) return current;
			const removed = current.customEngines[index];
			const customEngines = current.customEngines.filter((_, engineIndex) => engineIndex !== index);
			return {
				...current,
				customEngines,
				defaultEngineId:
					removed?.id === current.defaultEngineId ? "baidu" : current.defaultEngineId,
			};
		});
	};

	const save = async () => {
		if (!draft || saving) return;
		const invalid = draft.customEngines.find(
			(engine) => !engine.name.trim() || !engine.urlTemplate.includes("%s"),
		);
		if (invalid) {
			setSaveError("自定义搜索引擎需要名称，且地址模板必须包含 %s。");
			return;
		}
		setSaveError("");
		setSaving(true);
		try {
			const saved = await saveBrowserSettings({ ...draft, schemaVersion: 1 });
			setDraft(saved);
			await mutate(saved, false);
			toast.success("浏览器设置已保存");
		} catch (cause) {
			setSaveError(errorMessage(cause));
		} finally {
			setSaving(false);
		}
	};

	return (
		<SettingsPanelLayout
			title="浏览器设置"
			description="配置内置浏览器的默认搜索引擎；Profile 隔离与网页渲染由桌面端提供。"
			icon={<Globe className="size-4" />}
			actions={
				<Button variant="outline" size="sm" onClick={() => navigate("/browser")}>
					打开浏览器工作台
					<ArrowRight />
				</Button>
			}
		>
			<div className="max-w-3xl space-y-8">
				{isLoading || !draft ? (
					<div className="flex items-center gap-2 text-sm text-muted-foreground">
						<Loader2 className="animate-spin" />
						正在读取浏览器设置…
					</div>
				) : null}

				{error ? (
					<div
						role="alert"
						className="flex flex-wrap items-center gap-2 text-xs text-error-foreground"
					>
						<span>读取浏览器设置失败：{errorMessage(error)}</span>
						<Button variant="outline" size="sm" onClick={() => void mutate()}>
							<RefreshCw />
							重试
						</Button>
					</div>
				) : null}

				{draft ? (
					<>
						<section className="space-y-3" aria-labelledby="browser-default-engine-heading">
							<h3 id="browser-default-engine-heading" className="text-sm font-semibold">
								默认搜索引擎
							</h3>
							<div className="rounded-md border border-border bg-ide-sidebar p-4">
								<label htmlFor="browser-default-engine" className="text-sm font-medium">
									地址栏搜索使用
								</label>
								<p className="mt-1 text-xs text-muted-foreground">
									输入的不是完整网址时，会用这里的搜索引擎打开。
								</p>
								<select
									id="browser-default-engine"
									value={draft.defaultEngineId}
									onChange={(event) =>
										setDraft((current) =>
											current ? { ...current, defaultEngineId: event.target.value } : current,
										)
									}
									className="mt-3 h-9 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm"
								>
									{engines.map((engine) => (
										<option key={engine.id} value={engine.id}>
											{engine.name || "未命名搜索引擎"}
										</option>
									))}
								</select>
							</div>
						</section>

						<section className="space-y-3" aria-labelledby="browser-custom-engine-heading">
							<div className="flex flex-wrap items-start justify-between gap-2">
								<div>
									<h3 id="browser-custom-engine-heading" className="text-sm font-semibold">
										自定义搜索引擎
									</h3>
									<p className="mt-1 text-xs text-muted-foreground">
										最多 20 个；地址模板用 %s 表示搜索词，例如 https://example.com/search?q=%s。
									</p>
								</div>
								<Button
									variant="outline"
									size="sm"
									disabled={draft.customEngines.length >= 20}
									onClick={addCustom}
								>
									<Plus />
									添加
								</Button>
							</div>

							{draft.customEngines.length === 0 ? (
								<div className="rounded-md border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
									还没有自定义搜索引擎。内置的百度和 Google 始终可用。
								</div>
							) : (
								<div className="space-y-3">
									{draft.customEngines.map((engine, index) => (
										<div
											key={engine.id}
											className="grid gap-3 rounded-md border border-border bg-ide-sidebar p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]"
										>
											<Input
												aria-label={`自定义搜索引擎 ${index + 1} 名称`}
												placeholder="名称"
												value={engine.name}
												onChange={(event) => updateCustom(index, { name: event.target.value })}
											/>
											<Input
												aria-label={`自定义搜索引擎 ${index + 1} 地址模板`}
												placeholder="https://example.com/search?q=%s"
												value={engine.urlTemplate}
												onChange={(event) =>
													updateCustom(index, { urlTemplate: event.target.value })
												}
											/>
											<Button
												variant="ghost"
												size="icon"
												aria-label={`删除自定义搜索引擎 ${engine.name || index + 1}`}
												onClick={() => removeCustom(index)}
											>
												<Trash2 />
											</Button>
										</div>
									))}
								</div>
							)}
						</section>

						<section className="space-y-3" aria-labelledby="browser-profiles-heading">
							<h3 id="browser-profiles-heading" className="text-sm font-semibold">
								Profile 管理
							</h3>
							<div className="rounded-md border border-border bg-ide-sidebar p-4">
								<div className="flex flex-wrap items-center justify-between gap-3">
									<div>
										<p className="text-sm font-medium">默认 Profile</p>
										<p className="mt-1 text-xs text-muted-foreground">
											Profile 的 Cookie、缓存和浏览数据由 Electron 会话隔离；网页端只保留入口结构。
										</p>
									</div>
									<span className="text-xs text-warning-foreground">【待接入】桌面端</span>
								</div>
								<div className="mt-3 flex flex-wrap gap-2">
									<Button variant="outline" size="sm" disabled>
										新建 Profile
									</Button>
									<Button variant="outline" size="sm" disabled>
										清除浏览数据
									</Button>
								</div>
							</div>
						</section>

						{saveError ? (
							<p role="alert" className="text-xs text-error-foreground">
								{saveError}
							</p>
						) : null}

						<div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
							<p className="text-xs text-muted-foreground">设置保存在本地工作区，不会上传。</p>
							<Button disabled={saving} onClick={() => void save()}>
								{saving ? <Loader2 className="animate-spin" /> : null}
								保存浏览器设置
							</Button>
						</div>
					</>
				) : null}
			</div>
		</SettingsPanelLayout>
	);
}
