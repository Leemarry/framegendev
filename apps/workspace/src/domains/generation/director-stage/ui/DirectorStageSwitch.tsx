/**
 * 导演台开关 —— 面板里所有布尔项的唯一实现。
 *
 * 保留 role="switch" 和 aria-checked，外观使用上游的小方框。
 */

export interface DirectorStageSwitchProps {
	label: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
}

export const DirectorStageSwitch = ({ label, checked, onChange }: DirectorStageSwitchProps) => (
	<div className="ds-toggle-row">
		<button
			type="button"
			role="switch"
			aria-label={label}
			aria-checked={checked}
			onClick={() => onChange(!checked)}
		>
			<span aria-hidden="true">{checked ? "✓" : ""}</span>
		</button>
		<span>{label}</span>
	</div>
);
