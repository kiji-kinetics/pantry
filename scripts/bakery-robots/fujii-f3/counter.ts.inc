function ovenStand(parent: THREE.Group) {
  const steel = finish(0xb8c4cc, 0.62, 0.32);
  const base = new THREE.Group();
  base.name = "oven-stand";
  parent.add(base);
  block(base, steel, 0.84, 0.035, 0.8, 0, 0.8325, 0);
  for (const x of [-0.38, 0.38])
    for (const z of [-0.355, 0.355])
      block(base, steel, 0.036, 0.81, 0.036, x, 0.405, z);
  block(base, steel, 0.77, 0.024, 0.72, 0, 0.125, 0);
  for (let i = 0; i < 5; i++) {
    const y = 0.22 + i * 0.108;
    for (const x of [-0.347, 0.347])
      block(base, steel, 0.065, 0.016, 0.687, x, y, 0);
    if (i % 2 === 0) block(base, steel, 0.675, 0.022, 0.62, 0, y + 0.02, 0);
  }
}
const tileBase = 0.123;
function litPlinth(parent, length, x, z, yaw, bottom = 0) {
  const base = new THREE.Group();
  base.position.set(x, 0, z);
  base.rotation.y = yaw;
  parent.add(base);
  const bronze = finish(0x574532, 0.58, 0.4);
  block(
    base,
    bronze,
    length,
    tileBase - bottom,
    0.014,
    0,
    (tileBase + bottom) / 2,
    0.019,
    0,
  );
  const diffuser = new THREE.MeshBasicMaterial({
    color: 0xffdfa0,
    toneMapped: false,
  });
  block(base, diffuser, length, 0.019, 0.006, 0, 0.091, 0.008, 0.001).name =
    "recessed-strip";
  // A soft strip of reflected light fades across the terrazzo.
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const wash = ctx.createLinearGradient(0, 0, 0, 128);
  wash.addColorStop(0, "rgba(255,186,84,0)");
  wash.addColorStop(0.65, "rgba(255,186,84,.14)");
  wash.addColorStop(1, "rgba(255,186,84,.58)");
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, 1, 128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const reflection = new THREE.Mesh(
    new THREE.PlaneGeometry(length, 0.32),
    material,
  );
  reflection.rotation.x = -Math.PI / 2;
  reflection.position.set(0, 0.008, -0.158);
  base.add(reflection);
}
const worktopHeight = 0.85;
const glassUnderside = worktopHeight - 0.023;
function frontCounter(group) {
  const { west, left, rearZ, frontZ, counterZ } = contour;
  const split = west + 0.85;
  const depth = frontZ - rearZ;
  const navy = finish(0x19344f);
  const coffeeX = (west + split) / 2;
  const { bend, back, caseEnd, supportBack, supportTip } = contour;
  const front = [[west, frontZ], ...bend];
  const display = [
    [split, frontZ],
    ...front.slice(1),
    supportTip,
    back[1],
    [split, rearZ],
  ];
  const base = [...front, ...display.slice(3, -1), [west, rearZ]];
  slab(group, base, tileBase, 0.295, navy);
  slab(
    group,
    [
      [west, frontZ - 0.026],
      [bend[0][0] + 0.011, frontZ - 0.026],
      [left + 0.026, supportBack],
      ...display.slice(3, -1),
      [west, rearZ],
    ],
    0.003,
    tileBase,
    navy,
  );
  for (let i = 1; i < front.length; i++) {
    const a = front[i - 1],
      b = front[i];
    const dx = b[0] - a[0],
      dz = b[1] - a[1];
    litPlinth(
      group,
      Math.hypot(dx, dz),
      (a[0] + b[0]) / 2,
      (a[1] + b[1]) / 2,
      Math.PI - Math.atan2(dz, dx),
    );
    curvedFront(group, [a, b], tileBase, 0.295 - tileBase);
  }
  block(group, navy, split - west, 0.6, depth, coffeeX, 0.595, counterZ, 0);
  curvedFront(
    group,
    [
      [west, frontZ],
      [split, frontZ],
    ],
    0.295,
    0.6,
  );
  block(
    group,
    finish(0xfaf6ef),
    split - west,
    0.027,
    depth,
    coffeeX,
    0.9085,
    counterZ,
    0,
  );
  slab(group, display, 0.295, 0.32, walnut);
  const shelfTop = (0.32 + glassUnderside + 0.013) / 2;
  slab(group, display, shelfTop - 0.013, shelfTop, caseGlass);
  const glassTop = [
    [split, frontZ],
    ...bend,
    [left, caseEnd],
    ...back,
    [split, rearZ],
  ];
  slab(group, glassTop, glassUnderside, worktopHeight, caseGlass).name =
    "display-glass-top";
  const endCap = [[left, supportBack], [left, caseEnd], back[0], supportTip];
  ribbon(
    group,
    lineAt(endCap, glassUnderside),
    lineAt(endCap, 0.818),
    caseGlass,
    "glass-return",
  );
  const lip = caseGlass.clone();
  lip.opacity = 0.55;
  lip.color.set(0x7aa6aa);
  const face = display.slice(0, 3);
  ribbon(
    group,
    lineAt(glassTop, worktopHeight),
    lineAt(glassTop, glassUnderside),
    lip,
    "glass-top-edge",
  );
  ribbon(
    group,
    lineAt(face, shelfTop),
    lineAt(face, shelfTop - 0.013),
    lip,
    "glass-shelf-edge",
  );
  const path = [...display, display[0]];
  ribbon(
    group,
    lineAt(path, glassUnderside),
    lineAt(path, 0.32),
    caseGlass,
    "pastry-glazing",
  );
  for (const y of [0.321, shelfTop + 0.001]) {
    pastryTray(
      group,
      [-1.48, frontZ - 0.16],
      [-0.99, frontZ - 0.16],
      y,
      y > 0.5 ? 0 : 1,
      5,
    );
    // Each 174 mm plate follows the glass at a constant offset.
    for (let i = 0; i < 7; i++) {
      const frontX = -0.868 + i * 0.136;
      const rearX = -0.552 + i * 0.136;
      cake(group, frontX, y, frontX - 0.205, 0.074, i % 2);
      cake(group, rearX, y, rearX - 0.548, 0.074, (i + 1) % 2);
    }
  }
  // A fixed steel end support bears the free end independently of the glass.
  const support = new THREE.Group();
  support.name = "bench-end-support";
  group.add(support);
  const steel = finish(0xbfcad0, 0.64, 0.32);

  const tip = back[0][0];
  const backTip = supportTip[0];
  const supportFace = [
    [left, caseEnd - 0.011],
    [tip - 0.026, caseEnd - 0.011],
    [backTip - 0.015, supportBack],
  ];
  slab(support, [...supportFace, [left, supportBack]], tileBase, 0.8, navy);
  slab(
    support,
    [
      [left + 0.026, caseEnd - 0.011],
      ...supportFace.slice(1),
      [left + 0.026, supportBack],
    ],
    0.005,
    tileBase,
    navy,
  );
  curvedFront(
    support,
    [
      [left, caseEnd],
      [left, supportBack],
    ],
    tileBase,
    0.8 - tileBase,
  );
  curvedFront(support, supportFace.slice(0, 2), tileBase, 0.8 - tileBase);
  curvedFront(support, supportFace.slice(1), tileBase, 0.8 - tileBase);
  const bearing = [
    [left, supportBack],
    [backTip, supportBack],
    [tip, caseEnd],
    [tip, caseEnd + bearingDepth],
    [left + 0.06, caseEnd + bearingDepth],
    [left + 0.06, caseEnd],
    [left, caseEnd],
  ];
  slab(support, bearing, 0.8, 0.818, steel).name = "leaf-bearing";
  // Meet the diagonal strip at its recessed edge. Leave a small moving joint at the gate.
  const start = supportBack - 0.008 * Math.tan(Math.PI / 8);
  const finishZ = caseEnd + 0.006;
  litPlinth(support, finishZ - start, left, (start + finishZ) / 2, Math.PI / 2);
}
const brickTop = 0.922;
const bearingDepth = 0.02;
function rollingGate(group, steel, navy) {
  const { gateWidth, bevel, jointGap } = contour;
  const hingeX = contour.doughLength / 2;
  const frontZ = -0.45,
    rearZ = 0.35,
    depth = 0.773;
  const counterZ = rearZ - depth / 2;
  const metal = finish(0x647178, 0.65, 0.33);
  const panel = new THREE.Group();
  panel.name = "staff-gate-panel";
  const pivot = 0.038;
  const leafWidth = gateWidth - pivot - 0.009;
  panel.position.set(hingeX + pivot, 0, frontZ + 0.018);
  panel.userData.openWidth = gateWidth - pivot - 0.029 - bearingDepth;
  group.add(panel);
  block(
    panel,
    navy,
    leafWidth,
    brickTop - tileBase,
    0.022,
    leafWidth / 2,
    (brickTop + tileBase) / 2,
    -0.007,
    0.002,
  ).name = "gate-backing";
  litPlinth(panel, leafWidth, leafWidth / 2, -0.018, 0, 0.024);
  const feed = new THREE.Mesh(
    new THREE.CylinderGeometry(0.004, 0.004, 0.055, 12),
    metal,
  );
  feed.name = "hinge-power-feed";
  feed.position.set(0, 0.116, 0);
  panel.add(feed);
  const run = [
    [0, -0.018],
    [leafWidth, -0.018],
  ];
  curvedFront(panel, run, tileBase, brickTop - tileBase);
  for (const y of [0.18, 0.67]) {
    const pin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.078, 16),
      metal,
    );
    pin.position.set(hingeX + pivot, y, frontZ + 0.018);
    group.add(pin);
  }
  // The recessed pivot travels out as the leaf lifts, keeping its top corner clear.
  const recess = 0.014;
  const joint = 0.0015;
  const lid = new THREE.Group();
  lid.name = "staff-gate-lid";
  lid.position.set(hingeX + joint, worktopHeight - recess, counterZ);
  lid.userData.closedX = lid.position.x;
  lid.userData.recess = recess;
  group.add(lid);
  const span = gateWidth - joint - jointGap;
  const half = depth / 2;
  const top = [
    [0, -half],
    [span, -half],
    [span, half - bevel],
    [span - bevel, half],
    [0, half],
  ];
  slab(lid, top, recess - 0.027, recess, steel).name = "rolling-extension";
  const underside = [
    [0.006, -half + 0.006],
    [span - 0.006, -half + 0.006],
    [span - 0.006, half - bevel - 0.003],
    [span - bevel - 0.003, half - 0.006],
    [0.006, half - 0.006],
  ];
  slab(lid, underside, recess - 0.032, recess - 0.027, metal);
  for (const z of [rearZ - 0.085, frontZ + 0.085]) {
    block(
      group,
      metal,
      0.052,
      0.021,
      0.074,
      hingeX - 0.026,
      0.825,
      z,
      0.001,
    ).name = "concealed-hinge-housing";
    const pin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.005, 0.005, 0.066, 24),
      metal,
    );
    pin.name = "concealed-hinge-pin";
    pin.rotation.x = Math.PI / 2;
    pin.position.z = z - counterZ;
    lid.add(pin);
    block(
      lid,
      metal,
      0.064,
      0.003,
      0.074,
      0.039,
      recess - 0.0305,
      z - counterZ,
      0.001,
    ).name = "underside-plate";
  }
}
async function checkoutF(parent, loader, grinderUrl, registerUrl) {
  const g = new THREE.Group();
  g.name = "fujii-counter";
  g.position.set(-counterPose.x, 0, -counterPose.z);
  parent.add(g);
  frontCounter(g);
  const appliances = [];
  for (const [name, url, x] of [
    ["section-5", registerUrl, -0.845],
    ["section-4", primaUrl, -2.14],
    ["grinder", grinderUrl, -1.77],
  ]) {
    const item = new THREE.Group();
    item.name = name;
    const depthOffset = name === "section-5" ? 0.15 : 0.055;
    item.position.set(
      x,
      name === "section-5" ? worktopHeight : brickTop,
      contour.counterZ + (name === "grinder" ? 0 : depthOffset),
    );
    item.rotation.y = Math.PI;
    g.add(item);
    appliances.push(appliance(item, loader, url, 0, 0, 0));
  }
  await Promise.all(appliances);
}
async function doughBench(parent, loader, id) {
  if (id === "portion") return;
  await slidingFridge(parent, loader);
  const steel = finish(0xc9d1d5, 0.54, 0.3);
  const half = contour.doughLength / 2;

  const navy = finish(0x19344f);
  rollingGate(parent, steel, navy);

  const length = contour.doughLength + contour.hobWidth;
  const centre = -contour.hobWidth / 2;
  const end = half - length;
  block(
    parent,
    steel,
    length,
    0.05,
    0.78,
    centre,
    worktopHeight - 0.025,
    -0.04,
    0,
  ).name = "stainless-rolling-surface";

  block(
    parent,
    navy,
    length + 0.035,
    brickTop - tileBase,
    0.019,
    centre + 0.0175,
    (brickTop + tileBase) / 2,
    -0.4405,
    0,
  );
  curvedFront(
    parent,
    [
      [end, -0.45],
      [half + 0.035, -0.45],
    ],
    tileBase,
    brickTop - tileBase,
  );
  block(
    parent,
    caseGlass,
    length,
    1.48 - brickTop,
    0.012,
    centre,
    (1.48 + brickTop) / 2,
    -0.45,
    0,
  ).name = "prep-glass";
  const ovenRun = 3.16 - contour.hobStart - contour.hobWidth;
  const mid = end - ovenRun / 2;
  // Keep the backing above the shared light channel so it cannot mask the diffuser.
  block(
    parent,
    navy,
    ovenRun,
    brickTop - tileBase,
    0.035,
    mid,
    (brickTop + tileBase) / 2,
    -0.4325,
    0,
  );
  curvedFront(
    parent,
    [
      [end - ovenRun, -0.45],
      [end, -0.45],
    ],
    tileBase,
    brickTop - tileBase,
  );
  litPlinth(
    parent,
    length + ovenRun + 0.035,
    centre + 0.0175 - ovenRun / 2,
    -0.45,
    0,
  );
  block(
    parent,
    caseGlass,
    ovenRun,
    2.02 - brickTop,
    0.014,
    mid,
    (2.02 + brickTop) / 2,
    -0.44,
    0,
  );
}
function hotplate(parent, hob, pan) {
  const steel = finish(0xc8d1d6, 0.5, 0.3);
  const width = contour.hobWidth;
  const g = new THREE.Group();
  g.name = "section-3";
  g.position.x = -(contour.doughLength + width) / 2;
  parent.add(g);
  // Staff can reach both removable items from the window side.
  for (const side of [-1, 1])
    block(
      g,
      steel,
      0.012,
      0.78,
      0.744,
      side * (width / 2 - 0.008),
      0.41,
      -0.056,
    );
  for (const y of [0.105, 0.49])
    block(g, steel, width - 0.024, 0.02, 0.74, 0, y, -0.056);
  block(g, finish(0x243647), width - 0.024, 0.765, 0.012, 0, 0.414, -0.419);
  block(g, caseGlass, 0.012, 0.54, 0.8, -width / 2 + 0.006, 1.12, -0.05);
  const heat = new THREE.Group();
  heat.name = "induction-station";
  heat.userData.storedX = 0.057;
  heat.userData.prepX =
    contour.hobStart +
    width / 2 -
    (contour.caseEnd + contour.gateWidth / 2) +
    0.057;
  heat.add(hob);
  const cookware = new THREE.Group();
  cookware.name = "prep-pan";

  cookware.add(pan);
  g.add(cookware);
  g.add(heat);
}
function stoneTable(group, x, navy, brass, quartz) {
  for (const [w, d, r, y, h, mat] of [
    [0.536, 0.466, 0.092, 0.688, 0.023, navy],
    [0.545, 0.475, 0.095, 0.711, 0.004, brass],
    [0.55, 0.48, 0.098, 0.715, 0.015, quartz],
  ]) {
    const path = [];
    for (let k = 0; k < 4; k++)
      for (let j = 0; j <= 16; j++) {
        const a = ((k + j / 16) * Math.PI) / 2;
        path.push([
          x + (k === 0 || k === 3 ? 1 : -1) * (w / 2 - r) + r * Math.cos(a),
          0.256 + (k < 2 ? 1 : -1) * (d / 2 - r) + r * Math.sin(a),
        ]);
      }
    const surface = slab(group, path, y, y + h, mat);
    if (mat === quartz) {
      surface.name = "banquette-table";
      surface.geometry.translate(-x, 0, -0.256);
      surface.position.x = x;
      surface.position.z = 0.256;
      surface.geometry.parameters = { width: w, depth: d };
    }
  }
}
