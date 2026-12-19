import type { BakeryFloorPlanId } from "@kiji-kinetics/production-simulation/floor/bakery-room";
import * as THREE from "three";
import {
  createStationPostPipeline,
  createWarmBakeryHdriTexture,
} from "../../scene/bakery-post";

function noopRaycast(): void {
  /* Ground shadow planes never intercept pointer selection or drag rays. */
}

export type BakeryLightingRig = Readonly<{
  environment: THREE.WebGLRenderTarget;
  sun: THREE.DirectionalLight;
  exteriorShadowPlane: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>;
  render: (camera?: THREE.Camera) => void;
  setFloorPlan: (plan: BakeryFloorPlanId) => void;
  setDarkTheme: (dark: boolean) => void;
  dispose: () => void;
}>;

type BakeryLightingOptions = Readonly<{
  shadowFrustumHalfSize?: number;
}>;

/** Configures renderer shadow maps, tone mapping, lowered fill lights, exterior shadow plane, and GTAOPass. */
export function setupBakeryLightingAndPost(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  initialCamera: THREE.Camera,
  options: BakeryLightingOptions = {},
): BakeryLightingRig {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const hdri = createWarmBakeryHdriTexture();
  const environment = pmrem.fromEquirectangular(hdri);
  scene.environment = environment.texture;

  hdri.dispose();
  pmrem.dispose();

  const hemisphere = new THREE.HemisphereLight();
  hemisphere.name = "hemisphere-fill-light";
  scene.add(hemisphere);

  const sun = new THREE.DirectionalLight();
  sun.name = "key-sun-light";

  sun.castShadow = true;
  const half = options.shadowFrustumHalfSize ?? 8.2;
  sun.shadow.camera.left = -half;
  sun.shadow.camera.right = half;
  sun.shadow.camera.top = half;
  sun.shadow.camera.bottom = -half;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 26;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.014;

  scene.add(sun);

  const skyFill = new THREE.DirectionalLight();
  skyFill.name = "sky-rim-fill-light";
  skyFill.position.set(-5.6, 6.2, -3.4);
  scene.add(skyFill);

  const shadowPlaneGeo = new THREE.PlaneGeometry(36, 36);
  shadowPlaneGeo.rotateX(-Math.PI * 0.5);
  const shadowPlaneMat = new THREE.ShadowMaterial({
    color: 0x000000,
    opacity: 0.25,
    depthWrite: false,
  });
  const exteriorShadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
  exteriorShadowPlane.name = "exterior-shadow-plane";
  exteriorShadowPlane.position.y = -0.092;
  exteriorShadowPlane.receiveShadow = true;
  exteriorShadowPlane.userData.excludeFromAo = true;
  exteriorShadowPlane.raycast = noopRaycast;
  scene.add(exteriorShadowPlane);

  const post = createStationPostPipeline(
    renderer,
    scene,
    initialCamera,
    "inspection",
    {
      enableBloom: false,
      clearTransparent: true,
      forcePostFx: true,
      gtao: {
        blendIntensity: 0.85,
        radius: 0.38,
        distanceExponent: 1.4,
        thickness: 0.45,
        scale: 1.15,
        samples: 16,
        pdRadius: 6,
      },
    },
  );

  let currentPlan: BakeryFloorPlanId | null = null;
  let dark = false;

  // AgX preserves the highlights on light oak and glass. Aim the shadow
  // light through the shopfront and leave the local fixtures to fill the room.
  const rig: BakeryLightingRig = {
    environment,
    sun,
    exteriorShadowPlane,
    render: (camera?: THREE.Camera): void => post.render(camera),
    setFloorPlan(plan) {
      if (currentPlan === plan) return;
      currentPlan = plan;
      const duke = plan === "nihonbashi-duke-scala";
      renderer.toneMapping = duke
        ? THREE.AgXToneMapping
        : THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = duke ? 1.25 : 1;
      renderer.shadowMap.type = duke
        ? THREE.PCFShadowMap
        : THREE.PCFSoftShadowMap;
      sun.shadow.radius = duke ? 3 : 2.4;
      if (duke) sun.position.set(2.3, 6.2, 7.1);
      else sun.position.set(7.8, 8.6, 2.2);
      sun.color.setHex(duke ? 0xffe8cf : 0xfff2df);
      sun.intensity = duke ? 1.15 : 2.15;
      skyFill.color.setHex(duke ? 0xffe8d6 : 0xd6e8ff);
      skyFill.intensity = duke ? 0.11 : 0.48;
      hemisphere.color.setHex(duke ? 0xffede0 : 0xeff6ff);
      hemisphere.groundColor.setHex(duke ? 0xf7c9a2 : 0x746151);
      rig.setDarkTheme(dark);
    },
    setDarkTheme(enabled) {
      dark = enabled;
      shadowPlaneMat.opacity = dark ? 0.38 : 0.25;
      if (currentPlan === "nihonbashi-duke-scala") {
        hemisphere.intensity = dark ? 0.24 : 0.3;
        scene.environmentIntensity = dark ? 0.15 : 0.21;
      } else {
        hemisphere.intensity = dark ? 0.34 : 0.42;
        scene.environmentIntensity = dark ? 0.38 : 0.54;
      }
    },
    dispose(): void {
      post.dispose();
      environment.dispose();
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
    },
  };
  return rig;
}
