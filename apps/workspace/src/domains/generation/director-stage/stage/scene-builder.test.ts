import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
	createDefaultProject,
	createGeometryProp,
	createCharacter,
	type DirectorProject,
} from "../model/document";
import {
	createDirectorStage,
	objectFocusPoint,
	objectIdFromHit,
	snapVector,
} from "./scene-builder";

/** 造一个只含指定对象的项目，避免默认项目里的角色干扰断言。 */
const projectWith = (overrides: Partial<DirectorProject> = {}): DirectorProject => ({
	...createDefaultProject(),
	objects: [],
	...overrides,
});

describe("snapVector", () => {
	it("关闭时原样返回", () => {
		expect(snapVector([1.37, 2.5, -0.2], false)).toEqual([1.37, 2.5, -0.2]);
	});

	it("开启时贴到 1 米整数倍", () => {
		expect(snapVector([1.37, 2.5, -0.2], true)).toEqual([1, 3, 0]);
	});
});

describe("createDirectorStage", () => {
	it("重合机位不会遮挡观察视角，离开后恢复且不改用户可见数据", () => {
		const project = createDefaultProject();
		const stage = createDirectorStage();
		try {
			stage.sync(project);
			const object = project.objects.find((item) => item.kind === "camera")!;
			const root = stage.objects.get(object.id)!.root;
			stage.prepareRender(stage.directorCamera, true);
			expect(root.visible).toBe(false);
			expect(object.visible).toBe(true);
			stage.directorCamera.position.x += 3;
			stage.prepareRender(stage.directorCamera, true);
			expect(root.visible).toBe(true);
			stage.prepareRender(stage.directorCamera, false);
			expect(root.visible).toBe(false);
			stage.sync({
				...project,
				objects: project.objects.map((item) =>
					item.id === object.id ? { ...item, visible: false } : item,
				),
			});
			stage.prepareRender(stage.directorCamera, true);
			expect(root.visible).toBe(false);
		} finally {
			stage.dispose();
		}
	});
	it("默认项目会构建角色、机位替身与机位相机", () => {
		const stage = createDirectorStage();
		try {
			const project = createDefaultProject();
			stage.sync(project);
			expect(stage.objects.size).toBe(project.objects.length);
			const character = stage.objects.get("char_default_a");
			expect(character?.mannequin).toBeDefined();
			// 机位由数据驱动：FOV 与位置都来自项目
			const active = project.cameras[0];
			expect(stage.camera.fov).toBe(active.fov);
			expect(stage.camera.position.toArray()).toEqual(active.transform.position);
		} finally {
			stage.dispose();
		}
	});

	it("机位替身带醒目的外扩取景线，并随 FOV 更新", () => {
		const stage = createDirectorStage();
		try {
			const project = createDefaultProject();
			stage.sync(project);
			const cameraObject = project.objects.find((item) => item.kind === "camera")!;
			const root = stage.objects.get(cameraObject.id)!.root;
			const helper = root.getObjectByProperty("type", "CameraHelper") as
				| THREE.CameraHelper
				| undefined;

			expect(helper).toBeDefined();
			if (!helper) throw new Error("camera helper missing");
			expect((helper.material as THREE.LineBasicMaterial).depthTest).toBe(false);
			const lineColors = helper.geometry.getAttribute("color");
			expect(
				new THREE.Color(lineColors.getX(0), lineColors.getY(0), lineColors.getZ(0)).getHex(),
			).toBe(0x38bdf8);
			expect((helper.camera as THREE.PerspectiveCamera).far).toBeCloseTo(1.8);
			expect((root.getObjectByName("camera-body") as THREE.Mesh).material).toBeDefined();
			expect(
				(
					(root.getObjectByName("camera-body") as THREE.Mesh).material as THREE.MeshStandardMaterial
				).color.getHex(),
			).toBe(0xf59e0b);
			expect(helper?.geometry.getAttribute("position").count ?? 0).toBeGreaterThan(0);

			const next = {
				...project,
				cameras: project.cameras.map((camera) => ({ ...camera, fov: 80 })),
			};
			stage.sync(next);
			expect(
				(
					stage.objects
						.get(cameraObject.id)!
						.root.getObjectByProperty("type", "CameraHelper") as THREE.CameraHelper
				).geometry.getAttribute("position").count,
			).toBeGreaterThan(0);
		} finally {
			stage.dispose();
		}
	});

	it("重复同步不重建角色网格（只更新姿势）", () => {
		const stage = createDirectorStage();
		try {
			const project = projectWith();
			const character = createCharacter(project, "mannequin", [0, 0, 0]);
			project.objects = [character];
			stage.sync(project);
			const before = stage.objects.get(character.id)?.mannequin;
			const root = before?.root;

			project.objects = [
				{
					...character,
					characterRig: {
						...character.characterRig,
						controls: { "leftShoulder.pitch": 40 },
					},
				},
			];
			stage.sync(project);
			const after = stage.objects.get(character.id)?.mannequin;
			expect(after).toBe(before);
			expect(after?.root).toBe(root);
		} finally {
			stage.dispose();
		}
	});

	it("换素体会重建角色网格", () => {
		const stage = createDirectorStage();
		try {
			const project = projectWith();
			const character = createCharacter(project, "mannequin", [0, 0, 0]);
			project.objects = [character];
			stage.sync(project);
			const before = stage.objects.get(character.id)?.mannequin;

			project.objects = [{ ...character, bodyType: "child" }];
			stage.sync(project);
			const after = stage.objects.get(character.id)?.mannequin;
			expect(after).not.toBe(before);
			expect(stage.objects.get(character.id)?.bodyType).toBe("child");
		} finally {
			stage.dispose();
		}
	});

	it("删除对象会从场景树移除", () => {
		const stage = createDirectorStage();
		try {
			const project = projectWith();
			const character = createCharacter(project, "mannequin", [1, 0, 2]);
			project.objects = [character];
			stage.sync(project);
			const root = stage.objects.get(character.id)?.root;
			expect(stage.world.children).toContain(root);

			project.objects = [];
			stage.sync(project);
			expect(stage.objects.size).toBe(0);
			expect(stage.world.children).not.toContain(root);
		} finally {
			stage.dispose();
		}
	});

	it("几何道具换种类才重建，改颜色只换材质", () => {
		const stage = createDirectorStage();
		try {
			const project = projectWith();
			const box = createGeometryProp(project, "box", [0, 0, 0]);
			project.objects = [box];
			stage.sync(project);
			const mesh = stage.objects.get(box.id)?.root.children[0] as THREE.Mesh;
			const material = mesh.material as THREE.MeshStandardMaterial;

			// 改颜色：网格与材质实例不变
			project.objects = [{ ...box, color: "#ff0000" }];
			stage.sync(project);
			const sameMesh = stage.objects.get(box.id)?.root.children[0] as THREE.Mesh;
			expect(sameMesh).toBe(mesh);
			expect(sameMesh.material).toBe(material);
			expect((sameMesh.material as THREE.MeshStandardMaterial).color.getHexString()).toBe("ff0000");

			// 换几何体：网格实例被替换
			project.objects = [{ ...box, geometryType: "sphere" }];
			stage.sync(project);
			const sphere = stage.objects.get(box.id)?.root.children[0] as THREE.Mesh;
			expect(sphere).not.toBe(mesh);
			expect(stage.objects.get(box.id)?.geometryType).toBe("sphere");
		} finally {
			stage.dispose();
		}
	});

	it("未装载的导入模型显示线框占位，装载后替换为真实网格", () => {
		const stage = createDirectorStage();
		try {
			const project = projectWith();
			const box = createGeometryProp(project, "box", [0, 0, 0]);
			const model = { ...box, geometryType: undefined, assetRefId: "asset_1" };
			project.objects = [model];
			stage.sync(project);

			const placeholder = stage.objects.get(box.id)?.root.children[0] as THREE.Mesh;
			expect((placeholder.material as THREE.MeshBasicMaterial).wireframe).toBe(true);

			const loaded = new THREE.Mesh(
				new THREE.BoxGeometry(1, 1, 1),
				new THREE.MeshStandardMaterial(),
			);
			stage.attachPropModel(box.id, loaded);
			const children = stage.objects.get(box.id)?.root.children ?? [];
			expect(children).toContain(loaded);

			// 装载后再同步，不能被线框占位覆盖
			stage.sync(project);
			expect(stage.objects.get(box.id)?.root.children).toContain(loaded);
		} finally {
			stage.dispose();
		}
	});

	it("地面高度、透明度和网格可见性跟随场景设置", () => {
		const stage = createDirectorStage();
		try {
			const project = projectWith();
			project.scene = {
				...project.scene,
				showGround: false,
				showGrid: false,
				groundHeight: 1.5,
				groundOpacity: 0.25,
			};
			stage.sync(project);
			expect(stage.ground.visible).toBe(false);
			expect(stage.grid.visible).toBe(false);
			expect(stage.ground.position.y).toBe(1.5);
			expect((stage.ground.material as THREE.MeshStandardMaterial).opacity).toBe(0.25);
		} finally {
			stage.dispose();
		}
	});

	it("背景色与整体变换写到场景与 world 上", () => {
		const stage = createDirectorStage();
		try {
			const project = projectWith();
			project.scene = {
				...project.scene,
				backgroundColor: "#123456",
				position: [1, 0, 2],
				scale: 1.5,
			};
			stage.sync(project);
			expect(`#${(stage.scene.background as THREE.Color).getHexString()}`).toBe("#123456");
			expect(stage.world.position.toArray()).toEqual([1, 0, 2]);
			expect(stage.world.scale.x).toBe(1.5);
		} finally {
			stage.dispose();
		}
	});

	it("全景贴图为空时隐藏全景球，设置后显示", () => {
		const stage = createDirectorStage();
		try {
			stage.sync(projectWith());
			expect(stage.panorama.visible).toBe(false);

			const texture = new THREE.Texture();
			stage.setPanoramaTexture(texture);
			expect(stage.panorama.visible).toBe(true);
			expect((stage.panorama.material as THREE.MeshBasicMaterial).map).toBe(texture);

			stage.setPanoramaTexture(null);
			expect(stage.panorama.visible).toBe(false);
			texture.dispose();
		} finally {
			stage.dispose();
		}
	});

	it("FOV 越界时按限位渲染，但不改写用户数据", () => {
		const stage = createDirectorStage();
		try {
			const project = projectWith();
			const camera = { ...createDefaultProject().cameras[0], fov: 500 };
			project.cameras = [camera];
			project.activeCameraId = camera.id;
			stage.sync(project);
			expect(stage.camera.fov).toBe(120);
			expect(camera.fov).toBe(500);
		} finally {
			stage.dispose();
		}
	});

	it("targetMode 为 object 时朝向目标对象", () => {
		const stage = createDirectorStage();
		try {
			const project = projectWith();
			const character = createCharacter(project, "mannequin", [0, 0, 0]);
			const camera = {
				...createDefaultProject().cameras[0],
				targetMode: "object" as const,
				targetObjectId: character.id,
				transform: {
					position: [0, 2, 6] as [number, number, number],
					rotation: [0, 0, 0] as [number, number, number],
					scale: [1, 1, 1] as [number, number, number],
				},
			};
			project.objects = [character];
			project.cameras = [camera];
			project.activeCameraId = camera.id;
			stage.sync(project);

			// lookAt 后朝向应指向角色胸口，而不是保持零旋转
			expect(stage.camera.rotation.x).not.toBe(0);
			const focus = objectFocusPoint(character);
			expect(focus[0]).toBe(0);
			expect(focus[2]).toBe(0);
		} finally {
			stage.dispose();
		}
	});

	it("targetMode 为 manual 时朝向 target 坐标", () => {
		const stage = createDirectorStage();
		try {
			const project = projectWith();
			const camera = {
				...createDefaultProject().cameras[0],
				targetMode: "manual" as const,
				target: [-1.35, 1.15, 0.05] as [number, number, number],
				transform: {
					position: [0, 1.45, 2.3] as [number, number, number],
					rotation: [0, 0, 0] as [number, number, number],
					scale: [1, 1, 1] as [number, number, number],
				},
			};
			project.cameras = [camera];
			project.activeCameraId = camera.id;
			stage.sync(project);

			const direction = new THREE.Vector3();
			stage.camera.getWorldDirection(direction);
			const expected = new THREE.Vector3(...camera.target).sub(stage.camera.position).normalize();
			expect(direction.dot(expected)).toBeCloseTo(1, 5);
		} finally {
			stage.dispose();
		}
	});

	it("未知 id 的 attachPropModel 直接忽略", () => {
		const stage = createDirectorStage();
		try {
			stage.sync(projectWith());
			expect(() => stage.attachPropModel("missing", new THREE.Group())).not.toThrow();
		} finally {
			stage.dispose();
		}
	});
});

