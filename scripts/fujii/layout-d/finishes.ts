const cafeCeiling = BAKERY_FLOOR_PLANS["mukojima-fujii-102"].ceilingHeight;
function fixtureLight(parent, x, y, z, power, reach) {
  const light = new THREE.PointLight(0xfff2e3, power, reach, 2);
  light.position.set(x, y, z);
  parent.add(light);
}
function cafeLettering(parent, text, width, height, backlit) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = backlit ? "310px Georgia, serif" : "bold 135px Georgia, serif";
  ctx.letterSpacing = backlit ? "18px" : "5px";
  if (backlit) {
    ctx.shadowColor = "#ffc870";
    ctx.shadowBlur = 66;
    ctx.fillStyle = "#ffdfa0";
    for (let i = 0; i < 5; i++) ctx.fillText(text, 512, 250);
    ctx.shadowBlur = 0;
  }
  const gold = ctx.createLinearGradient(0, 100, 0, 410);
  gold.addColorStop(0, "#643e18");
  gold.addColorStop(0.45, "#c28b44");
  gold.addColorStop(1, "#503011");
  ctx.fillStyle = backlit ? gold : "#fff2c9";
  ctx.fillText(text, 512, 250);
  return luminousFace(parent, canvas, width, height);
}
function luminousFace(parent, canvas, width, height) {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  return part(parent, new THREE.PlaneGeometry(width, height), face, 0, 0, 0);
}
function displayLighting(room, level) {
  const center = contour.start + contour.pieWidth / 2;
  const strip = new THREE.MeshBasicMaterial({
    color: 0xffe8b3,
    toneMapped: false,
  });
  block(
    room,
    strip,
    contour.pieWidth - 0.025,
    0.009,
    0.023,
    center,
    level + 0.229,
    contour.frontZ - 0.032,
    0.002,
  );
  fixtureLight(room, center, level + 0.188, contour.frontZ - 0.23, 0.46, 0.62);
  const plaque = new THREE.Group();
  plaque.position.set(center, level + 0.028, contour.frontZ - 0.012);
  plaque.rotation.x = -0.18;
  room.add(plaque);
  block(plaque, brass, 0.134, 0.054, 0.006, 0, 0, 0, 0.003);
  block(plaque, finish(0x182639), 0.128, 0.048, 0.002, 0, 0, 0.003, 0.002);
  cafeLettering(plaque, "PIES", 0.112, 0.054, false).position.z = 0.0045;
}
function linearPendant(
  parent: THREE.Group,
  oak: THREE.Material,
  diffuser: THREE.Material,
  x: number,
  z: number,
  yaw: number,
  length: number,
  elevation = 2.07,
) {
  const pendant = new THREE.Group();
  pendant.name = "Oak linear pendant";
  pendant.position.set(x, elevation, z);
  pendant.rotation.y = yaw;
  pendant.translateZ(0.256);
  parent.add(pendant);
  const drop = cafeCeiling - pendant.position.y;
  const navy = finish(0x14293c, 0.33, 0.42);
  block(pendant, oak, length, 0.048, 0.093, 0, 0, 0, 0.017);
  block(pendant, navy, length - 0.025, 0.008, 0.081, 0, -0.025, 0, 0.004);
  block(pendant, diffuser, length - 0.042, 0.022, 0.066, 0, -0.037, 0, 0.011);
  for (const offset of [-length * 0.34, length * 0.34]) {
    part(
      pendant,
      new THREE.CylinderGeometry(0.031, 0.031, 0.014, 32),
      navy,
      offset,
      drop - 0.007,
      0,
    );
    part(
      pendant,
      new THREE.CylinderGeometry(0.002, 0.002, drop - 0.03, 12),
      navy,
      offset,
      drop / 2 + 0.01,
      0,
    );
    part(
      pendant,
      new THREE.CylinderGeometry(0.009, 0.009, 0.018, 24),
      brass,
      offset,
      0.032,
      0,
    );
    fixtureLight(pendant, offset, -0.066, 0, 0.43, 1.75);
  }
}
function mapleShelves(parent, wood) {
  const rack = new THREE.Group();
  rack.name = "maple-shelves";
  rack.rotation.y = -Math.atan2(0.23, 3.68);
  rack.position.set(-0.03, 0, -3.35);
  parent.add(rack);
  const kraft = finish(0xc39361);
  const china = finish(0xfff1d9, 0.07, 0.24);
  for (const y of [1.72, 2.105]) {
    block(rack, wood, 1.055, 0.034, 0.222, 0, y, 0.111, 0.004);
    for (const x of [-0.433, 0.433])
      block(rack, brass, 0.019, 0.082, 0.169, x, y - 0.055, 0.09, 0.003);
  }
  for (let i = 0; i < 5; i++) {
    const x = -0.408 + i * 0.193;
    const h = i % 2 === 0 ? 0.137 : 0.18;
    block(rack, kraft, 0.183, h, 0.173, x, 2.122 + h / 2, 0.111, 0.003);
    block(rack, wood, 0.188, 0.021, 0.179, x, 2.122 + h, 0.111, 0.003);
    block(rack, brass, 0.028, 0.012, 0.002, x, 2.096 + h, 0.198, 0.001);
  }
  for (let i = 0; i < 7; i++) {
    const x = -0.438 + i * 0.14;
    part(
      rack,
      new THREE.CylinderGeometry(0.045, 0.036, 0.088, 28),
      china,
      x,
      1.781,
      0.132,
    );
    part(
      rack,
      new THREE.TorusGeometry(0.024, 0.005, 8, 24),
      china,
      x + 0.045,
      1.786,
      0.132,
    );
    part(
      rack,
      new THREE.CylinderGeometry(0.055, 0.052, 0.009, 28),
      china,
      x,
      1.742,
      0.132,
    );
  }
}
export function fitCafe(parent, navy, skirting, rail) {
  const ceiling = new THREE.Group();
  ceiling.name = "cafe-ceiling";
  ceiling.userData.height = cafeCeiling;
  parent.add(ceiling);
  const plan = BAKERY_FLOOR_PLANS["mukojima-fujii-102"];
  slab(
    ceiling,
    plan.polygon,
    cafeCeiling,
    cafeCeiling + 0.015,
    new THREE.MeshBasicMaterial({ color: 0xf5f4f1, toneMapped: false }),
  );
  const oak = paleOak();
  const lamp = new THREE.MeshBasicMaterial({
    color: 0xfffbf4,
    toneMapped: false,
  });
  linearPendant(
    ceiling,
    oak,
    lamp,
    contour.seatX,
    contour.seatZ,
    contour.seatYaw,
    1.55,
  );
  const window = contour.windowBench;
  linearPendant(ceiling, oak, lamp, window.x, window.z, window.rotY, 1.94);
  const bezel = finish(0xfaf7f0);
  for (const [x, z] of [
    [-1.81, -1.09],
    [-0.5, -1.09],
    [0.7, -1.09],
    [-0.32, 0.78],
    [-0.32, 2.23],
  ]) {
    part(
      ceiling,
      new THREE.CylinderGeometry(0.045, 0.045, 0.005, 40),
      bezel,
      x,
      cafeCeiling - 0.003,
      z,
    );
    part(
      ceiling,
      new THREE.CylinderGeometry(0.033, 0.033, 0.004, 40),
      lamp,
      x,
      cafeCeiling - 0.005,
      z,
    );
  }
  const wood = finish(0xe1b37c, 0.03, 0.53);
  const tile = whiteTileGlaze();
  // Finished wall faces, from the brass rail to the ceiling trim.
  tileWall(parent, tile, -2.44, 0.035, -2.44, -2.23);
  tileWall(parent, tile, -2.44, -2.23, -0.66, -2.23);
  tileWall(parent, tile, -0.61, -3.4, 0.6, -3.3244);
  tileWall(parent, tile, 1.08, -2.85, 1.08, -1.58);
  const corner = tileWall(parent, tile, 1.08, -1.582, 2.423, -1.128, 0);
  tileWall(parent, tile, 2.423, -1.128, 2.062, 0.432, corner);
  tileWall(parent, tile, -2.44, 2.39, -2.44, contour.frontZ, "bench");
  mapleShelves(parent, wood);
  suspendMenus(ceiling, oak);
  doughCabinets(ceiling, oak);
  ovenHood(ceiling);
  const logo = cafeLettering(parent, "Kiji", 0.91, 0.455, true);
  logo.name = "Kiji";
  logo.position.set(1.788, 1.735, -1.306);
  const screen = contour.washScreen;
  logo.rotation.y = -Math.atan2(0.46, 1.36);
  const panel = new THREE.Group();
  panel.name = "removable-wash-screen";

  const width = screen.width;
  panel.rotation.y = screen.rotY;
  panel.position.set(screen.x, 0, screen.z);
  parent.add(panel);
  const radius = 0.1;
  const left = -width / 2;
  const right = width / 2;
  const cx = left + radius;
  const cy = contour.panelTop + contour.sillCap - radius;
  const inner = radius - contour.sillCap;

  const face = new THREE.Shape();
  face.moveTo(left, contour.plinthTop);
  face.lineTo(right, contour.plinthTop);
  face.lineTo(right, contour.panelTop);
  face.absarc(cx, cy, inner, Math.PI / 2, Math.PI, false);
  face.lineTo(left, cy);
  face.closePath();

  const trim = new THREE.Shape();
  trim.moveTo(right, contour.panelTop);
  trim.lineTo(right, contour.panelTop + contour.sillCap);
  trim.absarc(cx, cy, radius, Math.PI / 2, Math.PI, false);
  trim.absarc(cx, cy, inner, Math.PI, Math.PI / 2, true);
  trim.closePath();

  for (const [profile, material] of [
    [face, navy],
    [trim, rail],
  ] as const) {
    const geometry = new THREE.ExtrudeGeometry(profile, {
      depth: screen.depth,
      bevelEnabled: false,
      curveSegments: 20,
    });
    part(panel, geometry, material, 0, 0, -screen.depth / 2);
  }
  block(
    panel,
    skirting,
    width,
    contour.plinthTop,
    screen.depth,
    0,
    contour.plinthTop / 2,
    0,
    0,
  );
}

