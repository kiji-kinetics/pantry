import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { CanvasResize } from "./canvas-resize";
import { disposeObject } from "./dispose";
import { FramePace } from "./frame-pace";
import { createWarmBakeryHdriTexture } from "./bakery-post";

type StationLook = Readonly<{
  exposure: number;
  background: number | null;
  environmentIntensity: number | null;
  environment?: "room" | "bakery";
  outputColorSpace?: THREE.ColorSpace;
}>;

export type SceneHostOptions = Readonly<{
  view: HTMLElement;
  scene?: THREE.Scene;
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  renderer?: THREE.WebGLRendererParameters;
  look?: StationLook;
  pointer?: "pan";
  attach?: "append" | "replace" | "none";
  size?: Readonly<{
    minHeight?: number;
    style?: boolean;
    buffer?: "now" | "settle";
    hold?: () => boolean;
  }>;
  resized?: (width: number, height: number) => void;
  step?: (now: number) => boolean;
  draw?: () => void;
  disposeContent?: boolean;
}>;

type CameraMove = Readonly<{
  startedAt: number;
  durationMs: number;
  ease: "cubic" | "smooth";
  fromPosition: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toPosition: THREE.Vector3;
  toTarget: THREE.Vector3;
}>;

export class SceneHost {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly orbit: OrbitControls;
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  private readonly environment: THREE.WebGLRenderTarget | null = null;
  private readonly observer: ResizeObserver;
  private readonly settle: CanvasResize | null;
  private readonly abort = new AbortController();
  private cameraMove: CameraMove | null = null;
  private frame = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly pace = new FramePace();
  private fence: WebGLSync | null = null;
  private size = { width: 0, height: 0 };
  private missed = false;
  private disposed = false;

