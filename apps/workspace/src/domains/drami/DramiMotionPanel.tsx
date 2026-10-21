import { ChevronLeft, ChevronRight, Copy, Pause, Play, Plus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "@/hooks/useToast";
import { SettingsPanelLayout } from "@/domains/settings/components/SettingsPanelLayout";
import { Button } from "@/shared/components/ui/button";
import { Label } from "@/shared/components/ui/label";
import { Switch } from "@/shared/components/ui/switch";
import { cn } from "@/shared/lib/utils";
import { DramiMascot } from "./DramiMascot";
import {
	dramiPoseDescriptions,
	dramiPoseLabels,
	dramiPoses,
	nextDramiPose,
	type DramiPose,
} from "./pose";
import { builtinPets, importPetJson } from "./pets/registry";
import { petExampleJson, petImportSteps, petPackagePrompt } from "./pets/import-guide";
import { useDramiPetStore, useDramiPets } from "./store";

/** 自动轮播节奏，取自官方 AgentCoreMotionPanel。 */
const autoplayIntervalMs = 5200;

const previewSizes = [
	{ className: "size-6", label: "24 px", usage: "小号：面板标题栏" },
	{ className: "size-10", label: "40 px", usage: "中号：空态与侧栏入口" },
	{ className: "size-16", label: "64 px", usage: "大号：折叠胶囊与设置预览" },
] as const;

/**
 * 设置「Drami 动效」页。
 *
 * 左侧预览六种姿态与三档生产尺寸，右侧是姿态序列；下方管理电子小宠物：
 * 默认内置 Nomi 与 Kiki，可以指定主使用的宠物，也可以导入新的宠物包。
 */
export function DramiMotionPanel() {
	const toast = useToast();
	const [pose, setPose] = useState<DramiPose>("working");
	const [autoplay, setAutoplay] = useState(true);
	const [documentHidden, setDocumentHidden] = useState(
		() => typeof document !== "undefined" && document.hidden,
	);
	const [importOpen, setImportOpen] = useState(false);
	const [importText, setImportText] = useState("");
	const [importError, setImportError] = useState("");

	const activePetId = useDramiPetStore((state) => state.activePetId);
	const setActivePet = useDramiPetStore((state) => state.setActivePet);
	const addPet = useDramiPetStore((state) => state.addPet);
	const removePet = useDramiPetStore((state) => state.removePet);
	const { pets, invalidCount } = useDramiPets();
	const activePet = pets.find((pet) => pet.id === activePetId) ?? pets[0];

	useEffect(() => {
		if (typeof document === "undefined") return;
		const update = () => setDocumentHidden(document.hidden);
		document.addEventListener("visibilitychange", update);
		return () => document.removeEventListener("visibilitychange", update);
	}, []);

	useEffect(() => {
		if (!autoplay || documentHidden) return;
		const timer = window.setInterval(
			() => setPose((current) => nextDramiPose(current, 1)),
			autoplayIntervalMs,
		);
		return () => window.clearInterval(timer);
	}, [autoplay, documentHidden]);

	const selectPose = (next: DramiPose) => {
		setAutoplay(false);
		setPose(next);
	};

	const stepPose = (delta: number) => {
		setAutoplay(false);
		setPose((current) => nextDramiPose(current, delta));
	};

	const submitImport = () => {
		const result = importPetJson(importText, pets);
		if (!result.ok) {
			setImportError(result.error);
			return;
		}
		addPet(result.pet);
		setImportText("");
		setImportError("");
		setImportOpen(false);
		toast.success(`已导入 ${result.pet.name}`, {
			description: "已设为当前主使用的电子小宠物。",
		});
	};

	const copyToClipboard = async (text: string, label: string) => {
		try {
			await navigator.clipboard.writeText(text);
			toast.success(`已复制${label}`, { description: "可以直接粘贴给 AI 或贴进导入框。" });
		} catch {
			toast.error("复制失败", { description: "请手动选中文本复制。" });
		}
	};

	return (
		<SettingsPanelLayout
			title="Drami 动效"
			icon={<Sparkles className="size-4" />}
			description="预览全局 Drami 助手的六种姿态动效，并选择主使用的电子小宠物。"
			actions={
				<label className="flex h-8 cursor-pointer items-center gap-2 rounded-md bg-ide-toolbar px-3 text-xs text-foreground hover:bg-ide-list-hover">
					{autoplay ? (
						<Play className="size-3.5 text-muted-foreground" aria-hidden />
					) : (
						<Pause className="size-3.5 text-muted-foreground" aria-hidden />
					)}
					<span>自动播放</span>
					<Switch
						checked={autoplay}
						onCheckedChange={setAutoplay}
						size="sm"
						aria-label="自动播放姿态"
					/>
				</label>
			}
		>
			<div className="grid w-full gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(18rem,0.75fr)] xl:items-start">
				<section
					aria-label="姿态预览"
					className="overflow-hidden rounded-lg border border-border bg-ide-panel shadow-sm"
				>
					<header className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
						<div className="min-w-0 flex-1">
							<p className="text-2xs font-medium tracking-wide text-muted-foreground">当前姿态</p>
							<div
								className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1"
								aria-live="polite"
							>
								<h3 className="text-base font-semibold tracking-tight text-foreground">
									{dramiPoseLabels[pose]}
								</h3>
								<span className="font-mono text-2xs text-muted-foreground">{pose}</span>
								<span className="text-2xs text-muted-foreground">{activePet.name}</span>
							</div>
							<p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
								{dramiPoseDescriptions[pose]}
							</p>
						</div>
						<div className="flex shrink-0 items-center gap-1 rounded-md bg-ide-toolbar p-0.5">
							<Button
								type="button"
								variant="ghost"
								size="icon"
								aria-label="上一个姿态"
								onClick={() => stepPose(-1)}
							>
								<ChevronLeft />
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								aria-label="下一个姿态"
								onClick={() => stepPose(1)}
							>
								<ChevronRight />
							</Button>
						</div>
					</header>

					<div className="flex min-h-64 items-center justify-center bg-ide-editor px-6 py-10">
						<div className="flex size-44 items-center justify-center rounded-full bg-ide-toolbar shadow-sm">
							<DramiMascot className="size-24" pose={pose} petId={activePet.id} />
						</div>
					</div>

					<div className="border-t border-border bg-ide-toolbar px-4 py-3">
						<div className="mb-2 flex items-center justify-between gap-2">
							<h4 className="text-xs font-semibold text-foreground">生产尺寸</h4>
							<span className="text-2xs text-muted-foreground">同一套动效在三处入口复用</span>
						</div>
						<div className="grid gap-2 sm:grid-cols-3">
							{previewSizes.map((size) => (
								<div
									key={size.label}
									className="flex min-h-24 items-center gap-3 rounded-md bg-ide-panel px-3 py-2"
								>
									<div className="flex size-16 shrink-0 items-center justify-center">
										<DramiMascot className={size.className} pose={pose} petId={activePet.id} />
									</div>
									<div className="min-w-0">
										<strong className="text-xs font-semibold text-foreground">{size.label}</strong>
										<p className="mt-1 text-2xs leading-4 text-muted-foreground">{size.usage}</p>
									</div>
								</div>
							))}
						</div>
					</div>
				</section>

				<section
					aria-label="姿态控制"
					className="rounded-lg border border-border bg-ide-panel p-3 shadow-sm"
				>
					<header className="px-1 pb-3">
						<div className="flex items-center justify-between gap-2">
							<h3 className="text-sm font-semibold text-foreground">状态序列</h3>
							<span className="font-mono text-2xs text-muted-foreground">
								{String(dramiPoses.indexOf(pose) + 1).padStart(2, "0")}/
								{String(dramiPoses.length).padStart(2, "0")}
							</span>
						</div>
						<p className="mt-1 text-xs leading-5 text-muted-foreground">
							点击任一姿态手动预览，自动播放会随之暂停。
						</p>
					</header>
					<div className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-1">
						{dramiPoses.map((item, index) => {
							const selected = item === pose;
							return (
								<Button
									key={item}
									type="button"
									variant="ghost"
									aria-pressed={selected}
									onClick={() => selectPose(item)}
									className={cn(
										"h-auto min-h-16 items-start justify-start gap-3 whitespace-normal rounded-md px-3 py-2.5 text-left",
										selected && "bg-ide-list-active text-foreground ring-1 ring-inset ring-ring",
									)}
								>
									<span className="mt-0.5 font-mono text-2xs text-muted-foreground">
										{String(index + 1).padStart(2, "0")}
									</span>
									<span className="min-w-0">
										<span className="block font-semibold">{dramiPoseLabels[item]}</span>
										<span className="mt-0.5 block font-normal leading-4 text-muted-foreground">
											{dramiPoseDescriptions[item]}
										</span>
									</span>
								</Button>
							);
						})}
					</div>
				</section>

				<section
					aria-label="电子小宠物"
					className="rounded-lg border border-border bg-ide-panel p-3 shadow-sm xl:col-span-2"
				>
					<header className="px-1 pb-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<h3 className="text-sm font-semibold text-foreground">电子小宠物</h3>
							<Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
								<Plus />
								导入新宠物
							</Button>
						</div>
						<p className="mt-1 text-xs leading-5 text-muted-foreground">
							选中的宠物会出现在所有 Drami 入口。内置 {builtinPets.length} 只，导入{" "}
							{pets.length - builtinPets.length} 只。
						</p>
					</header>

					{invalidCount > 0 ? (
						<p
							role="status"
							className="mb-2 rounded-md bg-warning-surface px-3 py-2 text-2xs text-warning-foreground"
						>
							有 {invalidCount} 个导入的宠物包无法解析，已跳过显示；原始数据仍保留在本地存储里。
						</p>
					) : null}

					<ul className="grid gap-2 sm:grid-cols-2">
						{pets.map((pet) => {
							const active = pet.id === activePetId;
							const builtin = builtinPets.some((candidate) => candidate.id === pet.id);
							return (
								<li key={pet.id}>
									<div
										className={cn(
											"flex items-center gap-3 rounded-md border px-3 py-2",
											active ? "border-primary bg-ide-list-active" : "border-border bg-ide-toolbar",
										)}
									>
										<DramiMascot className="size-10" paused petId={pet.id} pose={pose} />
										<label className="min-w-0 flex-1 cursor-pointer">
											<input
												className="sr-only"
												type="radio"
												name="drami-pet"
												value={pet.id}
												checked={active}
												onChange={() => setActivePet(pet.id)}
											/>
											<span className="flex items-center gap-2">
												<span className="truncate text-xs font-medium text-foreground">
													{pet.name}
												</span>
												{active ? (
													<span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-2xs text-primary">
														主使用
													</span>
												) : null}
												<span className="shrink-0 text-2xs text-muted-foreground">
													{builtin ? "内置" : "导入"}
												</span>
											</span>
											<span className="mt-1 block truncate text-2xs text-muted-foreground">
												{pet.description ?? "未填写说明"}
											</span>
										</label>
										{builtin ? null : (
											<Button
												size="icon"
												variant="ghost"
												aria-label={`删除 ${pet.name}`}
												onClick={() => removePet(pet.id)}
											>
												<Trash2 />
											</Button>
										)}
									</div>
								</li>
							);
						})}
					</ul>

					{importOpen ? (
						<div className="mt-3 rounded-md border border-border bg-ide-toolbar p-3">
							<Label htmlFor="drami-pet-import" className="text-xs font-medium">
								粘贴宠物包 JSON
							</Label>
							<ol className="mt-2 list-decimal space-y-1 pl-4 text-2xs leading-4 text-muted-foreground">
								{petImportSteps.map((step) => (
									<li key={step}>{step}</li>
								))}
							</ol>
							<div className="mt-2 flex flex-wrap items-center gap-2">
								<Button
									size="sm"
									variant="secondary"
									onClick={() => void copyToClipboard(petPackagePrompt, "提示词")}
								>
									<Copy aria-hidden />
									复制提示词
								</Button>
								<Button
									size="sm"
									variant="ghost"
									onClick={() => void copyToClipboard(petExampleJson, "示例 JSON")}
								>
									<Copy aria-hidden />
									复制示例 JSON
								</Button>
							</div>
							<details className="mt-2 rounded-md border border-border bg-background px-2 py-1.5">
								<summary className="cursor-pointer text-2xs text-muted-foreground">
									查看提示词与示例宠物包
								</summary>
								<pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-all font-mono text-2xs leading-4 text-foreground">
									{petPackagePrompt}
								</pre>
							</details>
							<textarea
								id="drami-pet-import"
								rows={6}
								spellCheck={false}
								placeholder="把宠物包 JSON 粘贴到这里"
								value={importText}
								onChange={(event) => {
									setImportText(event.target.value);
									setImportError("");
								}}
								className="mt-2 w-full resize-y rounded-md border border-input bg-background px-2 py-1.5 font-mono text-2xs text-foreground"
							/>
							{importError ? (
								<p role="alert" className="mt-2 text-2xs text-error-foreground">
									{importError}
								</p>
							) : null}
							<div className="mt-2 flex items-center gap-2">
								<Button size="sm" disabled={!importText.trim()} onClick={submitImport}>
									导入
								</Button>
								<Button
									size="sm"
									variant="ghost"
									onClick={() => {
										setImportOpen(false);
										setImportError("");
									}}
								>
									取消
								</Button>
							</div>
						</div>
					) : null}
				</section>
			</div>
		</SettingsPanelLayout>
	);
}
