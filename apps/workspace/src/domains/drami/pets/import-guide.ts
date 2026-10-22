import { dramiPoseFallbacks, dramiPoseLabels, requiredDramiPoses } from "../pose";
import { petSchemaVersion, type PetDefinition } from "./types";

/**
 * 示例宠物包。
 *
 * 这里的对象同时充当两件事：设置页「复制示例」按钮的内容，以及给 AI 的
 * 提示词模板里的结构参考。用真实对象而不是手写 JSON 字符串，示例就永远
 * 与 `PetDefinition` 类型和 `parsePetDefinition` 的校验保持一致。
 */
const examplePet: PetDefinition = {
	schemaVersion: petSchemaVersion,
	id: "mochi",
	name: "Mochi 小糯米",
	description: "示例宠物包：一只会呼吸的糯米团子，复制后替换 art 里的形状即可。",
	art: {
		viewBox: "0 0 100 100",
		pivot: [50, 55],
		body: [
			{ kind: "ellipse", cx: 50, cy: 55, rx: 26, ry: 24, fill: "bodyGradient" },
			{ kind: "ellipse", cx: 41, cy: 45, rx: 9, ry: 6, fill: "glass" },
		],
		eyes: {
			offset: [50, 54],
			normal: [
				{ kind: "ellipse", cx: -8, cy: 0, rx: 2.6, ry: 3.4, fill: "eye" },
				{ kind: "ellipse", cx: 8, cy: 0, rx: 2.6, ry: 3.4, fill: "eye" },
			],
			happy: [
				{ kind: "path", d: "M -11 1 Q -8 -4 -5 1", fill: "none", stroke: "eye", strokeWidth: 2 },
				{ kind: "path", d: "M 5 1 Q 8 -4 11 1", fill: "none", stroke: "eye", strokeWidth: 2 },
			],
			shock: [
				{
					kind: "path",
					d: "M -11 -3 L -5 3 M -11 3 L -5 -3",
					fill: "none",
					stroke: "eye",
					strokeWidth: 2,
				},
				{
					kind: "path",
					d: "M 5 -3 L 11 3 M 5 3 L 11 -3",
					fill: "none",
					stroke: "eye",
					strokeWidth: 2,
				},
			],
		},
	},
	themes: {
		idle: { light: "#fda4af", mid: "#fb7185", dark: "#be123c", eye: "#1f2937", aura: "#fb7185" },
		thinking: {
			light: "#93c5fd",
			mid: "#60a5fa",
			dark: "#1d4ed8",
			eye: "#1f2937",
			aura: "#60a5fa",
		},
		working: { light: "#86efac", mid: "#4ade80", dark: "#15803d", eye: "#1f2937", aura: "#4ade80" },
		waiting: { light: "#fdba74", mid: "#fb923c", dark: "#c2410c", eye: "#1f2937", aura: "#fb923c" },
		success: { light: "#f9a8d4", mid: "#f472b6", dark: "#be185d", eye: "#1f2937", aura: "#f472b6" },
		error: { light: "#fca5a5", mid: "#f87171", dark: "#b91c1c", eye: "#1f2937", aura: "#f87171" },
	},
	motion: {
		idle: {
			bodyY: { amplitude: 2.5, frequency: 2 },
			scaleX: { base: 1, amplitude: 0.02, frequency: 2.6 },
			scaleY: { base: 1, amplitude: 0.02, frequency: 2.6 },
			eyes: "normal",
			aura: 0.35,
		},
		thinking: { rotate: { base: -6 }, eyes: "normal", aura: 0.45 },
		working: {
			bodyX: { amplitude: 1.5, frequency: 9 },
			rotate: { amplitude: 4, frequency: 6 },
			eyes: "normal",
			aura: 0.55,
		},
		waiting: { bodyX: { base: 1.5 }, rotate: { base: 8 }, eyes: "normal", aura: 0.4 },
		success: {
			bodyY: { base: -3, amplitude: 2, frequency: 4 },
			eyes: "happy",
			aura: 0.7,
			intro: { kind: "jump", durationMs: 600, amplitude: 14, scaleX: 0.94, scaleY: 1.1 },
		},
		error: {
			rotate: { base: -4 },
			eyes: "shock",
			aura: 0.6,
			intro: { kind: "shake", durationMs: 400, amplitude: 5, rotate: 12 },
		},
	},
};

