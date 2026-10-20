import type { ApiError } from "@/types/api";

/**
 * 从任意抛出的值里取出可读文案。
 *
 * 我们的 `http` 失败时抛出的是普通对象 `{ code, message, details }`（`ApiError`），
 * 不是 `Error` 实例。直接 `String(error)` 会得到 `[object Object]`，
 * 真正的服务端报错就这么被吞掉了——所以这里统一取一次文案。
 */
export function errorMessage(error: unknown, fallback = "操作失败"): string {
	if (typeof error === "string") return error.trim() || fallback;
	if (error instanceof Error) return error.message.trim() || fallback;
	if (error && typeof error === "object") {
		const { message } = error as Partial<ApiError>;
		if (typeof message === "string" && message.trim()) return message.trim();
	}
	return fallback;
}
