import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from "react";

export const ASSET_LIBRARY_DRAG_MIME = "application/x-framegen-asset-keys";

type AssetLibraryDropHandler = (folderId: string, assetKeys: string[]) => void;

interface AssetLibraryDragValue {
	dragKeys: string[];
	beginDrag: (keys: string[]) => void;
	endDrag: () => void;
	dropOnFolder: (folderId: string) => void;
	registerDropHandler: (handler: AssetLibraryDropHandler) => () => void;
}

const AssetLibraryDragContext = createContext<AssetLibraryDragValue | null>(null);

/** 连接素材卡片与页面级文件夹树；对话框没有 provider 时拖拽自动不可用。 */
export function AssetLibraryDragProvider({ children }: { children: ReactNode }) {
	const [dragKeys, setDragKeys] = useState<string[]>([]);
	const dropHandlerRef = useRef<AssetLibraryDropHandler | null>(null);
	const value = useMemo<AssetLibraryDragValue>(
		() => ({
			dragKeys,
			beginDrag: (keys) => setDragKeys(keys),
			endDrag: () => setDragKeys([]),
			dropOnFolder: (folderId) => {
				const keys = dragKeys;
				setDragKeys([]);
				if (keys.length) dropHandlerRef.current?.(folderId, keys);
			},
			registerDropHandler: (handler) => {
				dropHandlerRef.current = handler;
				return () => {
					if (dropHandlerRef.current === handler) dropHandlerRef.current = null;
				};
			},
		}),
		[dragKeys],
	);
	return (
		<AssetLibraryDragContext.Provider value={value}>{children}</AssetLibraryDragContext.Provider>
	);
}

export function useAssetLibraryDrag() {
	return useContext(AssetLibraryDragContext);
}
