import { describe, expect, it } from "vitest";

import { createDefaultProject, type DirectorProject } from "../model/document";
import { sceneLimits } from "../spec/scene";
import { addCamera, removeCamera, setActiveCamera, updateCamera } from "./project-operations";

const base = (): DirectorProject => createDefaultProject();

const proxyOf = (project: DirectorProject, cameraId: string) =>
	project.objects.find((object) => object.kind === "camera" && object.linkedCameraId === cameraId);

describe("机位增删", () => {
	it("新增机位同时生成场景替身，并成为当前机位", () => {
		const project = addCamera(base());
		const added = project.cameras.at(-1);
		expect(project.cameras).toHaveLength(2);
		expect(project.activeCameraId).toBe(added?.id);
		const proxy = added ? proxyOf(project, added.id) : undefined;
		expect(proxy).toBeTruthy();
		expect(proxy?.transform.position).toEqual(added?.transform.position);
	});

	it("删除机位时替身一并删除", () => {
		const project = addCamera(base());
		const added = project.cameras.at(-1);
		expect(added).toBeTruthy();
		if (!added) return;
		const removed = removeCamera(project, added.id);
		expect(removed.cameras).toHaveLength(1);
		expect(proxyOf(removed, added.id)).toBeUndefined();
		expect(removed.activeCameraId).toBe(removed.cameras[0]?.id);
	});

	it("最后一个机位不允许删除", () => {
		const project = base();
		expect(removeCamera(project, project.cameras[0]?.id ?? "")).toBe(project);
	});

	it("切换当前机位只认已存在的机位", () => {
		const project = addCamera(base());
		const first = project.cameras[0]?.id ?? "";
		expect(setActiveCamera(project, first).activeCameraId).toBe(first);
		expect(setActiveCamera(project, "cam_none")).toBe(project);
	});
});

describe("机位编辑", () => {
	it("改位置时场景替身同步", () => {
		const project = base();
		const cameraId = project.cameras[0]?.id ?? "";
		const moved = updateCamera(project, cameraId, {
			transform: { position: [2, 2, 6], rotation: [0, 0, 0], scale: [1, 1, 1] },
		});
		expect(moved.cameras[0]?.transform.position).toEqual([2, 2, 6]);
		expect(proxyOf(moved, cameraId)?.transform.position).toEqual([2, 2, 6]);
	});

	it("改名时场景替身同步", () => {
		const project = base();
		const cameraId = project.cameras[0]?.id ?? "";
		const renamed = updateCamera(project, cameraId, { name: "主机位" });
		expect(proxyOf(renamed, cameraId)?.name).toBe("主机位");
	});

	it("FOV 越界时按限位夹紧", () => {
		const project = base();
		const cameraId = project.cameras[0]?.id ?? "";
		const wide = updateCamera(project, cameraId, { fov: 500 });
		expect(wide.cameras[0]?.fov).toBe(sceneLimits.cameraFov.max);
		const narrow = updateCamera(project, cameraId, { fov: 0 });
		expect(narrow.cameras[0]?.fov).toBe(sceneLimits.cameraFov.min);
	});

	it("对准对象与手动切换互斥：手动时清掉 targetObjectId", () => {
		const project = base();
		const cameraId = project.cameras[0]?.id ?? "";
		const locked = updateCamera(project, cameraId, {
			targetMode: "object",
			targetObjectId: "char_default_a",
		});
		expect(locked.cameras[0]?.targetObjectId).toBe("char_default_a");
		const manual = updateCamera(locked, cameraId, { targetMode: "manual", target: [0, 1, 0] });
		expect(manual.cameras[0]?.targetObjectId).toBeUndefined();
		expect(manual.cameras[0]?.target).toEqual([0, 1, 0]);
	});

	it("未知机位原样返回同一引用", () => {
		const project = base();
		expect(updateCamera(project, "cam_none", { fov: 40 })).toBe(project);
	});
});
