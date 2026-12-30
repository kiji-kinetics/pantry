import * as THREE from "three";
import {
  block,
  finish,
} from "../../workflow-simulator/spatial/furniture-parts.ts";

function texture(canvas) {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

function surface(color) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 512);
  return ctx;
}

function brushedSteel() {
  const ctx = surface("#c5cdd3");
  for (let i = 0; i < 3200; i++) {
    const x = THREE.MathUtils.seededRandom() * 512;
    const y = THREE.MathUtils.seededRandom() * 512;
    const length = 12 + THREE.MathUtils.seededRandom() * 240;
    ctx.fillStyle = i % 2 ? "rgba(255,255,255,.16)" : "rgba(40,44,52,.035)";
    ctx.fillRect(x, y, length, 0.65);
    ctx.fillRect(x - 512, y, length, 0.65);
  }
  const map = texture(ctx.canvas);
  const mat = new THREE.MeshStandardMaterial({
    map,
    metalness: 0.84,
    roughness: 0.45,
    roughnessMap: map,
    bumpMap: map,
    bumpScale: 0.00006,
  });
  mat.name = "Brushed stainless";
  return mat;
}

function ceramic(dark, width, height) {
  const ctx = surface(dark ? "#4c6167" : "#b6b2a7");
  for (let x = 0; x < 512; x += 128) {
    for (let y = 0; y < 512; y += 128) {
      const lightness = (dark ? 20 : 86) + THREE.MathUtils.seededRandom() * 4;
      const hue = dark ? "201, 35%, " : "44, 17%, ";
      const glaze = ctx.createLinearGradient(x, y, x, y + 128);
      glaze.addColorStop(0, "hsl(" + hue + (lightness + 9) + "%)");
      glaze.addColorStop(0.03, "hsl(" + hue + (lightness + 2) + "%)");
      glaze.addColorStop(0.97, "hsl(" + hue + lightness + "%)");
      glaze.addColorStop(1, "hsl(" + hue + (lightness - 6) + "%)");
      ctx.fillStyle = glaze;
      ctx.fillRect(x + 1, y + 1, 126, 126);
    }
  }
  const map = texture(ctx.canvas);
  map.repeat.set(width / 0.8, height / 0.4);
  return new THREE.MeshStandardMaterial({
    map,
    bumpMap: map,
    bumpScale: dark ? 0.0009 : 0.0018,
    roughness: dark ? 0.24 : 0.36,
  });
}

export function stoneFloor() {
  const ctx = surface("#8f8a80");
  for (let i = 0; i < 29000; i++) {
    const x = THREE.MathUtils.seededRandom() * 512;
    const y = THREE.MathUtils.seededRandom() * 512;
    const r = THREE.MathUtils.seededRandom() ** 3 * 1.6 + 0.36;
    ctx.fillStyle = i % 2 ? "rgba(255,251,232,.4)" : "rgba(65,54,45,.32)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Cut joints at 750 mm centres in the aggregate floor.
  ctx.fillStyle = "rgba(40,38,34,.36)";
  ctx.fillRect(0, 0, 512, 1.5);
  ctx.fillRect(0, 0, 1.5, 512);
  const map = texture(ctx.canvas);
  map.repeat.setScalar(1 / 0.75);
  return new THREE.MeshStandardMaterial({
    map,
    bumpMap: map,
    bumpScale: 0.00045,
    roughness: 0.56,
  });
}

export function studio(root, wallZ) {
  const floor = root.getObjectByProperty("isMesh", true);
  floor.material.dispose();
  floor.material = stoneFloor();
  floor.scale.setScalar(2);
  floor.material.map.repeat.setScalar(24);
  const wall = backsplash(24);
  wall.position.z = wallZ;
  root.parent.add(wall);
  const plaster = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 3),
    finish(0xeee7db),
  );
  plaster.position.y = 4.02;
  wall.add(plaster);
  // A recessed strip washes the tile below the stainless service chase.
  block(wall, steel, 24, 0.13, 0.24, 0, 2.49, 0.12, 0.008);
  const diffuser = new THREE.MeshStandardMaterial({
    emissive: 0xffdda5,
    emissiveIntensity: 3.2,
  });
  block(wall, diffuser, 24, 0.012, 0.052, 0, 2.424, 0.186);
  for (const x of [-1.45, 0, 1.45]) {
    const wash = new THREE.SpotLight(0xffd59a, 2.1, 2.5, 1.15, 0.88, 2);
    wash.position.set(x, 2.4, 0.19);
    wash.target.position.set(x, 1.35, 0);
    wall.add(wash, wash.target);
  }
}

