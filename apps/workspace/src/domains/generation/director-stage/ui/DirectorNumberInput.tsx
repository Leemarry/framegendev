import { useState } from "react";
import type { Range } from "../spec/types";

/** 保留输入中的空值/负号；只有有效数字才交给已有 state operations。 */
export const DirectorNumberInput = ({
	label,
	value,
	range,
	digits,
	unit,
	onChange,
}: {
	label: string;
	value: number;
	range: Range;
	digits?: number;
	unit?: string;
	onChange: (value: number) => void;
}) => {
	const [draft, setDraft] = useState<string | null>(null);
	return (
		<input
			type="number"
			aria-label={label}
			title={unit ? `${label} (${unit})` : label}
			min={range.min}
			max={range.max}
			step={range.step}
			value={draft ?? (digits === undefined ? value : value.toFixed(digits))}
			onChange={(event) => {
				setDraft(event.target.value);
				const next = event.target.valueAsNumber;
				if (Number.isFinite(next)) onChange(Math.min(range.max, Math.max(range.min, next)));
			}}
			onBlur={() => setDraft(null)}
			onKeyDown={(event) => {
				if (event.key === "Enter") event.currentTarget.blur();
			}}
		/>
	);
};