function suspendMenus(ceiling: THREE.Group, oak: THREE.Material) {
  const width = 1.99;
  const height = 0.447;
  const depth = 0.036;
  const tilt = THREE.MathUtils.degToRad(20);
  const menuBase = cabinetBase + 0.13;
  const rise = height * Math.cos(tilt) + depth * Math.sin(tilt);
  const x = contour.start + width / 2;
  const front = contour.frontZ - 0.006;
  const sign = new THREE.Group();
  sign.name = "Suspended backlit menu";
  sign.position.set(
    x,
    menuBase + rise / 2,
    front - (height * Math.sin(tilt)) / 2,
  );
  sign.rotation.x = tilt;
  ceiling.add(sign);
  block(sign, oak, width, height, depth, 0, 0, 0, 0.003);
  luminousFace(sign, menuArtwork(), width - 0.01, height - 0.01).position.z =
    depth / 2 + 0.0005;

  const frame = new THREE.Group();
  frame.name = "Oak and cane menu surround";
  const gap = 0.04;
  const bottom = menuBase + rise + gap;
  frame.position.set(x, bottom, front);
  ceiling.add(frame);
  const hangerLength = gap + (depth * Math.sin(tilt)) / 2 + 0.006;
  for (const offset of [-0.84, -0.28, 0.28, 0.84]) {
    block(frame, oak, 0.019, hangerLength, 0.019, offset, -hangerLength / 2, 0);
  }
  const rail = 0.028;
  const frameHeight = 0.166;
  const half = (width - rail) / 2;
  const frameDepth = 0.32;
  const drop = cafeCeiling - bottom;
  const cane = wovenCane();
  for (const z of [0, -frameDepth]) {
    for (const y of [rail / 2, frameHeight - rail / 2]) {
      block(frame, oak, width, rail, rail, 0, y, z);
    }
    for (const offset of [-half, 0, half]) {
      block(
        frame,
        oak,
        rail,
        frameHeight - 2 * rail,
        rail,
        offset,
        frameHeight / 2,
        z,
      );
      block(
        frame,
        oak,
        0.02,
        drop - frameHeight,
        0.02,
        offset,
        (drop + frameHeight) / 2,
        z,
      );
    }
    part(
      frame,
      new THREE.PlaneGeometry(width - rail, frameHeight - 2 * rail),
      cane,
      0,
      frameHeight / 2,
      z,
    );
  }
  for (const offset of [-half, 0, half]) {
    block(
      frame,
      oak,
      rail,
      frameHeight,
      frameDepth - rail,
      offset,
      frameHeight / 2,
      -frameDepth / 2,
    );
  }
}

