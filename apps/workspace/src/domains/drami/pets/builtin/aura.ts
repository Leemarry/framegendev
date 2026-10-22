import type { PetDefinition } from "../types";

/**
 * AURA 赛博全息智核。
 *
 * 造型来自 `doubao_html_20261021_215442.html`：核心智核 + 两层同心全息光环。
 * 光环是恒速自转而不是振荡，速度按姿态写在 `motion[pose].rings` 里；核心
 * 的呼吸、漂移和姿态切换时的跃起/抖动仍由通用通道驱动。
 */
export const auraPet: PetDefinition = {
	schemaVersion: 1,
	id: "aura",
	name: "AURA 赛博全息智核",
	description: "全息量子智核，双层光环随状态加速旋转。",
	art: {
		viewBox: "0 0 100 100",
		pivot: [50, 50],
		rings: [
			{ r: 42, strokeWidth: 1.5, dash: "8 6", opacity: 0.4, stroke: "aura" },
			{ r: 34, strokeWidth: 1, dash: "3 9", opacity: 0.6, stroke: { color: "#a855f7" } },
		],
		body: [
			{
				kind: "ellipse",
				cx: 50,
				cy: 50,
				rx: 26,
				ry: 26,
				fill: "none",
				stroke: "bodyGradient",
				strokeWidth: 3,
			},
			{
				kind: "ellipse",
				cx: 50,
				cy: 50,
				rx: 22,
				ry: 22,
				fill: { color: "#090d16" },
				stroke: "bodyGradient",
				strokeWidth: 1.5,
			},
			{ kind: "ellipse", cx: 50, cy: 50, rx: 14, ry: 14, fill: "bodyGradient" },
			{ kind: "ellipse", cx: 50, cy: 50, rx: 8, ry: 8, fill: { color: "#ffffff", opacity: 0.9 } },
		],
		eyes: {
			offset: [50, 50],
			normal: [
				{ kind: "ellipse", cx: -7, cy: 0, rx: 3, ry: 2, fill: "aura" },
				{ kind: "ellipse", cx: 7, cy: 0, rx: 3, ry: 2, fill: "aura" },
			],
			happy: [
				{
					kind: "path",
					d: "M -10 -1 Q -7 -5 -4 -1",
					fill: "none",
					stroke: "eye",
					strokeWidth: 2.5,
				},
				{ kind: "path", d: "M 4 -1 Q 7 -5 10 -1", fill: "none", stroke: "eye", strokeWidth: 2.5 },
			],
			shock: [
				{
					kind: "path",
					d: "M -9 -3 L -3 3 M -9 3 L -3 -3",
					fill: "none",
					stroke: { color: "#f87171" },
					strokeWidth: 2.2,
				},
				{
					kind: "path",
					d: "M 3 -3 L 9 3 M 3 3 L 9 -3",
					fill: "none",
					stroke: { color: "#f87171" },
					strokeWidth: 2.2,
				},
			],
			thinking: [
				{
					kind: "path",
					d: "M -9 0 L -4 0",
					fill: "none",
					stroke: "eye",
					strokeWidth: 2.4,
				},
				{ kind: "path", d: "M 4 0 L 9 0", fill: "none", stroke: "eye", strokeWidth: 2.4 },
			],
		},
	},
	themes: {
		idle: { light: "#38bdf8", mid: "#38bdf8", dark: "#0284c7", eye: "#ffffff", aura: "#38bdf8" },
		thinking: {
			light: "#c084fc",
			mid: "#c084fc",
			dark: "#7e22ce",
			eye: "#ffffff",
			aura: "#c084fc",
		},
		working: { light: "#4ade80", mid: "#4ade80", dark: "#15803d", eye: "#ffffff", aura: "#4ade80" },
		waiting: { light: "#fb923c", mid: "#fb923c", dark: "#c2410c", eye: "#ffffff", aura: "#fb923c" },
		success: { light: "#f472b6", mid: "#f472b6", dark: "#db2777", eye: "#ffffff", aura: "#f472b6" },
		error: { light: "#f87171", mid: "#f87171", dark: "#dc2626", eye: "#ffffff", aura: "#f87171" },
		notify: { light: "#fef9c3", mid: "#facc15", dark: "#a16207", eye: "#ffffff", aura: "#facc15" },
	},
	motion: {
		idle: {
			bodyX: { amplitude: 2, frequency: 2 },
			bodyY: { amplitude: 3, frequency: 2.5, phase: Math.PI / 2 },
			rotate: { amplitude: 4, frequency: 1.5 },
			scaleX: { base: 1, amplitude: 0.02, frequency: 2.856 },
			scaleY: { base: 1, amplitude: 0.02, frequency: 2.856 },
			rings: [{ speed: 25 }, { speed: -35 }],
			eyes: "normal",
			aura: 0.4,
		},
		thinking: {
			bodyX: { amplitude: 1.5, frequency: 4 },
			bodyY: { base: -3, amplitude: 2, frequency: 5 },
			rotate: { base: -12, amplitude: 6, frequency: 3 },
			scaleX: { base: 0.96 },
			scaleY: { base: 0.96 },
			rings: [{ speed: 80 }, { speed: -120 }],
			eyes: "thinking",
			aura: 0.5,
		},
		working: {
			bodyX: { amplitude: 2.5, frequency: 14 },
			bodyY: { amplitude: 2.5, frequency: 12, phase: Math.PI / 2 },
			rotate: { amplitude: 15, frequency: 10 },
			scaleX: { base: 1.05 },
			scaleY: { base: 1.05 },
			rings: [{ speed: 160 }, { speed: -220 }],
			eyes: "normal",
			aura: 0.6,
		},
		waiting: {
			bodyX: { base: -2 },
			bodyY: { base: 2 },
			rotate: { base: 8 },
			rings: [{ speed: 15 }, { speed: -20 }],
			eyes: "normal",
			aura: 0.45,
		},
		success: {
			bodyY: { base: -4, amplitude: 2.5, frequency: 4 },
			rotate: { amplitude: 8, frequency: 4 },
			rings: [{ speed: 40 }, { speed: -60 }],
			eyes: "happy",
			aura: 0.7,
			intro: {
				kind: "jump",
				durationMs: 600,
				amplitude: 18,
				scaleX: 1.12,
				scaleY: 1.12,
				aura: 0.9,
			},
		},
		error: {
			bodyX: { amplitude: 0.8, frequency: 20 },
			bodyY: { base: 1 },
			rotate: { base: 6 },
			rings: [{ speed: 20 }, { speed: -30 }],
			eyes: "shock",
			aura: 0.65,
			intro: {
				kind: "shake",
				durationMs: 400,
				amplitude: 7,
				rotate: 22,
				scaleX: 1.08,
				scaleY: 1.08,
			},
		},
		notify: {
			bodyX: { amplitude: 2.6, frequency: 5 },
			bodyY: { base: -2, amplitude: 2, frequency: 5 },
			rotate: { amplitude: 7, frequency: 5.5 },
			rings: [{ speed: 60 }, { speed: -80 }],
			eyes: "normal",
			aura: 1,
			intro: {
				kind: "shake",
				durationMs: 500,
				amplitude: 8,
				rotate: 18,
				scaleX: 1.06,
				scaleY: 1.06,
			},
		},
	},
};
