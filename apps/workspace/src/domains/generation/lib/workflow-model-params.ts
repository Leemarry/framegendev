import type { GenerationParam, GenerationRoute } from "../api/generation";

export type WorkflowParamRoute = Pick<GenerationRoute, "params" | "paramCombos">;

/** Resolve selections in dependency order. The controls and request builder use
 * the same result, including defaults and invalid values from older configs. */
export function resolveWorkflowModelParams(
	route: WorkflowParamRoute | undefined,
	values: Record<string, unknown>,
) {
	const params: Record<string, unknown> = {};
	const options: Record<string, NonNullable<GenerationParam["options"]>> = {};
	const priority = ["duration", "resolution", "aspectRatio", "ratio"];
	const specs = [...(route?.params ?? [])].sort((a, b) => {
		const rank = (name: string) => {
			const index = priority.indexOf(name);
			return index < 0 ? priority.length : index;
		};
		return rank(a.name) - rank(b.name);
	});
	for (const spec of specs) {
		if (spec.options?.length) {
			const allowedByCombos = (value: string) =>
				(route?.paramCombos ?? []).every((combo) => {
					if (!combo.params.includes(spec.name)) return true;
					return combo.allowed.some((row) =>
						combo.params.every((name, index) =>
							name === spec.name
								? row[index] === value
								: params[name] === undefined || row[index] === String(params[name]),
						),
					);
				});
			const allowed = spec.options.filter((option) => allowedByCombos(option.value));
			options[spec.name] = allowed;
			const candidates = [values[spec.name], spec.default, allowed[0]?.value];
			const selected = candidates.find(
				(value) =>
					value !== undefined &&
					value !== null &&
					String(value).trim() !== "" &&
					(spec.allowCustom
						? allowedByCombos(String(value))
						: allowed.some((option) => option.value === String(value))),
			);
			if (selected !== undefined) params[spec.name] = String(selected);
		} else {
			const value = values[spec.name] ?? spec.default;
			if (value !== undefined) params[spec.name] = value;
		}
	}
	return { params, options };
}