function wovenCane() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#e3c399";
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = "#c2a17a";
  ctx.lineWidth = 4;
  for (const x of [-64, 0, 64]) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 64, 64);
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 64, 0);
    ctx.stroke();
  }
  ctx.fillStyle = "#8a6849";
  for (const x of [16, 48]) {
    ctx.beginPath();
    ctx.arc(x, x, 11, 0, 2 * Math.PI);
    ctx.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(84, 5);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map,
    roughness: 0.68,
    side: THREE.DoubleSide,
  });
}

function menuArtwork() {
  const canvas = document.createElement("canvas");
  canvas.width = 4000;
  canvas.height = 884;
  const ctx = canvas.getContext("2d")!;
  const light = ctx.createLinearGradient(0, 0, 0, canvas.height);
  light.addColorStop(0, "#f4ebd9");
  light.addColorStop(0.12, "#fffaf0");
  light.addColorStop(0.88, "#fffaf0");
  light.addColorStop(1, "#f4ebd9");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#282620";
  // Sample prices in yen for the layout study.
  const sections = [
    [
      "ベーカリー",
      "Bakery",
      [
        ["ビーフパイ", "Beef pie", 650],
        ["チキンパイ", "Chicken pie", 600],
        ["フルーツタルト", "Fruit tart", 550],
        ["フィナンシェ", "Financier", 300],
      ],
    ],
    [
      "コーヒー",
      "Coffee",
      [
        ["エスプレッソ", "Espresso", 400],
        ["アメリカーノ", "Americano", 500],
        ["カフェラテ", "Café latte", 600],
        ["アイスラテ", "Iced latte", 600],
      ],
    ],
  ] as const;
  for (const [index, [heading, subtitle, items]] of sections.entries()) {
    const left = 140 + index * 2000;
    ctx.textAlign = "left";
    ctx.fillStyle = "#252521";
    ctx.font = '600 78px "Hiragino Sans", "Noto Sans JP", sans-serif';
    ctx.fillText(heading, left, 136);
    ctx.font = "54px Arial";
    ctx.fillText(subtitle.toUpperCase(), left, 194);
    for (const [row, [name, english, price]] of items.entries()) {
      const y = 294 + row * 150;
      ctx.textAlign = "left";
      ctx.fillStyle = "#191e24";
      ctx.font = '500 80px "Hiragino Sans", "Noto Sans JP", sans-serif';
      ctx.fillText(name, left, y);
      ctx.font = "58px Arial";
      ctx.fillStyle = "#474139";
      ctx.fillText(english, left, y + 62);
      ctx.textAlign = "right";
      ctx.fillStyle = "#191e24";
      ctx.font = "84px Arial";
      ctx.fillText("¥" + price, left + 1720, y + 20);
    }
  }
  return canvas;
}

