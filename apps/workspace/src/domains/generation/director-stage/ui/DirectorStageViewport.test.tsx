import { cleanup, fireEvent, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import * as THREE from "three";
import { createDefaultProject } from "../model/document";
import { DirectorStageViewport, type DirectorStageHandle } from "./DirectorStageViewport";

const { renderSpy, recordStageVideoMock } = vi.hoisted(() => ({
	renderSpy: vi.fn(),
	recordStageVideoMock: vi.fn(),
}));

vi.mock("../stage/video-export", () => ({
	recordStageVideo: recordStageVideoMock,
}));

vi.mock("three", async (importOriginal) => {
	const actual = await importOriginal<typeof import("three")>();
	return {
		...actual,
		WebGLRenderer: class {
			domElement = document.createElement("canvas");
			shadowMap = {};
			setPixelRatio() {}
			setSize(width: number, height: number) {
				this.domElement.width = width;
				this.domElement.height = height;
			}
			getSize(target: THREE.Vector2) {
				return target.set(this.domElement.width, this.domElement.height);
			}
			render = renderSpy;
			dispose() {}
		},
	};
});

vi.mock("three/addons/controls/OrbitControls.js", () => ({
	OrbitControls: class {
		target = new THREE.Vector3();
		update() {}
		addEventListener() {}
		removeEventListener() {}
		dispose() {}
	},
}));

vi.mock("../stage/transform-gizmo", () => ({
	createTransformGizmo: () => ({
		helper: new THREE.Object3D(),
		controls: { setMode() {} },
		attach() {},
		setVisible() {},
		dispose() {},
	}),
}));

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

it("截图不包含选框，出图失败也恢复编辑辅助显示", () => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	const project = createDefaultProject();
	const handle = createRef<DirectorStageHandle>();
	const { container } = render(
		<DirectorStageViewport
			project={project}
			view="director"
			selectedId={project.objects[0]!.id}
			onSelect={() => {}}
			handleRef={handle}
		/>,
	);
	const canvas = container.querySelector("canvas")!;
	const scene = renderSpy.mock.lastCall![0] as THREE.Scene;
	const helpers: THREE.BoxHelper[] = [];
	scene.traverse((child) => {
		if (child instanceof THREE.BoxHelper) helpers.push(child);
	});
	const box = helpers[0]!;
	expect(box.visible).toBe(true);
	vi.spyOn(canvas, "toDataURL").mockImplementation(() => {
		expect(box.visible).toBe(false);
		throw new Error("编码失败");
	});
	expect(() => handle.current!.capture()).toThrow("编码失败");
	expect(box.visible).toBe(true);
});

it("父组件只换回调时保留渲染器，并把后续点选交给最新回调", () => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	const project = createDefaultProject();
	const first = vi.fn();
	const next = vi.fn();
	const { container, rerender } = render(
		<DirectorStageViewport project={project} view="director" selectedId={null} onSelect={first} />,
	);
	const canvas = container.querySelector("canvas")!;
	rerender(
		<DirectorStageViewport project={project} view="director" selectedId={null} onSelect={next} />,
	);
	expect(container.querySelector("canvas")).toBe(canvas);
	vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
		x: 0,
		y: 0,
		left: 0,
		top: 0,
		width: 100,
		height: 100,
		right: 100,
		bottom: 100,
		toJSON: () => ({}),
	});
	fireEvent(canvas, new MouseEvent("pointerdown", { clientX: 1, clientY: 1 }));
	fireEvent(canvas, new MouseEvent("pointerup", { clientX: 1, clientY: 1 }));
	expect(first).not.toHaveBeenCalled();
	expect(next).toHaveBeenCalledTimes(1);
});

it("机位连拍按画幅输出，编码异常后恢复原始尺寸和相机比例", () => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	const handle = createRef<DirectorStageHandle>();
	const { container } = render(
		<DirectorStageViewport
			project={createDefaultProject()}
			view="director"
			selectedId={null}
			onSelect={() => {}}
			handleRef={handle}
		/>,
	);
	const canvas = container.querySelector("canvas")!;
	const originalSize = [canvas.width, canvas.height];
	let captureCamera: THREE.PerspectiveCamera | undefined;
	const encode = vi.spyOn(canvas, "toDataURL").mockImplementation(() => {
		expect([canvas.width, canvas.height]).toEqual([400, 225]);
		captureCamera = renderSpy.mock.lastCall![1] as THREE.PerspectiveCamera;
		expect(captureCamera.aspect).toBeCloseTo(16 / 9);
		return "data:image/png;base64,AAAA";
	});
	expect(handle.current!.capturePreset("four", { width: 400, height: 225 })).toHaveLength(4);
	expect([canvas.width, canvas.height]).toEqual(originalSize);
	const restoredAspect = captureCamera!.aspect;
	encode.mockImplementation(() => {
		throw new Error("编码失败");
	});
	expect(() => handle.current!.capturePreset("current", { width: 225, height: 400 })).toThrow(
		"编码失败",
	);
	expect([canvas.width, canvas.height]).toEqual(originalSize);
	expect(captureCamera!.aspect).toBe(restoredAspect);
});

it("录制把机位轨迹同步到导出相机，而不是一直用首帧机位", async () => {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	const project = createDefaultProject();
	const cameraId = project.activeCameraId!;
	project.timeline.tracks = [
		{
			targetType: "camera",
			targetId: cameraId,
			property: "position",
			keyframes: [
				{ time: 0, value: [0, 1.55, 5.4] },
				{ time: 1, value: [1, 1.5, 4] },
			],
		},
		{
			targetType: "camera",
			targetId: cameraId,
			property: "fov",
			keyframes: [
				{ time: 0, value: 50 },
				{ time: 1, value: 40 },
			],
		},
	];
	let exportCamera: THREE.PerspectiveCamera | undefined;
	recordStageVideoMock.mockImplementationOnce(
		async ({ sample }: { sample: (time: number) => void }) => {
			sample(1);
			exportCamera = renderSpy.mock.lastCall![1] as THREE.PerspectiveCamera;
			return new Blob();
		},
	);
	const handle = createRef<DirectorStageHandle>();
	render(
		<DirectorStageViewport
			project={project}
			view="director"
			selectedId={null}
			onSelect={() => {}}
			handleRef={handle}
		/>,
	);

	await handle.current!.recordVideo({
		durationSeconds: 1,
		signal: new AbortController().signal,
	});

	expect(exportCamera!.position.x).toBeCloseTo(1);
	expect(exportCamera!.position.y).toBeCloseTo(1.5);
	expect(exportCamera!.position.z).toBeCloseTo(4);
	expect(exportCamera!.fov).toBeCloseTo(40);
});
