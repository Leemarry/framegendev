/**
 * 模型素材的二进制存储。
 *
 * 为什么单独一层：模型的二进制不能进节点 JSON（一部 FBX 几十兆，落库会炸），
 * 所以只把 `DirectorAsset` 的元数据写进项目，二进制按 `assetId` 存在这里。
 *
 * 接口抽象出来是为了两件事：
 * 1. 运行时用 IndexedDB（浏览器里能存几十兆），单测用内存实现；
 * 2. 将来要换成服务端素材库，只换一个实现，调用方不用动。
 */

/** 支持的模型格式。 */
export type ModelFileKind = "fbx" | "obj" | "glb";

/** 二进制存储的最小契约。 */
export interface AssetBinaryStore {
	put: (assetId: string, data: ArrayBuffer) => Promise<void>;
	get: (assetId: string) => Promise<ArrayBuffer | null>;
	remove: (assetId: string) => Promise<void>;
	keys: () => Promise<string[]>;
}

/** 由文件名判断格式；不支持的格式返回 `null`，调用方负责提示用户。 */
export const modelFileKind = (fileName: string): ModelFileKind | null => {
	const lower = fileName.toLowerCase();
	if (lower.endsWith(".fbx")) return "fbx";
	if (lower.endsWith(".obj")) return "obj";
	// .gltf 与 .glb 都走 GLTFLoader：前者是 JSON + 外部资源，这里只认单文件 .glb。
	if (lower.endsWith(".glb")) return "glb";
	return null;
};

/** 内存实现：单测与「IndexedDB 不可用」时的兜底。 */
export const createMemoryAssetStore = (): AssetBinaryStore => {
	const items = new Map<string, ArrayBuffer>();
	return {
		put: async (assetId, data) => {
			items.set(assetId, data);
		},
		get: async (assetId) => items.get(assetId) ?? null,
		remove: async (assetId) => {
			items.delete(assetId);
		},
		keys: async () => [...items.keys()],
	};
};

const databaseName = "director-stage-assets";
const storeName = "models";

/** 打开 IndexedDB；环境不支持时返回 `null`，由调用方降级到内存实现。 */
const openDatabase = (): Promise<IDBDatabase | null> =>
	new Promise((resolve) => {
		if (typeof indexedDB === "undefined") {
			resolve(null);
			return;
		}
		const request = indexedDB.open(databaseName, 1);
		request.onupgradeneeded = () => {
			const database = request.result;
			if (!database.objectStoreNames.contains(storeName)) database.createObjectStore(storeName);
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => resolve(null);
	});

/**
 * IndexedDB 实现。
 *
 * 读写失败一律抛错，不静默返回空值 —— 模型读不出来要能让用户看到，
 * 而不是显示一个空模型让人以为导入成功了。
 */
export const createIndexedDbAssetStore = (): AssetBinaryStore => {
	const run = async <T>(
		mode: IDBTransactionMode,
		action: (store: IDBObjectStore) => IDBRequest<T>,
	): Promise<T> => {
		const database = await openDatabase();
		if (!database) throw new Error("当前环境不支持 IndexedDB，无法保存模型文件");
		return new Promise<T>((resolve, reject) => {
			const transaction = database.transaction(storeName, mode);
			const request = action(transaction.objectStore(storeName));
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error ?? new Error("模型存储操作失败"));
			transaction.oncomplete = () => database.close();
		});
	};

	return {
		put: async (assetId, data) => {
			await run("readwrite", (store) => store.put(data, assetId));
		},
		get: async (assetId) =>
			(await run<ArrayBuffer | undefined>("readonly", (store) => store.get(assetId))) ?? null,
		remove: async (assetId) => {
			await run("readwrite", (store) => store.delete(assetId));
		},
		keys: async () =>
			(await run<IDBValidKey[]>("readonly", (store) => store.getAllKeys())).map(String),
	};
};

/** 存储降级原因，供界面提示。 */
let degradedReason: string | null = null;

/**
 * 优先 IndexedDB，环境不支持时退回内存（当次会话内可用，刷新即失）。
 *
 * 降级要**真的发生**：只判断 `typeof indexedDB` 不够 —— 打包成桌面应用后，
 * 存储可能被组策略禁用、磁盘写满，或者页面跑在不透明源上（`file://`），
 * 这时 `indexedDB` 存在但 `open()` 失败。原来那种情况下每次读写都直接抛错，
 * 用户看到的是「导入模型失败」，而不是「这次能用但重启会丢」。
 *
 * 所以这里做一次**整体切换**：第一次失败就把这个实例固定到内存实现。
 * 不能一半写 IDB 一半写内存 —— 那会导致刚写进去的模型读不出来。
 */
export const createAssetStore = (): AssetBinaryStore => {
	if (typeof indexedDB === "undefined") {
		degradedReason = "当前环境不支持 IndexedDB，模型只在本会话内有效";
		return createMemoryAssetStore();
	}

	const memory = createMemoryAssetStore();
	const indexed = createIndexedDbAssetStore();
	let useMemory = false;

	const run = async <T>(call: (store: AssetBinaryStore) => Promise<T>): Promise<T> => {
		if (useMemory) return call(memory);
		try {
			return await call(indexed);
		} catch (error) {
			useMemory = true;
			degradedReason = `模型存储不可用（${error instanceof Error ? error.message : "未知原因"}），本次会话仍可导入，重启后会丢失`;
			return call(memory);
		}
	};

	return {
		put: (assetId, data) => run((store) => store.put(assetId, data)),
		get: async (assetId) => {
			if (!useMemory) return run((store) => store.get(assetId));
			// 降级前写进 IDB 的那些还在，先读内存再回查一次，别让用户白导入。
			const fromMemory = await memory.get(assetId);
			if (fromMemory) return fromMemory;
			try {
				return await indexed.get(assetId);
			} catch {
				return null;
			}
		},
		remove: (assetId) => run((store) => store.remove(assetId)),
		keys: () => run((store) => store.keys()),
	};
};

/** 降级原因；`null` 表示正常在用 IndexedDB。 */
export const assetStorageNotice = (): string | null => degradedReason;

/**
 * 请求持久化存储权限。
 *
 * Chromium 默认给的是 best-effort 存储，磁盘紧张时会被整体清理 ——
 * 用户导入的模型就这么"无缘无故消失"。申请 `persist` 后不会自动被驱逐。
 * 拿不到授权也不影响使用（只是仍有被清理的可能），所以失败静默。
 *
 * 打包成桌面应用同样需要：`app://` 源一样受这套配额策略管。
 */
export const requestPersistentStorage = async (): Promise<void> => {
	const storage = typeof navigator === "undefined" ? undefined : navigator.storage;
	if (!storage?.persist) return;
	try {
		// 已经授权过的不要再问，省一次调用。
		if (await storage.persisted()) return;
		await storage.persist();
	} catch {
		// 授权失败照常工作。
	}
};
