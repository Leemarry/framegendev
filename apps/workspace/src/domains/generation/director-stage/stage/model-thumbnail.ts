/**
 * 模型缩略图 —— 把 GLB / FBX / OBJ 渲染成一张小图，给模型库卡片用。
 *
 * 上游的卡片是真预览图。我们原来一律画 `Box` 图标，几个模型摆在库里只能靠文件名认，
 * 所以补一条离屏渲染管线：复用 `model-loader` 的归一化结果（缩放到 1.8 米、贴地、居中），
 * 用一台临时相机渲 256×256 透明底 PNG，结果按「素材 id + 文件名」缓存。
 *
 * 三点约束：
 * - 只建**一个**共享渲染器，用完不销毁：WebGL 上下文有并发上限，每次开新的会耗尽；
 * - 拿不到 WebGL（无头环境、老显卡）就返回 `null`，调用方退回图标，绝不抛给界面；
 * - 渲染完立刻释放模型对象，缩略图只是预览，不能把几何体留在显存里。
 */

import * as THREE from "three";

import type { ModelFileKind } from "../model/asset-store";
import { disposeObject3D, loadModelFromBufferAsync } from "./model-loader";

/** 缩略图边长（像素）。卡片的 66px 展示，2 倍图足够清楚。 */
const thumbnailSize = 256;

/** 会话内缓存：同一个素材只渲染一次，切页签/重开浮层都不重算。 */
const cache = new Map<string, string>();

/** 共享离屏渲染器；创建失败就记住，别每次都重试。 */
let surface: THREE.WebGLRenderer | null = null;
let surfaceUnavailable = false;

const sharedRenderer = (): THREE.WebGLRenderer | null => {
	if (surface) return surface;
	if (surfaceUnavailable) return null;
	try {
		surface = new THREE.WebGLRenderer({
			antialias: true,
			alpha: true,
			// 读完要 `toDataURL`，必须保留缓冲，否则拿到的是空图。
			preserveDrawingBuffer: true,
		});
		surface.setPixelRatio(1);
		surface.setSize(thumbnailSize, thumbnailSize, false);
		surface.setClearColor(0x000000, 0);
		return surface;
	} catch {
		surfaceUnavailable = true;
		return null;
	}
};

/**
 * 相机取「四分之三视角」：模型归一化后高 1.8、底面在 y=0、水平居中，
 * 所以视线中心固定在 0.9 米高，退到斜前方就能把整体框进来。
 */
const frameCamera = (): THREE.PerspectiveCamera => {
	const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
	camera.position.set(2.1, 1.9, 2.6);
	camera.lookAt(0, 0.9, 0);
	return camera;
};

/** 两盏灯就够：半球光打底，方向光给形状。 */
const lightScene = (scene: THREE.Scene): void => {
	scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.4));
	const key = new THREE.DirectionalLight(0xffffff, 2.2);
	key.position.set(2.4, 4, 3);
	scene.add(key);
	const fill = new THREE.DirectionalLight(0xffffff, 0.8);
	fill.position.set(-2.5, 1.5, -2);
	scene.add(fill);
};

/**
 * 渲染一个模型的缩略图。
 *
 * @param key 缓存键，建议 `assetId:fileName`（换文件后要重新渲染）
 * @returns PNG dataURL；环境不支持或模型不可用时返回 `null`
 */
export const modelThumbnail = async (
	key: string,
	kind: ModelFileKind,
	buffer: ArrayBuffer,
): Promise<string | null> => {
	const cached = cache.get(key);
	if (cached) return cached;

	const renderer = sharedRenderer();
	if (!renderer) return null;

	let model: THREE.Object3D | null = null;
	try {
		model = await loadModelFromBufferAsync(kind, buffer);
		const scene = new THREE.Scene();
		scene.add(model);
		lightScene(scene);
		renderer.render(scene, frameCamera());
		const url = renderer.domElement.toDataURL("image/png");
		// 空图（全透明）说明这一帧没画出东西，缓存它没有意义。
		if (!url || url.length < thumbnailSize) return null;
		cache.set(key, url);
		return url;
	} catch {
		return null;
	} finally {
		// 缩略图只是预览，几何体不留在显存里。
		if (model) disposeObject3D(model);
	}
};

/** 测试与「清空缓存」用：只清缓存，不销毁共享渲染器。 */
export const clearModelThumbnailCache = (): void => {
	cache.clear();
};
