import { useId } from "react";
import type { GenerationParam } from "../api/generation";
import { Input } from "@/shared/components/ui/input";

/** Suggestions remain editable when the route does not declare a closed enum. */
export function ParamSuggestionInput({
	param,
	value,
	onChange,
	label = param.label,
	disabled,
	className,
}: {
	param: Pick<GenerationParam, "name" | "label" | "options" | "default">;
	value: unknown;
	onChange: (value: string) => void;
	label?: string;
	disabled?: boolean;
	className?: string;
}) {
	const suggestionsId = useId();
	return (
		<>
			<Input
				aria-label={label}
				list={suggestionsId}
				value={String(value ?? param.default ?? "")}
				disabled={disabled}
				className={className}
				onChange={(event) => onChange(event.target.value)}
			/>
			<datalist id={suggestionsId}>
				{param.options?.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</datalist>
		</>
	);
}
