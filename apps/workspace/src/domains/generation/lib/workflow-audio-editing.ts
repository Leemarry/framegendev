export type AudioRange = { start: number; end: number };
export type AudioClip = AudioRange[];

/** Peak envelope across all channels; silence remains zero. */
export function audioWaveformPeaks(channels: Float32Array[], count = 512): number[] {
	if (!channels.length || !channels[0].length || count < 1 || !Number.isInteger(count)) return [];
	const length = channels[0].length;
	return Array.from({ length: Math.min(count, length) }, (_, bin) => {
		const bins = Math.min(count, length);
		let peak = 0;
		for (const channel of channels)
			for (
				let sample = Math.floor((bin * length) / bins);
				sample < Math.floor(((bin + 1) * length) / bins);
				sample++
			)
				peak = Math.max(peak, Math.abs(channel[sample] || 0));
		return Math.min(1, peak);
	});
}

/**
 * 读取音频文件的波形峰值，供节点内播放器画波形。
 *
 * 浏览器能播放、但 `decodeAudioData` 不支持的封装格式会抛错：调用方据此只提示
 * 「无法显示波形」，播放本身不受影响（官方 `audioPlayer.vue` 同款处理）。
 * 整段解码后只保留 128 个峰值；超长素材可改为服务端分段提取。
 */
export async function decodeAudioPeaks(
	src: string,
	signal?: AbortSignal,
	count = 128,
): Promise<number[]> {
	const response = await fetch(src, { signal });
	if (!response.ok) throw new Error("音频读取失败");
	const bytes = await response.arrayBuffer();
	signal?.throwIfAborted();
	const buffer = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes);
	signal?.throwIfAborted();
	return audioWaveformPeaks(
		Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index)),
		count,
	);
}

export const clipDuration = (clip: AudioClip) =>
	clip.reduce((sum, range) => sum + range.end - range.start, 0);

/** Split by edited time, preserving source gaps within joined clips. */
export function splitAudioClip(clip: AudioClip, time: number): [AudioClip, AudioClip] {
	if (!Number.isFinite(time) || time <= 0 || time >= clipDuration(clip))
		throw new Error("请将游标移到片段内部");
	const left: AudioClip = [],
		right: AudioClip = [];
	let offset = 0;
	for (const range of clip) {
		const length = range.end - range.start;
		if (time >= offset + length) left.push(range);
		else if (time <= offset) right.push(range);
		else {
			left.push({ start: range.start, end: range.start + time - offset });
			right.push({ start: range.start + time - offset, end: range.end });
		}
		offset += length;
	}
	return [left, right];
}

/** Encode selected source samples in edit order as interleaved PCM16 WAV. */
export function audioClipsWav(
	audio: Pick<AudioBuffer, "sampleRate" | "length" | "numberOfChannels" | "getChannelData">,
	clips: AudioClip[],
): ArrayBuffer {
	const ranges = clips.flat().map(({ start, end }) => {
		if (
			!Number.isFinite(start) ||
			!Number.isFinite(end) ||
			start < 0 ||
			end <= start ||
			end > audio.length / audio.sampleRate + 1e-6
		)
			throw new Error("音频片段范围无效");
		return {
			start: Math.round(start * audio.sampleRate),
			end: Math.min(audio.length, Math.round(end * audio.sampleRate)),
		};
	});
	const frames = ranges.reduce((sum, range) => sum + range.end - range.start, 0);
	const bytes = frames * audio.numberOfChannels * 2;
	if (!frames) throw new Error("请至少保留一个有效片段");
	if (bytes > 256 * 1024 * 1024) throw new Error("剪辑结果过大，请减少片段长度（上限 256 MB）");
	const buffer = new ArrayBuffer(44 + bytes),
		view = new DataView(buffer);
	const write = (offset: number, value: string) => {
		for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
	};
	write(0, "RIFF");
	view.setUint32(4, 36 + bytes, true);
	write(8, "WAVE");
	write(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, audio.numberOfChannels, true);
	view.setUint32(24, audio.sampleRate, true);
	view.setUint32(28, audio.sampleRate * audio.numberOfChannels * 2, true);
	view.setUint16(32, audio.numberOfChannels * 2, true);
	view.setUint16(34, 16, true);
	write(36, "data");
	view.setUint32(40, bytes, true);
	const channels = Array.from({ length: audio.numberOfChannels }, (_, index) =>
		audio.getChannelData(index),
	);
	let offset = 44;
	for (const range of ranges)
		for (let frame = range.start; frame < range.end; frame++)
			for (const channel of channels) {
				const sample = Math.max(-1, Math.min(1, channel[frame] || 0));
				view.setInt16(offset, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
				offset += 2;
			}
	return buffer;
}
