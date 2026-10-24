import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { DialogDismissButton } from "@/shared/components/ui/dialog-dismiss";
import { confirmDialog } from "@/shared/components/callable/ConfirmDialog";
import {
	customModelKindLabels,
	customProviderError,
	discoverCustomModels,
	emptyCustomModel,
	saveCustomProvider,
	validateCustomProvider,
	type CustomFrameGrid,
	type CustomModel,
	type CustomModelWire,
	type CustomProtocol,
	type CustomProvider,
	type CustomProviderDefinition,
} from "../../api/custom-providers";

export const protocolLabels: Record<CustomProtocol, string> = {
	"openai-completions": "OpenAI Chat Completions",
	"openai-responses": "OpenAI Responses",
	"anthropic-messages": "Anthropic Messages",
	"openai-images": "OpenAI Images",
	"openai-video": "OpenAI Videos（异步任务）",
	"openai-audio": "OpenAI Audio（异步任务）",
	comfyui: "ComfyUI 工作流（本地实例）",
};
const paths: Record<CustomProtocol, string> = {
	"openai-completions": "/chat/completions",
	"openai-responses": "/responses",
	"anthropic-messages": "/messages",
	"openai-images": "/images/generations · /images/edits",
	"openai-video": "/videos · /videos/{id}",
	"openai-audio": "按接口文档填写提交与查询路径",
	comfyui: "/upload/image · /prompt · /history/{id}",
};
const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm";

export function CustomField({ title, children }: { title: string; children: ReactNode }) {
	return (
		<label className="grid min-w-0 gap-1 text-sm">
			<span className="text-muted-foreground">{title}</span>
			{children}
		</label>
	);
}
function Flag({
	label,
	checked,
	onChange,
}: {
	label: string;
	checked: boolean;
	onChange: (value: boolean) => void;
}) {
	return (
		<label className="flex items-center gap-2 text-sm">
			<input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
			{label}
		</label>
	);
}
/**
 * 异步媒体协议（视频/音频）共用的模型字段。
 *
 * 两者只差三件事：音频没有比例与分辨率、不接受参考素材、且没有可以默认的接口布局，
 * 所以提交与查询路径必须自己填。其余字段完全一致，因此共用一份。
 */
/**
 * 逗号分隔的列表字段统一在这里拆：去掉空白、丢掉空项，避免下拉里出现空选项。
 */
const splitList = (value: string) =>
	value
		.split(/[,，]/)
		.map((item) => item.trim())
		.filter(Boolean);

function ModelJSONField({
	model,
	name,
	title,
	patch,
}: {
	model: CustomModel;
	name: "pixels" | "paramCombos";
	title: string;
	patch: (value: Partial<CustomModel>) => void;
}) {
	const [text, setText] = useState(() => (model[name] ? JSON.stringify(model[name], null, 2) : ""));
	const [error, setError] = useState("");
	return (
		<CustomField title={title}>
			<textarea
				aria-label={title}
				className="min-h-20 w-full rounded border border-input bg-background p-2 font-mono text-xs"
				value={text}
				onChange={(event) => {
					const value = event.target.value;
					setText(value);
					try {
						patch({ [name]: value.trim() ? JSON.parse(value) : undefined });
						setError("");
						event.target.setCustomValidity("");
					} catch {
						setError("请输入有效 JSON 后保存");
						event.target.setCustomValidity("请输入有效 JSON 后保存");
					}
				}}
			/>
			{error && <span className="text-xs text-destructive">{error}</span>}
		</CustomField>
	);
}

function VideoCapabilityFields({
	model,
	patch,
}: {
	model: CustomModel;
	patch: (value: Partial<CustomModel>) => void;
}) {
	return (
		<>
			<CustomField title="生成模式（逗号分隔）">
				<Input
					value={model.videoModes?.join(",") ?? ""}
					onChange={(event) => patch({ videoModes: splitList(event.target.value) })}
					placeholder="text,endFrameOptional,startFrameOptional,startEndRequired"
				/>
			</CustomField>
			<p className="text-xs text-muted-foreground">
				text 文生视频；singleImage 单图参考；mixed 多图参考；endFrameOptional
				尾帧可选；startFrameOptional 首帧可选；startEndRequired
				首尾帧必填。首尾帧须由对应协议实现，留空时不推断。
			</p>
			<ModelJSONField
				model={model}
				name="paramCombos"
				title="参数组合限制（JSON，可留空）"
				patch={patch}
			/>
		</>
	);
}

