/**
 * 模型库浮层 —— 上游 `div.model-library-panel[role=dialog][aria-label="模型库"]`。
 *
 * 结构照上游：`model-library-header`（41px，标题「模型库」+ 28×28 关闭）
 * → `model-library-tabs`（40px，「我的模型」）
 * → 有模型时是 `model-library-grid`（`repeat(6,66px)` 卡片：66×66 缩略图 + 名字 + 悬浮删除，
 *    最后一张是「本地导入」卡），没模型时是 `model-library-empty-state`（图标 +「暂无任何模型」+「本地导入」）。
 *
 * 我们比上游多一类「素材库模型」（画布里的 3D 素材，工作流联动要用），
 * 复用同一套页签与卡片，不另写一种列表。
 */

import { useRef, useState } from "react";
import { Box, Plus, X } from "lucide-react";

import type { DirectorProject } from "../model/document";
import { addModelProp, removeAsset } from "../state/project-operations";
import { DirectorModelThumb } from "./DirectorModelThumb";
import type { DirectorLibraryModel, ModelImportEntry } from "./DirectorStageShell";

export interface DirectorModelLibraryDialogProps {
	project: DirectorProject;
	onChange: (project: DirectorProject) => void;
	onImport: (file: File) => void;
	/** 重新导入缺失的模型文件：复用原素材 id，场景里的对象不用重摆。 */
	onReimport?: (assetId: string, file: File) => void;
	onClose: () => void;
	libraryModels?: readonly DirectorLibraryModel[];
	onUseLibraryModel?: (model: DirectorLibraryModel) => void;
	missingAssetIds?: readonly string[];
	/** 进行中的导入记录，对应上游 `asset-import-item` / `asset-import-status`。 */
	imports?: readonly ModelImportEntry[];
}