describe("objectIdFromHit", () => {
	it("从网格往上找到带 id 的祖先", () => {
		const root = new THREE.Group();
		root.userData.directorObjectId = "char_1";
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
		root.add(mesh);
		expect(objectIdFromHit({ object: mesh } as unknown as THREE.Intersection)).toBe("char_1");
	});

	it("没有 id 祖先或没有命中时返回 null", () => {
		const orphan = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
		expect(objectIdFromHit({ object: orphan } as unknown as THREE.Intersection)).toBeNull();
		expect(objectIdFromHit(undefined)).toBeNull();
	});
});

describe("回放采样覆盖显示", () => {
	const stageWithCharacter = () => {
		const character = createCharacter(createDefaultProject(), "mannequin", [0, 0, 0]);
		const project = projectWith({ objects: [character] });
		const stage = createDirectorStage();
		stage.sync(project);
		return { character, project, stage };
	};

	it("位置采样覆盖显示，但不写回数据", () => {
		const { character, project, stage } = stageWithCharacter();
		const before = JSON.stringify(project);
		stage.applyAnimation([{ targetId: character.id, property: "position", value: [3, 0, -2] }]);
		const root = stage.objects.get(character.id)?.root;
		expect(root?.position.x).toBe(3);
		expect(root?.position.z).toBe(-2);
		expect(JSON.stringify(project)).toBe(before);
		stage.dispose();
	});

	it("旋转按度转弧度", () => {
		const { character, stage } = stageWithCharacter();
		stage.applyAnimation([{ targetId: character.id, property: "rotation", value: [0, 90, 0] }]);
		const root = stage.objects.get(character.id)?.root;
		expect(root?.rotation.y).toBeCloseTo(Math.PI / 2, 6);
		stage.dispose();
	});

	it("缩放采样覆盖显示", () => {
		const { character, stage } = stageWithCharacter();
		stage.applyAnimation([{ targetId: character.id, property: "scale", value: [2, 2, 2] }]);
		expect(stage.objects.get(character.id)?.root.scale.x).toBe(2);
		stage.dispose();
	});

	it("FOV 采样写进机位相机并按限位夹紧", () => {
		const { stage } = stageWithCharacter();
		stage.applyAnimation([{ targetId: "cam_1", property: "fov", value: 500 }]);
		expect(stage.camera.fov).toBeLessThanOrEqual(120);
		stage.dispose();
	});

	it("机位位置采样移动渲染相机，并继续注视原目标", () => {
		const { project, stage } = stageWithCharacter();
		const camera = project.cameras[0]!;
		stage.applyAnimation([{ targetId: camera.id, property: "position", value: [1.2, 1.8, 2.5] }]);
		expect(stage.camera.position.toArray()).toEqual([1.2, 1.8, 2.5]);
		const direction = new THREE.Vector3();
		stage.camera.getWorldDirection(direction);
		const toTarget = new THREE.Vector3(...camera.target).sub(stage.camera.position).normalize();
		expect(direction.dot(toTarget)).toBeGreaterThan(0.99);
		stage.dispose();
	});

	it("机位对象轨道驱动取景相机，旋转不受位置轨道顺序影响", () => {
		const project = createDefaultProject();
		const stage = createDirectorStage();
		stage.sync(project);
		const cameraObject = project.objects.find((object) => object.kind === "camera")!;
		stage.applyAnimation([
			{ targetId: cameraObject.id, property: "rotation", value: [0, 90, 0] },
			{ targetId: cameraObject.id, property: "position", value: [1, 2, 3] },
		]);
		expect(stage.camera.position.toArray()).toEqual([1, 2, 3]);
		expect(stage.camera.rotation.y).toBeCloseTo(Math.PI / 2);
		stage.dispose();
	});

	it("不存在的目标被忽略，不抛错", () => {
		const { stage } = stageWithCharacter();
		expect(() =>
			stage.applyAnimation([{ targetId: "ghost", property: "position", value: [1, 1, 1] }]),
		).not.toThrow();
		stage.dispose();
	});
});