/** 可直接粘贴进导入框的示例宠物包。 */
export const petExampleJson = JSON.stringify(examplePet, null, 2);

/** 导入步骤，界面按顺序展示。 */
export const petImportSteps: readonly string[] = [
	"复制下面的提示词，交给任意 AI 助手，让它按这份结构生成一只新宠物；或者直接复制示例包手动改。",
	"拿到返回的 JSON 后，点「导入新宠物」把它粘贴进输入框。",
	"导入成功后这只宠物会出现在列表里并成为主使用的宠物，随时可以切回其它宠物。",
	"如果导入失败，输入框下方会指出具体是哪个字段不对，改好再导入即可。",
];

/**
 * 给 AI 的提示词模板。
 *
 * 目标不是让用户读 schema，而是把「照着改」这件事讲清楚：字段含义、姿态固定
 * 叫什么、颜色关键字怎么用，最后附一份完整示例。姿态清单从 `pose.ts` 派生，
 * 以后再加姿态时提示词不会和校验规则对不上。
 */
const requiredPoseText = requiredDramiPoses.join(" / ");

/** 可缺省姿态的说明，例如「notify（通知）可省略，省略时沿用 waiting」。 */
const optionalPoseText = Object.entries(dramiPoseFallbacks)
	.map(
		([pose, fallback]) =>
			`${pose}（${dramiPoseLabels[pose as keyof typeof dramiPoseLabels]}）可省略，省略时沿用 ${fallback}`,
	)
	.join("；");

export const petPackagePrompt = [
	"请为我生成一枚 Drami 电子小宠物的宠物包 JSON，我会把它粘贴进产品的「设置 → Drami 动效 → 导入新宠物」。",
	"",
	"硬性要求：",
	"1. 只输出 JSON 本体，不要 Markdown 代码块、不要解释文字。",
	"2. 顶层字段：schemaVersion 固定为 1；id 用 2~40 位小写字母/数字/连字符且不能与已有宠物重名；name 不超过 40 字；description 可选。",
	'3. art：viewBox 用 "0 0 100 100"；pivot 是主体旋转缩放的中心点；body 是若干形状组成的造型；eyes 必须给出 offset 与 normal / happy / shock 三组形状，可选 thinking。',
	'4. 形状只有两种：{ kind: "path", d } 用 SVG 路径，{ kind: "ellipse", cx, cy, rx, ry } 用椭圆（圆就写 rx=ry）。',
	'5. 颜色只有两种写法：关键字 bodyGradient / bodyInner / glass / eye / aura / none（会跟随姿态自动变色），或固定色 { color: "#rrggbb", opacity }。',
	`6. themes 必须写满这些姿态：${requiredPoseText}，每种给 light / mid / dark / eye / aura 五个颜色。`,
	`7. motion 也要写满同样的姿态。每个通道都是振荡：value = base + amplitude × sin(frequency × 秒 + phase)，frequency 单位是弧度/秒。可用通道：bodyX、bodyY、rotate、scaleX、scaleY、earLeft、earRight、pendantLeft、pendantRight、topknot。`,
	`8. 另外有可选姿态：${optionalPoseText}。要写就按同样结构写一份配色和动作，不写也能正常导入。`,
	'9. 姿态切换的一次性动作写在 motion[姿态].intro：{ kind: "jump" 或 "shake", durationMs, amplitude, rotate?, scaleX?, scaleY? }。success 通常 jump、error 通常 shake。',
	"10. eyes 取 normal / happy / shock / thinking，success 用 happy、error 用 shock。",
	"11. 可选造型部件：appendage（tentacles 触须或 tail 尾巴）、ears（左右耳）、pendants（左右双马尾）、topknot（呆毛）、rings（同心旋转光环，速度写在 motion[姿态].rings 里）、aura（背景光环）。",
	"12. 造型尽量对称、重心落在 pivot 附近，尺寸控制在 viewBox 内。",
	"",
	"下面是一份完整可用的示例，请保持同样的结构和字段风格：",
	petExampleJson,
].join("\n");