const cabinetBase = 1.83;

function paleOak() {
  const grain = document.createElement("canvas");
  grain.width = 128;
  grain.height = 512;
  const ctx = grain.getContext("2d")!;
  ctx.fillStyle = "#eee1ca";
  ctx.fillRect(0, 0, 128, 512);
  for (let i = 0; i < 92; i++) {
    const x = i * 1.43;
    ctx.strokeStyle =
      i % 3 === 0 ? "rgba(255,250,231,.32)" : "rgba(146,97,51,.12)";
    ctx.lineWidth = 1 + 0.55 * Math.cos(i * 17);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(
      x + 6 * Math.sin(i * 0.12),
      170,
      x + 9 * Math.cos(i * 0.16),
      350,
      x,
      512,
    );
    ctx.stroke();
  }
  const wood = finish(0xffffff, 0, 0.58);
  wood.map = new THREE.CanvasTexture(grain);
  wood.map.colorSpace = THREE.SRGBColorSpace;
  return wood;
}

function oakSlats(
  parent: THREE.Group,
  wood: THREE.Material,
  width: number,
  height: number,
  bottom: number,
) {
  const count = Math.round(width / 0.047);
  const pitch = width / count;
  const strips = new THREE.InstancedMesh(
    new RoundedBoxGeometry(0.033, height, 0.023, 2, 0.0015),
    wood,
    count,
  );
  strips.name = "Vertical oak slats";
  const transform = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const x = (i + 0.5) * pitch - width / 2;
    strips.setMatrixAt(
      i,
      transform.makeTranslation(x, bottom + height / 2, 0.0115),
    );
    strips.setColorAt(
      i,
      new THREE.Color().setScalar(0.96 + 0.04 * Math.sin(i * 2.4)),
    );
  }
  parent.add(strips);
}