describe("运动轨迹", () => {
	it("给两个以上点就画线，轨迹挂在世界节点下", () => {
		const character = createCharacter(createDefaultProject(), "mannequin", [0, 0, 0]);
		const stage = createDirectorStage();
		stage.sync(projectWith({ objects: [character] }));
		stage.setTrajectory(character.id, [
			[0, 0, 0],
			[1, 0, 0],
			[2, 0, 0],
		]);
		const line = stage.world.children.find((child) => child.userData.directorTrajectory === true);
		expect(line).toBeTruthy();
		expect(line).toBeInstanceOf(THREE.Line);
		stage.prepareRender(stage.camera, false);
		expect(line?.visible).toBe(false);
		stage.prepareRender(stage.directorCamera, true);
		expect(line?.visible).toBe(true);
		stage.dispose();
	});

	it("少于两个点不画", () => {
		const stage = createDirectorStage();
		stage.sync(projectWith());
		stage.setTrajectory("char_1", [[0, 0, 0]]);
		expect(stage.world.children.some((child) => child.userData.directorTrajectory === true)).toBe(
			false,
		);
		stage.dispose();
	});

	it("再次设置会替换旧轨迹，清空后不留线", () => {
		const stage = createDirectorStage();
		stage.sync(projectWith());
		stage.setTrajectory("char_1", [
			[0, 0, 0],
			[1, 0, 0],
		]);
		stage.setTrajectory("char_1", [
			[0, 0, 0],
			[5, 0, 0],
		]);
		const lines = stage.world.children.filter(
			(child) => child.userData.directorTrajectory === true,
		);
		expect(lines).toHaveLength(1);
		stage.setTrajectory(null, []);
		expect(
			stage.world.children.filter((child) => child.userData.directorTrajectory === true),
		).toHaveLength(0);
		stage.dispose();
	});
});

