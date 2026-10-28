import { Bot, Send, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface DirectorAssistantPanelProps {
	onClose: () => void;
	onApply: (prompt: string) => string;
	/** 从工作流节点外带进来的首句；显示在对话里，避免场景已变化但聊天记录为空。 */
	initialPrompt?: string;
	initialSummary?: string;
}

interface AssistantMessage {
	role: "user" | "assistant";
	content: string;
}

const starterPrompts = [
	"两个人在办公室面对面交谈",
	"一个人走向镜头，保留主机位",
	"做一个室内空场景并放一张桌子",
];

/** 导演台内的自然语言入口：先生成可编辑基础场景，再继续手动细化。 */
export const DirectorAssistantPanel = ({
	onClose,
	onApply,
	initialPrompt,
	initialSummary,
}: DirectorAssistantPanelProps) => {
	const [draft, setDraft] = useState("");
	const seededPromptRef = useRef<string | null>(null);
	const [messages, setMessages] = useState<AssistantMessage[]>([
		{
			role: "assistant",
			content: "告诉我地点、人物数量和镜头意图，我会先搭一套可以继续编辑的基础场景。",
		},
	]);

	useEffect(() => {
		const prompt = initialPrompt?.trim();
		if (!prompt || seededPromptRef.current === prompt) return;
		seededPromptRef.current = prompt;
		setMessages((current) => [
			...current,
			{ role: "user", content: prompt },
			{
				role: "assistant",
				content: initialSummary ?? "已把这句描述带进导演台，可以继续手动调整。",
			},
		]);
	}, [initialPrompt, initialSummary]);

	const submit = () => {
		const prompt = draft.trim();
		if (!prompt) return;
		const summary = onApply(prompt);
		setMessages((current) => [
			...current,
			{ role: "user", content: prompt },
			{ role: "assistant", content: summary },
		]);
		setDraft("");
	};

	return (
		<section className="ds-assistant" aria-label="AI场景助手">
			<header className="ds-assistant-header">
				<div className="ds-assistant-title">
					<span className="ds-assistant-icon" aria-hidden="true">
						<Sparkles size={15} />
					</span>
					<div>
						<strong>AI 场景助手</strong>
						<span>先搭基础，再手动精调</span>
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

			<div className="ds-assistant-messages" aria-live="polite">
				{messages.map((message, index) => (
					<div
						key={`${message.role}-${index}`}
						className={`ds-assistant-message is-${message.role}`}
					>
						{message.role === "assistant" ? <Bot size={14} aria-hidden="true" /> : null}
						<span>{message.content}</span>
					</div>
				))}
			</div>

			<div className="ds-assistant-starters" aria-label="示例描述">
				{starterPrompts.map((prompt) => (
					<button key={prompt} type="button" onClick={() => setDraft(prompt)}>
						{prompt}
					</button>
				))}
			</div>

			<div className="ds-assistant-composer">
				<textarea
					aria-label="描述想搭建的场景"
					placeholder="描述地点、人物和镜头，例如：两个人在办公室对话"
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.shiftKey) {
							event.preventDefault();
							submit();
						}
					}}
				/>
				<button
					type="button"
					aria-label="生成基础场景"
					title="生成基础场景"
					onClick={submit}
					disabled={!draft.trim()}
				>
					<Send size={15} aria-hidden="true" />
				</button>
			</div>
			<p className="ds-assistant-footnote">
				Enter 发送 · Shift + Enter 换行 · 场景仍可用右侧面板继续调整
			</p>
		</section>
	);
};
