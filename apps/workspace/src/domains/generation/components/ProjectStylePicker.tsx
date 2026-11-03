import { useState } from "react";
import { CircleHelp, FileText, Palette } from "lucide-react";
import useSWR from "swr";
import type { GenerationProjectStyleSelection } from "@/api/types/generation";
import {
	formatProjectStyleVersion,
	getProjectConfig,
	projectConfigKey,
} from "@/domains/projects/api/projects";
import { ProjectInformationDialog } from "@/domains/projects/components/ProjectInformationDialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/shared/components/ui/select";
import { cn } from "@/shared/lib/utils";

export function ProjectStylePicker({
	projectId,
	value,
	onChange,
	supportsReferences,
	supplements = [],
	onEditorOpenChange,
	compact = false,
}: {
	projectId: string;
	value: GenerationProjectStyleSelection;
	onChange: (value: GenerationProjectStyleSelection) => void;
	supportsReferences: boolean;
	supplements?: { referencePrompt: string }[];
	onEditorOpenChange?: (open: boolean) => void;
	/** 嵌在提示词优化浮窗里时用：去掉分区上下留白，标题降一档。 */
	compact?: boolean;
}) {
	const { data, error } = useSWR(projectConfigKey(projectId), () => getProjectConfig(projectId));
	const [editorOpen, setEditorOpen] = useState(false);
	const versions = data?.styleVersions ?? [];
	const selected =
		value.mode === "resolved"
			? value.snapshot
			: value.mode === "version"
				? versions.find((version) => version.version === value.version)
				: value.mode === "current"
					? versions.at(-1)
					: undefined;
	const duplicate =
		selected?.prompt &&
		supplements.some((entry) => entry.referencePrompt.trim() === selected.prompt.trim());
	const selection = value.mode === "version" ? `version:${value.version}` : value.mode;
	const missingVersion = value.mode === "version" && data && !selected;
	return (
		<section
			aria-label="项目风格设置"
			className={compact ? "grid gap-2" : "grid gap-4 py-4 first:pt-0 last:pb-0"}
		>
			<div className="flex min-w-0 items-center gap-2.5">
				<div className="flex size-5 shrink-0 items-center justify-center text-primary">
					<Palette className="size-4" />
				</div>
				<h3 className={cn("font-semibold text-foreground", compact ? "text-xs" : "text-sm")}>
					项目风格
				</h3>
				<Popover>
					<PopoverTrigger asChild>
						<button
							type="button"
							aria-label="项目风格使用说明"
							title="项目风格使用说明"
							className="inline-flex size-5 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							<CircleHelp className="size-3.5" />
						</button>
					</PopoverTrigger>
					<PopoverContent
						align="start"
						className="w-72 max-w-[calc(100vw-2rem)] space-y-2 text-xs leading-relaxed"
					>
						<p className="font-semibold">项目风格怎么用</p>
						<p>
							在“创建/管理”中填写风格，或从提示词库、参考图反推后保存。保存的版本会出现在下拉列表中。
						</p>
						<p>
							选择“继承当前”会在图片生成时加入最新保存的风格；也可选择旧版本或本次不使用。重生成可沿用原图记录的风格。
						</p>
						<p>
							项目风格用于多张图片共用的画风；追加提示词用于本次的额外要求。两者都会加入生成提示词，请避免重复或冲突。
						</p>
					</PopoverContent>
				</Popover>
				<button
					type="button"
					onClick={() => {
						setEditorOpen(true);
						onEditorOpenChange?.(true);
					}}
					className="ml-auto text-xs text-primary hover:underline"
				>
					{versions.length ? "管理风格" : "创建风格"}
				</button>
			</div>
			{error ? (
				<p role="alert" className="text-xs text-error-foreground">
					项目风格读取失败，生成时会再次检查。
				</p>
			) : null}
			{data && !data.projectStyleSupported ? (
				<p role="alert" className="text-xs text-error-foreground">
					当前后端不支持项目风格，使用风格前请更新并重启后端。
				</p>
			) : null}
			<div className="flex min-w-0 flex-wrap items-center gap-2 py-1.5">
				<span className="shrink-0 pl-1 text-2xs font-semibold text-muted-foreground">风格</span>
				<Select
					value={selection}
					onValueChange={(next) => {
						onChange(
							next.startsWith("version:")
								? { mode: "version", version: next.slice(8), useReference: value.useReference }
								: { mode: next as "current" | "none", useReference: value.useReference },
						);
					}}
				>
					<SelectTrigger
						aria-label="项目风格"
						className="h-[var(--generation-control-height-lg)] w-auto max-w-60 border-0 bg-muted text-2xs font-semibold shadow-none hover:bg-ide-list-hover"
					>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="current">
							继承当前项目风格
							{!data && !error
								? "（读取中）"
								: versions.length
									? `：${versions.at(-1)?.name}`
									: "（未设置）"}
						</SelectItem>
						{missingVersion ? <SelectItem value={selection}>所选风格版本不可用</SelectItem> : null}
						{versions.map((version) => (
							<SelectItem key={version.version} value={`version:${version.version}`}>
								{version.name} · {formatProjectStyleVersion(version.version)}
							</SelectItem>
						))}
						{value.mode === "resolved" ? (
							<SelectItem value="resolved">
								沿用原图风格{selected?.name ? `：${selected.name}` : "（无风格）"}
							</SelectItem>
						) : null}
						<SelectItem value="none">本次不使用项目风格</SelectItem>
					</SelectContent>
				</Select>
				{selected?.prompt ? (
					<Popover>
						<PopoverTrigger asChild>
							<button
								type="button"
								aria-label="查看风格描述"
								title="查看风格描述"
								className="flex size-[var(--generation-control-height)] shrink-0 items-center justify-center rounded-[var(--generation-control-radius)] bg-muted text-muted-foreground hover:bg-ide-list-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								<FileText className="size-4" />
							</button>
						</PopoverTrigger>
						{/* 风格串动辄十几行，320px 宽 + 50vh 高会把段落齐腰切断。
						    加宽到 24rem，标题固定、正文单独滚动，滚到底不会顶着标题走。 */}
						<PopoverContent
							align="start"
							className="w-[24rem] max-w-[calc(100vw-2rem)] p-0 text-xs leading-relaxed"
						>
							<div className="flex max-h-[min(60vh,var(--radix-popover-content-available-height,60vh))] flex-col">
								<div className="flex shrink-0 items-baseline gap-2 border-b border-border px-4 py-2.5">
									<p className="shrink-0 font-semibold text-foreground">风格描述</p>
									{selected.name ? (
										<span className="min-w-0 truncate text-2xs text-muted-foreground">
											{selected.name}
										</span>
									) : null}
								</div>
								<div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3">
									<p className="whitespace-pre-wrap text-muted-foreground">{selected.prompt}</p>
									{supplements.length > 0 ? (
										<div className="space-y-2 border-t border-border pt-3">
											<p className="font-semibold text-foreground">追加提示词</p>
											{supplements.map((entry, index) => (
												<p key={index} className="whitespace-pre-wrap text-muted-foreground">
													{entry.referencePrompt}
												</p>
											))}
										</div>
									) : null}
								</div>
							</div>
						</PopoverContent>
					</Popover>
				) : null}
			</div>
			{missingVersion ? (
				<p role="alert" className="text-xs text-error-foreground">
					所选风格版本不存在，请重新选择。
				</p>
			) : null}
			{selected?.referenceAssetIds?.length ? (
				<label className="flex items-center gap-2 text-xs">
					<input
						type="checkbox"
						checked={value.useReference === true}
						onChange={(event) => onChange({ ...value, useReference: event.target.checked })}
						className="size-4 shrink-0 cursor-pointer rounded-sm border-border accent-primary"
					/>
					使用风格参考图（{selected.referenceAssetIds.length} 张）
					{!supportsReferences ? " · 当前模型未确认支持" : ""}
				</label>
			) : null}
			{duplicate ? (
				<p role="status" className="text-xs text-warning-foreground">
					追加提示词与项目风格完全相同，请检查是否重复。
				</p>
			) : null}
			<ProjectInformationDialog
				projectId={projectId}
				open={editorOpen}
				onOpenChange={(open) => {
					setEditorOpen(open);
					onEditorOpenChange?.(open);
				}}
			/>
		</section>
	);
}
