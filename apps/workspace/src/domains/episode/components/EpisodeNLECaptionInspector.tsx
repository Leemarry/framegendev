import { useState } from "react";
import type { TimelineCaptionStyle, TimelineClip } from "../lib/sample";
import { captionStylePresets } from "../lib/caption-style-presets";
import { frameTime, validateClipEdit } from "../lib/nle-editing";

function validateCaptionStyle(style?: TimelineCaptionStyle) {
	const fontSize = style?.fontSize;
	if (fontSize !== undefined && (!Number.isFinite(fontSize) || fontSize < 12 || fontSize > 120)) {
		throw new Error("字幕字号必须在 12 到 120 之间");
	}
	const color = style?.color;
	if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) {
		throw new Error("字幕颜色格式不正确");
	}
	const position = style?.position;
	if (position !== undefined && !["top", "center", "bottom"].includes(position)) {
		throw new Error("字幕位置不正确");
	}
	const fontFamily = style?.fontFamily;
	if (fontFamily !== undefined && !["microsoft-yahei", "simsun", "simhei"].includes(fontFamily)) {
		throw new Error("字幕字体不正确");
	}
	const strokeWidth = style?.strokeWidth;
	if (
		strokeWidth !== undefined &&
		(!Number.isFinite(strokeWidth) || strokeWidth < 2 || strokeWidth > 10)
	) {
		throw new Error("字幕描边粗细必须在 2 到 10 之间");
	}
	const strokeColor = style?.strokeColor;
	if (strokeColor !== undefined && !/^#[0-9a-f]{6}$/i.test(strokeColor)) {
		throw new Error("字幕描边颜色格式不正确");
	}
	const backgroundColor = style?.backgroundColor;
	if (backgroundColor !== undefined && !/^#[0-9a-f]{6}$/i.test(backgroundColor)) {
		throw new Error("字幕背景颜色格式不正确");
	}
	const backgroundOpacity = style?.backgroundOpacity;
	if (
		backgroundOpacity !== undefined &&
		(!Number.isFinite(backgroundOpacity) || backgroundOpacity < 0 || backgroundOpacity > 100)
	) {
		throw new Error("字幕背景不透明度必须在 0 到 100 之间");
	}
}

