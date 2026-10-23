import { useRef } from "react";
import type { Range } from "../spec/types";
import { DirectorNumberInput } from "./DirectorNumberInput";

const axes = ["X", "Y", "Z"] as const;

/** 场景和对象共用三轴数值栏，轴名前缀可水平拖动。 */
export const DirectorAxisInput = ({
	label,
	ariaLabel = label,
	values,
	range,
	onChange,
}: {
	label: string;
	ariaLabel?: string;
	values: readonly number[];
	range: Range;
	onChange: (index: 0 | 1 | 2, value: number) => void;
}) => {
	const drag = useRef<{ x: number; value: number } | null>(null);
	return (
		<div className="ds-axis-group">
			<span>{label}</span>
			<div className="ds-axis-row">
				{axes.map((axis, index) => (
					<div className="ds-axis-field" key={axis}>
						<button
							type="button"
							aria-label={`拖动${ariaLabel} ${axis}`}
							onPointerDown={(event) => {
								if (event.button !== 0) return;
								drag.current = { x: event.clientX, value: values[index] ?? 0 };
								event.currentTarget.setPointerCapture(event.pointerId);
							}}
							onPointerMove={(event) => {
								if (!drag.current) return;
								const next =
									drag.current.value + Math.round(event.clientX - drag.current.x) * range.step;
								onChange(
									index as 0 | 1 | 2,
									Math.min(range.max, Math.max(range.min, Number(next.toFixed(4)))),
								);
							}}
							onLostPointerCapture={() => {
								drag.current = null;
							}}
						>
							{axis}
						</button>
						<DirectorNumberInput
							label={`${ariaLabel} ${axis}`}
							value={values[index] ?? 0}
							range={range}
							onChange={(value) => onChange(index as 0 | 1 | 2, value)}
						/>
					</div>
				))}
			</div>
		</div>
	);
};
