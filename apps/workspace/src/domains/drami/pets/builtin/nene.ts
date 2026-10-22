import type { PetDefinition } from "../types";

const hairTop = "bodyGradient";
const skin = { color: "#ffe4e6" } as const;
const collar = { color: "#1e1b4b" } as const;
const blush = { color: "#f43f5e", opacity: 0.45 } as const;
const pupil = { color: "#0f172a" } as const;

/**
 * Nene AI 虚拟少女姬。
 *
 * 造型来自 `doubao_html_20261021_220049.html`：双马尾与呆毛左右反相摆动，
 * 六种姿态除了换配色还换表情（元气眼 / 对角思考眼 / 笑眼 / 受惊叉号眼）。
 */
export const nenePet: PetDefinition = {
	schemaVersion: 1,
	id: "nene",
	name: "Nene 虚拟少女姬",
	description: "二次元少女形象，双马尾与呆毛随状态甩动。",
	art: {
		viewBox: "0 0 100 100",
		pivot: [50, 50],
		pendants: {
			left: {
				pivot: [32, 35],
				shapes: [
					{
						kind: "path",
						d: "M 32 35 C 10 38, 4 60, 8 75 C 12 78, 16 72, 18 60 C 22 45, 32 40, 32 35 Z",
						fill: hairTop,
					},
				],
			},
			right: {
				pivot: [68, 35],
				shapes: [
					{
						kind: "path",
						d: "M 68 35 C 90 38, 96 60, 92 75 C 88 78, 84 72, 82 60 C 78 45, 68 40, 68 35 Z",
						fill: hairTop,
					},
				],
			},
		},
		topknot: {
			pivot: [50, 18],
			shapes: [{ kind: "path", d: "M 50 18 Q 62 4, 66 12 Q 62 16, 52 20 Z", fill: hairTop }],
		},
		body: [
			{ kind: "ellipse", cx: 50, cy: 46, rx: 26, ry: 26, fill: hairTop },
			{ kind: "path", d: "M 36 68 L 50 78 L 64 68 L 60 84 L 40 84 Z", fill: collar },
			{ kind: "path", d: "M 50 72 L 44 78 L 56 78 Z", fill: "aura" },
			{
				kind: "path",
				d: "M 28 42 C 28 62, 40 72, 50 72 C 60 72, 72 62, 72 42 C 72 32, 62 26, 50 26 C 38 26, 28 32, 28 42 Z",
				fill: skin,
			},
			{
				kind: "path",
				d: "M 26 36 C 32 24, 44 24, 50 28 C 56 24, 68 24, 74 36 C 70 34, 62 38, 50 34 C 38 38, 30 34, 26 36 Z",
				fill: hairTop,
			},
		],
		eyes: {
			offset: [50, 48],
			normal: [
				{ kind: "ellipse", cx: -11, cy: 0, rx: 4.5, ry: 6, fill: pupil },
				{ kind: "ellipse", cx: -11, cy: -1, rx: 3.5, ry: 4.5, fill: "eye" },
				{ kind: "ellipse", cx: -12, cy: -2.5, rx: 1.5, ry: 1.5, fill: { color: "#ffffff" } },
				{ kind: "ellipse", cx: -9, cy: 2, rx: 0.8, ry: 0.8, fill: { color: "#ffffff" } },
				{ kind: "ellipse", cx: 11, cy: 0, rx: 4.5, ry: 6, fill: pupil },
				{ kind: "ellipse", cx: 11, cy: -1, rx: 3.5, ry: 4.5, fill: "eye" },
				{ kind: "ellipse", cx: 10, cy: -2.5, rx: 1.5, ry: 1.5, fill: { color: "#ffffff" } },
				{ kind: "ellipse", cx: 13, cy: 2, rx: 0.8, ry: 0.8, fill: { color: "#ffffff" } },
				{ kind: "ellipse", cx: -17, cy: 7, rx: 3.5, ry: 1.8, fill: blush },
				{ kind: "ellipse", cx: 17, cy: 7, rx: 3.5, ry: 1.8, fill: blush },
				{
					kind: "path",
					d: "M -2 9 Q 0 11 2 9",
					fill: "none",
					stroke: { color: "#be123c" },
					strokeWidth: 1.5,
				},
			],
			thinking: [
				{ kind: "ellipse", cx: -11, cy: 0, rx: 4, ry: 5, fill: pupil },
				{ kind: "ellipse", cx: 11, cy: 0, rx: 4, ry: 5, fill: pupil },
				{ kind: "ellipse", cx: -11, cy: -1, rx: 1.2, ry: 1.2, fill: { color: "#ffffff" } },
				{ kind: "ellipse", cx: 11, cy: -1, rx: 1.2, ry: 1.2, fill: { color: "#ffffff" } },
				{
					kind: "path",
					d: "M 16 -6 Q 18 -10 20 -6 Q 18 -2 16 -6 Z",
					fill: { color: "#38bdf8", opacity: 0.8 },
				},
				{
					kind: "path",
					d: "M -2 9 Q 0 8 2 9",
					fill: "none",
					stroke: { color: "#be123c" },
					strokeWidth: 1.5,
				},
			],
			happy: [
				{
					kind: "path",
					d: "M -15 2 Q -11 -5 -7 2",
					fill: "none",
					stroke: pupil,
					strokeWidth: 2.5,
				},
				{ kind: "path", d: "M 7 2 Q 11 -5 15 2", fill: "none", stroke: pupil, strokeWidth: 2.5 },
				{ kind: "ellipse", cx: -17, cy: 8, rx: 4, ry: 2, fill: blush },
				{ kind: "ellipse", cx: 17, cy: 8, rx: 4, ry: 2, fill: blush },
				{ kind: "path", d: "M -3 8 Q 0 13 3 8", fill: { color: "#be123c" } },
			],
			shock: [
				{
					kind: "path",
					d: "M -14 -3 L -8 3 M -14 3 L -8 -3",
					fill: "none",
					stroke: { color: "#ef4444" },
					strokeWidth: 2.2,
				},
				{
					kind: "path",
					d: "M 8 -3 L 14 3 M 8 3 L 14 -3",
					fill: "none",
					stroke: { color: "#ef4444" },
					strokeWidth: 2.2,
				},
				{
					kind: "path",
					d: "M -3 10 Q 0 7 3 10",
					fill: "none",
					stroke: { color: "#ef4444" },
					strokeWidth: 1.5,
				},
			],
		},
	},
	themes: {
		idle: { light: "#f472b6", mid: "#f472b6", dark: "#9333ea", eye: "#38bdf8", aura: "#f472b6" },
		thinking: {
			light: "#38bdf8",
			mid: "#38bdf8",
			dark: "#0284c7",
			eye: "#38bdf8",
			aura: "#38bdf8",
		},
		working: { light: "#4ade80", mid: "#4ade80", dark: "#15803d", eye: "#38bdf8", aura: "#4ade80" },
		waiting: { light: "#fb923c", mid: "#fb923c", dark: "#c2410c", eye: "#38bdf8", aura: "#fb923c" },
		success: { light: "#f472b6", mid: "#db2777", dark: "#be185d", eye: "#38bdf8", aura: "#f472b6" },
		error: { light: "#f87171", mid: "#ef4444", dark: "#dc2626", eye: "#38bdf8", aura: "#f87171" },
		notify: { light: "#fef9c3", mid: "#facc15", dark: "#a16207", eye: "#38bdf8", aura: "#facc15" },
	},
	motion: {
		idle: {
			bodyY: { amplitude: 2.5, frequency: 2.2 },
			rotate: { amplitude: 2, frequency: 1.5 },
			scaleX: { base: 1, amplitude: 0.025, frequency: 2.618 },
			scaleY: { base: 1, amplitude: 0.025, frequency: 2.618 },
			pendantLeft: { amplitude: 6, frequency: 3 },
			pendantRight: { amplitude: -6, frequency: 3 },
			topknot: { amplitude: 7, frequency: 3.2 },
			eyes: "normal",
			aura: 0.35,
		},
		thinking: {
			bodyX: { base: -1.5 },
			bodyY: { base: -1 },
			rotate: { base: -8 },
			scaleX: { base: 0.98 },
			scaleY: { base: 1.02 },
			pendantLeft: { amplitude: 3, frequency: 2 },
			pendantRight: { amplitude: -3, frequency: 2 },
			topknot: { amplitude: 4, frequency: 2.2 },
			eyes: "thinking",
			aura: 0.45,
		},
		working: {
			bodyX: { amplitude: 2, frequency: 10 },
			bodyY: { amplitude: 2, frequency: 8, phase: Math.PI / 2 },
			rotate: { amplitude: 5, frequency: 6 },
			scaleX: { base: 1.03 },
			scaleY: { base: 0.97 },
			pendantLeft: { amplitude: 18, frequency: 12 },
			pendantRight: { amplitude: -18, frequency: 12 },
			topknot: { amplitude: 12, frequency: 14 },
			eyes: "normal",
			aura: 0.55,
		},
		waiting: {
			bodyX: { base: 1.5 },
			bodyY: { base: 2 },
			rotate: { base: 10 },
			pendantLeft: { amplitude: 5, frequency: 2.5 },
			pendantRight: { amplitude: -5, frequency: 2.5 },
			topknot: { amplitude: 6, frequency: 2.8 },
			eyes: "normal",
			aura: 0.4,
		},
		success: {
			bodyY: { base: -3, amplitude: 2, frequency: 4 },
			rotate: { amplitude: 4, frequency: 4 },
			pendantLeft: { base: 10, amplitude: 10, frequency: 6 },
			pendantRight: { base: -10, amplitude: -10, frequency: 6 },
			topknot: { base: 8, amplitude: 8, frequency: 7 },
			eyes: "happy",
			aura: 0.7,
			intro: {
				kind: "jump",
				durationMs: 600,
				amplitude: 16,
				scaleX: 0.92,
				scaleY: 1.12,
				aura: 0.85,
			},
		},
		error: {
			bodyX: { amplitude: 0.8, frequency: 15 },
			bodyY: { base: 1 },
			rotate: { base: -4 },
			pendantLeft: { amplitude: 4, frequency: 4 },
			pendantRight: { amplitude: -4, frequency: 4 },
			topknot: { amplitude: 5, frequency: 4.5 },
			eyes: "shock",
			aura: 0.6,
			intro: {
				kind: "shake",
				durationMs: 400,
				amplitude: 6,
				rotate: 16,
				scaleX: 1.05,
				scaleY: 0.95,
			},
		},
		notify: {
			bodyX: { amplitude: 3, frequency: 5.5 },
			bodyY: { base: -2, amplitude: 2, frequency: 5.5 },
			rotate: { amplitude: 8, frequency: 5 },
			pendantLeft: { amplitude: 11, frequency: 6.5 },
			pendantRight: { amplitude: -11, frequency: 6.5 },
			topknot: { amplitude: 14, frequency: 7 },
			eyes: "normal",
			aura: 1,
			intro: {
				kind: "shake",
				durationMs: 500,
				amplitude: 8,
				rotate: 14,
				scaleX: 1.05,
				scaleY: 0.95,
			},
		},
	},
};