export const DirectorModelLibraryDialog = ({
	project,
	onChange,
	onImport,
	onReimport,
	onClose,
	libraryModels = [],
	onUseLibraryModel,
	missingAssetIds = [],
	imports = [],
}: DirectorModelLibraryDialogProps) => {
	const fileRef = useRef<HTMLInputElement>(null);
	/** 重新导入用第二个 input：要记住这次点的是哪张卡，不能和「本地导入」混用。 */
	const reimportRef = useRef<HTMLInputElement>(null);
	const reimportTarget = useRef<string | null>(null);
	const models = project.assets.filter(
		(asset) => asset.kind === "prop" && asset.sourceType === "model",
	);
	const missingModels = models.filter((asset) => missingAssetIds.includes(asset.id));
	const hasLibrary = libraryModels.length > 0;
	const [tab, setTab] = useState<"mine" | "library">("mine");
	// 素材库那页只有真有素材时才存在；正在看它却被清空就退回「我的模型」。
	const activeTab = tab === "library" && !hasLibrary ? "mine" : tab;

	const pickFile = () => fileRef.current?.click();
	const pickReimport = (assetId: string) => {
		reimportTarget.current = assetId;
		reimportRef.current?.click();
	};

	return (
		<div className="ds-model-library-anchor">
			<div role="dialog" aria-label="模型库" className="ds-model-library-panel">
				<div className="ds-model-library-header">
					<h2 className="ds-model-library-title">模型库</h2>
					<button
						type="button"
						aria-label="关闭模型库"
						className="ds-model-library-close"
						onClick={onClose}
					>
						<X aria-hidden="true" size={16} strokeWidth={1.8} />
					</button>
				</div>

				<div
					className="ds-model-library-tabs"
					role="tablist"
					aria-label="模型分类"
					data-count={hasLibrary ? 2 : 1}
				>
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === "mine"}
						className={
							activeTab === "mine" ? "ds-model-library-tab is-active" : "ds-model-library-tab"
						}
						onClick={() => setTab("mine")}
					>
						我的模型
					</button>
					{hasLibrary ? (
						<button
							type="button"
							role="tab"
							aria-selected={activeTab === "library"}
							className={
								activeTab === "library" ? "ds-model-library-tab is-active" : "ds-model-library-tab"
							}
							onClick={() => setTab("library")}
						>
							素材库模型
						</button>
					) : null}
				</div>

				{/* 导入进度：大 FBX 解析要几秒，没有这条用户会以为点空了，反复点同一个文件。 */}
				{imports.length > 0 ? (
					<ul className="ds-model-import-list" aria-label="模型导入状态">
						{imports.map((entry) => (
							<li key={entry.key} className="ds-model-import-item" data-status={entry.status}>
								<span className="ds-model-import-name">{entry.fileName}</span>
								<span className="ds-model-import-status">
									{entry.status === "importing"
										? "导入中…"
										: entry.status === "done"
											? // 存储降级时这里会是「重启后会丢」的警告，不能被「已完成」盖掉。
												(entry.message ?? "已完成")
											: (entry.message ?? "导入失败")}
								</span>
							</li>
						))}
					</ul>
				) : null}

				{/*
				 * 模型二进制只存在本机，换设备/清过缓存后就只剩元数据。
				 * 上游在这里给一段说明 + 重新导入入口，并强调「继承之前模型数据」——
				 * 所以重新导入走同一个素材 id，场景里已经摆好的对象不用重摆。
				 */}
				{activeTab === "mine" && missingModels.length > 0 && onReimport ? (
					<section className="ds-model-library-missing-section" aria-label="重新导入模型文件">
						<h3 className="ds-model-library-missing-title">重新导入模型文件</h3>
						<p className="ds-model-library-missing-note">
							模型文件只保存在原导入设备，重新导入后继承之前模型数据
						</p>
						<div className="ds-model-library-missing-list">
							{missingModels.map((asset) => (
								<div key={asset.id} className="ds-model-library-missing-row">
									<span className="ds-model-library-missing-name">{asset.name}</span>
									<button
										type="button"
										className="ds-model-library-missing-action"
										aria-label={`重新导入模型 ${asset.name}`}
										onClick={() => pickReimport(asset.id)}
									>
										重新导入模型
									</button>
								</div>
							))}
						</div>
					</section>
				) : null}

				{activeTab === "mine" && models.length === 0 ? (
					<div className="ds-model-library-empty-state" role="status" aria-label="暂无任何模型">
						<span className="ds-model-library-empty-icon" aria-hidden="true">
							<Box size={24} strokeWidth={1.6} />
						</span>
						<span>暂无任何模型</span>
						<button type="button" className="ds-model-library-empty-action" onClick={pickFile}>
							本地导入
						</button>
					</div>
				) : (
					<div className="ds-model-library-grid" role="list" aria-label="模型列表">
						{activeTab === "mine"
							? models.map((asset) => {
									const missing = missingAssetIds.includes(asset.id);
									return (
										<div key={asset.id} className="ds-model-library-card-wrap">
											<button
												type="button"
												aria-label={`添加模型 ${asset.name}`}
												className="ds-model-library-card"
												onClick={() => {
													onChange(addModelProp(project, asset.id));
													onClose();
												}}
											>
												<span className="ds-model-library-thumb" aria-hidden="true">
													<DirectorModelThumb assetId={asset.id} fileName={asset.fileName} />
													{missing ? (
														<span className="ds-model-library-missing-dot" title="模型文件缺失" />
													) : null}
												</span>
												<span className="ds-model-library-name">{asset.name}</span>
											</button>
											<button
												type="button"
												aria-label={`删除模型 ${asset.name}`}
												className="ds-model-library-card-delete"
												onClick={() => onChange(removeAsset(project, asset.id))}
											>
												<X aria-hidden="true" size={14} strokeWidth={1.9} />
											</button>
										</div>
									);
								})
							: libraryModels.map((model) => (
									<div key={model.id} className="ds-model-library-card-wrap">
										<button
											type="button"
											aria-label={`放入场景 ${model.name}`}
											className="ds-model-library-card"
											onClick={() => onUseLibraryModel?.(model)}
										>
											<span className="ds-model-library-thumb" aria-hidden="true">
												{/* 素材库模型按 URL 取字节，能取到就渲预览，取不到退回图标。 */}
												<DirectorModelThumb
													assetId={model.id}
													fileName={model.fileName}
													load={() => fetch(model.url).then((res) => res.arrayBuffer())}
												/>
											</span>
											<span className="ds-model-library-name">{model.name}</span>
										</button>
									</div>
								))}
						{activeTab === "mine" ? (
							<button
								type="button"
								aria-label="本地导入"
								className="ds-model-library-card ds-model-library-import-card"
								onClick={pickFile}
							>
								<span
									className="ds-model-library-thumb ds-model-library-thumb-import"
									aria-hidden="true"
								>
									<Plus size={28} strokeWidth={1.8} />
								</span>
								<span className="ds-model-library-name">本地导入</span>
							</button>
						) : null}
					</div>
				)}

				{/* 真正的文件选择留在 DOM 里，卡片和空态按钮都点它，避免两套导入逻辑。 */}
				<input
					ref={fileRef}
					type="file"
					accept=".glb,.fbx,.obj"
					multiple
					aria-label="导入模型"
					className="hidden"
					onChange={(event) => {
						// 逐个交给调用方：每个文件都要走一遍「存字节 → 登记素材 → 摆进场景」。
						const picked = Array.from(event.target.files ?? []);
						for (const file of picked) onImport(file);
						// 清空选择：同一个文件要能连续导入两次。
						event.target.value = "";
					}}
				/>
				{/* 重新导入专用：目标素材 id 记在 ref 里，选了文件才知道覆盖哪一条。 */}
				<input
					ref={reimportRef}
					type="file"
					accept=".glb,.fbx,.obj"
					aria-label="选择要重新导入的模型文件"
					className="hidden"
					onChange={(event) => {
						const file = event.target.files?.[0];
						const target = reimportTarget.current;
						if (file && target) onReimport?.(target, file);
						reimportTarget.current = null;
						event.target.value = "";
					}}
				/>
			</div>
		</div>
	);
};
