import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

export type VisualQualityTier = "inspection" | "showcase" | "low-gpu";

const HDRI_SPOTS: ReadonlyArray<
  readonly [
    dir: readonly [number, number, number],
    power: number,
    rgb: readonly [number, number, number],
  ]
> = [
  // Broad warm morning sun window + crisp solar core aligned with key sun (7.8, 8.6, 2.2)
  [[0.6594, 0.727, 0.186], 7, [3.4, 2.75, 1.95]],
  [[0.6594, 0.727, 0.186], 96, [14.5, 11.4, 7.6]],
  // Warm 2800 K pâtisserie pendant softboxes in upper interior hemisphere
  [[-0.46, 0.81, 0.36], 18, [4.2, 2.75, 1.4]],
  [[0.34, 0.85, -0.39], 18, [4.0, 2.65, 1.35]],
  [[-0.4, 0.79, -0.46], 18, [3.8, 2.5, 1.3]],
];

/** Synthesizes a HalfFloat equirectangular warm bakery HDRI light map for PMREM IBL. */
export function createWarmBakeryHdriTexture(): THREE.DataTexture {
  const width = 512;
  const height = 256;
  const data = new Uint16Array(width * height * 4);
  const toHalf = THREE.DataUtils.toHalfFloat;
  let offset = 0;

  for (let y = 0; y < height; y += 1) {
    const v = (y + 0.5) / height;
    const phi = (v - 0.5) * Math.PI;
    const cosPhi = Math.cos(phi);
    const dy = Math.sin(phi);

    for (let x = 0; x < width; x += 1) {
      const u = (x + 0.5) / width;
      const theta = (u - 0.5) * Math.PI * 2;
      const dx = cosPhi * Math.cos(theta);
      const dz = cosPhi * Math.sin(theta);

      let r: number;
      let g: number;
      let b: number;
      if (dy >= 0) {
        const up = Math.pow(dy, 0.55);
        r = THREE.MathUtils.lerp(0.26, 0.65, up);
        g = THREE.MathUtils.lerp(0.29, 0.68, up);
        b = THREE.MathUtils.lerp(0.34, 0.75, up);
      } else {
        const down = Math.pow(-dy, 0.65);
        r = THREE.MathUtils.lerp(0.19, 0.31, down);
        g = THREE.MathUtils.lerp(0.16, 0.25, down);
        b = THREE.MathUtils.lerp(0.14, 0.2, down);
      }

      // Warm timber boiserie & brass horizon band for vertical steel/glass reflections
      const horizon = Math.exp(-dy * dy * 28);
      r += 0.22 * horizon;
      g += 0.16 * horizon;
      b += 0.09 * horizon;

      // Window bays and dark frames produce distinct reflections on flat
      // stainless panels. Project onto each wall to keep the mullions straight.
      const outward = Math.max(dx, dz);
      const across = Math.min(dx, dz);
      if (outward > 0 && Math.abs(across) < outward * 0.96) {
        const elevation = dy / outward;
        const bay = (across / outward + 1) * 2;
        if (
          elevation > -0.19 &&
          elevation < 0.54 &&
          Math.abs(bay - Math.round(bay)) > 0.035
        ) {
          const sky = 2.1 + 2.8 * elevation;
          r += sky * 0.78;
          g += sky * 0.94;
          b += sky * 1.18;
        }
      }
      for (const [dir, power, rgb] of HDRI_SPOTS) {
        const dot = dx * dir[0] + dy * dir[1] + dz * dir[2];
        if (dot > 0) {
          const w = Math.pow(dot, power);
          r += rgb[0] * w;
          g += rgb[1] * w;
          b += rgb[2] * w;
        }
      }

      data[offset] = toHalf(r);
      data[offset + 1] = toHalf(g);
      data[offset + 2] = toHalf(b);
      data[offset + 3] = toHalf(1);
      offset += 4;
    }
  }

  const texture = new THREE.DataTexture(
    data,
    width,
    height,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  texture.name = "warm-bakery-hdri";
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function isPerspective(camera: THREE.Camera): boolean {
  return (camera as THREE.PerspectiveCamera).isPerspectiveCamera === true;
}

function excludedFromAmbientOcclusion(object: THREE.Object3D): boolean {
  if (
    object.userData.excludeFromAo === true ||
    object.userData.isRotateGizmo === true ||
    object instanceof THREE.ArrowHelper ||
    object instanceof THREE.BoxHelper
  ) {
    return true;
  }
  if (!(object instanceof THREE.Mesh)) return false;
  const materials: readonly THREE.Material[] = Array.isArray(object.material)
    ? object.material
    : [object.material];
  return materials.some(
    (mat) => mat.transparent || !mat.depthWrite || mat.opacity < 1,
  );
}

/** GTAOPass that skips transparent glazing, vapour sprites, and gizmos. */
class SceneGTAOPass extends GTAOPass {
  private readonly hiddenForAo: THREE.Object3D[] = [];

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    this.hideTransparentObjects(this.scene);
    try {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    } finally {
      for (const obj of this.hiddenForAo) obj.visible = true;
      this.hiddenForAo.length = 0;
    }
  }

  private hideTransparentObjects(node: THREE.Object3D): void {
    if (!node.visible) return;
    if (excludedFromAmbientOcclusion(node)) {
      node.visible = false;
      this.hiddenForAo.push(node);
      return;
    }
    for (const child of node.children) {
      this.hideTransparentObjects(child);
    }
  }

  override dispose(): void {
    super.dispose();
    this.gtaoMaterial.dispose();
    this.blendMaterial.dispose();
    this.depthTexture.dispose();
  }
}

function detectSoftwareRenderer(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    if (debugInfo !== null) {
      const name = String(
        gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? "",
      );
      if (/SwiftShader|llvmpipe|Software/iu.test(name)) return true;
    }
  } catch {
    return false;
  }
  return false;
}

