/**
 * 群众面板 —— 新增阵列、调行列与间距、换素体、整组删除。
 *
 * 面板只负责"点了什么"，重排与多退少补全在 `state/project-operations` 里做；
 * 成员就是普通角色，所以这里不做任何"阵列专属"的状态。
 */

import type { DirectorProject } from "../model/document";
import { crowdLabel } from "../model/crowd";
import { bodyTypes } from "../spec/body-types";
import { objectPositionRange, sceneLimits } from "../spec/scene";
import { addCrowd, crowdsOf, removeCrowd, resizeCrowd } from "../state/project-operations";
import { DirectorAxisInput } from "./DirectorAxisInput";
import { DirectorStageSlider } from "./DirectorStageSlider";

export interface DirectorCrowdPanelProps {
	project: DirectorProject;
	onChange: (project: DirectorProject) => void;
	/** 点成员时选中它，方便接着调姿势。 */
	onSelect?: (objectId: string) => void;
}

export const DirectorCrowdPanel = ({ project, onChange, onSelect }: DirectorCrowdPanelProps) => {
	const crowds = crowdsOf(project);

	return (
		<div className="flex flex-col gap-3 p-2" data-testid="crowd-panel">
			<section>
				<button
					type="button"
					className="w-full rounded-md border border-border px-2 py-1 text-xs text-foreground hover:bg-muted"
					onClick={() => onChange(addCrowd(project))}
				>
					添加阵列
				</button>
			</section>

			{crowds.length === 0 ? (
				<p className="text-xs text-muted-foreground">还没有群众阵列。</p>
			) : null}

			{crowds.map(({ crowd, members }) => (
				<section key={crowd.id} className="flex flex-col gap-2 rounded-md border border-border p-2">
					<div className="flex items-center justify-between">
						<span className="text-xs text-foreground">{crowdLabel(crowd.rows, crowd.columns)}</span>
						<button
							type="button"
							className="text-[11px] text-muted-foreground hover:text-foreground"
							onClick={() => onChange(removeCrowd(project, crowd.id))}
						>
							删除阵列
						</button>
					</div>

					<DirectorStageSlider
						label="群众行数"
						ariaLabel={`${crowd.id} 群众行数`}
						value={crowd.rows}
						range={sceneLimits.crowdRows}
						digits={0}
						onChange={(rows) => onChange(resizeCrowd(project, crowd.id, { rows }))}
					/>
					<DirectorStageSlider
						label="群众列数"
						ariaLabel={`${crowd.id} 群众列数`}
						value={crowd.columns}
						range={sceneLimits.crowdColumns}
						digits={0}
						onChange={(columns) => onChange(resizeCrowd(project, crowd.id, { columns }))}
					/>
					<DirectorStageSlider
						label="间距"
						ariaLabel={`${crowd.id} 间距`}
						value={crowd.spacing}
						range={sceneLimits.crowdSpacing}
						digits={1}
						unit="m"
						onChange={(spacing) => onChange(resizeCrowd(project, crowd.id, { spacing }))}
					/>

					{/*
					 * 整组位置：上游群众是「一个可选中的组」，整组能一起平移。
					 * 这里只改阵列锚点再整组重排，不动成员个体——位置和成员数一旦不同步，
					 * 下一次调整就会把阵列越排越乱，所以必须走 `resizeCrowd` 这一条路。
					 */}
					<DirectorAxisInput
						label="整组位置"
						ariaLabel={`${crowd.id} 整组位置`}
						values={crowd.position}
						range={objectPositionRange}
						onChange={(index, value) => {
							const position = [...crowd.position] as [number, number, number];
							position[index] = value;
							onChange(resizeCrowd(project, crowd.id, { position }));
						}}
					/>

					<label className="block text-xs text-muted-foreground">
						素体
						<select
							aria-label={`${crowd.id} 素体`}
							className="mt-1 w-full rounded-md border border-input bg-background px-1.5 py-1 text-xs text-foreground"
							value={crowd.bodyType}
							onChange={(event) =>
								onChange(
									resizeCrowd(project, crowd.id, {
										bodyType: event.target.value as typeof crowd.bodyType,
									}),
								)
							}
						>
							{bodyTypes.map((item) => (
								<option key={item.id} value={item.id}>
									{item.label}
								</option>
							))}
						</select>
					</label>

					<div className="flex flex-wrap gap-1">
						{members.map((member) => (
							<button
								key={member.id}
								type="button"
								className="rounded border border-border px-1 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
								onClick={() => onSelect?.(member.id)}
							>
								{member.name}
							</button>
						))}
					</div>
				</section>
			))}
		</div>
	);
};
