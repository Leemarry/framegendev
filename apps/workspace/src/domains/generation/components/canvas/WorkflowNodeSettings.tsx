import useSWR from "swr";
import {
	generationModelsKey,
	getGenerationModels,
	type GenerationKind,
} from "../../api/generation";
import { getNodeCapability } from "../../lib/workflow-node-capabilities";
import type { WorkflowNode } from "../../lib/workflow-schema-v4";
import {
	GenerationModelSelect,
	generationModelOptions,
	type GenerationModelOption,
} from "../GenerationModelSelect";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { ParamSuggestionInput } from "../ParamSuggestionInput";

type Config = NonNullable<WorkflowNode["data"]["config"]>;
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-foreground";

/** 选中模型时重置参数：模型换了，旧参数名可能不再存在。 */
export const configWithModel = (config: Config, option: GenerationModelOption): Config => ({
	...config,
	modelId: option.id,
	params: Object.fromEntries(
		option.params
			.filter((param) => param.default !== undefined)
			.map((param) => [param.name, param.default]),
	),
});

/**
 * 只渲染模型参数，不含模型选择。
 *
 * 画布节点的提示词面板把模型选择放进了底部工具条（与官方一致），
 * 参数列表仍复用这里，避免第三份参数渲染逻辑。
 */
export function WorkflowNodeParamFields({
	kind,
	config,
	onChange,
	exclude,
}: {
	kind?: GenerationKind;
	config: Config;
	onChange: (config: Config) => void;
	/** 由专属面板接管的参数名，这里不再重复渲染。 */
	exclude?: readonly string[];
}) {
	const catalog = useSWR(kind ? generationModelsKey : null, getGenerationModels);
	const options = kind ? generationModelOptions(catalog.data, kind) : [];
	const selected = options.find((option) => option.id === config.modelId);
	const excluded = new Set(exclude ?? []);
	const setParam = (name: string, value: unknown) =>
		onChange({ ...config, params: { ...config.params, [name]: value } });

	if (!kind || !selected) return null;

	return (
		<>
			{selected.params
				.filter((param) => !excluded.has(param.name))
				.map((param) => {
					const value = config.params?.[param.name] ?? param.default ?? "";
					return (
						<label key={param.name} className="block space-y-1 text-xs text-muted-foreground">
							{param.label}
							{param.required ? " *" : ""}
							{param.type === "select" && param.allowCustom ? (
								<ParamSuggestionInput
									param={param}
									value={value}
									onChange={(next) => setParam(param.name, next)}
								/>
							) : param.options?.length ? (
								<select
									aria-label={param.label}
									className={selectClass}
									value={String(value)}
									onChange={(event) => setParam(param.name, event.target.value)}
								>
									<option value="">请选择</option>
									{param.options.map((option) => (
										<option key={option.value} value={option.value}>
											{option.label}
										</option>
									))}
								</select>
							) : param.type === "boolean" ? (
								<input
									type="checkbox"
									className="ml-2 accent-primary"
									checked={value === true}
									onChange={(event) => setParam(param.name, event.target.checked)}
								/>
							) : (
								<Input
									type={
										["number", "integer", "int", "float"].includes(param.type) ? "number" : "text"
									}
									min={param.min}
									max={param.max}
									step={["integer", "int"].includes(param.type) ? 1 : "any"}
									value={String(value)}
									onChange={(event) => {
										const input = event.target;
										if (input.type === "number" && input.value !== "") {
											if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) return;
											setParam(param.name, input.valueAsNumber);
										} else setParam(param.name, input.value);
									}}
								/>
							)}
							{param.help && <span className="block">{param.help}</span>}
						</label>
					);
				})}
		</>
	);
}

/**
 * 通用参数面板：模型选择 + 参数列表。
 *
 * 节点对应的生成种类、以及由专属面板接管的参数名，都从能力表
 * `workflow-node-capabilities.ts` 读取，这里不再判断节点类型。
 */
export function WorkflowNodeSettings({
	type,
	config,
	onChange,
}: {
	type: string;
	config: Config;
	onChange: (config: Config) => void;
}) {
	const catalog = useSWR(generationModelsKey, getGenerationModels);
	const capability = getNodeCapability(type);
	const kind = capability.settingsKind;
	const options = kind ? generationModelOptions(catalog.data, kind) : [];
	const available = options.some((option) => !option.unavailableReason);

	return (
		<>
			<label className="block space-y-1 text-xs text-muted-foreground">
				生成模型
				<GenerationModelSelect
					kind={kind ?? "image"}
					value={config.modelId}
					disabled={!kind}
					className="h-9 w-full max-w-none justify-between rounded-md border border-input bg-background px-2 text-foreground"
					ariaLabel="生成模型"
					onChange={(option) => onChange(configWithModel(config, option))}
				/>
			</label>
			{catalog.error && (
				<p role="alert" className="text-xs text-error-foreground">
					模型加载失败
					<Button variant="ghost" size="sm" onClick={() => void catalog.mutate()}>
						重试
					</Button>
				</p>
			)}
			{!catalog.isLoading && !catalog.error && !available && (
				<p className="text-xs text-muted-foreground">暂无可用模型，请先在生成设置中配置模型。</p>
			)}
			<WorkflowNodeParamFields
				kind={kind}
				config={config}
				onChange={onChange}
				exclude={capability.panelOwnedParams}
			/>
		</>
	);
}