// The window lies outside the cutaway. Project the blurred light from its panes
// onto the room and moving equipment with the same light that casts their shadows.
function daylight() {
  const ctx = surface("#686868");
  ctx.filter = "blur(6px)";
  ctx.fillStyle = "#fff";
  for (let x = 48; x < 460; x += 107) {
    ctx.fillRect(x, 50, 98, 132);
    ctx.fillRect(x, 192, 98, 230);
  }
  const sun = new THREE.SpotLight(0xffebd3, 265, 0, 0.42, 0.35);
  sun.map = texture(ctx.canvas);
  sun.position.set(-6, 5.55, 4.5);
  sun.target.position.set(0, 1.15, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 4;
  sun.shadow.camera.far = 14;
  sun.shadow.bias = -0.00008;
  sun.shadow.normalBias = 0.0016;
  sun.shadow.radius = 1.8;
  return sun;
}

export function backsplash(width) {
  const wall = new THREE.Group();
  for (const [low, high, dark] of [
    [0, 1.02, true],
    [1.02, 2.52, false],
  ]) {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(width, high - low),
      ceramic(dark, width, high - low),
    );
    panel.position.y = (low + high) / 2;
    panel.receiveShadow = true;
    wall.add(panel);
  }
  const trim = finish(0xa47b42, 0.68, 0.34);
  for (const y of [1.02, 2.52])
    block(wall, trim, width, 0.016, 0.02, 0, y, 0.01);
  block(wall, steel, width, 0.08, 0.03, 0, 0.04, 0.015);
  return wall;
}

export function crust(cooked) {
  const ctx = surface(cooked ? "#b56824" : "#ddba7c");
  for (let i = 0; i < 5200; i++) {
    const x = THREE.MathUtils.seededRandom() * 512;
    const y = THREE.MathUtils.seededRandom() * 512;
    const radius = 1 + 22 * THREE.MathUtils.seededRandom() ** 4;
    const patch = ctx.createRadialGradient(x, y, 0, x, y, radius);
    const tone = i % 2 ? "255,220,143" : "95,32,3";
    patch.addColorStop(0, "rgba(" + tone + (cooked ? ",.36)" : ",.16)"));
    patch.addColorStop(1, "rgba(" + tone + ",0)");
    ctx.fillStyle = patch;
    ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }
  if (cooked) {
    const edge = ctx.createRadialGradient(256, 256, 162, 256, 256, 262);
    edge.addColorStop(0, "rgba(106,39,5,0)");
    edge.addColorStop(0.76, "rgba(92,30,4,.28)");
    edge.addColorStop(1, "rgba(99,34,4,.54)");
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, 512, 512);
  }
  const map = texture(ctx.canvas);
  const mat = new THREE.MeshStandardMaterial({
    map,
    bumpMap: map,
    bumpScale: 0.00055,
    roughness: cooked ? 0.43 : 0.62,
  });
  mat.name = cooked ? "Egg wash" : "Fresh pastry";
  return mat;
}

export function lightCell(host, site) {
  host.scene.environmentIntensity = site ? 0.42 : 0.33;
  host.renderer.toneMappingExposure = site ? 0.81 : 0.9;
  for (const light of [...host.scene.children]) {
    if (light.isHemisphereLight) light.intensity = site ? 0.46 : 0.32;
    if (!light.isDirectionalLight) continue;
    if (light.castShadow) {
      if (!site) {
        light.removeFromParent();
        light.dispose();
        host.renderer.shadowMap.type = THREE.PCFShadowMap;
        const sun = daylight();
        host.scene.add(sun, sun.target);
        host.signal.addEventListener("abort", sun.map.dispose.bind(sun.map), {
          once: true,
        });
        continue;
      }
      light.position.set(-3.9, 5.1, 2.7);
      light.intensity = 2.12;
      light.color.setHex(0xffe8cb);
      light.shadow.bias = -0.0001;
      light.shadow.normalBias = 0.0018;
      light.shadow.radius = 3;
      light.shadow.camera.updateProjectionMatrix();
    } else {
      light.color.setHex(0xc2e3ff);
      light.intensity = site ? 1.3 : 0.88;
    }
  }
}

THREE.MathUtils.seededRandom(431);
export const steel = brushedSteel();