function AsyncMediaFields({
	model,
	patch,
}: {
	model: CustomModel;
	patch: (value: Partial<CustomModel>) => void;
}) {
	const isAudio = model.kind === "audio";
	// 方言字段是嵌套对象，单独合并，避免上层 patch 用旧快照覆盖另一个输入框的改动。
	const patchWire = (next: Partial<CustomModelWire>) => patch({ wire: { ...model.wire, ...next } });
	const listFields: {
		key: "durations" | "ratios" | "resolutions";
		title: string;
		placeholder: string;
	}[] = isAudio
		? [{ key: "durations", title: "时长（秒）", placeholder: "30, 60" }]
		: [
				{ key: "durations", title: "时长（秒）", placeholder: "5, 10, 15" },
				{ key: "ratios", title: "画面比例", placeholder: "16:9, 9:16" },
				{ key: "resolutions", title: "分辨率", placeholder: "720p, 1080p" },
			];
	return (
		<>
			{!isAudio && (
				<CustomField title="最多参考素材数量（0 表示不支持参考资料）">
					<Input
						type="number"
						min={0}
						max={30}
						value={model.maxReferenceImages ?? 0}
						onChange={(e) => patch({ maxReferenceImages: Number(e.target.value) })}
					/>
				</CustomField>
			)}
			<div className={isAudio ? "grid gap-3" : "grid gap-3 md:grid-cols-3"}>
				{listFields.map((field) => (
					<CustomField title={`${field.title}（逗号分隔）`} key={field.key}>
						<Input
							value={model[field.key]?.join(",") ?? ""}
							onChange={(e) =>
								patch({
									[field.key]: splitList(e.target.value),
								})
							}
							placeholder={field.placeholder}
						/>
					</CustomField>
				))}
			</div>
			<div className="grid gap-3 md:grid-cols-3">
				<CustomField title={isAudio ? "提交路径（必填）" : "提交路径"}>
					<Input
						value={model.submitPath ?? ""}
						onChange={(e) => patch({ submitPath: e.target.value })}
						placeholder={isAudio ? "/music/generations" : "/videos"}
					/>
				</CustomField>
				<CustomField title={isAudio ? "查询路径（必填，需含 {id}）" : "查询路径（需含 {id}）"}>
					<Input
						value={model.pollPath ?? ""}
						onChange={(e) => patch({ pollPath: e.target.value })}
						placeholder={isAudio ? "/music/generations/{id}" : "/videos/{id}"}
					/>
				</CustomField>
				<CustomField title="下载路径（可留空）">
					<Input
						value={model.contentPath ?? ""}
						onChange={(e) => patch({ contentPath: e.target.value })}
						placeholder={isAudio ? "/music/generations/{id}/content" : "/videos/{id}/content"}
					/>
				</CustomField>
			</div>
			<p className="text-xs text-muted-foreground">
				{isAudio
					? "音频接口没有统一布局，提交与查询路径需按接口文档填写。任务提交后由后台轮询，生成结果出现在对话里。"
					: "已声明参考素材时，参考图会放进下面「参考图字段」指定的字段（默认 image_urls）。任务提交后由后台轮询，生成结果出现在对话里。"}
			</p>
			{!isAudio && (
				<>
					<div className="grid gap-3 md:grid-cols-4">
						<CustomField title="参考图字段">
							<Input
								value={model.wire?.referenceField ?? ""}
								onChange={(e) => patchWire({ referenceField: e.target.value })}
								placeholder="image_urls"
							/>
						</CustomField>
						<CustomField title="比例字段">
							<Input
								value={model.wire?.ratioField ?? ""}
								onChange={(e) => patchWire({ ratioField: e.target.value })}
								placeholder="aspect_ratio"
							/>
						</CustomField>
						<CustomField title="画质字段">
							<Input
								value={model.wire?.qualityField ?? ""}
								onChange={(e) => patchWire({ qualityField: e.target.value })}
								placeholder="quality"
							/>
						</CustomField>
						<CustomField title="模式字段（可留空）">
							<Input
								value={model.wire?.modeField ?? ""}
								onChange={(e) => patchWire({ modeField: e.target.value })}
								placeholder="mode"
							/>
						</CustomField>
					</div>
					<p className="text-xs text-muted-foreground">
						各家字段名不同，留空即用协议默认。实测：KOKO 用 ratio + images；lingdong 用 ratio +
						images；token6688 用 aspect_ratio + images。填错会导致参考图被上游忽略。
					</p>
				</>
			)}
		</>
	);
}

