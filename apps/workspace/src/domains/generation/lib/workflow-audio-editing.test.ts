import { describe, expect, it } from "vitest";
import { audioClipsWav, audioWaveformPeaks, splitAudioClip } from "./workflow-audio-editing";

describe("audio clip editing", () => {
	it("includes peaks from either channel and retains silence", () => {
		expect(
			audioWaveformPeaks([new Float32Array([0, 0, 0.2, 0]), new Float32Array([0, 0, 0, -0.8])], 2),
		).toEqual([0, expect.closeTo(0.8)]);
		expect(audioWaveformPeaks([new Float32Array([0, 0])], 512)).toEqual([0, 0]);
		expect(audioWaveformPeaks([], 512)).toEqual([]);
	});
	it("splits joined clips without filling a deleted gap", () => {
		const clips = [
			{ start: 0, end: 1 },
			{ start: 3, end: 5 },
		];
		expect(splitAudioClip(clips, 2)).toEqual([
			[
				{ start: 0, end: 1 },
				{ start: 3, end: 4 },
			],
			[{ start: 4, end: 5 }],
		]);
		expect(() => splitAudioClip(clips, 0)).toThrow();
	});
	it("exports stereo WAV in edit order and excludes deleted samples", () => {
		const channels = [new Float32Array([0, 0.5, 0.75, 1]), new Float32Array([0, -0.5, -0.75, -1])];
		const audio = {
			sampleRate: 4,
			length: 4,
			numberOfChannels: 2,
			getChannelData: (index: number) => channels[index],
		};
		const output = audioClipsWav(audio, [
			[
				{ start: 0.75, end: 1 },
				{ start: 0.25, end: 0.5 },
			],
		]);
		const view = new DataView(output);
		expect(new TextDecoder().decode(output.slice(0, 4))).toBe("RIFF");
		expect(view.getUint32(40, true)).toBe(8);
		expect([44, 46, 48, 50].map((offset) => view.getInt16(offset, true))).toEqual([
			32767, -32768, 16384, -16384,
		]);
		expect(() => audioClipsWav(audio, [[{ start: 0, end: 2 }]])).toThrow();
		expect(() => audioClipsWav(audio, [])).toThrow();
	});
});