function litOakSlats(
  parent: THREE.Group,
  wood: THREE.Material,
  width: number,
  height: number,
  bottom: number,
) {
  const inset = 0.036;
  oakSlats(parent, wood, width, height - inset - bottom, bottom);

  // Fade the strip light down the timber without a point light per slat.
  const fade = document.createElement("canvas");
  fade.width = 1;
  fade.height = 128;
  const ctx = fade.getContext("2d")!;
  const gradient = ctx.createLinearGradient(0, 0, 0, fade.height);
  gradient.addColorStop(0, "rgba(255,237,216,0.42)");
  gradient.addColorStop(0.22, "rgba(255,228,203,0.17)");
  gradient.addColorStop(1, "rgba(255,225,200,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1, fade.height);
  const map = new THREE.CanvasTexture(fade);
  map.colorSpace = THREE.SRGBColorSpace;
  const wash = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const led = new THREE.MeshBasicMaterial({
    color: 0xfff5e5,
    toneMapped: false,
  });
  block(parent, wood, width, 0.024, 0.036, 0, height - 0.012, 0.018, 0.001);
  block(
    parent,
    led,
    width - 0.006,
    0.009,
    0.006,
    0,
    height - 0.03,
    0.014,
    0.001,
  );
  part(
    parent,
    new THREE.PlaneGeometry(width, 0.11),
    wash,
    0,
    height - inset - 0.055,
    0.0232,
  );
}

function doughCabinets(ceiling: THREE.Group, oak: THREE.Material) {
  const cabinets = new THREE.Group();
  cabinets.name = "Dough bench cabinets";
  // Customer side faces +Z. The three handleless doors face the staff aisle.
  const depth = 0.32;
  const width = contour.doughLength;
  const height = cafeCeiling - cabinetBase;
  const maple = finish(0xead3ad, 0, 0.55);
  const navy = finish(0x173553, 0, 0.48);
  // The oak lip and the face of the 21 mm tile share the same front plane.
  const lipDepth = 0.036;
  const tileFace = contour.frontZ + 0.021 / 2;
  cabinets.position.set(contour.prepX, cabinetBase, tileFace - lipDepth);
  ceiling.add(cabinets);
  block(cabinets, navy, width, height, 0.012, 0, height / 2, -0.006, 0.001);
  block(cabinets, oak, width, 0.024, lipDepth, 0, 0.012, lipDepth / 2, 0.001);
  litOakSlats(cabinets, oak, width, height, 0.024);
  block(
    cabinets,
    maple,
    width,
    height,
    depth - 0.034,
    0,
    height / 2,
    -(depth - 0.01) / 2,
    0.002,
  );
  const bay = width / 3;
  const doorHeight = height - 0.058;
  block(
    cabinets,
    finish(0x836c54),
    width - 0.006,
    doorHeight,
    0.004,
    0,
    0.024 + doorHeight / 2,
    -depth + 0.02,
    0,
  );
  for (const x of [-bay, 0, bay]) {
    block(
      cabinets,
      maple,
      bay - 0.004,
      doorHeight,
      0.018,
      x,
      0.024 + doorHeight / 2,
      -depth + 0.009,
      0.002,
    );
  }
  const trim = finish(0xbcb9ad, 0.56, 0.36);
  block(cabinets, trim, width, 0.022, 0.026, 0, 0.011, -depth + 0.032, 0.002);
  const diffuser = new THREE.MeshBasicMaterial({
    color: 0xfffaf1,
    toneMapped: false,
  });
  block(
    cabinets,
    diffuser,
    width - 0.05,
    0.005,
    0.024,
    0,
    -0.002,
    -depth + 0.07,
    0.001,
  );
  for (const x of [-width / 4, width / 4])
    fixtureLight(cabinets, x, -0.035, -depth + 0.07, 0.68, 1.45);
}

// Concept only. The duct stops at the modelled ceiling.
function ovenHood(ceiling: THREE.Group) {
  const hood = new THREE.Group();
  hood.name = "Oven extraction hood";
  hood.position.set(contour.ovenX, 2.0, contour.ovenZ + 0.052);
  ceiling.add(hood);
  const steel = finish(0xc2c8cd, 0.58, 0.33);
  const shade = finish(0x303a44, 0.42, 0.38);
  block(hood, steel, 0.94, 0.264, 0.93, 0, 0.145, 0, 0.009);
  block(hood, steel, 0.95, 0.019, 0.94, 0, 0.0095, 0, 0.004);
  block(hood, shade, 0.849, 0.009, 0.76, 0, 0, -0.037, 0.002);
  for (let i = -12; i <= 12; i++) {
    block(
      hood,
      steel,
      0.018,
      0.016,
      0.737,
      i * 0.033,
      -0.006,
      -0.037,
      0.003,
    ).rotation.z = 0.39;
  }
  const ductHeight = cafeCeiling - hood.position.y - 0.277;
  part(
    hood,
    new THREE.CylinderGeometry(0.125, 0.125, ductHeight, 48),
    steel,
    0,
    0.277 + ductHeight / 2,
    -0.12,
  );
  for (const y of [0.29, 0.266 + ductHeight])
    part(
      hood,
      new THREE.CylinderGeometry(0.139, 0.139, 0.022, 48),
      steel,
      0,
      y,
      -0.12,
    );
  const strip = new THREE.MeshBasicMaterial({
    color: 0xfffbf4,
    toneMapped: false,
  });
  block(hood, strip, 0.72, 0.006, 0.032, 0, -0.003, 0.405, 0.002);
  fixtureLight(hood, 0, -0.045, 0.38, 0.31, 0.85);
}

function whiteTileGlaze() {
  const tile = document.createElement("canvas");
  tile.width = 96;
  tile.height = 320;
  const ctx = tile.getContext("2d")!;
  ctx.fillStyle = "#aaa59e";
  ctx.fillRect(0, 0, 96, 320);
  ctx.fillStyle = "#e2e0dc";
  ctx.fillRect(2, 2, 92, 316);
  ctx.fillStyle = "#fffefa";
  ctx.fillRect(4, 4, 88, 312);
  return tile;
}

// Vary the last few tiles in each course while keeping the fade continuous around the corner.
function wallpaperMask(
  columns: number,
  rows: number,
  firstColumn: number | "bench",
) {
  const mask = document.createElement("canvas");
  mask.width = columns;
  mask.height = rows;
  const ctx = mask.getContext("2d")!;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const x = firstColumn === "bench" ? columns - 1 - col : firstColumn + col;
      // The vertical tiles are about three times as tall as they are wide.
      const center = firstColumn === "bench" ? columns / 2 : 12;
      const diagonal = center + (row - (rows - 1) / 2) * 3;
      const noise = Math.sin((row + 1) * 127.1 + (x + 1) * 311.7) * 43758.5453;
      const offset = (noise - Math.floor(noise) - 0.5) * 4;
      const coverage =
        1 - THREE.MathUtils.smoothstep(x + offset, diagonal - 7, diagonal + 7);
      const value = Math.round(255 * coverage);
      ctx.fillStyle = "rgb(" + value + "," + value + "," + value + ")";
      ctx.fillRect(col, row, 1, 1);
    }
  }
  const texture = new THREE.CanvasTexture(mask);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  return texture;
}

