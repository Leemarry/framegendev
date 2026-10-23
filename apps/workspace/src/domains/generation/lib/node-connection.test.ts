import { describe, expect, it } from "vitest";
import { validateConnection } from "./node-connection";
import type { NodeDataType, NodeHandle, WorkflowEdge, WorkflowNode } from "./workflow-schema-v4";

const handle = (
	id: string,
	type: NodeHandle["type"],
	dataType: NodeDataType,
	multiple = false,
): NodeHandle => ({ dataType, id, multiple, type });

const node = (id: string, handles: NodeHandle[]): WorkflowNode =>
	({
		data: { handles, label: id },
		id,
		position: { x: 0, y: 0 },
		type: "textNode",
	}) as WorkflowNode;

const edge = (
	id: string,
	source: string,
	sourceHandle: string,
	target: string,
	targetHandle: string,
	dataType: NodeDataType = "TEXT",
): WorkflowEdge => ({
	dataType,
	id,
	source,
	sourceHandle,
	target,
	targetHandle,
});

describe("validateConnection", () => {
	it("accepts compatible types and wildcard targets", () => {
		const source = node("source", [handle("out", "source", "TEXT")]);
		const target = node("target", [handle("in", "target", "TEXT")]);
		const wildcard = node("wildcard", [handle("in", "target", "*")]);

		expect(validateConnection(source, "out", target, "in", [])).toEqual({ valid: true });
		expect(validateConnection(source, "out", wildcard, "in", [])).toEqual({ valid: true });
	});

	it("rejects incompatible port types", () => {
		const source = node("source", [handle("out", "source", "TEXT")]);
		const target = node("target", [handle("in", "target", "IMAGE")]);

		const result = validateConnection(source, "out", target, "in", []);

		expect(result.valid).toBe(false);
		expect(result.reason).toContain("数据类型不兼容");
	});

	it("enforces single-input ports but allows multiple inputs when declared", () => {
		const source = node("source", [handle("out", "source", "TEXT")]);
		const target = node("target", [handle("in", "target", "TEXT")]);
		const existing = [edge("edge-1", "other", "out", "target", "in")];

		expect(validateConnection(source, "out", target, "in", existing).reason).toContain(
			"目标端口已被占用",
		);

		const multipleTarget = node("multiple", [handle("in", "target", "TEXT", true)]);
		expect(validateConnection(source, "out", multipleTarget, "in", existing).valid).toBe(true);
	});

	it("rejects cycles and duplicate edges", () => {
		const source = node("source", [handle("out", "source", "TEXT")]);
		const target = node("target", [handle("in", "target", "TEXT")]);
		const reverse = [edge("reverse", "target", "out", "source", "in")];

		expect(validateConnection(source, "out", target, "in", reverse).reason).toContain(
			"不能创建循环",
		);
		expect(
			validateConnection(source, "out", target, "in", [
				edge("existing", "source", "out", "target", "in"),
			]).reason,
		).toContain("连线已存在");
	});
});
