/**
 * 视口原生坐标控件 —— 上游 `视口原生坐标控件`，即 three.js 的 TransformControls。
 *
 * 只做「把 gizmo 挂到选中对象上」这一件事：拖拽过程中关掉轨道相机，
 * 松手时把结果交给调用方写回数据。取值/换算（弧度 → 度）也在这一层做完，
 * 调用方拿到的是和 `DirectorProject` 同单位的三组数。
 */

import * as THREE from "three";
import { TransformControls } from "three/addons/controls/TransformControls.js";

import type { Vec3 } from "../spec/types";

/** 拖拽松手后回调的变换，单位与项目数据一致（角度制）。 */
export interface GizmoTransform {
	position: Vec3;
	rotation: Vec3;
	scale: Vec3;
}

export interface TransformGizmo {
	/** 要加进场景的辅助对象；r169 起 gizmo 本体不再直接挂进场景。 */
	helper: THREE.Object3D;
	controls: TransformControls;
	/** 挂到某个对象上；`null` 表示暂时不挂。 */
	attach: (root: THREE.Object3D | null) => void;
	/** 截图/录像时临时藏起来，避免 gizmo 出现在成片里。 */
	setVisible: (visible: boolean) => void;
	dispose: () => void;
}

const radiansToDegrees = (radians: number) => (radians * 180) / Math.PI;

/** 从 three 对象读出与项目数据同单位的变换。 */
export const gizmoTransformOf = (root: THREE.Object3D): GizmoTransform => ({
	position: [root.position.x, root.position.y, root.position.z],
	rotation: [
		radiansToDegrees(root.rotation.x),
		radiansToDegrees(root.rotation.y),
		radiansToDegrees(root.rotation.z),
	],
	scale: [root.scale.x, root.scale.y, root.scale.z],
});

export interface CreateTransformGizmoOptions {
	camera: THREE.Camera;
	domElement: HTMLElement;
	/** 松手时回调，参数是拖拽后的对象。 */
	onCommit: (root: THREE.Object3D) => void;
	/** 拖拽开始/结束；调用方据此开关轨道相机。 */
	onDraggingChange: (dragging: boolean) => void;
	/** 任何一次拖拽过程（用于按需渲染）。 */
	onChange: () => void;
}

export const createTransformGizmo = ({
	camera,
	domElement,
	onCommit,
	onDraggingChange,
	onChange,
}: CreateTransformGizmoOptions): TransformGizmo => {
	const controls = new TransformControls(camera, domElement);
	controls.setMode("translate");
	controls.setSpace("world");
	controls.size = 0.9;

	const helper = controls.getHelper();

	const handleDragging = (event: { value?: unknown }) => {
		onDraggingChange(Boolean(event.value));
	};
	const handleObjectChange = () => onChange();
	const handleMouseUp = () => {
		if (controls.object) onCommit(controls.object);
	};

	controls.addEventListener("dragging-changed", handleDragging);
	controls.addEventListener("objectChange", handleObjectChange);
	controls.addEventListener("mouseUp", handleMouseUp);

	return {
		helper,
		controls,
		attach: (root) => {
			if (root) {
				controls.attach(root);
				return;
			}
			controls.detach();
		},
		setVisible: (visible) => {
			helper.visible = visible;
		},
		dispose: () => {
			controls.removeEventListener("dragging-changed", handleDragging);
			controls.removeEventListener("objectChange", handleObjectChange);
			controls.removeEventListener("mouseUp", handleMouseUp);
			controls.detach();
			controls.dispose();
			helper.removeFromParent();
		},
	};
};