export type StationPostPipeline = Readonly<{
  readonly supportsPostFx: boolean;
  getTier(): VisualQualityTier;
  setTier(tier: VisualQualityTier): void;
  render(camera?: THREE.Camera): void;
  dispose(): void;
}>;

type StationPostOptions = Readonly<{
  readonly enableBloom?: boolean;
  readonly clearTransparent?: boolean;
  readonly forcePostFx?: boolean;
  readonly gtao?: Readonly<{
    readonly blendIntensity?: number;
    readonly radius?: number;
    readonly distanceExponent?: number;
    readonly thickness?: number;
    readonly scale?: number;
    readonly samples?: number;
    readonly pdRadius?: number;
  }>;
}>;

/**
 * Tiered post-processing stack shared by 3D recipe stations and the workflow simulator:
 * - `inspection`: GTAO contact shadows + ACES output (legible engineering view).
 * - `showcase`: GTAO + selective high-threshold bloom on oven/LED emissives.
 * - `low-gpu`: direct WebGL render with zero post-processing overhead.
 */
export function createStationPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  initialCamera: THREE.Camera,
  initialTier: VisualQualityTier = "inspection",
  options: StationPostOptions = {},
): StationPostPipeline {
  const supportsFloatRt =
    renderer.capabilities.isWebGL2 &&
    (renderer.extensions.has("EXT_color_buffer_float") ||
      renderer.extensions.has("EXT_color_buffer_half_float"));
  const supportsPostFx =
    options.forcePostFx === true ||
    (supportsFloatRt && !detectSoftwareRenderer(renderer));
  const enableBloom = options.enableBloom ?? true;
  const gtaoCfg = options.gtao;

  let tier: VisualQualityTier = supportsPostFx ? initialTier : "low-gpu";
  let activeCamera: THREE.Camera = initialCamera;
  let composer: EffectComposer | null = null;
  let renderPass: RenderPass | null = null;
  let gtaoPass: SceneGTAOPass | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let outputPass: OutputPass | null = null;
  const sizeVec = new THREE.Vector2();
  let syncedWidth = 0;
  let syncedHeight = 0;
  let syncedPixelRatio = 0;

  const ensureComposer = (): EffectComposer => {
    if (composer !== null) return composer;
    const samples = supportsFloatRt
      ? Math.min(4, renderer.capabilities.maxSamples)
      : 0;
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: supportsFloatRt ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples,
    });
    composer = new EffectComposer(renderer, target);
    renderPass = new RenderPass(scene, activeCamera);
    if (options.clearTransparent) {
      renderPass.clearColor = new THREE.Color(0x000000);
      renderPass.clearAlpha = 0;
    }

    const gtaoSamples = gtaoCfg?.samples ?? 12;
    gtaoPass = new SceneGTAOPass(scene, activeCamera, 1, 1);
    gtaoPass.gtaoMaterial.fragmentShader =
      gtaoPass.gtaoMaterial.fragmentShader.replace(
        "vec3 viewDir = normalize(-viewPos.xyz);",
        "#if PERSPECTIVE_CAMERA == 1\n\t\t\t\tvec3 viewDir = normalize(-viewPos.xyz);\n\t\t\t\t#else\n\t\t\t\tvec3 viewDir = vec3(0.0, 0.0, 1.0);\n\t\t\t\t#endif",
      );
    gtaoPass.gtaoMaterial.needsUpdate = true;
    gtaoPass.blendIntensity = gtaoCfg?.blendIntensity ?? 0.72;
    gtaoPass.updateGtaoMaterial({
      radius: gtaoCfg?.radius ?? 0.28,
      distanceExponent: gtaoCfg?.distanceExponent ?? 1.5,
      thickness: gtaoCfg?.thickness ?? 0.36,
      scale: gtaoCfg?.scale ?? 1.05,
      samples: gtaoSamples,
      distanceFallOff: 1.0,
      screenSpaceRadius: false,
    });
    gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: gtaoCfg?.pdRadius ?? 5,
      radiusExponent: 2,
      rings: 2,
      samples: gtaoSamples,
    });

    outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(gtaoPass);
    if (enableBloom) {
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(1, 1),
        0.16,
        0.32,
        1.08,
      );
      bloomPass.enabled = tier === "showcase";
      composer.addPass(bloomPass);
    }
    composer.addPass(outputPass);
    return composer;
  };

  const syncCamera = (camera: THREE.Camera): void => {
    if (camera === activeCamera) return;
    activeCamera = camera;
    if (renderPass !== null) renderPass.camera = camera;
    if (gtaoPass !== null) {
      gtaoPass.camera = camera;
      const nextPersp = isPerspective(camera) ? 1 : 0;
      if (gtaoPass.gtaoMaterial.defines.PERSPECTIVE_CAMERA !== nextPersp) {
        gtaoPass.gtaoMaterial.defines.PERSPECTIVE_CAMERA = nextPersp;
        gtaoPass.depthRenderMaterial.defines.PERSPECTIVE_CAMERA = nextPersp;
        gtaoPass.gtaoMaterial.needsUpdate = true;
        gtaoPass.depthRenderMaterial.needsUpdate = true;
      }
    }
  };

  return {
    supportsPostFx,
    getTier(): VisualQualityTier {
      return tier;
    },
    setTier(next: VisualQualityTier): void {
      tier = !supportsPostFx && next !== "low-gpu" ? "low-gpu" : next;
      if (bloomPass !== null) bloomPass.enabled = tier === "showcase";
    },
    render(camera: THREE.Camera = activeCamera): void {
      syncCamera(camera);
      if (tier === "low-gpu") {
        renderer.render(scene, activeCamera);
        return;
      }
      const activeComposer = ensureComposer();
      if (bloomPass !== null) bloomPass.enabled = tier === "showcase";
      renderer.getSize(sizeVec);
      const pr = renderer.getPixelRatio();
      const w = Math.max(1, Math.round(sizeVec.x));
      const h = Math.max(1, Math.round(sizeVec.y));
      if (w !== syncedWidth || h !== syncedHeight || pr !== syncedPixelRatio) {
        syncedWidth = w;
        syncedHeight = h;
        syncedPixelRatio = pr;
        activeComposer.setPixelRatio(pr);
        activeComposer.setSize(w, h);
        bloomPass?.resolution.set(w, h);
      }
      activeComposer.render();
    },
    dispose(): void {
      gtaoPass?.dispose();
      bloomPass?.dispose();
      outputPass?.dispose();
      composer?.dispose();
      composer = null;
      renderPass = null;
      gtaoPass = null;
      bloomPass = null;
      outputPass = null;
    },
  };
}
