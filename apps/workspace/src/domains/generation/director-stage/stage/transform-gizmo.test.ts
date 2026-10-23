import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { gizmoTransformOf } from "./transform-gizmo";

describe("坐标控件取值", () => {
	it("把 three 的弧度换算成项目数据的角度", () => {
		const root = new THREE.Object3D();
		root.position.set(1, 2, 3);
		root.rotation.set(Math.PI / 2, 0, Math.PI);
		root.scale.set(2, 2, 2);

		const transform = gizmoTransformOf(root);
		expect(transform.position).toEqual([1, 2, 3]);
		expect(transform.rotation).toEqual([90, 0, 180]);
		expect(transform.scale).toEqual([2, 2, 2]);
	});
});
