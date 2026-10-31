/** A single SRT cue normalized to timeline seconds. */
export interface SrtCue {
	start: number;
	end: number;
	content: string;
}

const TIME_LINE =
	/^(\d{1,3}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,3}):(\d{2}):(\d{2})[,.](\d{1,3})/;

const parseTime = (hours: string, minutes: string, seconds: string, millis: string) => {
	const value =
		Number(hours) * 3600 +
		Number(minutes) * 60 +
		Number(seconds) +
		Number(millis.padEnd(3, "0").slice(0, 3)) / 1000;
	return Math.round(value * 1000) / 1000;
};

/**
 * Parses a practical subset of SRT: optional numeric index, one timing line,
 * one or more text lines, blank-line separated blocks. BOM and CRLF are accepted.
 */
export function parseSrt(source: string): SrtCue[] {
	const blocks = source
		.replace(/^\uFEFF/, "")
		.replace(/\r\n?/g, "\n")
		.split(/\n{2,}/)
		.map((block) => block.trim())
		.filter(Boolean);
	const cues: SrtCue[] = [];
	blocks.forEach((block, index) => {
		const lines = block.split("\n");
		const timeIndex = lines.findIndex((line) => TIME_LINE.test(line.trim()));
		if (timeIndex < 0) throw new Error(`第 ${index + 1} 条字幕时间格式不正确`);
		const match = lines[timeIndex].trim().match(TIME_LINE);
		if (!match) throw new Error(`第 ${index + 1} 条字幕时间格式不正确`);
		const start = parseTime(match[1], match[2], match[3], match[4]);
		const end = parseTime(match[5], match[6], match[7], match[8]);
		const content = lines
			.slice(timeIndex + 1)
			.join("\n")
			.trim();
		if (!content) throw new Error(`第 ${index + 1} 条字幕内容为空`);
		if (!(end > start)) throw new Error(`第 ${index + 1} 条字幕结束时间必须晚于开始时间`);
		cues.push({ start, end, content });
	});
	if (!cues.length) throw new Error("没有可导入的 SRT 字幕");
	return cues;
}

const formatTime = (seconds: number) => {
	const total = Math.max(0, Math.round(seconds * 1000));
	const millis = total % 1000;
	const whole = Math.floor(total / 1000);
	const hour = Math.floor(whole / 3600);
	const minute = Math.floor(whole / 60) % 60;
	const second = whole % 60;
	return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")},${String(millis).padStart(3, "0")}`;
};

/** Serializes cues in timeline order as standard SRT with comma milliseconds. */
export function toSrt(cues: readonly SrtCue[]): string {
	return [...cues]
		.sort((left, right) => left.start - right.start)
		.map(
			(cue, index) =>
				`${index + 1}\n${formatTime(cue.start)} --> ${formatTime(cue.end)}\n${cue.content.trim()}\n`,
		)
		.join("\n");
}
