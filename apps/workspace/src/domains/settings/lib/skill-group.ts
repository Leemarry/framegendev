/** 「全部」分组的哨兵值，与真实分组名不会冲突。 */
export const skillGroupAll = "__all__";

/** 没有声明 group 的技能统一落到这一组，便于老技能和用户自建技能仍可被筛选。 */
export const skillGroupUngrouped = "未分组";

/** 取技能的分组名；没有声明时归入「未分组」。 */
export const skillGroupOf = (skill: { group?: string }) =>
	skill.group?.trim() || skillGroupUngrouped;

/**
 * 按技能出现顺序收集分组名。
 *
 * 分组本身来自技能数据（frontmatter 的 `group`），这里不维护任何手写清单，
 * 新增技能只要写 group 就会自动出现在筛选条里。
 */
export const collectSkillGroups = <Skill extends { group?: string }>(skills: Skill[]) => {
	const groups: string[] = [];
	for (const skill of skills) {
		const group = skillGroupOf(skill);
		if (!groups.includes(group)) groups.push(group);
	}
	return groups;
};

/** 按分组筛选技能；group 为「全部」哨兵值时原样返回。 */
export const filterSkillsByGroup = <Skill extends { group?: string }>(
	skills: Skill[],
	group: string,
) => (group === skillGroupAll ? skills : skills.filter((skill) => skillGroupOf(skill) === group));
