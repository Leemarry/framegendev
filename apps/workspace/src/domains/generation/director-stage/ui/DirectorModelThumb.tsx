/**
 * 模型卡片缩略图。
 *
 * 卡片里原本固定画一个 `Box` 图标，几个模型摆在一起只能靠文件名区分。
 * 这里按需读一次素材字节、交给 `stage/model-thumbnail` 渲成 PNG 并缓存；
 * 渲染不出来（无 WebGL、文件缺失、模型损坏）就退回去图标，不让卡片变空。
 */

import { useEffect, useState } from "react";
import { Box } from "lucide-react";

import { modelFileKind, type AssetBinaryStore } from "../model/asset-store";
import { modelThumbnail } from "../stage/model-thumbnail";

export interface DirectorModelThumbProps {
	/** 素材 id；为空时只显示图标。 */
	assetId?: string;
	/** 文件名决定用哪个加载器（`glb` / `fbx` / `obj`）。 */
	fileName: string;
	/** 直接给字节，用于「画布素材库模型」这类不走本地存储的卡片。 */
	load?: () => Promise<ArrayBuffer | null>;
}

export const DirectorModelThumb = ({ assetId, fileName, load }: DirectorModelThumbProps) => {
	const [url, setUrl] = useState<string | null>(null);

	useEffect(() => {
		const kind = modelFileKind(fileName);
		if (!kind || (!assetId && !load)) return;
		let cancelled = false;
		void (async () => {
			try {
				const buffer = load ? await load() : await readAsset(assetId as string);
				if (!buffer || cancelled) return;
				const next = await modelThumbnail(`${assetId ?? ""}:${fileName}`, kind, buffer);
				if (!cancelled && next) setUrl(next);
			} catch {
				// 缩略图失败不影响模型使用，留在图标上即可。
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [assetId, fileName, load]);

	return url ? (
		<img className="ds-model-thumb-image" src={url} alt="" draggable={false} />
	) : (
		<Box size={24} strokeWidth={1.6} />
	);
};

/**
 * 读本地素材字节。
 *
 * 模块级只建一个存储实例：IndexedDB 打开是异步且昂贵的，每张卡各开一次
 * 会把模型库首屏拖慢。惰性引入同样重要——没有 `indexedDB` 的环境不该在
 * 模块加载期就报错。
 */
let store: AssetBinaryStore | null = null;

const readAsset = async (assetId: string): Promise<ArrayBuffer | null> => {
	if (!store) {
		const module = await import("../model/asset-store");
		store = module.createAssetStore();
	}
	return store.get(assetId);
};
