/**
 * 添加群众阵列 —— 上游工具条子菜单「群众 (3x3)」弹出的 `viewport-toolbar-crowd-panel`。
 *
 * 上游的阵列是「先定参数、再落场景」：行列和间距在对话框里定好，点添加才生成成员。
 * 我们原来的工具条按钮直接按默认值落一队人，想改就得先加再进面板调整，
 * 多一次撤销、还容易和已有阵列混在一起，所以补上这个前置面板。
 *
 * 弹层只收集参数，真正生成仍是 `state/project-operations` 的 `addCrowd`——
 * 行列夹取、命名配色、成员定位都在那一处，这里不重复一遍。
 */

import { useEffect, useState } from "react";
import { X } from "lucide-react";

import { crowdLabel } from "../model/crowd";
import { sceneLimits } from "../spec/scene";
import { DirectorStageSlider } from "./DirectorStageSlider";

/** 弹层收集到的阵列参数。 */
export interface CrowdAddValues {
	rows: number;
	columns: number;
	spacing: number;
}

export interface DirectorCrowdAddDialogProps {
	/** 打开时的初值，与 `addCrowd` 的默认值保持一致（3×3、间距 1.2 米）。 */
	defaults?: CrowdAddValues;
	onAdd: (values: CrowdAddValues) => void;
	onClose: () => void;
}

const defaultValues: CrowdAddValues = { rows: 3, columns: 3, spacing: 1.2 };

export const DirectorCrowdAddDialog = ({
	defaults = defaultValues,
	onAdd,
	onClose,
}: DirectorCrowdAddDialogProps) => {
	const [rows, setRows] = useState(defaults.rows);
	const [columns, setColumns] = useState(defaults.columns);
	const [spacing, setSpacing] = useState(defaults.spacing);

	// Esc 关闭：弹层是从工具条弹出的，用户手上还在 3D 视口里，不该被迫去点右上角。
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	return (
		<div role="dialog" aria-label="添加群众阵列" className="ds-crowd-add-panel">
			<div className="ds-crowd-add-header">
				<h2 className="ds-crowd-add-title">添加群众阵列</h2>
				<button
					type="button"
					aria-label="关闭添加群众阵列"
					className="ds-crowd-add-close"
					onClick={onClose}
				>
					<X aria-hidden="true" size={14} strokeWidth={1.9} />
				</button>
			</div>

			<div className="ds-crowd-add-body">
				<DirectorStageSlider
					label="群众行数"
					ariaLabel="群众行数"
					value={rows}
					range={sceneLimits.crowdRows}
					digits={0}
					onChange={setRows}
				/>
				<DirectorStageSlider
					label="群众列数"
					ariaLabel="群众列数"
					value={columns}
					range={sceneLimits.crowdColumns}
					digits={0}
					onChange={setColumns}
				/>
				<DirectorStageSlider
					label="间距"
					ariaLabel="群众间距"
					value={spacing}
					range={sceneLimits.crowdSpacing}
					digits={1}
					unit="m"
					onChange={setSpacing}
				/>
			</div>

			<div className="ds-crowd-add-footer">
				<span className="ds-crowd-add-summary">
					{crowdLabel(rows, columns)} · 共 {rows * columns} 人
				</span>
				<button
					type="button"
					className="ds-crowd-add-confirm"
					onClick={() => onAdd({ rows, columns, spacing })}
				>
					添加
				</button>
			</div>
		</div>
	);
};
