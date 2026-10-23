/**
 * 渲染视角类型 —— 视口与工具栏共用，避免两处各写一个等价类型。
 */

/** `director`：轨道相机自由观察；`camera`：当前机位的真实取景。 */
export type DirectorStageView = "director" | "camera";
