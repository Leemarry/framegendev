import { BookOpenCheck, Bot, Loader2, Send, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";

import {
	AgentSkillSlashMenu,
	filterAgentSkillSlashItems,
	type AgentSkillSlashItem,
} from "@/domains/agent/components/AgentSkillSlashMenu";
import type { MarkdownSectionContext } from "@/domains/documents/components/tiptap/section-context";
import { listSkills, skillsKey } from "@/domains/settings/api/skills";

import { DirectorStoryboardChip } from "./DirectorStoryboardChip";
import { DirectorPlanMotionEditor } from "./DirectorPlanMotionEditor";
import type { DirectorScenePlan, DirectorScenePlanResponse } from "../model/scene-plan";
import { posePresetOf } from "../spec/poses";

interface DirectorAssistantPanelProps {
	open: boolean;
	onClose: () => void;
	/** 返回给聊天记录的摘要；真正的场景写回在壳层统一 commit。 */
	onApply: (
		prompt: string,
		skill?: string,
		previousPlan?: DirectorScenePlan,
	) => Promise<DirectorScenePlanResponse>;
	onPreview: (plan: DirectorScenePlan | null) => void;
	onConfirm: (plan: DirectorScenePlan) => void;
	storyboard?: MarkdownSectionContext | null;
	/** 从工作流节点外带进来的首句；显示在对话里，避免场景已变化但聊天记录为空。 */
	initialPrompt?: string;
	/** 首句的稳定递增标识；同一句话再次从节点外送入时也能触发。 */
	initialPromptKey?: number;
	isApplying: boolean;
}

interface AssistantMessage {
	role: "user" | "assistant";
	content: string;
}

interface SkillQuery {
	/** 斜杠在 draft 中的位置。 */
	start: number;
	query: string;
}

const defaultDirectorSkill: AgentSkillSlashItem = {
	name: "drama-storyboard-shot",
	title: "分镜与空间连续性",
	description:
		"编辑 storyboard、设计视频段、过肩或正反打，或修复人物复制、站位跳变、机位混乱时使用；不改剧本事实。",
	source: "pack",
};

const genericStarterPrompts = [
	"两个人在办公室面对面交谈",
	"一个人走向镜头，保留主机位",
	"做一个室内空场景并放一张桌子",
];

const storyboardStarterPrompts = [
	"按当前分镜搭建基础场景",
	"把当前机位改成近景",
	"补一张餐桌和两把椅子",
];

const isVisibleSlashQuery = (value: string, caret: number): SkillQuery | null => {
	const beforeCaret = value.slice(0, caret);
	const slash = Math.max(beforeCaret.lastIndexOf("/"), beforeCaret.lastIndexOf("／"));
	if (slash < 0) return null;
	if (slash > 0 && !/\s/.test(beforeCaret[slash - 1] ?? "")) return null;
	const query = beforeCaret.slice(slash + 1);
	if (query.includes(" ") || query.includes("\n") || query.length > 40) return null;
	return { start: slash, query };
};

/** 导演台内的自然语言入口：先读分镜生成可编辑基础场景，再继续手动细化。 */
export const DirectorAssistantPanel = ({
	open,
	onClose,
	onApply,
	onPreview,
	onConfirm,
	storyboard,
	initialPrompt,
	initialPromptKey,
	isApplying,
}: DirectorAssistantPanelProps) => {
	const [draft, setDraft] = useState("");
	const [planText, setPlanText] = useState("");
	const [previousPlanText, setPreviousPlanText] = useState("");
	const [planError, setPlanError] = useState("");
	const editablePlan = useMemo(() => {
		try {
			const value: unknown = JSON.parse(planText);
			if (!value || typeof value !== "object") return null;
			const plan = value as DirectorScenePlan;
			return Array.isArray(plan.characters) &&
				Array.isArray(plan.props) &&
				Array.isArray(plan.cameras)
				? plan
				: null;
		} catch {
			return null;
		}
	}, [planText]);

	const runPlanAction = (action: (plan: DirectorScenePlan) => void): boolean => {
		const plan = readPlan();
		if (!plan) return false;
		try {
			action(plan);
			return true;
		} catch (error) {
			setPlanError(error instanceof Error ? error.message : "计划无法应用，请检查场景对象。");
			return false;
		}
	};
	const [selectedSkill, setSelectedSkill] = useState<AgentSkillSlashItem | null>(
		defaultDirectorSkill,
	);
	const [skillQuery, setSkillQuery] = useState<SkillQuery | null>(null);
	const [skillIndex, setSkillIndex] = useState(0);
	const seededPromptRef = useRef<number | string | null>(null);
	const submittingRef = useRef(false);
	const messagesRef = useRef<HTMLDivElement>(null);
	const textareaRef = useRef<HTMLTextAreaElement>(null);
	const [messages, setMessages] = useState<AssistantMessage[]>([
		{
			role: "assistant",
			content: storyboard
				? "我会结合当前分镜生成场景和动作计划，你可以先编辑、预览，再应用到导演台。"
				: "告诉我人物走位和镜头意图，我会生成可编辑、可预览的场景计划。",
		},
	]);

	// 只有用户真正输入了 / 才拉取完整技能列表；默认技能不依赖网络，
	// 这样离线打开导演台也能看到当前默认使用的技能。
	const {
		data: skills,
		error: skillsError,
		isLoading: skillsLoading,
	} = useSWR(skillQuery ? skillsKey : null, listSkills, { revalidateOnFocus: false });

	const skillItems = useMemo(() => {
		const allSkills = skills && skills.length > 0 ? skills : [defaultDirectorSkill];
		const preferredName = selectedSkill?.name ?? defaultDirectorSkill.name;
		const preferred =
			allSkills.find((skill) => skill.name === preferredName) ?? defaultDirectorSkill;
		return [preferred, ...allSkills.filter((skill) => skill.name !== preferred.name)];
	}, [selectedSkill?.name, skills]);
	const filteredSkills = useMemo(
		() => filterAgentSkillSlashItems(skillItems, skillQuery?.query ?? ""),
		[skillItems, skillQuery?.query],
	);
	const activeSkillIndex =
		filteredSkills.length > 0 ? Math.min(skillIndex, filteredSkills.length - 1) : 0;

	const closeSkillMenu = useCallback(() => {
		setSkillQuery(null);
		setSkillIndex(0);
	}, []);

	const selectSkill = useCallback(
		(skill: AgentSkillSlashItem) => {
			const start = skillQuery?.start ?? draft.lastIndexOf("/");
			const caret = textareaRef.current?.selectionStart ?? draft.length;
			if (start >= 0) {
				setDraft(`${draft.slice(0, start)}${draft.slice(caret)}`.replace(/[ \t]+$/, ""));
			}
			setSelectedSkill(skill);
			closeSkillMenu();
			requestAnimationFrame(() => textareaRef.current?.focus());
		},
		[closeSkillMenu, draft, skillQuery?.start],
	);

	const readPlan = useCallback((): DirectorScenePlan | null => {
		try {
			const plan: unknown = JSON.parse(planText);
			if (
				!plan ||
				typeof plan !== "object" ||
				!["characters", "props", "cameras"].every((key) =>
					Array.isArray((plan as Record<string, unknown>)[key]),
				)
			)
				throw new Error("计划须包含 characters、props 和 cameras 数组。");
			for (const item of [
				...(plan as DirectorScenePlan).characters,
				...(plan as DirectorScenePlan).props,
				...(plan as DirectorScenePlan).cameras,
			]) {
				if (
					!item ||
					typeof item.name !== "string" ||
					!item.name.trim() ||
					("keyframes" in item && item.keyframes !== undefined && !Array.isArray(item.keyframes))
				)
					throw new Error("对象必须有名称，关键帧必须是数组。");
				if ("keyframes" in item && item.keyframes) {
					for (const frame of item.keyframes) {
						if (
							!frame ||
							typeof frame !== "object" ||
							typeof frame.time !== "number" ||
							!Number.isFinite(frame.time) ||
							frame.time < 0 ||
							frame.time > 600
						)
							throw new Error("关键帧时间必须在 0 到 600 秒之间。");
						for (const property of ["position", "rotation"] as const) {
							const vector = frame[property];
							if (
								vector !== undefined &&
								(!Array.isArray(vector) ||
									vector.length !== 3 ||
									!vector.every((value) => typeof value === "number" && Number.isFinite(value)))
							)
								throw new Error(`关键帧的 ${property} 必须是三个有限数值。`);
						}
						if (
							frame.pose !== undefined &&
							(typeof frame.pose !== "string" || !posePresetOf(frame.pose))
						)
							throw new Error("关键帧姿势不是可用的姿势预设。");
						if (
							frame.fov !== undefined &&
							(typeof frame.fov !== "number" ||
								!Number.isFinite(frame.fov) ||
								frame.fov < 10 ||
								frame.fov > 120)
						)
							throw new Error("机位 FOV 必须在 10 到 120 之间。");
					}
				}
			}
			if (
				(plan as DirectorScenePlan).characters.some((item) =>
					item.keyframes?.some((frame) => frame.fov !== undefined),
				) ||
				(plan as DirectorScenePlan).cameras.some((item) =>
					item.keyframes?.some((frame) => frame.pose !== undefined),
				)
			)
				throw new Error("角色关键帧不能设置 FOV，机位关键帧不能设置姿势。");
			setPlanError("");
			return plan as DirectorScenePlan;
		} catch (error) {
			setPlanError(error instanceof Error ? error.message : "计划格式无效");
			return null;
		}
	}, [planText]);

	const submitPrompt = useCallback(
		async (rawPrompt: string) => {
			const prompt = rawPrompt.trim();
			const hasStoryboard = Boolean(storyboard?.plainText?.trim() || storyboard?.markdown?.trim());
			if ((!prompt && !hasStoryboard) || submittingRef.current) return;
			const previousPlan = planText ? readPlan() : null;
			if (planText && !previousPlan) return;
			submittingRef.current = true;
			setDraft("");
			closeSkillMenu();
			setMessages((current) => [
				...current,
				{
					role: "user",
					content: `${selectedSkill ? `/${selectedSkill.name} ` : ""}${
						prompt || "按当前分镜搭建基础场景"
					}`,
				},
			]);
			try {
				const result = previousPlan
					? await onApply(prompt, selectedSkill?.name, previousPlan)
					: await onApply(prompt, selectedSkill?.name);
				onPreview(null);
				setPlanError("");
				setPreviousPlanText(planText);
				setPlanText(JSON.stringify(result.plan, null, 2));
				setMessages((current) => [...current, { role: "assistant", content: result.summary }]);
			} catch (error) {
				if (error instanceof DOMException && error.name === "AbortError") return;
				const message =
					error instanceof Error ? error.message : "AI 场景助手调用失败，请稍后重试。";
				if (prompt) setDraft(prompt);
				setMessages((current) => [
					...current,
					{ role: "assistant", content: `搭建失败：${message}` },
				]);
			} finally {
				submittingRef.current = false;
			}
		},
		[closeSkillMenu, onApply, onPreview, planText, readPlan, selectedSkill, storyboard],
	);

	useEffect(() => {
		const prompt = initialPrompt?.trim();
		if (!prompt) return;
		const key = initialPromptKey ?? prompt;
		if (seededPromptRef.current === key) return;
		seededPromptRef.current = key;
		void submitPrompt(prompt);
	}, [initialPrompt, initialPromptKey, submitPrompt]);

	useEffect(() => {
		const element = messagesRef.current;
		if (element) element.scrollTop = element.scrollHeight;
	}, [messages, isApplying]);

	const hasStoryboard = Boolean(storyboard?.plainText?.trim() || storyboard?.markdown?.trim());
	const canSubmit = !isApplying && Boolean(draft.trim() || hasStoryboard);
	const starterPrompts = hasStoryboard ? storyboardStarterPrompts : genericStarterPrompts;
	const composerRect = textareaRef.current?.getBoundingClientRect();
	const skillMenuPosition = composerRect
		? {
				left: Math.max(8, Math.min(composerRect.left, window.innerWidth - 380)),
				top: composerRect.bottom + 6,
				placement: "bottom" as const,
			}
		: undefined;

	return (
		<section className="ds-assistant" aria-label="AI 场景助手" hidden={!open}>
			<header className="ds-assistant-header">
				<div className="ds-assistant-title">
					<span className="ds-assistant-icon" aria-hidden="true">
						<Sparkles size={15} />
					</span>
					<div>
						<strong>AI 场景助手</strong>
						<span>{hasStoryboard ? "读取分镜，生成可预览计划" : "描述动作与镜头，预览后应用"}</span>
					</div>
				</div>
				<button
					type="button"
					className="ds-assistant-close"
					aria-label="关闭 AI 场景助手"
					onClick={onClose}
				>
					<X size={15} aria-hidden="true" />
				</button>
			</header>

			<div className="ds-assistant-context">
				{storyboard ? (
					<DirectorStoryboardChip storyboard={storyboard} variant="stage" />
				) : (
					<span className="ds-assistant-context-empty">未关联分镜，仅按聊天描述搭建</span>
				)}
			</div>

			<div className="ds-assistant-skillbar">
				<span className="ds-assistant-skillbar-label">技能</span>
				{selectedSkill ? (
					<span className="ds-assistant-skill-chip">
						<BookOpenCheck size={12} aria-hidden="true" />
						<span>{selectedSkill.title?.trim() || selectedSkill.name}</span>
						<code>/{selectedSkill.name}</code>
						<button type="button" aria-label="移除技能" onClick={() => setSelectedSkill(null)}>
							<X size={11} aria-hidden="true" />
						</button>
					</span>
				) : (
					<span className="ds-assistant-skillbar-empty">未选择技能</span>
				)}
				<span className="ds-assistant-skillbar-hint">输入 / 切换</span>
			</div>

			<div className="ds-assistant-messages" aria-live="polite" ref={messagesRef}>
				{messages.map((message, index) => (
					<div
						key={`${message.role}-${index}`}
						className={`ds-assistant-message is-${message.role}`}
					>
						{message.role === "assistant" ? <Bot size={14} aria-hidden="true" /> : null}
						<span>{message.content}</span>
					</div>
				))}
				{isApplying ? (
					<div className="ds-assistant-message is-assistant is-typing">
						<Bot size={14} aria-hidden="true" />
						<span>正在生成场景计划…</span>
					</div>
				) : null}
			</div>

			{planText ? (
				<div className="ds-assistant-context ds-assistant-plan">
					{editablePlan ? (
						<DirectorPlanMotionEditor
							plan={editablePlan}
							disabled={isApplying}
							onChange={(plan) => {
								setPlanText(JSON.stringify(plan, null, 2));
								setPlanError("");
								onPreview(null);
							}}
						/>
					) : null}
					<details>
						<summary className="cursor-pointer text-xs">查看或编辑完整计划</summary>
						<label htmlFor="director-plan">计划草稿（JSON，可编辑）</label>
						<textarea
							id="director-plan"
							aria-label="编辑场景计划"
							value={planText}
							rows={9}
							disabled={isApplying}
							className="w-full bg-background text-foreground"
							onChange={(event) => {
								setPlanText(event.target.value);
								onPreview(null);
							}}
						/>
					</details>
					{planError ? <p role="alert">{planError}</p> : null}
					<p className="ds-plan-note">同一时间已有的关键帧会保留。</p>
					<div className="ds-plan-actions">
						<button
							type="button"
							disabled={isApplying}
							onClick={() => {
								runPlanAction(onPreview);
							}}
						>
							预览计划
						</button>{" "}
						<button
							type="button"
							disabled={isApplying}
							onClick={() => {
								if (runPlanAction(onConfirm)) {
									setPlanText("");
									setPreviousPlanText("");
									onPreview(null);
								}
							}}
						>
							应用到场景
						</button>{" "}
						<button
							type="button"
							disabled={isApplying}
							onClick={() => {
								setPlanText("");
								setPreviousPlanText("");
								setPlanError("");
								onPreview(null);
							}}
						>
							丢弃计划
						</button>
						{previousPlanText ? (
							<button
								type="button"
								disabled={isApplying}
								onClick={() => {
									setPlanText(previousPlanText);
									setPreviousPlanText("");
									setPlanError("");
									onPreview(null);
								}}
							>
								恢复上一版计划
							</button>
						) : null}
					</div>
				</div>
			) : null}
			<div className="ds-assistant-starters" aria-label="示例描述">
				{starterPrompts.map((prompt) => (
					<button
						key={prompt}
						type="button"
						disabled={isApplying}
						onClick={() => {
							setDraft(prompt);
							closeSkillMenu();
						}}
					>
						{prompt}
					</button>
				))}
			</div>

			<div className="ds-assistant-composer">
				<textarea
					ref={textareaRef}
					aria-label="描述想搭建或修改的场景"
					placeholder={
						hasStoryboard
							? "按当前分镜搭建，或告诉 AI 还要补什么；输入 / 选择技能…"
							: "描述地点、人物和镜头，例如：两个人在办公室对话；输入 / 选择技能…"
					}
					value={draft}
					onChange={(event) => {
						const value = event.target.value;
						setDraft(value);
						setSkillQuery(isVisibleSlashQuery(value, event.target.selectionStart ?? value.length));
						setSkillIndex(0);
					}}
					onKeyDown={(event) => {
						if (skillQuery && filteredSkills.length > 0) {
							if (event.key === "ArrowDown" || event.key === "ArrowUp") {
								event.preventDefault();
								const direction = event.key === "ArrowDown" ? 1 : -1;
								setSkillIndex(
									(current) =>
										(current + direction + filteredSkills.length) % filteredSkills.length,
								);
								return;
							}
							if (event.key === "Enter") {
								event.preventDefault();
								selectSkill(filteredSkills[activeSkillIndex]);
								return;
							}
							if (event.key === "Escape") {
								event.preventDefault();
								closeSkillMenu();
								return;
							}
						}
						if (event.key === "Enter" && !event.shiftKey) {
							event.preventDefault();
							if (canSubmit) void submitPrompt(draft);
						}
					}}
				/>
				<button
					type="button"
					aria-label="生成基础场景"
					title="生成基础场景"
					onClick={() => void submitPrompt(draft)}
					disabled={!canSubmit}
				>
					{isApplying ? (
						<Loader2 size={15} className="animate-spin" aria-hidden="true" />
					) : (
						<Send size={15} aria-hidden="true" />
					)}
				</button>
			</div>
			<p className="ds-assistant-footnote">
				Enter 发送 · Shift + Enter 换行 · 输入 / 选择技能 · 场景变更可撤销
			</p>

			{skillQuery && skillMenuPosition ? (
				<AgentSkillSlashMenu
					items={filteredSkills}
					isLoading={Boolean(skillsLoading)}
					errorMessage={skillsError && !skills?.length ? "Skill 列表加载失败" : ""}
					onSelect={selectSkill}
					position={skillMenuPosition}
					selectedIndex={activeSkillIndex}
				/>
			) : null}
		</section>
	);
};