export function EpisodeNLECaptionInspector({
	clip,
	captionLanguage,
	onApply,
	onApplyStyleToTrack,
	onApplyStyleToLanguage,
}: {
	clip: TimelineClip;
	captionLanguage?: string;
	onApply: (clip: TimelineClip) => void;
	onApplyStyleToTrack?: (style?: TimelineCaptionStyle) => void;
	onApplyStyleToLanguage?: (style?: TimelineCaptionStyle) => void;
}) {
	const [draft, setDraft] = useState(clip);
	const [error, setError] = useState("");
	return (
		<form
			className="nle-form"
			onSubmit={(event) => {
				event.preventDefault();
				try {
					const next = {
						...draft,
						start: frameTime(draft.start),
						end: frameTime(draft.end),
						title: draft.content.slice(0, 24),
					};
					if (!next.content.trim()) throw new Error("字幕不能为空");
					validateCaptionStyle(next.captionStyle);
					validateClipEdit(next);
					onApply(next);
					setError("");
				} catch (err) {
					setError(err instanceof Error ? err.message : "字幕更新失败");
				}
			}}
		>
			<label className="nle-field">
				<span>字幕文字</span>
				<textarea
					required
					maxLength={2000}
					value={draft.content}
					onChange={(e) => setDraft({ ...draft, content: e.target.value })}
				/>
			</label>
			<div className="nle-field">
				<span>字幕预设</span>
				<div className="nle-caption-presets">
					{captionStylePresets.map((preset) => (
						<button
							key={preset.id}
							type="button"
							title={preset.hint}
							aria-label={`应用字幕预设：${preset.label}`}
							onClick={() => {
								setDraft({ ...draft, captionStyle: { ...preset.style } });
								setError("");
							}}
						>
							{preset.label}
						</button>
					))}
				</div>
			</div>
			<label className="nle-field">
				<span>字幕字号</span>
				<input
					aria-label="字幕字号"
					type="number"
					min={12}
					max={120}
					step={1}
					value={draft.captionStyle?.fontSize ?? 38}
					onChange={(e) =>
						setDraft({
							...draft,
							captionStyle: {
								...draft.captionStyle,
								fontSize: Number.isFinite(e.target.valueAsNumber)
									? e.target.valueAsNumber
									: undefined,
							},
						})
					}
				/>
			</label>
			<label className="nle-field">
				<span>字幕颜色</span>
				<input
					aria-label="字幕颜色"
					type="color"
					value={draft.captionStyle?.color ?? "#ffffff"}
					onChange={(e) =>
						setDraft({
							...draft,
							captionStyle: { ...draft.captionStyle, color: e.target.value },
						})
					}
				/>
			</label>
			<label className="nle-field">
				<span>字幕字体</span>
				<select
					aria-label="字幕字体"
					value={draft.captionStyle?.fontFamily ?? ""}
					onChange={(e) =>
						setDraft({
							...draft,
							captionStyle: {
								...draft.captionStyle,
								fontFamily: (e.target.value || undefined) as
									| "microsoft-yahei"
									| "simsun"
									| "simhei"
									| undefined,
							},
						})
					}
				>
					<option value="">系统默认</option>
					<option value="microsoft-yahei">微软雅黑</option>
					<option value="simsun">宋体</option>
					<option value="simhei">黑体</option>
				</select>
			</label>
			<label className="nle-field">
				<span>字幕描边粗细</span>
				<input
					aria-label="字幕描边粗细"
					type="number"
					min={2}
					max={10}
					step={1}
					value={draft.captionStyle?.strokeWidth ?? 2}
					onChange={(e) =>
						setDraft({
							...draft,
							captionStyle: {
								...draft.captionStyle,
								strokeWidth: Number.isFinite(e.target.valueAsNumber)
									? e.target.valueAsNumber
									: undefined,
								strokeColor: draft.captionStyle?.strokeColor ?? "#000000",
							},
						})
					}
				/>
			</label>
			<label className="nle-field">
				<span>字幕描边颜色</span>
				<input
					aria-label="字幕描边颜色"
					type="color"
					value={draft.captionStyle?.strokeColor ?? "#000000"}
					onChange={(e) =>
						setDraft({
							...draft,
							captionStyle: {
								...draft.captionStyle,
								strokeWidth: draft.captionStyle?.strokeWidth ?? 2,
								strokeColor: e.target.value,
							},
						})
					}
				/>
			</label>
			<label className="nle-field">
				<span>字幕背景颜色</span>
				<input
					aria-label="字幕背景颜色"
					type="color"
					value={draft.captionStyle?.backgroundColor ?? "#000000"}
					onChange={(e) =>
						setDraft({
							...draft,
							captionStyle: {
								...draft.captionStyle,
								backgroundColor: e.target.value,
								backgroundOpacity: draft.captionStyle?.backgroundOpacity ?? 50,
							},
						})
					}
				/>
			</label>
			<label className="nle-field">
				<span>字幕背景不透明度</span>
				<input
					aria-label="字幕背景不透明度"
					type="number"
					min={0}
					max={100}
					step={1}
					value={draft.captionStyle?.backgroundOpacity ?? 0}
					onChange={(e) =>
						setDraft({
							...draft,
							captionStyle: {
								...draft.captionStyle,
								backgroundColor: draft.captionStyle?.backgroundColor ?? "#000000",
								backgroundOpacity: Number.isFinite(e.target.valueAsNumber)
									? e.target.valueAsNumber
									: undefined,
							},
						})
					}
				/>
			</label>
			<label className="nle-field">
				<span>字幕位置</span>
				<select
					aria-label="字幕位置"
					value={draft.captionStyle?.position ?? "bottom"}
					onChange={(e) =>
						setDraft({
							...draft,
							captionStyle: {
								...draft.captionStyle,
								position: e.target.value as "top" | "center" | "bottom",
							},
						})
					}
				>
					<option value="bottom">底部</option>
					<option value="center">居中</option>
					<option value="top">顶部</option>
				</select>
			</label>
			{(["start", "end"] as const).map((key) => (
				<label className="nle-field" key={key}>
					<span>{key === "start" ? "开始（秒）" : "结束（秒）"}</span>
					<input
						type="number"
						required
						min={0}
						max={86400}
						step="any"
						value={draft[key]}
						onChange={(e) => setDraft({ ...draft, [key]: e.target.valueAsNumber })}
					/>
				</label>
			))}
			{error && (
				<p role="alert" className="text-xs text-error-foreground">
					{error}
				</p>
			)}
			<button type="submit" className="nle-command">
				应用字幕
			</button>
			{onApplyStyleToTrack && (
				<button
					type="button"
					className="nle-command"
					title="把当前字幕样式应用到本字幕轨全部字幕"
					onClick={() => {
						try {
							validateCaptionStyle(draft.captionStyle);
							onApplyStyleToTrack(draft.captionStyle ? { ...draft.captionStyle } : undefined);
							setError("");
						} catch (err) {
							setError(err instanceof Error ? err.message : "字幕样式应用失败");
						}
					}}
				>
					应用样式到本轨
				</button>
			)}
			{onApplyStyleToLanguage && (
				<button
					type="button"
					className="nle-command"
					aria-label="应用样式到同语言字幕轨"
					disabled={!captionLanguage?.trim()}
					title={
						captionLanguage?.trim()
							? `把当前字幕样式应用到所有「${captionLanguage.trim()}」字幕轨`
							: "先给当前字幕轨设置语言，才能按语言批量应用样式"
					}
					onClick={() => {
						try {
							if (!captionLanguage?.trim()) throw new Error("请先设置字幕轨语言");
							validateCaptionStyle(draft.captionStyle);
							onApplyStyleToLanguage(draft.captionStyle ? { ...draft.captionStyle } : undefined);
							setError("");
						} catch (err) {
							setError(err instanceof Error ? err.message : "字幕样式应用失败");
						}
					}}
				>
					应用到同语言字幕轨
				</button>
			)}
		</form>
	);
}
