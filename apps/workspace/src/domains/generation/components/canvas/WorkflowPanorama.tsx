import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GenerationModalShell } from "@/domains/documents/components/GenerationModalShell";
import { Button } from "@/shared/components/ui/button";
import { uploadMediaAsset, type MediaAsset } from "@/domains/workspace/api/media";
import { canvasPNG, panoramaViews } from "../../lib/workflow-image-tools";

export function WorkflowPanorama({
	src,
	label,
	projectId,
	onClose,
	onAssets,
}: {
	src: string;
	label: string;
	projectId: string;
	onClose: () => void;
	onAssets: (assets: MediaAsset[]) => void;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const runtime = useRef<{
		renderer: THREE.WebGLRenderer;
		scene: THREE.Scene;
		camera: THREE.PerspectiveCamera;
	} | null>(null);
	const [mode, setMode] = useState<"sphere" | "cylinder">("sphere");
	const [yaw, setYaw] = useState(0),
		[pitch, setPitch] = useState(0),
		[fov, setFov] = useState(70);
	const [count, setCount] = useState<1 | 4 | 12>(1);
	const [error, setError] = useState(""),
		[busy, setBusy] = useState(false),
		[ready, setReady] = useState(false);
	const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
	const view = (camera: THREE.PerspectiveCamera, azimuth: number, elevation: number) => {
		const a = (azimuth * Math.PI) / 180,
			e = (elevation * Math.PI) / 180;
		camera.lookAt(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a));
		camera.fov = fov;
		camera.updateProjectionMatrix();
	};
	useEffect(() => {
		const element = canvas.current;
		if (!element) return;
		let active = true;
		let renderer: THREE.WebGLRenderer | undefined;
		let texture: THREE.Texture | undefined, mesh: THREE.Mesh | undefined;
		let observer: ResizeObserver | undefined;
		setReady(false);
		setError("");
		void (async () => {
			try {
				texture = await new THREE.TextureLoader().loadAsync(src);
				if (!active) {
					texture.dispose();
					return;
				}
				texture.colorSpace = THREE.SRGBColorSpace;
				renderer = new THREE.WebGLRenderer({
					canvas: element,
					antialias: true,
					preserveDrawingBuffer: true,
				});
				const scene = new THREE.Scene();
				const camera = new THREE.PerspectiveCamera(fov, 16 / 9, 0.01, 100);
				mesh = new THREE.Mesh(
					mode === "sphere"
						? new THREE.SphereGeometry(10, 64, 32)
						: new THREE.CylinderGeometry(10, 10, Math.PI * 5, 64, 1, true),
					new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide }),
				);
				mesh.scale.x = -1;
				scene.add(mesh);
				view(camera, yaw, mode === "sphere" ? pitch : 0);
				runtime.current = { renderer, scene, camera };
				const resize = () => {
					const parent = element.parentElement!;
					const width = Math.min(parent.clientWidth, (parent.clientHeight * 16) / 9);
					renderer!.setSize(Math.max(2, width), Math.max(2, (width * 9) / 16), false);
					renderer!.render(scene, camera);
				};
				observer = new ResizeObserver(resize);
				observer.observe(element.parentElement!);
				resize();
				setReady(true);
			} catch (failure) {
				if (active) setError(String(failure));
			}
		})();
		return () => {
			active = false;
			observer?.disconnect();
			texture?.dispose();
			mesh?.geometry.dispose();
			if (mesh?.material instanceof THREE.Material) mesh.material.dispose();
			renderer?.dispose();
			runtime.current = null;
		};
	}, [src, mode]);
	useEffect(() => {
		const r = runtime.current;
		if (!r) return;
		view(r.camera, yaw, mode === "sphere" ? pitch : 0);
		r.renderer.render(r.scene, r.camera);
	}, [yaw, pitch, fov, mode, ready]);
	const capture = async () => {
		const r = runtime.current;
		if (!r) return;
		setBusy(true);
		setError("");
		const assets: MediaAsset[] = [];
		const size = r.renderer.getSize(new THREE.Vector2());
		try {
			for (const [i, shot] of panoramaViews(mode, count, yaw, pitch).entries()) {
				view(r.camera, shot.yaw, shot.pitch);
				r.renderer.setSize(1280, 720, false);
				r.renderer.render(r.scene, r.camera);
				assets.push(
					await uploadMediaAsset(
						new File([await canvasPNG(r.renderer.domElement)], `${label}-全景取景-${i + 1}.png`, {
							type: "image/png",
						}),
						projectId,
					),
				);
			}
		} catch (failure) {
			setError(String(failure));
		} finally {
			if (assets.length) onAssets(assets);
			r.renderer.setSize(size.x, size.y, false);
			view(r.camera, yaw, mode === "sphere" ? pitch : 0);
			r.renderer.render(r.scene, r.camera);
			setBusy(false);
		}
	};
	return (
		<GenerationModalShell
			open
			title="全景取景"
			titleId="workflow-panorama"
			contentClassName="h-[85vh]"
			onOpenChange={(open) => {
				if (!open && !busy) onClose();
			}}
		>
			<div
				className="nodrag nopan nowheel flex h-full flex-col gap-3 p-4"
				onKeyDown={(e) => e.stopPropagation()}
			>
				<fieldset disabled={busy} className="flex flex-wrap items-center gap-3 text-sm">
					<select
						aria-label="全景投影"
						value={mode}
						className="rounded border border-input bg-background p-2"
						onChange={(e) => setMode(e.target.value as typeof mode)}
					>
						<option value="sphere">球形全景</option>
						<option value="cylinder">柱形全景</option>
					</select>
					<label>
						水平 {yaw.toFixed(0)}°
						<input
							aria-label="全景水平角"
							type="range"
							min={0}
							max={360}
							value={yaw}
							onChange={(e) => setYaw(Number(e.target.value))}
						/>
					</label>
					<label>
						俯仰 {pitch.toFixed(0)}°
						<input
							aria-label="全景俯仰角"
							type="range"
							min={-85}
							max={85}
							value={pitch}
							disabled={mode === "cylinder"}
							onChange={(e) => setPitch(Number(e.target.value))}
						/>
					</label>
					<label>
						视角
						<input
							aria-label="全景视角"
							type="range"
							min={20}
							max={110}
							value={fov}
							onChange={(e) => setFov(Number(e.target.value))}
						/>
					</label>
					<select
						aria-label="全景取景数量"
						value={count}
						className="rounded border border-input bg-background p-2"
						onChange={(e) => setCount(Number(e.target.value) as typeof count)}
					>
						{[1, 4, 12].map((n) => (
							<option key={n} value={n}>
								{n} 张
							</option>
						))}
					</select>
					<Button disabled={!ready} onClick={() => void capture()}>
						{busy ? "导出中…" : "导出取景图片"}
					</Button>
				</fieldset>
				<div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-muted">
					<canvas
						ref={canvas}
						aria-label="全景预览"
						className="max-h-full max-w-full touch-none"
						onPointerDown={(e) => {
							if (busy) return;
							e.currentTarget.setPointerCapture(e.pointerId);
							drag.current = { x: e.clientX, y: e.clientY, yaw, pitch };
						}}
						onPointerMove={(e) => {
							const start = drag.current;
							if (!start) return;
							setYaw((((start.yaw - (e.clientX - start.x) * 0.2) % 360) + 360) % 360);
							setPitch(Math.max(-85, Math.min(85, start.pitch + (e.clientY - start.y) * 0.2)));
						}}
						onPointerUp={() => {
							drag.current = null;
						}}
						onPointerCancel={() => {
							drag.current = null;
						}}
					/>
				</div>
				{error && (
					<p role="alert" className="text-error-foreground">
						{error}
					</p>
				)}
				<p className="text-xs text-muted-foreground">
					拖动画面调整视角。请使用等距球形或柱形全景图，普通照片无法还原真实的背面环境。
				</p>
			</div>
		</GenerationModalShell>
	);
}
