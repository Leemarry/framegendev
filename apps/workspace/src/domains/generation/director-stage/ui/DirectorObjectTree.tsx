/**
 * 场景对象树 —— 上游左栏（`.left-sidebar`，220px）。
 *
 * 上游是搜索框、分组列表、可见性和锁定图标；本项目额外保留原有删除入口。
 * 对象的编辑属性由右侧面板负责。
 *
 * 群众按 `crowdId` 归堆：只占一行，成员收在 `<ul aria-label="<名> 成员预览">` 里，
 * 与上游 `object-crowd-preview-list` 一致。
 */

import { Fragment, useMemo, useState } from "react";
import {
	Box,
	Camera,
	Eye,
	EyeOff,
	Lock,
	Search,
	Trash2,
	Unlock,
	UserRound,
	type LucideIcon,
} from "lucide-react";

import type { DirectorObject, DirectorProject } from "../model/document";
import { removeObject, setObjectLocked, setObjectVisible } from "../state/project-operations";

export interface DirectorObjectTreeProps {
	project: DirectorProject;
	selectedId: string | null;
	onSelect: (objectId: string | null) => void;
	onChange: (project: DirectorProject) => void;
}

/** 分组顺序与标题，对齐上游「角色 / 道具 / 机位」。 */
const groups: readonly { kind: DirectorObject["kind"]; title: string; icon: LucideIcon }[] = [
	{ kind: "character", title: "角色", icon: UserRound },
	{ kind: "prop", title: "道具", icon: Box },
	{ kind: "camera", title: "机位", icon: Camera },
];

export const DirectorObjectTree = ({
	project,
	selectedId,
	onSelect,
	onChange,
}: DirectorObjectTreeProps) => {
	const [keyword, setKeyword] = useState("");
	const update = (next: DirectorProject) => {
		if (next !== project) onChange(next);
	};

	const filtered = useMemo(() => {
		const text = keyword.trim().toLowerCase();
		if (text === "") return project.objects;
		return project.objects.filter((object) => object.name.toLowerCase().includes(text));
	}, [keyword, project.objects]);

	/** 群众的成员堆，key 是 `crowdId`；顺序沿用对象在项目里的顺序。 */
	const crowdMembers = useMemo(() => {
		const map = new Map<string, DirectorObject[]>();
		for (const object of project.objects) {
			if (object.kind !== "character" || !object.crowdId) continue;
			const list = map.get(object.crowdId);
			if (list) list.push(object);
			else map.set(object.crowdId, [object]);
		}
		return map;
	}, [project.objects]);

	// 搜索时不做归堆：用户是在找具体成员，平铺更好点。
	const groupCrowds = keyword.trim() === "";

	return (
		<div className="ds-object-tree">
			<div className="ds-object-search">
				<Search aria-hidden="true" />
				<input
					aria-label="搜索场景内容"
					placeholder="请输入搜索内容"
					value={keyword}
					onChange={(event) => setKeyword(event.target.value)}
				/>
			</div>

			<div className="ds-object-scroll">
				{filtered.length === 0 ? (
					<p
						role="status"
						aria-label="未搜索到内容"
						className="py-6 text-center text-xs text-muted-foreground"
					>
						{project.objects.length === 0
							? "场景还是空的，用下方工具条添加角色或道具。"
							: "未搜索到内容"}
					</p>
				) : (
					<div role="tree" aria-label="场景对象列表" className="ds-object-groups">
						{groups.map((group) => {
							const items = filtered.filter((object) => object.kind === group.kind);
							if (items.length === 0) return null;
							const KindIcon = group.icon;
							return (
								<section
									key={group.kind}
									role="group"
									aria-label={`${group.title}分组`}
									className="ds-object-group"
								>
									<h3>
										{group.title}（{items.length}）
									</h3>
									<ul className="ds-object-list">
										{items.map((object) => {
											const members = object.crowdId
												? (crowdMembers.get(object.crowdId) ?? [])
												: [];
											const folded = groupCrowds && members.length > 1;
											// 成员不进主列表，统一进队首那一行下面的预览列表。
											if (folded && members[0]?.id !== object.id) return null;
											const selected = object.id === selectedId;
											return (
												<Fragment key={object.id}>
													<li className="ds-object-row" data-selected={selected}>
														<button
															type="button"
															aria-pressed={selected}
															className="ds-object-select"
															title={object.name}
															onClick={() => onSelect(object.id)}
														>
															<KindIcon aria-hidden="true" />
															<span>{object.name}</span>
														</button>
														<button
															type="button"
															role="switch"
															aria-label={`${object.name} 可见`}
															aria-checked={object.visible}
															className="ds-object-action"
															title={object.visible ? "隐藏对象" : "显示对象"}
															onClick={() =>
																update(setObjectVisible(project, object.id, !object.visible))
															}
														>
															{object.visible ? (
																<Eye aria-hidden="true" />
															) : (
																<EyeOff aria-hidden="true" />
															)}
														</button>
														<button
															type="button"
															role="switch"
															aria-label={`${object.name} 锁定`}
															aria-checked={object.locked}
															className="ds-object-action"
															title={object.locked ? "解锁对象" : "锁定对象"}
															onClick={() =>
																update(setObjectLocked(project, object.id, !object.locked))
															}
														>
															{object.locked ? (
																<Lock aria-hidden="true" />
															) : (
																<Unlock aria-hidden="true" />
															)}
														</button>
														<button
															type="button"
															aria-label={`删除 ${object.name}`}
															className="ds-object-action ds-object-delete"
															title={`删除 ${object.name}`}
															onClick={() => {
																update(removeObject(project, object.id));
																if (object.id === selectedId) onSelect(null);
															}}
														>
															<Trash2 aria-hidden="true" />
														</button>
													</li>
													{folded ? (
														<li>
															<ul
																className="ds-object-crowd-preview"
																aria-label={`${object.name} 成员预览`}
															>
																{members.slice(1).map((member) => (
																	<li key={member.id}>
																		<button
																			type="button"
																			aria-pressed={member.id === selectedId}
																			title={member.name}
																			onClick={() => onSelect(member.id)}
																		>
																			{member.name}
																		</button>
																	</li>
																))}
															</ul>
														</li>
													) : null}
												</Fragment>
											);
										})}
									</ul>
								</section>
							);
						})}
					</div>
				)}
			</div>
		</div>
	);
};
