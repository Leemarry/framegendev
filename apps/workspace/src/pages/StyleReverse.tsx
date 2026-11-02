import type React from "react";
import { StyleReverseWorkspace } from "@/domains/style-reverse/components/StyleReverseWorkspace";

/**
 * 风格反推页。
 *
 * 独立路由 `/style-reverse`，不挂在生成工作台里，也不进侧边栏；
 * 先把能力跑通，入口后续再放开。
 */
export const StyleReversePage: React.FC = () => <StyleReverseWorkspace />;
