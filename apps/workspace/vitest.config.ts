import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const templateDir = path.dirname(fileURLToPath(import.meta.url));
const reactDOMDir = path.resolve(templateDir, "node_modules/react-dom");

export default defineConfig({
	plugins: [react()],
	resolve: {
		alias: {
			"@": path.resolve(templateDir, "src"),
			"@components": path.resolve(templateDir, "src/components"),
			"@lib": path.resolve(templateDir, "src/lib"),
			"@pages": path.resolve(templateDir, "src/pages"),
			"@hooks": path.resolve(templateDir, "src/hooks"),
			"@types": path.resolve(templateDir, "src/types"),
			"react-dom": reactDOMDir,
		},
	},
	test: {
		environment: "jsdom",
		setupFiles: ["./src/test/setup.ts"],
		// Each jsdom worker retains a React/Vite graph. Bound memory use across
		// the full suite instead of spawning one worker per logical CPU.
		maxWorkers: 4,
		// 全量并行跑时单个测试文件的 CPU 争用很明显：重文件本身就要 3–11 秒。
		// 默认 5 秒会让「只在全量并行时超时、单独跑却通过」的假失败反复出现。
		testTimeout: 20000,
		hookTimeout: 20000,
	},
});
