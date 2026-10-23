/**
 * 模型面板 —— 导入本地 FBX/OBJ、摆进场景、删除素材。
 *
 * 面板不碰文件读取与存储：`onImport` 交给外壳去做（读字节 → 存 IndexedDB → 登记素材），
 * 这样面板可以在没有 IndexedDB 的测试环境里直接测。
 */

import type { DirectorProject } from "../model/document";
import { addModelProp, removeAsset } from "../state/project-operations";
import type { DirectorLibraryModel } from "./DirectorStageShell";

export interface DirectorModelPanelProps {
	project: DirectorProject;
	onChange: (project: DirectorProject) => void;
	/** 用户选了模型文件；字节读取与入库由调用方负责。 */
	onImport: (file: File) => void;
	/** 二进制读不出来的素材，界面上要显式提示，不能装作正常。 */
	missingAssetIds?: readonly string[];
	/** 画布素材库里的 3D 模型；为空时不显示这一段。 */
	libraryModels?: readonly DirectorLibraryModel[];
	onUseLibraryModel?: (model: DirectorLibraryModel) => void;
}

export const DirectorModelPanel = ({
	project,
	onChange,
	onImport,
	missingAssetIds = [],
	libraryModels = [],
	onUseLibraryModel,
}: DirectorModelPanelProps) => {
	const models = project.assets.filter(
		(asset) => asset.kind === "prop" && asset.sourceType === "model",
	);

	return (
		<div className="flex flex-col gap-3">
			<div className="flex items-center justify-between gap-2">
				<span className="text-xs font-medium text-foreground">我的模型</span>
				<span className="text-[11px] text-muted-foreground">{models.length} 个</span>
			</div>

			<label className="block text-xs text-muted-foreground">
				{models.length === 0 ? "导入模型（.fbx / .obj）" : "重新导入模型（.fbx / .obj）"}
				<input
					type="file"
					accept=".fbx,.obj"
					aria-label="导入模型"
					className="mt-1 w-full text-xs text-foreground"
					onChange={(event) => {
						const file = event.target.files?.[0];
						if (file) onImport(file);
						// 清空选择：同一个文件要能连续导入两次。
						event.target.value = "";
					}}
				/>
			</label>

			{models.length === 0 ? <p className="text-xs text-muted-foreground">暂无任何模型</p> : null}

			<ul className="flex flex-col gap-1">
				{models.map((asset) => {
					const missing = missingAssetIds.includes(asset.id);
					const placedCount = project.objects.filter(
						(object) => object.kind === "prop" && object.assetRefId === asset.id,
					).length;
					return (
						<li
							key={asset.id}
							className="flex items-center justify-between gap-1 rounded-md border border-border px-2 py-1"
						>
							<span className="min-w-0 flex-1 truncate text-xs text-foreground">
								{asset.name}
								{missing ? (
									<span className="ml-1 text-[11px] text-destructive">模型文件缺失</span>
								) : null}
							</span>
							<span className="text-[11px] text-muted-foreground">×{placedCount}</span>
							<button
								type="button"
								className="rounded border border-border px-1 text-[11px] text-muted-foreground hover:bg-muted"
								onClick={() => onChange(addModelProp(project, asset.id))}
							>
								摆放
							</button>
							<button
								type="button"
								aria-label={`删除模型 ${asset.name}`}
								className="rounded border border-border px-1 text-[11px] text-muted-foreground hover:bg-muted"
								onClick={() => onChange(removeAsset(project, asset.id))}
							>
								删除
							</button>
						</li>
					);
				})}
			</ul>

			{libraryModels.length ? (
				<div className="flex flex-col gap-2 border-t border-border pt-3">
					<span className="text-xs font-medium text-foreground">素材库模型</span>
					<ul className="flex flex-col gap-1">
						{libraryModels.map((model) => (
							<li
								key={model.id}
								className="flex items-center justify-between gap-1 rounded-md border border-border px-2 py-1"
							>
								<span className="min-w-0 flex-1 truncate text-xs text-foreground">
									{model.name}
								</span>
								<button
									type="button"
									aria-label={`放入场景 ${model.name}`}
									className="rounded border border-border px-1 text-[11px] text-muted-foreground hover:bg-muted"
									onClick={() => onUseLibraryModel?.(model)}
								>
									放入场景
								</button>
							</li>
						))}
					</ul>
				</div>
			) : null}
		</div>
	);
};
