import type { PetDefinition } from "../types";

/**
 * Nomi — 紫色果冻小宠物，触须随姿态摆动。
 *
 * 造型与六种姿态的配色、动作取自用户提供的 Doubao 原型
 * `doubao_html_20261021_212209.html`，换算成了声明式宠物包。
 */

const bodyPath =
	"M 30 72 C 30 42 48 26 80 26 C 112 26 130 42 130 72 C 130 80 124 86 116 80 C 108 74 96 78 80 72 C 64 78 52 74 44 80 C 36 86 30 80 30 72 Z";

const halfTurn = Math.PI;

export const nomiPet: PetDefinition = {
	schemaVersion: 1,
	id: "nomi",
	name: "Nomi",
	description: "紫色果冻小宠物，触须随状态轻轻摆动。",
	art: {
		viewBox: "0 0 160 160",
		pivot: [80, 72],
		body: [
			{ kind: "path", d: bodyPath, fill: "bodyGradient" },
			{ kind: "path", d: bodyPath, fill: "bodyInner" },
			{ kind: "ellipse", cx: 62, cy: 42, rx: 20, ry: 11, fill: "glass" },
		],
		eyes: {
			offset: [80, 62],
			normal: [
				{ kind: "ellipse", cx: -11, cy: 0, rx: 4, ry: 6.5, fill: "eye" },
				{ kind: "ellipse", cx: 11, cy: 0, rx: 4, ry: 6.5, fill: "eye" },
				{ kind: "ellipse", cx: -9, cy: -2, rx: 1.4, ry: 1.4, fill: { color: "#ffffff" } },
				{ kind: "ellipse", cx: 13, cy: -2, rx: 1.4, ry: 1.4, fill: { color: "#ffffff" } },
			],
			happy: [
				{
					kind: "path",
					d: "M -14 0 Q -10 -7 -6 0",
					fill: "none",
					stroke: "eye",
					strokeWidth: 3.2,
				},
				{ kind: "path", d: "M 6 0 Q 10 -7 14 0", fill: "none", stroke: "eye", strokeWidth: 3.2 },
			],
			shock: [
				{
					kind: "path",
					d: "M -15 -5 L -7 5 M -15 5 L -7 -5",
					fill: "none",
					stroke: "eye",
					strokeWidth: 3,
				},
				{
					kind: "path",
					d: "M 7 -5 L 15 5 M 7 5 L 15 -5",
					fill: "none",
					stroke: "eye",
					strokeWidth: 3,
				},
			],
		},
		appendage: {
			kind: "tentacles",
			count: 5,
			startX: 44,
			stepX: 18,
			startY: 106,
			length: 34,
			amplitude: 4,
			strokeWidth: 3,
		},
		aura: { cx: 80, cy: 82, r: 72, strokeWidth: 2.5, dash: "6 5" },
	},
	themes: {
		idle: {
			light: "#f3e8ff",
			mid: "#d8b4fe",
			dark: "#a855f7",
			eye: "#4c1d95",
			aura: "#c084fc",
		},
		thinking: {
			light: "#e0f2fe",
			mid: "#7dd3fc",
			dark: "#0284c7",
			eye: "#075985",
			aura: "#38bdf8",
		},
		working: {
			light: "#dcfce7",
			mid: "#86efac",
			dark: "#16a34a",
			eye: "#14532d",
			aura: "#4ade80",
		},
		waiting: {
			light: "#ffedd5",
			mid: "#fdba74",
			dark: "#ea580c",
			eye: "#7c2d12",
			aura: "#fb923c",
		},
		success: {
			light: "#fce7f3",
			mid: "#f9a8d4",
			dark: "#db2777",
			eye: "#9d174d",
			aura: "#f472b6",
		},
		error: {
			light: "#fee2e2",
			mid: "#fca5a5",
			dark: "#dc2626",
			eye: "#7f1d1d",
			aura: "#f87171",
		},
		notify: {
			light: "#fef9c3",
			mid: "#fde047",
			dark: "#ca8a04",
			eye: "#422006",
			aura: "#facc15",
		},
	},
	motion: {
		idle: {
			bodyX: { amplitude: 2, frequency: 1.6 },
			bodyY: { amplitude: 3, frequency: 2, phase: halfTurn },
			rotate: { amplitude: 3, frequency: 1.2 },
			scaleX: { base: 1, amplitude: 0.02, frequency: 2 },
			scaleY: { base: 1, amplitude: 0.02, frequency: 2, phase: halfTurn },
			appendage: { frequency: 2.6, amplitude: 1 },
			aura: 0.35,
			eyes: "normal",
		},
		thinking: {
			bodyX: { amplitude: 1.4, frequency: 2.4 },
			bodyY: { base: -4, amplitude: 1.2, frequency: 3 },
			rotate: { base: -10, amplitude: 4, frequency: 2 },
			scaleX: { base: 0.95 },
			scaleY: { base: 1.05 },
			appendage: { frequency: 3.6, amplitude: 1 },
			aura: 0.7,
			eyes: "normal",
		},
		working: {
			bodyX: { amplitude: 2.4, frequency: 6.5 },
			bodyY: { amplitude: 2.2, frequency: 5.5, phase: halfTurn },
			rotate: { amplitude: 7, frequency: 5 },
			scaleX: { base: 1, amplitude: 0.04, frequency: 7.5 },
			scaleY: { base: 1, amplitude: 0.04, frequency: 7.5, phase: halfTurn },
			appendage: { frequency: 7, amplitude: 1.2 },
			aura: 0.9,
			eyes: "normal",
		},
		waiting: {
			bodyX: { base: -3, amplitude: 1, frequency: 1.4 },
			bodyY: { base: 2, amplitude: 1.4, frequency: 1.4, phase: halfTurn },
			rotate: { base: 12 },
			appendage: { frequency: 2.2, amplitude: 1 },
			aura: 0.45,
			eyes: "normal",
		},
		success: {
			bodyX: { amplitude: 2.2, frequency: 4 },
			bodyY: { base: -4, amplitude: 2.4, frequency: 4 },
			rotate: { amplitude: 6, frequency: 4 },
			scaleX: { base: 1, amplitude: 0.03, frequency: 8.5 },
			scaleY: { base: 1, amplitude: 0.03, frequency: 8.5, phase: halfTurn },
			appendage: { frequency: 6, amplitude: 1.1 },
			aura: 0.72,
			eyes: "happy",
			intro: {
				kind: "jump",
				durationMs: 600,
				amplitude: 16,
				rotate: 8,
				scaleX: 0.9,
				scaleY: 1.14,
				aura: 0.95,
			},
		},
		error: {
			bodyX: { amplitude: 0.6, frequency: 11 },
			rotate: { base: 5 },
			appendage: { frequency: 2.8, amplitude: 1 },
			aura: 0.55,
			eyes: "shock",
			intro: {
				kind: "shake",
				durationMs: 450,
				amplitude: 7,
				rotate: 16,
				scaleX: 1.06,
				scaleY: 0.94,
				aura: 0.92,
			},
		},
		notify: {
			bodyX: { amplitude: 3.4, frequency: 5.5 },
			bodyY: { base: -2, amplitude: 2.2, frequency: 5.5, phase: halfTurn },
			rotate: { amplitude: 8, frequency: 5 },
			scaleX: { base: 1, amplitude: 0.03, frequency: 6 },
			scaleY: { base: 1, amplitude: 0.03, frequency: 6, phase: halfTurn },
			appendage: { frequency: 6.5, amplitude: 1.15 },
			aura: 0.95,
			eyes: "normal",
			intro: {
				kind: "shake",
				durationMs: 500,
				amplitude: 9,
				rotate: 12,
				scaleX: 1.05,
				scaleY: 0.95,
				aura: 1,
			},
		},
	},
};