/**
 * ComfyUI 协议的模型字段。
 *
 * 工作流可以直接粘贴，也可以从「保存（API 格式）」导出的 .json 导入，导入只是省去手工复制。
 * 类型必须选图片或视频：同一个实例的工作流输出的东西不一样，取输出节点时按这个类型挑。
 */
function ComfyUIFields({
	model,
	patch,
}: {
	model: CustomModel;
	patch: (value: Partial<CustomModel>) => void;
}) {
	const [readError, setReadError] = useState("");
	const frameGrid = model.frameGrid ?? { fps: 24, step: 1, offset: 0 };
	const patchFrameGrid = (value: Partial<CustomFrameGrid>) =>
		patch({ frameGrid: { ...frameGrid, ...value } });
	const listFields = [
		{ key: "durations" as const, title: "时长（秒）", placeholder: "4, 5, 6" },
		{ key: "ratios" as const, title: "画面比例", placeholder: "16:9, 9:16" },
		{ key: "resolutions" as const, title: "分辨率", placeholder: "0.2MP, 768p" },
	];
	return (
		<>
			<div className="grid gap-3 md:grid-cols-2">
				<CustomField title="产物类型">
					<select
						className={selectClass}
						aria-label="产物类型"
						value={model.kind}
						onChange={(e) =>
							patch({
								kind: e.target.value === "image" ? "image" : "video",
								generation: true,
								editing: false,
							})
						}
					>
						<option value="video">视频</option>
						<option value="image">图片</option>
					</select>
				</CustomField>
				<CustomField title="最多参考图片数量（需绑定工作流图片输入）">
					<Input
						type="number"
						min={0}
						max={30}
						value={model.maxReferenceImages ?? 0}
						onChange={(e) => patch({ maxReferenceImages: Number(e.target.value) })}
					/>
				</CustomField>
			</div>
			<div className="grid gap-3 md:grid-cols-3">
				{listFields.map((field) => (
					<CustomField
						title={`${field.title}（逗号分隔；分辨率和比例留空时从像素表生成）`}
						key={field.key}
					>
						<Input
							aria-label={field.title}
							value={model[field.key]?.join(",") ?? ""}
							onChange={(e) => patch({ [field.key]: splitList(e.target.value) })}
							placeholder={field.placeholder}
						/>
					</CustomField>
				))}
			</div>
			<div className="grid gap-3 md:grid-cols-3">
				<CustomField title="帧数网格 fps">
					<Input
						aria-label="帧数网格 fps"
						type="number"
						step="any"
						value={frameGrid.fps}
						onChange={(e) => patchFrameGrid({ fps: Number(e.target.value) })}
					/>
				</CustomField>
				<CustomField title="帧数网格 step">
					<Input
						aria-label="帧数网格 step"
						type="number"
						value={frameGrid.step}
						onChange={(e) => patchFrameGrid({ step: Number(e.target.value) })}
					/>
				</CustomField>
				<CustomField title="帧数网格 offset">
					<Input
						aria-label="帧数网格 offset"
						type="number"
						value={frameGrid.offset}
						onChange={(e) => patchFrameGrid({ offset: Number(e.target.value) })}
					/>
				</CustomField>
			</div>
			<ModelJSONField model={model} name="pixels" title="分辨率像素表" patch={patch} />
			<CustomField title="工作流 JSON（保存时用「API 格式」导出）">
				<textarea
					aria-label="工作流 JSON"
					className="min-h-40 w-full rounded border border-input bg-background p-2 font-mono text-xs"
					placeholder='{"3":{"class_type":"KSampler","inputs":{"seed":{{seed}},"text":"{{prompt}}"}}}'
					value={model.workflow ?? ""}
					onChange={(e) => patch({ workflow: e.target.value })}
				/>
			</CustomField>
			<div className="flex flex-wrap items-center gap-2">
				<label className="cursor-pointer text-xs text-muted-foreground underline">
					从 .json 文件导入
					<input
						type="file"
						accept=".json,application/json"
						className="sr-only"
						aria-label="导入工作流文件"
						onChange={(e) => {
							const file = e.target.files?.[0];
							if (!file) return;
							setReadError("");
							void file
								.text()
								.then((text) => patch({ workflow: text }))
								.catch(() => setReadError("读取文件失败，请改为直接粘贴"));
						}}
					/>
				</label>
				{readError && <span className="text-xs text-destructive">{readError}</span>}
			</div>
			<p className="text-xs text-muted-foreground">
				提交时替换这些占位符：文本占位符写在引号内（{'"{{prompt}}"'}），数字占位符单独写（
				{"{{seed}}"}）。参考图上传后按顺序填进 {"{{image}}"}（第一张）和 {"{{image_1}}"}
				…，实例地址填在基础地址。
			</p>
		</>
	);
}

