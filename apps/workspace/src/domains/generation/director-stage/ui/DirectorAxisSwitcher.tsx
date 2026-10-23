/**
 * 六向坐标切换 —— 上游视口左上/右上角的那排轴向按钮。
 *
 * 只做一件事：把「点哪个轴、正还是反」翻译成视口句柄调用。
 * 相机怎么摆、距离怎么保持都归 `DirectorStageViewport` 管，这里不碰 three.js。
 */

export type AxisViewAxis = "x" | "y" | "z";

export interface DirectorAxisSwitcherProps {
	onSelect: (axis: AxisViewAxis, sign: 1 | -1) => void;
}

const axes: readonly { axis: AxisViewAxis; label: string }[] = [
	{ axis: "x", label: "X" },
	{ axis: "y", label: "Y" },
	{ axis: "z", label: "Z" },
];

export const DirectorAxisSwitcher = ({ onSelect }: DirectorAxisSwitcherProps) => (
	<div className="ds-axis-switcher" role="group" aria-label="坐标轴视角">
		{axes.map((item) => (
			<div key={item.axis} className="contents">
				<button
					type="button"
					aria-label={`切换到 ${item.label} 正向视图`}
					title={`切换到 ${item.label} 正向视图`}
					data-axis={item.axis}
					data-direction={item.axis + "1"}
					onClick={() => onSelect(item.axis, 1)}
				>
					{item.label}+
				</button>
				<button
					type="button"
					aria-label={`切换到 ${item.label} 反向视图`}
					title={`切换到 ${item.label} 反向视图`}
					data-axis={item.axis}
					data-direction={item.axis + "-1"}
					onClick={() => onSelect(item.axis, -1)}
				>
					{item.label}-
				</button>
			</div>
		))}
	</div>
);
