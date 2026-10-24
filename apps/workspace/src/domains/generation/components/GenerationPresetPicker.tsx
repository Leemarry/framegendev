import { Check, Play, Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import type { GenerationPresetView } from "@/domains/generation/lib/generation-presets";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { cn } from "@/shared/lib/utils";

interface GenerationPresetPickerProps {
	canSave: boolean;
	disabled?: boolean;
	onApply: (id: string) => void;
	onDelete: (id: string) => void | Promise<void>;
	onSave: (name: string) => void | Promise<void>;
	presets: GenerationPresetView[];
}

/** 模型区右上角的生成预设入口：应用、删除、保存当前模型与参数。 */
export function GenerationPresetPicker({
	canSave,
	disabled,
	onApply,
	onDelete,
	onSave,
	presets,
}: GenerationPresetPickerProps) {
	const [open, setOpen] = useState(false);
	const [name, setName] = useState("");
	const [error, setError] = useState("");
	const [saving, setSaving] = useState(false);

	const save = async () => {
		if (!name.trim() || saving) return;
		setSaving(true);
		try {
			await onSave(name);
			setName("");
			setError("");
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "保存预设失败");
		} finally {
			setSaving(false);
		}
	};

	const remove = async (id: string) => {
		try {
			await onDelete(id);
			setError("");
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "删除预设失败");
		}
	};

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={disabled}
					className="h-8 gap-1.5 px-2 text-xs"
				>
					<Sparkles className="size-3.5" />
					生成预设
				</Button>
			</PopoverTrigger>
			<PopoverContent align="end" className="w-72 p-2">
				<div className="mb-2 flex items-center justify-between gap-2">
					<span className="text-xs font-semibold">生成预设</span>
					<span className="text-2xs text-muted-foreground">{presets.length} 条 · 点 ▶ 应用</span>
				</div>
				<div className="max-h-56 space-y-1 overflow-y-auto">
					{presets.length === 0 ? (
						<p className="rounded-sm bg-muted px-2 py-3 text-xs text-muted-foreground">
							暂无预设。配置好模型与参数后保存一条。
						</p>
					) : (
						presets.map((preset) => (
							<div key={preset.id} className="flex items-center gap-1">
								<div
									className={cn(
										"flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-xs",
										!preset.available && "opacity-50",
									)}
								>
									<Check className="size-3.5 shrink-0 text-primary" />
									<span className="min-w-0 flex-1 truncate">{preset.name}</span>
									{!preset.available ? (
										<span className="shrink-0 text-2xs text-warning-foreground">预设不可用</span>
									) : null}
								</div>
								<button
									type="button"
									aria-label={`应用预设 ${preset.name}`}
									title="应用预设"
									disabled={!preset.available}
									className="flex size-7 shrink-0 items-center justify-center rounded-sm text-primary hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
									onClick={() => {
										setName(preset.name);
										onApply(preset.id);
										setOpen(false);
									}}
								>
									<Play className="size-3.5" />
								</button>
								<button
									type="button"
									aria-label={`删除预设 ${preset.name}`}
									className="flex size-7 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-destructive"
									onClick={() => void remove(preset.id)}
								>
									<Trash2 className="size-3.5" />
								</button>
							</div>
						))
					)}
				</div>
				<div className="mt-2 border-t border-border pt-2">
					<div className="flex items-center gap-1.5">
						<Input
							aria-label="预设名称"
							className="h-8 text-xs"
							placeholder="预设名称"
							value={name}
							onChange={(event) => setName(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === "Enter") {
									event.preventDefault();
									save();
								}
							}}
						/>
						<Button
							type="button"
							size="sm"
							className="h-8 shrink-0 gap-1 px-2 text-xs"
							disabled={!canSave || !name.trim() || saving}
							onClick={() => void save()}
						>
							<Plus className="size-3.5" />
							{saving ? "保存中…" : "保存"}
						</Button>
					</div>
					{error ? (
						<p role="alert" className="mt-1 text-2xs text-error-foreground">
							{error}
						</p>
					) : null}
				</div>
			</PopoverContent>
		</Popover>
	);
}