export function CustomDialogShell({
	title,
	onClose,
	children,
	busy = false,
}: {
	title: string;
	onClose: () => void;
	children: ReactNode;
	busy?: boolean;
}) {
	return (
		<Dialog.Root
			open
			onOpenChange={(open) => {
				if (!open && !busy) onClose();
			}}
		>
			<Dialog.Portal>
				<Dialog.Overlay className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm" />
				<Dialog.Content
					aria-describedby={undefined}
					className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-border bg-background p-5 shadow-xl"
				>
					<Dialog.Title className="mb-4 pr-8 text-lg font-semibold">{title}</Dialog.Title>
					{!busy && (
						<DialogDismissButton
							aria-label="关闭"
							className="absolute right-3 top-3"
							variant="ghost"
							size="sm"
							onClick={onClose}
						>
							×
						</DialogDismissButton>
					)}
					{children}
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	);
}

function ModelFields({
	model,
	index,
	baseURL,
	invalid,
	update,
	remove,
}: {
	model: CustomModel;
	index: number;
	baseURL: string;
	invalid: boolean;
	update: (model: CustomModel) => void;
	remove: () => void;
}) {
	const patch = (value: Partial<CustomModel>) => update({ ...model, ...value });
	return (
		<fieldset className="min-w-0 space-y-3 rounded-md border border-border p-3">
			<legend className="px-1 text-sm">模型 {index + 1}</legend>
			<div className="grid gap-3 md:grid-cols-2">
				<CustomField title="模型 ID">
					<Input
						data-model-id-index={index}
						aria-invalid={invalid || undefined}
						value={model.id}
						onChange={(e) => patch({ id: e.target.value })}
						placeholder="上游实际模型 ID"
					/>
				</CustomField>
				<CustomField title="显示名称">
					<Input value={model.name} onChange={(e) => patch({ name: e.target.value })} />
				</CustomField>
				<CustomField title="模型协议">
					<select
						className={selectClass}
						value={model.protocol}
						onChange={(e) => {
							const protocol = e.target.value as CustomProtocol;
							update({ ...emptyCustomModel(protocol), id: model.id, name: model.name });
						}}
					>
						{Object.entries(protocolLabels).map(([value, label]) => (
							<option key={value} value={value}>
								{label}
							</option>
						))}
					</select>
				</CustomField>
			</div>
			<p className="break-all text-xs text-muted-foreground">
				请求地址：{baseURL.replace(/\/+$/, "") || "API Base URL"}
				{paths[model.protocol]}
			</p>
			{model.kind === "text" ? (
				<>
					<div className="flex flex-wrap gap-4">
						<Flag
							label="流式输出"
							checked={model.streaming}
							onChange={(streaming) => patch({ streaming })}
						/>
						<Flag label="工具调用" checked={model.tools} onChange={(tools) => patch({ tools })} />
						<Flag
							label="图片输入"
							checked={model.vision}
							onChange={(vision) => patch({ vision })}
						/>
					</div>
					<div className="grid gap-3 md:grid-cols-2">
						<CustomField title="上下文长度（可选）">
							<Input
								type="number"
								min={1}
								value={model.contextWindow || ""}
								onChange={(e) => patch({ contextWindow: Number(e.target.value) || undefined })}
							/>
						</CustomField>
						<CustomField title="最大输出 token（可选）">
							<Input
								type="number"
								min={1}
								value={model.maxOutputTokens || ""}
								onChange={(e) => patch({ maxOutputTokens: Number(e.target.value) || undefined })}
							/>
						</CustomField>
					</div>
				</>
			) : model.protocol === "comfyui" ? (
				<ComfyUIFields model={model} patch={patch} />
			) : model.kind === "video" || model.kind === "audio" ? (
				<AsyncMediaFields model={model} patch={patch} />
			) : (
				<>
					<div className="flex flex-wrap gap-4">
						<Flag
							label="文生图"
							checked={model.generation}
							onChange={(generation) => patch({ generation })}
						/>
						<Flag
							label="图片编辑"
							checked={model.editing}
							onChange={(editing) =>
								patch({ editing, maxReferenceImages: editing ? model.maxReferenceImages || 1 : 0 })
							}
						/>
					</div>
					{model.editing && (
						<CustomField title="最多参考图数量">
							<Input
								type="number"
								min={1}
								max={16}
								value={model.maxReferenceImages || 1}
								onChange={(e) => patch({ maxReferenceImages: Number(e.target.value) })}
							/>
						</CustomField>
					)}
					<div className="grid gap-3 md:grid-cols-3">
						{(
							[
								["sizes", "尺寸"],
								["qualities", "质量"],
								["outputFormats", "输出格式"],
							] as const
						).map(([key, title]) => (
							<CustomField title={`${title}（逗号分隔）`} key={key}>
								<Input
									value={model[key]?.join(",") ?? ""}
									onChange={(e) =>
										patch({
											[key]: e.target.value.split(/[,，]/),
										})
									}
									placeholder={key === "outputFormats" ? "png, jpeg, webp" : "按接口文档填写"}
								/>
							</CustomField>
						))}
					</div>
				</>
			)}
			{model.kind === "video" && <VideoCapabilityFields model={model} patch={patch} />}
			<Button type="button" variant="ghost" size="sm" onClick={remove}>
				移除此模型
			</Button>
		</fieldset>
	);
}

