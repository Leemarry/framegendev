/**
 * 导演台顶栏 —— 上游 `header.top-bar`。
 *
 * 上游是三列栅格 `220px | 1fr | 300px`，与左右侧栏同宽：
 * 左列标题「3D导演台」，中列「导演视角 / 机位视角」分段开关，右列动作。
 * 视角切换只在这里出现：工具栏再放一个就是同一份状态两个入口。
 *
 * 尺寸与间距在 `director-stage.css`（照抄上游 CSS 实测值），这里只出结构。
 */

import type { DirectorStageView } from "./stage-view";

export interface DirectorTopBarProps {
	view: DirectorStageView;
	onViewChange: (view: DirectorStageView) => void;
	/** 右列内容（当前选中对象、附加动作等）。 */
	actions?: React.ReactNode;
}

const viewOptions: readonly { id: DirectorStageView; label: string }[] = [
	{ id: "director", label: "导演视角" },
	{ id: "camera", label: "机位视角" },
];

export const DirectorTopBar = ({ view, onViewChange, actions }: DirectorTopBarProps) => (
	<header className="ds-top-bar">
		<div className="ds-top-bar-left">
			<h1 className="ds-top-bar-title">3D导演台</h1>
		</div>
		<div className="ds-top-bar-center">
			<div role="group" aria-label="视角切换" className="ds-mode-toggle">
				{viewOptions.map((option) => (
					<button
						key={option.id}
						type="button"
						aria-pressed={view === option.id}
						onClick={() => onViewChange(option.id)}
					>
						{option.label}
					</button>
				))}
			</div>
		</div>
		<div className="ds-top-bar-actions">{actions}</div>
	</header>
);
