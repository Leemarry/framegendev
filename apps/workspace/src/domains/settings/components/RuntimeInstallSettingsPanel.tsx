import {
	AlertTriangle,
	ArrowDown,
	ArrowUp,
	FolderOpen,
	HardDrive,
	Loader2,
	Plus,
	RotateCcw,
	Save,
	Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { useToast } from "@/hooks/useToast";
import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/shared/components/ui/alert-dialog";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { Switch } from "@/shared/components/ui/switch";
import { pickDesktopDirectory } from "@/shared/desktop/actions";
import { isDesktopRuntime } from "@/shared/desktop/runtime";
import { cn } from "@/shared/lib/utils";
import {
	getRuntimeSourceSettings,
	getRuntimeWorkspace,
	resetRuntimeSourceSettings,
	resetRuntimeWorkspace,
	runtimeSourceSettingsKey,
	runtimeWorkspaceKey,
	saveRuntimeSourceSection,
	saveRuntimeWorkspace,
	setRuntimeActiveProfile,
	setRuntimeOfficialFallback,
	type RuntimeSourceField,
	type RuntimeSourceSection,
	type RuntimeSourceSettings,
	type RuntimeSourceValue,
	type RuntimeWorkspaceSettings,
} from "../api/runtime-settings";
import { SettingsPanelLayout } from "./SettingsPanelLayout";

const cloneValue = (value: RuntimeSourceValue): RuntimeSourceValue =>
	Array.isArray(value) ? [...value] : value;

const cloneSettings = (settings: RuntimeSourceSettings): RuntimeSourceSettings => ({
	...settings,
	profiles: settings.profiles.map((profile) => ({ ...profile })),
	sections: settings.sections.map((section) => ({
		...section,
		groups: section.groups.map((group) => ({
			...group,
			fields: group.fields.map((field) => ({
				...field,
				options: field.options?.map((option) => ({ ...option })),
			})),
		})),
		profileValues: Object.fromEntries(
			Object.entries(section.profileValues).map(([profileID, values]) => [
				profileID,
				Object.fromEntries(
					Object.entries(values).map(([fieldID, value]) => [fieldID, cloneValue(value)]),
				),
			]),
		),
	})),
});

const replaceSection = (
	settings: RuntimeSourceSettings,
	section: RuntimeSourceSection,
): RuntimeSourceSettings => ({
	...settings,
	sections: settings.sections.map((current) => (current.id === section.id ? section : current)),
});

const errorMessage = (error: unknown, fallback: string) =>
	error instanceof Error && error.message ? error.message : fallback;

export const RuntimeInstallSettingsPanel: React.FC = () => {
	const toast = useToast();
	const { data, error, isLoading, mutate } = useSWR(
		runtimeSourceSettingsKey,
		getRuntimeSourceSettings,
	);
	const {
		data: workspace,
		error: workspaceError,
		isValidating: workspaceValidating,
		mutate: mutateWorkspace,
	} = useSWR(runtimeWorkspaceKey, getRuntimeWorkspace);

	const [draft, setDraft] = useState<RuntimeSourceSettings | null>(null);
	const [activeSectionID, setActiveSectionID] = useState("");
	const [savingSection, setSavingSection] = useState(false);
	const [switchingProfile, setSwitchingProfile] = useState(false);
	const [updatingFallback, setUpdatingFallback] = useState(false);
	const [resetting, setResetting] = useState(false);
	const [resetOpen, setResetOpen] = useState(false);
	const [pendingProfile, setPendingProfile] = useState<string | null>(null);
	const [workspaceBusy, setWorkspaceBusy] = useState(false);

	useEffect(() => {
		if (!data) return;
		setDraft((current) => current ?? cloneSettings(data));
		setActiveSectionID((current) =>
			current && data.sections.some((section) => section.id === current)
				? current
				: (data.sections[0]?.id ?? ""),
		);
	}, [data]);

	const activeSection =
		draft?.sections.find((section) => section.id === activeSectionID) ?? draft?.sections[0];
	const activeProfile = draft?.activeProfile ?? "";
	const activeProfileLabel =
		draft?.profiles.find((profile) => profile.id === activeProfile)?.label ?? activeProfile;
	const activeValues = activeSection?.profileValues[activeProfile] ?? {};

	const dirtySectionIDs = useMemo(() => {
		const dirty = new Set<string>();
		if (!draft || !data) return dirty;
		for (const section of draft.sections) {
			const current = section.profileValues[draft.activeProfile] ?? {};
			const baseline =
				data.sections.find((candidate) => candidate.id === section.id)?.profileValues[
					data.activeProfile
				] ?? {};
			if (JSON.stringify(current) !== JSON.stringify(baseline)) dirty.add(section.id);
		}
		return dirty;
	}, [data, draft]);

	const updateField = (sectionID: string, fieldID: string, value: RuntimeSourceValue) => {
		setDraft((current) => {
			if (!current) return current;
			return {
				...current,
				sections: current.sections.map((section) =>
					section.id === sectionID
						? {
								...section,
								profileValues: {
									...section.profileValues,
									[current.activeProfile]: {
										...section.profileValues[current.activeProfile],
										[fieldID]: value,
									},
								},
							}
						: section,
				),
			};
		});
	};

	const saveSection = async (sectionID: string) => {
		if (!draft || savingSection) return;
		const section = draft.sections.find((candidate) => candidate.id === sectionID);
		if (!section) return;
		setSavingSection(true);
		try {
			const saved = await saveRuntimeSourceSection(
				section.id,
				draft.activeProfile,
				section.profileValues[draft.activeProfile] ?? {},
			);
			setDraft((current) => (current ? replaceSection(current, saved) : current));
			await mutate(
				(current) =>
					current
						? {
								...current,
								sections: current.sections.map((candidate) =>
									candidate.id === saved.id ? saved : candidate,
								),
							}
						: current,
				{ revalidate: false },
			);
			toast.success(`${section.label} ${activeProfileLabel}配置已保存`, {
				description: "将在下一次安装或更新开始时生效。",
			});
		} catch (saveError) {
			toast.error(`${section.label} 下载源配置保存失败`, {
				description: errorMessage(saveError, "操作失败，请重试。"),
			});
		} finally {
			setSavingSection(false);
		}
	};

	const saveDirtySections = async () => {
		if (!draft) return;
		let nextDraft = cloneSettings(draft);
		for (const section of draft.sections) {
			if (!dirtySectionIDs.has(section.id)) continue;
			const saved = await saveRuntimeSourceSection(
				section.id,
				draft.activeProfile,
				section.profileValues[draft.activeProfile] ?? {},
			);
			nextDraft = replaceSection(nextDraft, saved);
		}
		setDraft(nextDraft);
	};

	const applyProfile = async (profileID: string) => {
		const profileLabel =
			draft?.profiles.find((profile) => profile.id === profileID)?.label ?? profileID;
		setSwitchingProfile(true);
		try {
			const payload = await setRuntimeActiveProfile(profileID);
			setDraft(cloneSettings(payload));
			await mutate(payload, { revalidate: false });
			toast.success(`下载源已切换为${profileLabel}`, {
				description: "将在下一次安装或更新开始时生效。",
			});
			setPendingProfile(null);
		} catch (switchError) {
			toast.error("下载源切换失败", {
				description: errorMessage(switchError, "操作失败，请重试。"),
			});
		} finally {
			setSwitchingProfile(false);
		}
	};

	const requestProfileChange = (profileID: string) => {
		if (!draft || profileID === draft.activeProfile || switchingProfile) return;
		if (dirtySectionIDs.size > 0) {
			setPendingProfile(profileID);
			return;
		}
		void applyProfile(profileID);
	};

	const discardAndSwitch = () => {
		if (!pendingProfile) return;
		if (data) setDraft(cloneSettings(data));
		void applyProfile(pendingProfile);
	};

	const saveAndSwitch = async () => {
		if (!pendingProfile) return;
		setSwitchingProfile(true);
		try {
			await saveDirtySections();
			await applyProfile(pendingProfile);
		} catch (saveError) {
			toast.error("保存失败", { description: errorMessage(saveError, "操作失败，请重试。") });
		} finally {
			setSwitchingProfile(false);
		}
	};

	const toggleFallback = async (enabled: boolean) => {
		if (updatingFallback) return;
		setUpdatingFallback(true);
		try {
			const payload = await setRuntimeOfficialFallback(enabled);
			setDraft((current) =>
				current ? { ...current, officialFallback: payload.officialFallback } : current,
			);
			await mutate(payload, { revalidate: false });
			toast.success(enabled ? "已启用官方源备用" : "已停用官方源备用", {
				description: enabled
					? "首选镜像失败时，支持回退的安装步骤会尝试官方配置。"
					: "不会额外使用官方配置中的备用地址。",
			});
		} catch (fallbackError) {
			toast.error("备用策略更新失败", {
				description: errorMessage(fallbackError, "操作失败，请重试。"),
			});
		} finally {
			setUpdatingFallback(false);
		}
	};

	const resetSourceSettings = async () => {
		setResetting(true);
		try {
			const payload = await resetRuntimeSourceSettings();
			setDraft(cloneSettings(payload));
			await mutate(payload, { revalidate: false });
			setResetOpen(false);
			toast.success("已恢复默认下载配置", {
				description: "将在下一次安装或更新时生效。",
			});
		} catch (resetError) {
			toast.error("恢复默认配置失败", {
				description: errorMessage(resetError, "操作失败，请重试。"),
			});
		} finally {
			setResetting(false);
		}
	};

	const chooseWorkspace = async () => {
		if (!workspace?.canChange || workspaceBusy) return;
		setWorkspaceBusy(true);
		try {
			const directory = isDesktopRuntime()
				? await pickDesktopDirectory("选择本地生成服务存储位置")
				: window.prompt("本地生成服务存储位置绝对路径", workspace.path)?.trim();
			if (!directory) return;
			const payload = await saveRuntimeWorkspace(directory);
			await mutateWorkspace(payload, { revalidate: false });
			toast.success("安装位置已保存", {
				description: "Runtime 已切换，后续安装将使用此位置。",
			});
		} catch (workspaceChoiceError) {
			toast.error("安装位置保存失败", {
				description: errorMessage(workspaceChoiceError, "操作失败，请重试。"),
			});
		} finally {
			setWorkspaceBusy(false);
		}
	};

	const restoreWorkspace = async () => {
		if (!workspace?.canChange || workspaceBusy) return;
		setWorkspaceBusy(true);
		try {
			const payload = await resetRuntimeWorkspace();
			await mutateWorkspace(payload, { revalidate: false });
			toast.success("已恢复默认安装位置", {
				description: "Runtime 已切换，后续安装将使用默认位置。",
			});
		} catch (workspaceResetError) {
			toast.error("默认安装位置恢复失败", {
				description: errorMessage(workspaceResetError, "操作失败，请重试。"),
			});
		} finally {
			setWorkspaceBusy(false);
		}
	};

	const sectionDirty = activeSection ? dirtySectionIDs.has(activeSection.id) : false;

	return (
		<SettingsPanelLayout
			title="本地安装设置"
			description="管理本地生成服务的安装位置和下载来源。"
			icon={<HardDrive className="size-4" />}
		>
			<div className="mx-auto max-w-5xl space-y-5">
				<WorkspaceSection
					workspace={workspace}
					error={workspaceError}
					validating={workspaceValidating}
					busy={workspaceBusy}
					onChoose={() => void chooseWorkspace()}
					onReset={() => void restoreWorkspace()}
					onRetry={() => void mutateWorkspace()}
				/>

				<section
					className="rounded-lg border border-border bg-card"
					aria-labelledby="runtime-source-heading"
				>
					<header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
						<div>
							<h3 id="runtime-source-heading" className="text-sm font-semibold text-foreground">
								下载来源
							</h3>
							<p className="mt-1 text-xs text-muted-foreground">
								选择国内镜像或官方源；配置将在下一次安装或更新开始时生效。
							</p>
						</div>
						<div className="flex flex-wrap items-center gap-2">
							{dirtySectionIDs.size > 0 ? (
								<span className="text-xs text-warning-foreground">有未保存修改</span>
							) : null}
							<Button
								type="button"
								size="sm"
								onClick={() => setResetOpen(true)}
								disabled={resetting || !draft}
							>
								<RotateCcw className="size-4" />
								恢复默认
							</Button>
						</div>
					</header>

					{error ? (
						<div
							role="alert"
							className="m-4 flex flex-wrap items-center justify-between gap-2 rounded-md bg-error-surface px-3 py-2 text-xs text-error-foreground"
						>
							<span>下载源配置加载失败：{errorMessage(error, "操作失败，请重试。")}</span>
							<Button type="button" size="sm" variant="ghost" onClick={() => void mutate()}>
								重试
							</Button>
						</div>
					) : null}

					{isLoading && !draft ? (
						<div className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
							<Loader2 className="size-4 animate-spin" />
							正在读取配置
						</div>
					) : null}

					{draft ? (
						<div className="space-y-4 px-4 py-4">
							<div className="flex flex-wrap items-end gap-4">
								<div className="space-y-1.5">
									<Label htmlFor="runtime-source-active-profile" className="text-xs">
										下载源
									</Label>
									<select
										id="runtime-source-active-profile"
										aria-label="下载源"
										className="h-8 min-w-56 rounded-control border border-input bg-ide-editor px-2 text-xs text-foreground"
										value={draft.activeProfile}
										disabled={switchingProfile}
										onChange={(event) => requestProfileChange(event.target.value)}
									>
										{draft.profiles.map((profile) => (
											<option key={profile.id} value={profile.id}>
												{profile.label}
											</option>
										))}
									</select>
								</div>
								{switchingProfile ? (
									<span className="flex items-center gap-1 pb-2 text-xs text-muted-foreground">
										<Loader2 className="size-3 animate-spin" />
										切换中
									</span>
								) : null}
								{draft.activeProfile === "cn" ? (
									<div className="flex items-center gap-3 pb-1.5">
										<Switch
											id="runtime-source-official-fallback"
											aria-label="镜像失败时使用官方配置"
											checked={draft.officialFallback}
											disabled={updatingFallback}
											onCheckedChange={(enabled) => void toggleFallback(enabled)}
										/>
										<Label htmlFor="runtime-source-official-fallback" className="text-xs">
											镜像失败时使用官方配置
										</Label>
									</div>
								) : null}
							</div>

							<div
								role="tablist"
								aria-label="下载源区块"
								className="flex flex-wrap gap-1 border-b border-border"
							>
								{draft.sections.map((section) => (
									<button
										key={section.id}
										type="button"
										role="tab"
										aria-selected={section.id === activeSection?.id}
										onClick={() => setActiveSectionID(section.id)}
										className={cn(
											"relative px-3 py-2 text-xs transition-colors",
											section.id === activeSection?.id
												? "border-b-2 border-primary text-foreground"
												: "text-muted-foreground hover:text-foreground",
										)}
									>
										{section.label}
										{dirtySectionIDs.has(section.id) ? (
											<span className="ml-1 text-warning-foreground">•</span>
										) : null}
									</button>
								))}
							</div>

							{activeSection ? (
								<div className="space-y-5">
									{activeSection.groups.map((group) => (
										<div key={group.id} className="space-y-3">
											<h4 className="text-xs font-medium text-muted-foreground">{group.label}</h4>
											<div className="space-y-4">
												{group.fields.map((field) => (
													<SourceFieldEditor
														key={field.id}
														disabled={savingSection}
														field={field}
														value={activeValues[field.id]}
														onChange={(value) => updateField(activeSection.id, field.id, value)}
													/>
												))}
											</div>
										</div>
									))}
									<div className="flex justify-end border-t border-border pt-4">
										<Button
											type="button"
											size="sm"
											disabled={!sectionDirty || savingSection}
											onClick={() => void saveSection(activeSection.id)}
										>
											{savingSection ? (
												<Loader2 className="size-4 animate-spin" />
											) : (
												<Save className="size-4" />
											)}
											保存配置
										</Button>
									</div>
								</div>
							) : (
								<p className="text-xs text-muted-foreground">
									后端当前没有提供可配置的下载源区块。
								</p>
							)}
						</div>
					) : null}
				</section>
			</div>

			<AlertDialog
				open={pendingProfile != null}
				onOpenChange={(open) => !open && !switchingProfile && setPendingProfile(null)}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>当前配置尚未保存</AlertDialogTitle>
						<AlertDialogDescription>
							当前有未保存的下载源配置。切换下载源前，请选择如何处理这些修改。
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={switchingProfile}>取消</AlertDialogCancel>
						<Button
							type="button"
							variant="outline"
							disabled={switchingProfile}
							onClick={discardAndSwitch}
						>
							放弃修改并切换
						</Button>
						<Button type="button" disabled={switchingProfile} onClick={() => void saveAndSwitch()}>
							{switchingProfile ? (
								<Loader2 className="size-4 animate-spin" />
							) : (
								<Save className="size-4" />
							)}
							保存后切换
						</Button>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			<AlertDialog
				open={resetOpen}
				onOpenChange={(open) => !open && !resetting && setResetOpen(false)}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>恢复默认下载配置？</AlertDialogTitle>
						<AlertDialogDescription>
							将恢复国内镜像、官方源和所有服务地址，并重新启用官方源备用。已安装的服务不受影响；下次安装或更新时生效。
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={resetting}>取消</AlertDialogCancel>
						<Button type="button" disabled={resetting} onClick={() => void resetSourceSettings()}>
							{resetting ? (
								<Loader2 className="size-4 animate-spin" />
							) : (
								<RotateCcw className="size-4" />
							)}
							恢复默认
						</Button>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</SettingsPanelLayout>
	);
};

const WorkspaceSection: React.FC<{
	workspace?: RuntimeWorkspaceSettings;
	error?: unknown;
	validating: boolean;
	busy: boolean;
	onChoose: () => void;
	onReset: () => void;
	onRetry: () => void;
}> = ({ workspace, error, validating, busy, onChoose, onReset, onRetry }) => {
	const disabled = !workspace?.canChange || validating || busy;
	return (
		<section
			className="rounded-lg border border-border bg-card"
			aria-labelledby="runtime-workspace-heading"
		>
			<header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
				<div>
					<h3 id="runtime-workspace-heading" className="text-sm font-semibold text-foreground">
						安装位置
					</h3>
					<p className="mt-1 text-xs text-muted-foreground">
						本地工具、运行环境以及浏览器或模型资源会安装到这里。
					</p>
				</div>
				{workspace ? (
					<span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
						{workspace.custom ? "自定义位置" : "默认位置"}
					</span>
				) : null}
			</header>
			<div className="space-y-3 px-4 py-4">
				<Label htmlFor="runtime-workspace-path" className="text-xs font-medium">
					本地生成服务存储位置
				</Label>
				<div className="flex flex-wrap items-center gap-2">
					<Input
						id="runtime-workspace-path"
						readOnly
						value={workspace?.path ?? ""}
						placeholder={validating ? "正在读取安装位置" : ""}
						className="h-8 min-w-0 flex-1 basis-64 font-mono text-xs"
					/>
					<Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onChoose}>
						{busy ? <Loader2 className="size-4 animate-spin" /> : <FolderOpen className="size-4" />}
						选择位置
					</Button>
					<Button
						type="button"
						size="sm"
						variant="ghost"
						disabled={disabled || !workspace?.custom}
						onClick={onReset}
					>
						<RotateCcw className="size-4" />
						恢复默认位置
					</Button>
				</div>
				{workspace && !workspace.canChange ? (
					<div
						role="status"
						className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-warning-surface px-3 py-2 text-xs text-warning-foreground"
					>
						<span>{workspace.blockReason ?? "安装位置正在使用中，状态会自动刷新。"}</span>
						<Button type="button" size="sm" variant="ghost" disabled={validating} onClick={onRetry}>
							{validating ? <Loader2 className="size-3.5 animate-spin" /> : null}
							重新检查
						</Button>
					</div>
				) : null}
				{error ? (
					<div
						role="alert"
						className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-error-surface px-3 py-2 text-xs text-error-foreground"
					>
						<span className="flex items-center gap-1">
							<AlertTriangle className="size-3.5" />
							安装位置读取失败：{errorMessage(error, "操作失败，请重试。")}
						</span>
						<Button type="button" size="sm" variant="ghost" disabled={validating} onClick={onRetry}>
							重试
						</Button>
					</div>
				) : null}
			</div>
		</section>
	);
};

