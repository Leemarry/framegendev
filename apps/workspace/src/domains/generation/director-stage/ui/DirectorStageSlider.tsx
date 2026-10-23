/**
 * 导演台滑杆 —— 面板里所有数值输入的唯一实现。
 *
 * 面板多、参数多，滑杆写法必须统一：标签 + 数值 + 滑轨三件套，
 * 换一处样式就全站一致，不会每个面板各写一套。
 */

import type { Range } from "../spec/types";
import { DirectorNumberInput } from "./DirectorNumberInput";

export interface DirectorStageSliderProps {
	label: string;
	value: number;
	range: Range;
	/** 数值后缀，如 `°`、`m`。 */
	unit?: string;
	/** 数值显示保留几位小数，默认跟随步长。 */
	digits?: number;
	/**
	 * 无障碍名称。面板里同名通道很多（左肩/右肩都有「外展」），
	 * 传入「分组 + 名称」才能被读屏和测试唯一识别。
	 */
	ariaLabel?: string;
	onChange: (value: number) => void;
}

/** 按步长推出合适的小数位，避免 0.30000000000000004 这种显示。 */
const digitsForStep = (step: number): number => {
	if (step >= 1) return 0;
	if (step >= 0.1) return 1;
	if (step >= 0.01) return 2;
	return 3;
};

export const DirectorStageSlider = ({
	label,
	value,
	range,
	unit,
	digits,
	ariaLabel,
	onChange,
}: DirectorStageSliderProps) => {
	const name = ariaLabel ?? label;
	return (
		<div className="ds-range-group">
			<span>{label}</span>
			<div className="ds-range-row">
				<input
					aria-label={name}
					type="range"
					min={range.min}
					max={range.max}
					step={range.step}
					value={value}
					onChange={(event) => onChange(Number(event.target.value))}
				/>
				<DirectorNumberInput
					label={name.endsWith("滑杆") ? name.slice(0, -2) : `${name}数值`}
					value={value}
					range={range}
					digits={digits ?? digitsForStep(range.step)}
					unit={unit}
					onChange={onChange}
				/>
			</div>
		</div>
	);
};