export function CustomProviderDialog({
	provider,
	existing,
	onClose,
	onSaved,
}: {
	provider?: CustomProvider;
	existing: CustomProvider[];
	onClose: () => void;
	onSaved: () => Promise<void>;
}) {
	const [target, setTarget] = useState(provider);
	const [draft, setDraft] = useState<CustomProviderDefinition>(() =>
		structuredClone(
			provider?.definition ?? {
				schemaVersion: 1,
				id: "",
				name: "",
				baseURL: "",
				enabled: true,
				models: [],
			},
		),
	);
	const [key, setKey] = useState("");
	const [tab, setTab] = useState<"manual" | "import">("manual");
	const [source, setSource] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const [discovering, setDiscovering] = useState(false);
	const [protocol, setProtocol] = useState<CustomProtocol>("openai-completions");
	const [discovered, setDiscovered] = useState<
		{ id: string; name: string; kind?: CustomModel["kind"] }[]
	>([]);
	const [selected, setSelected] = useState<string[]>([]);
	// 候选列表的搜索词。聚合平台一次能返回上百个模型，没有筛选只能靠滚动找。
	const [query, setQuery] = useState("");
	const [invalidModelIndex, setInvalidModelIndex] = useState<number>();
	const formRef = useRef<HTMLFormElement>(null);
	const request = useRef<AbortController | null>(null);
	useEffect(() => () => request.current?.abort(), []);
	useEffect(() => {
		request.current?.abort();
		setDiscovered([]);
		setSelected([]);
	}, [draft.baseURL, key, protocol]);
	const patch = (value: Partial<CustomProviderDefinition>) =>
		setDraft((current) => ({ ...current, ...value }));
	const importSource = async (text: string) => {
		setBusy(true);
		setError("");
		try {
			if (new Blob([text]).size > 1024 * 1024) throw new Error("配置文件不能超过 1 MB");
			const validated = await validateCustomProvider(JSON.parse(text));
			const match = existing.find((item) => item.definition.id === validated.id);
			if (
				match &&
				!(await confirmDialog({
					title: "更新已有供应商",
					description: `将用导入配置更新「${match.definition.name}」，保留已保存的密钥。`,
					confirmLabel: "载入更新配置",
				}))
			)
				return;
			setTarget(match);
			setDraft(validated);
			setKey("");
			setTab("manual");
		} catch (err) {
			setError(customProviderError(err));
		} finally {
			setBusy(false);
		}
	};
	const discover = async () => {
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		setDiscovering(true);
		setError("");
		try {
			const result = await discoverCustomModels(
				{
					baseURL: draft.baseURL,
					protocol,
					apiKey: key || undefined,
					providerId: target?.definition.id,
					revision: target?.revision,
				},
				controller.signal,
			);
			if (!controller.signal.aborted) {
				setDiscovered(result.models);
				// 重新获取列表必须清空勾选：沿用上一轮的勾选会让用户以为新列表已被选中，
				// 一旦保存就把没确认过的模型写进配置。这里不做“记忆上次选择”。
				setSelected([]);
				setQuery("");
				if (!result.models.length) setError("未返回模型，可手动添加。");
			}
		} catch (err) {
			if (!controller.signal.aborted) setError(customProviderError(err));
		} finally {
			if (request.current === controller) setDiscovering(false);
		}
	};
	// 候选列表的可见子集：按 ID 或显示名匹配搜索词。
	// 聚合平台一次能返回上百个模型，没有筛选只能靠滚动翻找。
	const normalizedQuery = query.trim().toLowerCase();
	const visibleDiscovered = normalizedQuery
		? discovered.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(normalizedQuery))
		: discovered;
	const filtering = normalizedQuery.length > 0;
	const save = async () => {
		setInvalidModelIndex(undefined);
		if (selected.length) {
			setError("还有勾选的模型未添加，请先点击「添加所选模型」，再保存配置。");
			return;
		}
		if (!draft.models.length) {
			setError("请从获取的列表中勾选并添加模型，或点击「手动添加模型」。");
			return;
		}
		const invalidIndex = draft.models.findIndex(
			(m) =>
				!m.id.trim() ||
				m.id !== m.id.trim() ||
				new TextEncoder().encode(m.id).length > 200 ||
				/[\r\n]/.test(m.id),
		);
		if (invalidIndex >= 0) {
			setError(
				`模型 ${invalidIndex + 1} 的模型 ID 无效：请填写上游实际模型 ID，不能有首尾空格、换行或超过 200 字节；不需要的行可点击「移除此模型」。`,
			);
			setInvalidModelIndex(invalidIndex);
			formRef.current
				?.querySelector<HTMLInputElement>(`[data-model-id-index="${invalidIndex}"]`)
				?.focus();
			return;
		}
		setBusy(true);
		setError("");
		request.current?.abort();
		try {
			await saveCustomProvider(
				{
					definition: {
						...draft,
						models: draft.models.map((m) => ({
							...m,
							name: m.name || m.id,
							sizes: m.sizes?.map((v) => v.trim()).filter(Boolean),
							qualities: m.qualities?.map((v) => v.trim()).filter(Boolean),
							outputFormats: m.outputFormats?.map((v) => v.trim()).filter(Boolean),
							durations: m.durations?.map((v) => v.trim()).filter(Boolean),
							ratios: m.ratios?.map((v) => v.trim()).filter(Boolean),
							resolutions: m.resolutions?.map((v) => v.trim()).filter(Boolean),
							submitPath: m.submitPath?.trim() || undefined,
							pollPath: m.pollPath?.trim() || undefined,
							contentPath: m.contentPath?.trim() || undefined,
							workflow: m.workflow?.trim() || undefined,
						})),
					},
					revision: target?.revision,
					apiKey: key || undefined,
				},
				target?.definition.id,
			);
			await onSaved();
			onClose();
		} catch (err) {
			setError(customProviderError(err));
		} finally {
			setBusy(false);
		}
	};
	return (
		<CustomDialogShell
			title={target ? "配置自定义供应商" : "添加自定义供应商"}
			onClose={onClose}
			busy={busy}
		>
			<div className="mb-4 flex gap-2">
				<Button
					variant={tab === "manual" ? "default" : "outline"}
					disabled={busy}
					onClick={() => setTab("manual")}
				>
					手动配置
				</Button>
				<Button
					variant={tab === "import" ? "default" : "outline"}
					disabled={busy}
					onClick={() => setTab("import")}
				>
					导入配置
				</Button>
			</div>
			{error && (
				<p
					role="alert"
					className="mb-3 break-words rounded border border-error bg-error-surface p-3 text-sm text-error-foreground"
				>
					{error}
				</p>
			)}
			{tab === "import" ? (
				<div className="space-y-3">
					<p className="text-sm text-muted-foreground">
						导入 .provider.json，检查配置后再保存。文件不应包含 API Key。
					</p>
					<Input
						aria-label="选择配置文件"
						type="file"
						accept=".json,application/json"
						disabled={busy}
						onChange={async (e) => {
							const file = e.target.files?.[0];
							if (!file) return;
							if (file.size > 1024 * 1024) {
								setError("配置文件不能超过 1 MB");
								return;
							}
							try {
								const text = await file.text();
								setSource(text);
								await importSource(text);
							} catch (err) {
								setError(customProviderError(err));
							}
						}}
					/>
					<textarea
						aria-label="配置 JSON"
						className="min-h-56 w-full rounded border border-input bg-background p-2 font-mono text-sm"
						value={source}
						onChange={(e) => setSource(e.target.value)}
					/>
					<Button disabled={busy || !source.trim()} onClick={() => void importSource(source)}>
						校验并载入表单
					</Button>
				</div>
			) : (
				<form
					ref={formRef}
					className="space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						void save();
					}}
				>
					<fieldset disabled={busy} className="min-w-0 space-y-4">
						<div className="grid gap-3 md:grid-cols-2">
							<CustomField title="供应商名称">
								<Input
									required
									value={draft.name}
									onChange={(e) => patch({ name: e.target.value })}
								/>
							</CustomField>
							<CustomField title="供应商 ID">
								<Input
									required
									pattern="[a-z][a-z0-9_-]{0,63}"
									disabled={!!target}
									value={draft.id}
									onChange={(e) => patch({ id: e.target.value })}
									placeholder="例如 my-provider"
								/>
							</CustomField>
						</div>
						<CustomField title="API Base URL">
							<Input
								required
								type="url"
								value={draft.baseURL}
								onChange={(e) => patch({ baseURL: e.target.value })}
								placeholder="https://example.com/v1"
							/>
						</CustomField>
						<CustomField
							title={target?.configured ? "替换 API Key（留空保留已保存密钥）" : "API Key"}
						>
							<Input
								type="password"
								autoComplete="new-password"
								value={key}
								onChange={(e) => setKey(e.target.value)}
								placeholder={target?.masked || "仅保存到本地凭据存储"}
							/>
						</CustomField>
						<Flag
							label="启用供应商"
							checked={draft.enabled}
							onChange={(enabled) => patch({ enabled })}
						/>
						<div className="flex flex-wrap items-center gap-2">
							<select
								aria-label="获取模型使用的协议"
								className={`${selectClass} md:w-auto`}
								value={protocol}
								onChange={(e) => setProtocol(e.target.value as CustomProtocol)}
							>
								{Object.entries(protocolLabels).map(([value, label]) => (
									<option key={value} value={value}>
										{label}
									</option>
								))}
							</select>
							<Button
								type="button"
								variant="outline"
								disabled={discovering || !draft.baseURL}
								onClick={() => void discover()}
							>
								{discovering ? "正在获取…" : "获取模型列表"}
							</Button>
							<Button
								type="button"
								variant="outline"
								onClick={() => patch({ models: [...draft.models, emptyCustomModel(protocol)] })}
							>
								手动添加模型
							</Button>
						</div>
						{discovered.length > 0 && (
							<div className="space-y-2 rounded border border-border p-3">
								<div className="flex flex-wrap items-center justify-between gap-2 text-sm">
									<span>
										已获取 {discovered.length} 个候选模型，已选 {selected.length} 个
									</span>
									<div className="flex gap-1">
										<Button
											type="button"
											size="sm"
											variant="ghost"
											onClick={() =>
												setSelected((current) => [
													...current,
													...visibleDiscovered
														.map((m) => m.id)
														.filter((id) => !current.includes(id)),
												])
											}
										>
											{filtering ? "全选筛出的" : "全选"}
										</Button>
										<Button type="button" size="sm" variant="ghost" onClick={() => setSelected([])}>
											清空
										</Button>
									</div>
								</div>
								<p className="text-xs text-muted-foreground">
									请勾选后点击「添加所选模型」，获取列表不会自动添加。所选协议将用于新增模型；获取列表不代表支持该协议或能力。
								</p>
								<Input
									aria-label="搜索候选模型"
									className="h-8 text-sm"
									placeholder="搜索模型名称或 ID"
									value={query}
									onChange={(event) => setQuery(event.target.value)}
								/>
								<div className="max-h-44 space-y-2 overflow-auto">
									{visibleDiscovered.map((m) => (
										<Flag
											key={m.id}
											label={m.kind ? `${m.name} · ${customModelKindLabels[m.kind]}` : m.name}
											checked={selected.includes(m.id)}
											onChange={(checked) =>
												setSelected((current) =>
													checked ? [...current, m.id] : current.filter((id) => id !== m.id),
												)
											}
										/>
									))}
									{!visibleDiscovered.length && (
										<p className="text-sm text-muted-foreground">
											没有匹配「{query.trim()}」的模型。
										</p>
									)}
								</div>
								<Button
									type="button"
									size="sm"
									disabled={!selected.length}
									onClick={() => {
										const additions = discovered
											.filter(
												(m) =>
													selected.includes(m.id) &&
													!draft.models.some(
														(existingModel) =>
															existingModel.id === m.id && existingModel.protocol === protocol,
													),
											)
											// kind 由所选协议决定（见 protocolKinds），这里剥掉上游推断值，
											// 避免出现「协议是图片、种类是视频」的自相矛盾模型。
											.map(({ id, name }) => ({ ...emptyCustomModel(protocol), id, name }));
										patch({
											models: [...draft.models, ...additions],
										});
										setDiscovered([]);
										setSelected([]);
										setQuery("");
										setError("");
									}}
								>
									添加所选模型
								</Button>
							</div>
						)}
						<p className="text-sm" role="status">
							已添加 {draft.models.length} 个模型
						</p>
						{!draft.models.length && (
							<p className="text-sm text-muted-foreground">
								尚未添加模型。请从获取的列表中勾选并添加，或点击「手动添加模型」。
							</p>
						)}
						{draft.models.map((model, index) => (
							<ModelFields
								key={`${index}-${model.protocol}`}
								model={model}
								index={index}
								invalid={invalidModelIndex === index}
								baseURL={draft.baseURL}
								update={(value) =>
									patch({ models: draft.models.map((m, i) => (i === index ? value : m)) })
								}
								remove={() => patch({ models: draft.models.filter((_, i) => i !== index) })}
							/>
						))}
						<p className="text-xs text-muted-foreground">
							配置保存后可在对应模型选择器中使用。保存不会发起生成，也不代表调用测试通过。
						</p>
					</fieldset>
					<div className="flex justify-end gap-2">
						<Button type="button" variant="outline" disabled={busy} onClick={onClose}>
							取消
						</Button>
						<Button type="submit" disabled={busy || !draft.models.length}>
							{busy ? "保存中…" : "保存配置"}
						</Button>
					</div>
				</form>
			)}
		</CustomDialogShell>
	);
}