describe("名称标签", () => {
	const withCharacter = () => {
		const character = createCharacter(createDefaultProject(), "mannequin", [0, 0, 0]);
		return { character, project: projectWith({ objects: [character] }) };
	};

	it("开启时每个对象挂一块名字牌", () => {
		const { character, project } = withCharacter();
		const stage = createDirectorStage();
		stage.sync({ ...project, scene: { ...project.scene, showLabels: true } });
		const view = stage.objects.get(character.id);
		const label = view?.root.children.find((child) => child instanceof THREE.Sprite);
		expect(label).toBeTruthy();
		expect(label?.visible).toBe(true);
		stage.dispose();
	});

	it("关闭时标签隐藏但节点还在（避免每次开关都重建贴图）", () => {
		const { character, project } = withCharacter();
		const stage = createDirectorStage();
		stage.sync({ ...project, scene: { ...project.scene, showLabels: true } });
		stage.sync({ ...project, scene: { ...project.scene, showLabels: false } });
		const labels = stage.objects
			.get(character.id)
			?.root.children.filter((child) => child instanceof THREE.Sprite);
		expect(labels).toHaveLength(1);
		expect(labels?.[0]?.visible).toBe(false);
		stage.dispose();
	});

	it("录制时名字牌不进画面，视口渲染会恢复", () => {
		const { character, project } = withCharacter();
		const stage = createDirectorStage();
		stage.sync({ ...project, scene: { ...project.scene, showLabels: true } });
		const label = stage.objects
			.get(character.id)
			?.root.children.find((child) => child instanceof THREE.Sprite);
		expect(label?.visible).toBe(true);
		stage.prepareRender(stage.camera, false);
		expect(label?.visible).toBe(false);
		stage.sync({ ...project, scene: { ...project.scene, showLabels: true } });
		stage.prepareRender(stage.camera, true);
		expect(label?.visible).toBe(true);
		stage.dispose();
	});

	it("改名后重画贴图而不是再加一块", () => {
		const { character, project } = withCharacter();
		const stage = createDirectorStage();
		stage.sync({ ...project, scene: { ...project.scene, showLabels: true } });
		stage.sync({
			...project,
			scene: { ...project.scene, showLabels: true },
			objects: [{ ...character, name: "主角" }],
		});
		const labels = stage.objects
			.get(character.id)
			?.root.children.filter((child) => child instanceof THREE.Sprite);
		expect(labels).toHaveLength(1);
		stage.dispose();
	});

	it("对象被删后标签一并移除", () => {
		const { character, project } = withCharacter();
		const stage = createDirectorStage();
		stage.sync({ ...project, scene: { ...project.scene, showLabels: true } });
		stage.sync({ ...project, scene: { ...project.scene, showLabels: true }, objects: [] });
		expect(stage.objects.get(character.id)).toBeUndefined();
		stage.dispose();
	});
});
