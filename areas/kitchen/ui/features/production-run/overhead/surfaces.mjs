import * as THREE from "three";

const random = THREE.MathUtils.seededRandom;

export function texture(canvas, space = THREE.SRGBColorSpace) {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = space;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

export function surface(color, size = 512) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);
  return ctx;
}

export function grain(size, depth, variance) {
  const ctx = surface("#80bf00", size);
  const pixels = ctx.createImageData(size, size);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    const value = random() - 0.5;
    data[i] = 128 + depth * value;
    data[i + 1] = 195 + variance * value;
    data[i + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return ctx;
}

function brush(ctx, lines) {
  const size = ctx.canvas.width;
  for (let i = 0; i < lines; i++) {
    const x = random() * size;
    const y = random() * size;
    const width = size * (0.02 + 0.67 * random());
    ctx.fillStyle = i % 2 ? "rgba(172,241,0,.48)" : "rgba(69,92,0,.44)";
    ctx.fillRect(x, y, width, 0.65);
    ctx.fillRect(x - size, y, width, 0.65);
  }
}

function scratch(ctx, length, tint) {
  const angle = random() * Math.PI;
  const x = random() * ctx.canvas.width;
  const y = random() * ctx.canvas.height;
  const groove = new Path2D();
  groove.moveTo(x, y);
  groove.lineTo(x + length * Math.cos(angle), y + length * Math.sin(angle));
  ctx.lineWidth = 0.4 + random();
  ctx.strokeStyle = "rgba(42,251,0,.62)";
  ctx.stroke(groove);
  if (tint) {
    tint.lineWidth = ctx.lineWidth;
    tint.strokeStyle = "rgba(255,255,247,.20)";
    tint.stroke(groove);
  }
}

function stockMetal() {
  const detail = grain(512, 24, 38);
  brush(detail, 5300);
  for (let i = 0; i < 170; i++) {
    scratch(detail, 6 + random() ** 3 * 95, null);
  }
  const map = texture(detail.canvas, THREE.NoColorSpace);
  return new THREE.MeshPhysicalMaterial({
    name: "Brushed stainless",
    color: 0xc2cbd1,
    metalness: 0.95,
    roughness: 0.37,
    roughnessMap: map,
    bumpMap: map,
    bumpScale: 0.000085,
    anisotropy: 0.48,
  });
}

function rubMark(ctx, x, y, radius, color) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(0.78, color);
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
}

function sheet(baked) {
  const size = 1024;
  const detail = grain(size, 25, 52);
  brush(detail, 6800);
  const tint = surface(baked ? "#c8c8c4" : "#d4d9de", size);
  if (baked) {
    const edge = tint.createRadialGradient(530, 512, 255, 530, 512, 642);
    edge.addColorStop(0, "rgba(144,78,26,0)");
    edge.addColorStop(1, "rgba(141,72,30,.28)");
    tint.fillStyle = edge;
    tint.fillRect(0, 0, size, size);
  }
  for (let i = 0; i < 38; i++) {
    const x = random() * size;
    const y = random() * size;
    const r = 38 + random() * 170;
    rubMark(detail, x, y, r, "rgba(128,65,0,.19)");
    if (baked) rubMark(tint, x, y, r, "rgba(100,57,28,.042)");
  }
  for (const x of [0.2, 0.5, 0.8]) {
    const cx = x * size;
    tint.save();
    detail.save();
    tint.scale(1, 4 / 3);
    detail.scale(1, 4 / 3);
    rubMark(
      tint,
      cx,
      384,
      143,
      baked ? "rgba(113,62,26,.16)" : "rgba(106,99,90,.085)",
    );
    rubMark(detail, cx, 384, 148, "rgba(124,74,0,.6)");
    for (let i = 0; i < 52; i++) {
      const a = random() * Math.PI * 2;
      detail.strokeStyle = "rgba(102,248,0,.45)";
      detail.beginPath();
      detail.arc(cx, 384, 108 + random() * 18, a, a + random() * 0.88);
      detail.stroke();
    }
    tint.restore();
    detail.restore();
  }
  for (let i = 0; i < 1650; i++) {
    scratch(detail, 4 + random() ** 5 * 147, tint);
  }
  const map = texture(detail.canvas, THREE.NoColorSpace);
  return new THREE.MeshPhysicalMaterial({
    name: baked ? "Seasoned aluminium" : "Rolled aluminium",
    map: texture(tint.canvas),
    metalness: 0.91,
    roughness: baked ? 0.46 : 0.39,
    roughnessMap: map,
    bumpMap: map,
    bumpScale: 0.00014,
    anisotropy: 0.26,
  });
}

random(431);
export const steel = stockMetal();
export const freshSheet = sheet(false);
export const seasonedSheet = sheet(true);
const stipple = texture(grain(256, 88, 65).canvas, THREE.NoColorSpace);
export const enamel = new THREE.MeshPhysicalMaterial({
  name: "Satin enamel",
  color: 0xe3e9ea,
  metalness: 0.035,
  roughness: 0.47,
  roughnessMap: stipple,
  bumpMap: stipple,
  bumpScale: 0.000025,
  clearcoat: 0.28,
  clearcoatRoughness: 0.28,
});

export function toolFinish(color, metalness, roughness) {
  if (metalness === 0) {
    return new THREE.MeshStandardMaterial({
      name: "Textured rubber",
      color,
      roughness,
      bumpMap: stipple,
      roughnessMap: stipple,
      bumpScale: 0.000095,
    });
  }
  const material = metalness > 0.5 ? steel.clone() : enamel.clone();
  material.color.setHex(color);
  material.roughness = roughness * 1.25;
  return material;
}

const linkGrain = stipple.clone();
linkGrain.channel = 1;
export function coatLink(node) {
  if (!node.isMesh || !node.material.map) return;
  const { geometry, material } = node;
  const { position } = geometry.attributes;
  const uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    uv.setXY(i, (x + 0.53 * z) / 0.075, (y - 0.71 * z) / 0.075);
  }
  geometry.setAttribute("uv1", uv);
  material.bumpMap = linkGrain;
  material.bumpScale = 0.000028;
  material.roughnessMap = linkGrain;
  material.roughness = 0.46;
  if (material.metalness < 0.5) material.metalness = 0.035;
}