function tileWall(
  parent: THREE.Group,
  tile: HTMLCanvasElement,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  firstColumn?: number | "bench",
) {
  const bottom = contour.panelTop + contour.sillCap;
  const length = Math.hypot(x1 - x0, z1 - z0);
  const height = cafeCeiling - 0.024 - bottom;
  const map = new THREE.CanvasTexture(tile);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const columns = Math.round(length / 0.06);
  const rows = 9;
  map.repeat.set(columns, rows);
  map.anisotropy = 4;
  const geometry = new THREE.PlaneGeometry(length, height);
  const mask =
    firstColumn === undefined
      ? null
      : wallpaperMask(columns, rows, firstColumn);
  if (typeof firstColumn === "number" && firstColumn > 0) {
    const paper = finish(0xffffff, 0, 0.94);
    paper.emissive.setHex(0xeeeeef);
    paper.emissiveIntensity = 0.26;
    const lining = part(
      parent,
      geometry,
      paper,
      (x0 + x1) / 2,
      bottom + height / 2,
      (z0 + z1) / 2,
    );
    lining.name = "Window wallpaper";
    lining.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    lining.translateZ(0.001);
  }
  const glaze = new THREE.MeshPhysicalMaterial({
    alphaMap: mask,
    transparent: mask !== null,
    depthWrite: mask === null,
    map,
    roughness: 0.33,
    clearcoat: 0.32,
    clearcoatRoughness: 0.29,
  });
  const angle = Math.atan2(z1 - z0, x1 - x0);
  const face = part(
    parent,
    geometry,
    glaze,
    (x0 + x1) / 2 - 0.002 * Math.sin(angle),
    bottom + height / 2,
    (z0 + z1) / 2 + 0.002 * Math.cos(angle),
  );
  face.rotation.y = -angle;
  face.name = mask ? "White tile to wallpaper" : "White vertical wall tiles";
  return typeof firstColumn === "number" ? firstColumn + columns : columns;
}

