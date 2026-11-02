import type { PromptLibraryEntry } from "./types";

/**
 * 内置示例提示词：开箱即用，不依赖网络。
 * 用户拉取的远程提示词与自建提示词会与这里合并展示。
 */
export const BUILTIN_SAMPLES: PromptLibraryEntry[] = [
	{
		id: "builtin:cinematic-wide",
		title: "电影感宽幅空镜",
		prompt:
			"电影感宽幅镜头，清晨薄雾笼罩的山谷，远处雪山轮廓，金色阳光从云层缝隙洒下，低角度逆光，柔和体积光，浅景深，胶片颗粒，柯达胶片色调，静谧辽阔的氛围。",
		description: "适合做片头 / 转场空镜，强调光线与空间感。",
		tags: ["电影感", "空镜", "自然", "风光"],
		category: "画面",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:anime-hero",
		title: "2D 动漫主角立绘",
		prompt:
			"2D 动漫风格角色立绘，少女，银白色长发，琥珀色眼眸，身穿淡青色和服，站在盛开的樱花树下，花瓣随风飘落，柔光，精致线稿，赛璐璐上色，高饱和度，背景虚化。",
		description: "角色设定 / 立绘参考，突出服饰与发色细节。",
		tags: ["2D动漫", "角色", "立绘", "樱花"],
		category: "角色",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:product-shot",
		title: "电商产品特写",
		prompt:
			"商业产品摄影，黑色哑光蓝牙耳机悬浮于浅灰渐变背景，侧上方柔光打光，金属高光与细腻阴影，极简构图，景深虚化，8K 细节，干净棚拍质感。",
		description: "适合商品图、广告图，强调材质与打光。",
		tags: ["产品", "商业", "棚拍", "极简"],
		category: "画面",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:cyberpunk-street",
		title: "赛博朋克街景",
		prompt:
			"赛博朋克城市夜景，霓虹招牌密布的狭窄街道，雨水反射彩色光晕，飞行汽车穿过摩天楼之间，亚洲面孔行人撑伞，体积雾，青紫主色调，故障艺术点缀，超高细节。",
		description: "强调霓虹与湿地面反射的科幻都市。",
		tags: ["赛博朋克", "夜景", "科幻", "霓虹"],
		category: "画面",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:video-walk",
		title: "人物行走运镜",
		prompt:
			"中景跟拍，年轻女子沿河堤缓步行走，微风拂动发丝与衣角，午后斜阳，浅景深背景虚化，手持轻微晃动，自然光，电影级调色，节奏舒缓。",
		description: "视频生成：稳定跟拍 + 自然光的行走镜头。",
		tags: ["视频", "运镜", "人物", "行走"],
		category: "视频",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:video-zoom",
		title: "推镜揭示镜头",
		prompt:
			"缓慢向前推镜，从昏暗走廊尽头逐渐揭示一扇透出暖光的木门，尘埃在光束中浮动，悬疑氛围，低饱和冷色调中一点暖色，电影感，镜头匀速平稳。",
		description: "视频生成：推镜 + 揭示，适合悬疑 / 叙事开场。",
		tags: ["视频", "推镜", "悬疑", "揭示"],
		category: "视频",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:portrait-soft",
		title: "柔和人像特写",
		prompt:
			"人像特写，柔和窗光打在侧脸，暖色调，细腻肤质，眼神光，背景柔焦，浅景深，自然微笑，胶片质感，低对比高级灰。",
		description: "肖像 / 头像，强调光线与肤质。",
		tags: ["人像", "特写", "柔和", "窗光"],
		category: "角色",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:fantasy-creature",
		title: "奇幻生物设计",
		prompt:
			"奇幻生物概念设计，发光的冰晶巨狼，半透明冰甲，呼出的白雾凝结成霜花，雪原背景，蓝白冷色调，史诗氛围，高细节材质，游戏原画风格。",
		description: "概念设定 / 封面，突出材质与冷色调。",
		tags: ["奇幻", "生物", "概念", "冰雪"],
		category: "角色",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:ink-wash",
		title: "水墨写意山水",
		prompt:
			"中国传统水墨画，远山如黛，留白处烟云流转，孤舟渔翁，淡墨晕染，飞白笔触，意境空灵，宣纸质感，极简构图。",
		description: "国风 / 艺术风，强调留白与笔意。",
		tags: ["水墨", "国风", "山水", "写意"],
		category: "风格",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:pixel-art",
		title: "像素风场景",
		prompt:
			"16-bit 像素艺术，俯视角的森林小镇，红顶小屋，蜿蜒石板路，像素树木与花朵，限定调色板，清晰像素边缘，怀旧游戏感。",
		description: "游戏资产 / 复古风，限定色板。",
		tags: ["像素", "游戏", "复古", "场景"],
		category: "风格",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:food-top",
		title: "美食俯拍",
		prompt:
			"美食摄影俯拍，木桌上摆放一碗拉面，热气袅袅，配料层次分明，自然光从侧上方洒下，暖色调，浅景深，背景虚化，诱人质感。",
		description: "美食 / 餐饮图，强调热气与质感。",
		tags: ["美食", "俯拍", "暖色", "静物"],
		category: "画面",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:three-d-blender",
		title: "3D 渲染小物",
		prompt:
			"Blender 风格 3D 渲染，圆润的卡通小怪兽摆件，柔和三点布光，磨砂塑料材质，纯色渐变背景，干净阴影，可爱治愈，C4D 质感。",
		description: "3D / 摆件，强调材质与布光。",
		tags: ["3D", "渲染", "卡通", "可爱"],
		category: "风格",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:dialogue-two",
		title: "双人对峙对话",
		prompt:
			"中景正反打，两名角色在昏暗酒馆隔桌对峙，烛光映在脸侧，烟雾缭绕，紧张沉默，浅景深背景虚化，冷暖对撞打光，电影级调色。",
		description: "视频生成：双人对峙，适合剧情片段。",
		tags: ["视频", "对话", "剧情", "对峙"],
		category: "视频",
		sourceName: "示例",
		origin: "builtin",
	},
	{
		id: "builtin:scifi-interior",
		title: "科幻舱内景",
		prompt:
			"科幻飞船控制舱内景，环形全息界面发光，蓝色科技光带，金属与玻璃材质，雾气与体积光，极简未来主义，冷色调，超高细节。",
		description: "科幻内景 / 概念图，强调科技感与材质。",
		tags: ["科幻", "内景", "未来", "科技"],
		category: "画面",
		sourceName: "示例",
		origin: "builtin",
	},
];