  constructor(private readonly options: SceneHostOptions) {
    this.scene = options.scene ?? new THREE.Scene();
    this.camera = options.camera;
    this.renderer = new THREE.WebGLRenderer(
      options.renderer ?? { antialias: true },
    );
    const look = options.look;
    if (look !== undefined) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      if (look.outputColorSpace !== undefined)
        this.renderer.outputColorSpace = look.outputColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = look.exposure;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      if (look.background !== null)
        this.scene.background = new THREE.Color(look.background);
      const generator = new THREE.PMREMGenerator(this.renderer);
      if (look.environment === "bakery") {
        generator.compileEquirectangularShader();
        const hdri = createWarmBakeryHdriTexture();
        this.environment = generator.fromEquirectangular(hdri);
        hdri.dispose();
      } else {
        const room = new RoomEnvironment();
        this.environment = generator.fromScene(room, 0.04);
        room.dispose();
      }
      this.scene.environment = this.environment.texture;
      if (look.environmentIntensity !== null)
        this.scene.environmentIntensity = look.environmentIntensity;
      generator.dispose();
    }
    const attach = options.attach ?? "append";
    if (attach === "replace")
      options.view.replaceChildren(this.renderer.domElement);
    else if (attach === "append") options.view.append(this.renderer.domElement);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    if (options.pointer === "pan") this.panFirst();
    this.orbit.addEventListener("start", this.stopCameraMove.bind(this));
    this.orbit.addEventListener("change", this.requestFrame.bind(this));
    this.settle =
      options.size?.buffer === "settle"
        ? new CanvasResize(this.renderer, this.requestFrame.bind(this))
        : null;
    this.observer = new ResizeObserver(this.resize.bind(this));
    this.observer.observe(options.view);
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  get signal(): AbortSignal {
    return this.abort.signal;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  requestFrame(): void {
    if (this.disposed || this.frame !== 0 || this.timer !== null) return;
    const wait = this.pace.wait();
    if (wait === 0) {
      this.frame = requestAnimationFrame(this.animationFrame);
      return;
    }
    this.timer = setTimeout(this.afterWait, wait);
  }

  moveCamera(
    position: THREE.Vector3,
    target: THREE.Vector3,
    durationMs = 260,
    ease: CameraMove["ease"] = "cubic",
  ): void {
    this.cameraMove = {
      startedAt: performance.now(),
      durationMs,
      ease,
      fromPosition: this.camera.position.clone(),
      fromTarget: this.orbit.target.clone(),
      toPosition: position,
      toTarget: target,
    };
    this.requestFrame();
  }

  startAt(
    view: Readonly<{
      position: readonly [number, number, number];
      target: readonly [number, number, number];
    }>,
    limits: Readonly<{
      minDistance: number;
      maxDistance: number;
      maxPolarAngle?: number;
    }>,
  ): void {
    this.camera.position.set(...view.position);
    this.orbit.target.set(...view.target);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    if (limits.maxPolarAngle !== undefined) {
      this.orbit.maxPolarAngle = limits.maxPolarAngle;
    }
    this.orbit.minDistance = limits.minDistance;
    this.orbit.maxDistance = limits.maxDistance;
    this.orbit.update();
  }

  moveCameraTo(
    view: Readonly<{
      position: readonly [number, number, number];
      target: readonly [number, number, number];
    }>,
    durationMs?: number,
    ease?: CameraMove["ease"],
  ): void {
    this.moveCamera(
      new THREE.Vector3(...view.position),
      new THREE.Vector3(...view.target),
      durationMs,
      ease,
    );
  }

  stopCameraMove(): void {
    this.cameraMove = null;
  }

  useCamera(camera: THREE.PerspectiveCamera | THREE.OrthographicCamera): void {
    if (this.camera === camera) return;
    this.camera = camera;
    this.orbit.object = camera;
    this.requestFrame();
  }

  resize(): boolean {
    if (this.disposed || this.options.size?.hold?.() === true) return false;
    const view = this.options.view;
    if (view.getClientRects().length === 0) return false;
    if (this.missed) {
      this.missed = false;
      this.requestFrame();
    }
    const width = Math.max(1, view.clientWidth);
    const height = Math.max(
      this.options.size?.minHeight ?? 1,
      view.clientHeight,
    );
    if (width === this.size.width && height === this.size.height) return false;
    this.size = { width, height };
    if (this.camera instanceof THREE.PerspectiveCamera) {
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
    this.options.resized?.(width, height);
    if (this.settle !== null) this.settle.resize(width, height);
    else this.renderer.setSize(width, height, this.options.size?.style ?? true);
    this.requestFrame();
    return true;
  }

  drawNow(): void {
    if (this.disposed) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.draw(performance.now());
  }

  flushResize(): void {
    this.settle?.flush();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    cancelAnimationFrame(this.frame);
    if (this.timer !== null) clearTimeout(this.timer);
    if (this.fence !== null) this.gl.deleteSync(this.fence);
    this.observer.disconnect();
    this.settle?.dispose();
    this.orbit.dispose();
    if (this.options.disposeContent !== false)
      this.scene.traverse(disposeObject);
    this.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private panFirst(): void {
    const orbit = this.orbit;
    orbit.mouseButtons.LEFT = THREE.MOUSE.PAN;
    orbit.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    orbit.touches.ONE = THREE.TOUCH.PAN;
    orbit.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
    orbit.screenSpacePanning = true;
    this.canvas.addEventListener(
      "pointerdown",
      (event: PointerEvent) => {
        const modifier = event.ctrlKey || event.metaKey || event.shiftKey;
        orbit.mouseButtons.LEFT =
          !modifier && event.altKey ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
        orbit.mouseButtons.RIGHT = modifier
          ? THREE.MOUSE.PAN
          : THREE.MOUSE.ROTATE;
      },
      { capture: true, signal: this.abort.signal },
    );
  }

  private readonly afterWait = (): void => {
    this.timer = null;
    if (!this.disposed) this.frame = requestAnimationFrame(this.animationFrame);
  };

  private readonly animationFrame = (now: number): void => {
    this.frame = 0;
    if (this.disposed) return;
    if (this.gpuBusy()) this.frame = requestAnimationFrame(this.animationFrame);
    else this.draw(now);
  };

  private draw(now: number): void {
    if (this.options.view.getClientRects().length === 0) {
      this.missed = true;
      return;
    }
    const started = performance.now();
    let more = this.stepCameraMove(started);
    if (this.options.step?.(now) === true) more = true;
    if (this.orbit.update()) more = true;
    if (this.options.draw !== undefined) this.options.draw();
    else this.renderer.render(this.scene, this.camera);
    const gl = this.gl;
    if (this.fence !== null) gl.deleteSync(this.fence);
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    this.pace.ran(started);
    if (more) this.requestFrame();
  }

  private get gl(): WebGL2RenderingContext {
    return this.renderer.getContext() as WebGL2RenderingContext;
  }

  private gpuBusy(): boolean {
    if (this.fence === null) return false;
    const gl = this.gl;
    if (gl.getSyncParameter(this.fence, gl.SYNC_STATUS) === gl.UNSIGNALED)
      return true;
    gl.deleteSync(this.fence);
    this.fence = null;
    return false;
  }

  private stepCameraMove(now: number): boolean {
    const move = this.cameraMove;
    if (move === null) return false;
    const t = Math.min(1, (now - move.startedAt) / move.durationMs);
    const eased =
      move.ease === "cubic" ? 1 - (1 - t) ** 3 : t * t * (3 - 2 * t);
    this.camera.position.lerpVectors(move.fromPosition, move.toPosition, eased);
    this.orbit.target.lerpVectors(move.fromTarget, move.toTarget, eased);
    if (t < 1) return true;
    this.cameraMove = null;
    return false;
  }
}