// Keep five aligned courses between the skirting and the sill, including the curved end.
function navyWallTile() {
  const canvas = document.createElement("canvas");
  canvas.width = 110;
  canvas.height = 334;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#151f2c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#31485e";
  ctx.fillRect(2, 2, 106, 330);
  ctx.fillStyle = "#1b344e";
  ctx.fillRect(4, 4, 102, 326);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  const glaze = new THREE.MeshPhysicalMaterial({
    map,
    roughness: 0.3,
    clearcoat: 0.58,
    clearcoatRoughness: 0.19,
    bumpMap: map,
    bumpScale: 0.002,
  });
  glaze.name = "Navy vertical wall tile";
  return glaze;
}
export function tileLowerWalls(root: THREE.Group, original: THREE.Material) {
  const glaze = navyWallTile();
  const groups = root.children.filter((group) =>
    group.name.startsWith("wall:"),
  );
  const panel = root.getObjectByName("removable-wash-screen");
  if (panel) groups.push(panel);
  for (const group of groups)
    for (const mesh of group.children) {
      if (mesh instanceof THREE.Mesh && mesh.material === original) {
        mesh.material = glaze;
        wallTileCoordinates(mesh);
      }
    }
}
function wallTileCoordinates(mesh: THREE.Mesh) {
  const pos = mesh.geometry.getAttribute("position");
  const normal = mesh.geometry.getAttribute("normal");
  const uv = mesh.geometry.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) * normal.getZ(i) - pos.getZ(i) * normal.getX(i);
    const height = pos.getY(i) + mesh.position.y - contour.plinthTop;
    uv.setXY(i, u / 0.055, (5 * height) / contour.panelHeight);
  }
  uv.needsUpdate = true;
}
