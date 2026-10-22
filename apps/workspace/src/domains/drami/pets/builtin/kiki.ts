import type { PetDefinition } from "../types";

/**
 * Kiki — 机械小狐狸，尾巴与耳朵各自摆动。
 *
 * 造型与六种姿态的配色、动作取自用户提供的 Doubao 原型
 * `doubao_html_20261021_213527.html`，换算成了声明式宠物包。
 */

const bodyPath = "M 40 22 C 54 22 62 36 40 56 C 18 36 26 22 40 22 Z";
const faceMaskPath = "M 28 35 C 34 33 46 33 52 35 C 50 45 30 45 28 35 Z";
const tailPath = "M 0 0 Q 14 -10 9 -22 Q 5 -18 0 -10 Z";
const halfTurn = Math.PI;

const innerEar = { color: "#ffedd5", opacity: 0.6 };
const earCrease = { color: "#9a3412", opacity: 0.4 };
const furLine = { color: "#9a3412", opacity: 0.5 };
const eyeSocket = { color: "#0f172a" };
const innerEye = { color: "#ffffff" };

export const kikiPet: PetDefinition = {
	schemaVersion: 1,
	id: "kiki",
	name: "Kiki",
	description: "机械小狐狸，尾巴与耳朵随状态摆动。",
	art: {
		viewBox: "0 0 80 80",
		pivot: [40, 42],
		body: [
			{ kind: "path", d: bodyPath, fill: "bodyGradient" },
			{ kind: "ellipse", cx: 34, cy: 28, rx: 7, ry: 4, fill: { color: "#ffffff", opacity: 0.25 } },
			{ kind: "path", d: faceMaskPath, fill: { color: "#1e293b" } },
			{ kind: "ellipse", cx: 40, cy: 46, rx: 1.5, ry: 1.5, fill: { color: "#1e293b" } },
		],
		eyes: {
			offset: [40, 39],
			normal: [
				{ kind: "ellipse", cx: -8, cy: 0, rx: 3, ry: 3, fill: "eye" },
				{ kind: "ellipse", cx: 8, cy: 0, rx: 3, ry: 3, fill: "eye" },
				{ kind: "ellipse", cx: -8, cy: 0, rx: 1.4, ry: 1.4, fill: eyeSocket },
				{ kind: "ellipse", cx: 8, cy: 0, rx: 1.4, ry: 1.4, fill: eyeSocket },
				{ kind: "ellipse", cx: -7.2, cy: -1.2, rx: 0.7, ry: 0.7, fill: innerEye },
				{ kind: "ellipse", cx: 8.8, cy: -1.2, rx: 0.7, ry: 0.7, fill: innerEye },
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
					d: "M -10 -3 L -6 3 M -10 3 L -6 -3",
					fill: "none",
					stroke: "eye",
					strokeWidth: 2.2,
				},
				{
					kind: "path",
					d: "M 6 -3 L 10 3 M 6 3 L 10 -3",
					fill: "none",
					stroke: "eye",
					strokeWidth: 2.2,
				},
			],
		},
		appendage: {
			kind: "tail",
			origin: [50, 52],
			path: tailPath,
			detail: [
				{
					kind: "path",
					d: "M 2 -2 Q 10 -9 7 -17",
					fill: "none",
					stroke: furLine,
					strokeWidth: 1.2,
				},
			],
		},
		ears: {
			left: {
				pivot: [26, 20],
				shapes: [
					{ kind: "path", d: "M 26 30 L 18 12 L 32 22 Z", fill: "bodyGradient" },
					{ kind: "path", d: "M 27 28 L 22 16 L 30 22 Z", fill: innerEar },
					{
						kind: "path",
						d: "M 23 20 L 28 26",
						fill: "none",
						stroke: earCrease,
						strokeWidth: 0.8,
					},
				],
			},
			right: {
				pivot: [54, 20],
				shapes: [
					{ kind: "path", d: "M 54 30 L 62 12 L 48 22 Z", fill: "bodyGradient" },
					{ kind: "path", d: "M 53 28 L 58 16 L 50 22 Z", fill: innerEar },
					{
						kind: "path",
						d: "M 57 20 L 52 26",
						fill: "none",
						stroke: earCrease,
						strokeWidth: 0.8,
					},
				],
			},
		},
	},
	themes: {
		idle: {
			light: "#fed7aa",
			mid: "#fb923c",
			dark: "#c2410c",
			eye: "#38bdf8",
			aura: "#fb923c",
		},
		thinking: {
			light: "#e0f2fe",
			mid: "#38bdf8",
			dark: "#0284c7",
			eye: "#bae6fd",
			aura: "#38bdf8",
		},
		working: {
			light: "#dcfce7",
			mid: "#4ade80",
			dark: "#15803d",
			eye: "#ffffff",
			aura: "#4ade80",
		},
		waiting: {
			light: "#ffedd5",
			mid: "#fb923c",
			dark: "#9a3412",
			eye: "#fdba74",
			aura: "#fb923c",
		},
		success: {
			light: "#fbcfe8",
			mid: "#f472b6",
			dark: "#db2777",
			eye: "#f472b6",
			aura: "#f472b6",
		},
		error: {
			light: "#fee2e2",
			mid: "#f87171",
			dark: "#dc2626",
			eye: "#f87171",
			aura: "#f87171",
		},
		notify: {
			light: "#fef3c7",
			mid: "#fbbf24",
			dark: "#b45309",
			eye: "#78350f",
			aura: "#f59e0b",
		},
	},
	motion: {
		idle: {
			bodyY: { amplitude: 2, frequency: 2 },
			rotate: { amplitude: 2, frequency: 1.5 },
			appendage: { amplitude: 18, frequency: 4 },
			earLeft: { amplitude: 4, frequency: 2.8 },
			earRight: { amplitude: -4, frequency: 2.8, phase: 0.5 },
			scaleX: { base: 1, amplitude: 0.02, frequency: 2.2 },
			scaleY: { base: 1, amplitude: 0.02, frequency: 2.2 },
			aura: 0.35,
			eyes: "normal",
		},
		thinking: {
			bodyX: { base: -1 },
			bodyY: { base: -1 },
			rotate: { base: -8 },
			appendage: { amplitude: 6, frequency: 2 },
			earLeft: { base: -6 },
			earRight: { base: -6 },
			scaleX: { base: 0.98, amplitude: 0.02, frequency: 2.2 },
			scaleY: { base: 1.02, amplitude: 0.02, frequency: 2.2 },
			aura: 0.6,
			eyes: "normal",
		},
		working: {
			bodyX: { amplitude: 1.5, frequency: 12 },
			bodyY: { amplitude: 1.5, frequency: 10, phase: halfTurn },
			rotate: { amplitude: 5, frequency: 8 },
			appendage: { amplitude: 35, frequency: 15 },
			earLeft: { amplitude: 3, frequency: 10 },
			earRight: { amplitude: -3, frequency: 10, phase: 1 },
			scaleX: { base: 1.02, amplitude: 0.02, frequency: 2.2 },
			scaleY: { base: 0.98, amplitude: 0.02, frequency: 2.2, phase: halfTurn },
			aura: 0.85,
			eyes: "normal",
		},
		waiting: {
			bodyX: { base: 1 },
			bodyY: { base: 2 },
			rotate: { base: 12 },
			appendage: { base: 10 },
			earLeft: { base: 8 },
			earRight: { base: -8 },
			scaleX: { base: 1, amplitude: 0.02, frequency: 2.2 },
			scaleY: { base: 1, amplitude: 0.02, frequency: 2.2 },
			aura: 0.5,
			eyes: "normal",
		},
		success: {
			bodyY: { base: -3, amplitude: 2, frequency: 5 },
			rotate: { amplitude: 6, frequency: 5 },
			appendage: { base: 25, amplitude: 20, frequency: 8 },
			earLeft: { amplitude: 5, frequency: 6 },
			earRight: { amplitude: -5, frequency: 6, phase: 0.6 },
			scaleX: { base: 1, amplitude: 0.02, frequency: 2.2 },
			scaleY: { base: 1, amplitude: 0.02, frequency: 2.2 },
			aura: 0.7,
			eyes: "happy",
			intro: {
				kind: "jump",
				durationMs: 600,
				amplitude: 16,
				rotate: 0,
				scaleX: 0.9,
				scaleY: 1.15,
				aura: 0.9,
			},
		},
		error: {
			bodyX: { amplitude: 0.8, frequency: 15 },
			rotate: { base: -4 },
			appendage: { base: -15 },
			earLeft: { base: -12 },
			earRight: { base: -12 },
			aura: 0.5,
			eyes: "shock",
			intro: {
				kind: "shake",
				durationMs: 400,
				amplitude: 6,
				rotate: 15,
				scaleX: 1.05,
				scaleY: 0.95,
				aura: 0.9,
			},
		},
		notify: {
			bodyX: { amplitude: 3, frequency: 5.5 },
			bodyY: { base: -2, amplitude: 2, frequency: 5.5 },
			rotate: { amplitude: 7, frequency: 5 },
			earLeft: { amplitude: 9, frequency: 6 },
			earRight: { amplitude: -9, frequency: 6 },
			scaleX: { base: 1, amplitude: 0.03, frequency: 6 },
			scaleY: { base: 1, amplitude: 0.03, frequency: 6, phase: Math.PI },
			appendage: { frequency: 6, amplitude: 1.1 },
			aura: 0.95,
			eyes: "normal",
			intro: {
				kind: "shake",
				durationMs: 500,
				amplitude: 8,
				rotate: 13,
				scaleX: 1.05,
				scaleY: 0.95,
				aura: 1,
			},
		},
	},
};
