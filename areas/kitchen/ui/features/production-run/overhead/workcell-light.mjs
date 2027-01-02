import * as THREE from "three";
import { disposeTree } from "../../scene/dispose.ts";

function panel(group, width, height, x, y, z, radiance) {
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color(...radiance),
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function windowAndCeiling() {
  const group = new THREE.Group();
  panel(group, 12, 12, 0, 3.45, 0, [0.34, 0.34, 0.32]).rotation.x = Math.PI / 2;
  for (const z of [-0.4, 1.6, 3.6]) {
    for (const x of [-1.45, 1.45]) {
      panel(group, 2.58, 0.22, x, 3.4, z, [4.2, 4.25, 4.15]).rotation.x =
        Math.PI / 2;
    }
  }
  const glazing = new THREE.Group();
  glazing.position.set(-3.3, 1.77, 2.65);
  glazing.lookAt(0, 1.77, 0.86);
  group.add(glazing);
  panel(glazing, 5.5, 3.55, 0, 0, -0.02, [0.075, 0.086, 0.107]);
  for (let bay = -2; bay <= 2; bay++) {
    panel(glazing, 0.82, 1.42, bay * 0.88, 0.67, 0, [3.8, 4.45, 5.5]);
    panel(glazing, 0.82, 0.86, bay * 0.88, -0.53, 0, [1.25, 1.65, 2.1]);
  }
  panel(group, 7, 0.55, 1, 1.36, 3.8, [0.034, 0.037, 0.05]);
  panel(group, 1.1, 2.4, 3.9, 1.7, 0.55, [1.1, 1.36, 1.71]).rotation.y =
    Math.PI / 2;
  return group;
}

export function captureWorkcell(host, moving) {
  const { scene, renderer } = host;
  const rig = windowAndCeiling();
  const generator = new THREE.PMREMGenerator(renderer);
  const background = scene.background;
  scene.background = new THREE.Color(0.12, 0.12, 0.115);
  for (const part of moving) part.visible = false;
  scene.add(rig);
  try {
    const probe = generator.fromScene(scene, 0, 0.04, 24, {
      position: new THREE.Vector3(0, 1.44, 0.86),
      size: 256,
    });
    probe.texture.name = "Gantry • window and workcell bounce";
    scene.environment = probe.texture;
    scene.environmentIntensity = 0.57;
    host.signal.addEventListener("abort", probe.dispose.bind(probe), {
      once: true,
    });
  } finally {
    scene.background = background;
    for (const part of moving) part.visible = true;
    rig.removeFromParent();
    disposeTree(rig);
    generator.dispose();
  }
}

function shadowPatch(width, depth, radius) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#120d07";
  ctx.filter = "blur(11px)";
  ctx.beginPath();
  ctx.roundRect(28, 28, 200, 200, radius);
  ctx.fill();
  const material = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(canvas),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    material,
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.name = "Contact shadow";
  return shadow;
}

const foot = shadowPatch(0.093, 0.093, 100);
foot.material.opacity = 0.46;
export function footShadow(stand, x, z) {
  const shade = foot.clone();
  shade.position.set(x, 0, z);
  stand.add(shade);
}

export function trayShadow(stand, top) {
  const shade = shadowPatch(top.size[0], top.size[2], 8);
  shade.visible = false;
  shade.position.y = top.center[1] + top.size[1] / 2 + 0.0001;
  stand.add(shade);
  return shade;
}

export function followTray(shade, carrier) {
  const stand = shade.parent;
  const height = carrier.position.z - (stand.position.y + shade.position.y);
  const x = carrier.position.x - stand.position.x;
  const z = -carrier.position.y - stand.position.z;
  shade.visible = height < 0.12 && height > -0.003;
  if (!shade.visible) return;
  const separation = Math.max(0, height);
  const { width, height: depth } = shade.geometry.parameters;
  const map = shade.material.map;
  const span = 0.51 + separation * 1.6;
  map.repeat.set(width / span, depth / (span * 0.75));
  map.offset.set(
    0.5 - (width / 2 + x) / span,
    0.5 - (depth / 2 - z) / (span * 0.75),
  );
  shade.material.opacity = 0.52 * Math.exp(-separation / 0.026);
}