const SourceFieldEditor: React.FC<{
	field: RuntimeSourceField;
	value: RuntimeSourceValue | undefined;
	disabled: boolean;
	onChange: (value: RuntimeSourceValue) => void;
}> = ({ field, value, disabled, onChange }) => {
	if (field.type === "url-list") {
		const list = Array.isArray(value) ? value : [];
		return (
			<div className="space-y-2">
				<FieldLabel field={field} />
				<div className="space-y-2">
					{list.map((item, index) => (
						<div key={`${field.id}-${index}`} className="flex flex-wrap items-center gap-2">
							<Input
								aria-label={`${field.label} ${index + 1}`}
								value={item}
								placeholder={field.placeholder ?? "https://"}
								disabled={disabled}
								onChange={(event) => {
									const next = [...list];
									next[index] = event.target.value;
									onChange(next);
								}}
								className="h-8 min-w-0 flex-1 basis-72 font-mono text-xs"
							/>
							<Button
								type="button"
								size="sm"
								variant="ghost"
								aria-label={`上移 ${field.label} ${index + 1}`}
								disabled={disabled || index === 0}
								onClick={() => {
									const next = [...list];
									[next[index - 1], next[index]] = [next[index], next[index - 1]];
									onChange(next);
								}}
							>
								<ArrowUp className="size-4" />
							</Button>
							<Button
								type="button"
								size="sm"
								variant="ghost"
								aria-label={`下移 ${field.label} ${index + 1}`}
								disabled={disabled || index === list.length - 1}
								onClick={() => {
									const next = [...list];
									[next[index + 1], next[index]] = [next[index], next[index + 1]];
									onChange(next);
								}}
							>
								<ArrowDown className="size-4" />
							</Button>
							<Button
								type="button"
								size="sm"
								variant="ghost"
								aria-label={`删除 ${field.label} ${index + 1}`}
								disabled={disabled}
								onClick={() => onChange(list.filter((_, current) => current !== index))}
							>
								<Trash2 className="size-4" />
							</Button>
						</div>
					))}
				</div>
				<Button
					type="button"
					size="sm"
					variant="outline"
					disabled={disabled}
					onClick={() => onChange([...list, ""])}
				>
					<Plus className="size-4" />
					添加地址
				</Button>
			</div>
		);
	}

	if (field.type === "switch") {
		return (
			<div className="flex items-center justify-between gap-4">
				<FieldLabel field={field} />
				<Switch
					aria-label={field.label}
					checked={Boolean(value)}
					disabled={disabled}
					onCheckedChange={(checked) => onChange(checked)}
				/>
			</div>
		);
	}

	if (field.type === "select") {
		return (
			<div className="space-y-1.5">
				<FieldLabel field={field} htmlFor={`runtime-source-${field.id}`} />
				<select
					id={`runtime-source-${field.id}`}
					aria-label={field.label}
					className="h-8 w-full rounded-control border border-input bg-ide-editor px-2 text-xs text-foreground"
					value={typeof value === "string" ? value : ""}
					disabled={disabled}
					onChange={(event) => onChange(event.target.value)}
				>
					<option value="">请选择</option>
					{field.options?.map((option) => (
						<option key={option.value} value={option.value}>
							{option.label}
						</option>
					))}
				</select>
			</div>
		);
	}

	if (field.type === "text" || field.type === "readonly") {
		return (
			<div className="space-y-1.5">
				<FieldLabel field={field} htmlFor={`runtime-source-${field.id}`} />
				<Input
					id={`runtime-source-${field.id}`}
					aria-label={field.label}
					value={typeof value === "string" ? value : ""}
					placeholder={field.placeholder}
					readOnly={field.type === "readonly"}
					disabled={disabled}
					onChange={(event) => onChange(event.target.value)}
					className="h-8 font-mono text-xs"
				/>
			</div>
		);
	}

	return (
		<p role="note" className="text-xs text-warning-foreground">
			当前版本不支持后端下发的控件类型“{field.type}”。
		</p>
	);
};

const FieldLabel: React.FC<{ field: RuntimeSourceField; htmlFor?: string }> = ({
	field,
	htmlFor,
}) => (
	<Label htmlFor={htmlFor} className="text-xs font-medium">
		{field.label}
		{field.required ? <span className="ml-1 text-destructive">*</span> : null}
	</Label>
);
