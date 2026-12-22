// All coordinates are estimates in metres. The existing upper floor is the datum.
import { block as siteBox, finish as siteFinish } from "./furniture-parts";
const surveyParams = new URLSearchParams(location.search);
const surveyMode = surveyParams.get("site");
const levelFit = surveyMode === "diagonal" || surveyMode === "across";
const fittedA = surveyMode === "a" || surveyMode === "stations" || levelFit;
function estimate(key, fallback, min, max) {
  const metres = Number(surveyParams.get(key)) / 100;
  return metres >= min && metres <= max ? metres : fallback;
}
const wetWidth = estimate("width", 1.65, 1.25, 1.85);
const mainRun = estimate("run", 3.7, 3.3, 4.15);
const returnWidth = estimate("return", 0.8, 0.6, 1.05);
const stepDown = estimate("drop", 0.27, 0.15, 0.4);
const wetEdge = -2.44 + wetWidth;
const counterShift =
  surveyMode === "stations" ? estimate("shift", 0, 0, 5 / 100) : 0;
const turnZ = -2.23 + mainRun;
const returnEdge = -2.44 + returnWidth;
const tileY = levelFit ? 0.005 : 0.005 - stepDown;

function siteFinishMap(wood) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 1024;
  const ctx = tile.getContext("2d")!;
  ctx.fillStyle = wood ? "#423832" : "#827f78";
  ctx.fillRect(0, 0, 1024, 1024);
  const count = wood ? 12 : 32;
  const pitch = 1024 / count;
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < (wood ? 2 : count); j++) {
      const shade = (i * 37 + j * 53 + i * j * 11) % 19;
      ctx.fillStyle = wood
        ? `rgb(${74 + shade} ${64 + shade} ${59 + shade})`
        : `rgb(${141 + shade} ${141 + shade} ${135 + shade})`;
      ctx.fillRect(
        i * pitch + 1,
        wood ? ((i % 3) * 171 + j * 512) % 1024 : j * pitch + 1,
        pitch - 2,
        wood ? 510 : pitch - 2,
      );
      if (wood && i % 3 && j === 1)
        ctx.fillRect(i * pitch + 1, 0, pitch - 2, (i % 3) * 171 - 2);
    }
  }
  if (wood) {
    // Long fine grain follows the boards, with small variations in each fibre.
    for (let i = 0; i < 4600; i++) {
      const x = (i * 137.37) % 1024;
      const y = (i * 71.79) % 1024;
      const span = 24 + ((i * 47) % 280);
      const bend = Math.sin(i * 1.91) * 3;
      ctx.strokeStyle = i % 3 === 0 ? "#291c1324" : "#daa97612";
      ctx.lineWidth = 0.35 + (i % 7) * 0.12;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(
        x + bend,
        y + span * 0.4,
        x - bend,
        y + span * 0.7,
        x,
        y + span,
      );
      ctx.stroke();
    }
  }
  const map = new THREE.CanvasTexture(tile);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.setScalar(wood ? 1 / 1.44 : 1 / 0.8);
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({
    map,
    roughness: wood ? 0.53 : 0.74,
    bumpMap: map,
    bumpScale: wood ? 0.0015 : 0.0025,
  });
}

function siteFloor(root, spec) {
  root.userData.stations = surveyMode === "stations";
  root.userData.levelFit = levelFit;
  root.userData.across = surveyMode === "across";
  const deck = spec.zones
    .find((zone) => zone.id === "main-floor")
    .polygon.slice(0, -3);
  const high = [
    ...deck,
    [returnEdge, 2.47],
    [returnEdge, turnZ],
    [wetEdge, turnZ],
    [wetEdge, -2.28],
    [-0.66, -2.28],
  ];
  const low = [
    [-2.52, -2.28],
    [wetEdge, -2.28],
    [wetEdge, turnZ],
    [returnEdge, turnZ],
    [returnEdge, 2.47],
    [-2.52, 2.47],
  ];
  const concrete = siteFinish(0x988b7c);
  for (const [poly, y, wood] of [
    [high, 0.005, true],
    [low, tileY, false],
  ]) {
    const surface = new THREE.Mesh(
      buildPolygonPrismGeometry(poly, 0.016, 0, 0, 1, 1),
      levelFit && !wood ? siteFinish(0xdcd4c5) : siteFinishMap(wood),
    );
    surface.position.y = y - 0.016;
    surface.receiveShadow = true;
    surface.name = wood ? "Raised timber floor" : "Recessed mosaic floor";
    root.add(surface);
    if (wood && !levelFit) {
      const base = new THREE.Mesh(
        extrudeFloorPolygon(poly, stepDown),
        concrete,
      );
      base.position.y = tileY - 0.016;
      root.add(base);
    }
  }
  if (!levelFit) {
    siteBox(
      root,
      concrete,
      0.085,
      stepDown,
      4.72,
      -2.48,
      tileY + stepDown / 2,
      0.09,
    );
    siteBox(
      root,
      concrete,
      wetWidth,
      stepDown,
      0.1,
      -2.44 + wetWidth / 2,
      tileY + stepDown / 2,
      -2.28,
    );
    siteBox(
      root,
      concrete,
      returnWidth,
      stepDown,
      0.08,
      -2.44 + returnWidth / 2,
      tileY + stepDown / 2,
      2.43,
    );
    // The wall under the grate is visible below the upper floor line.
    siteBox(
      root,
      siteFinish(0xb4ab9d),
      0.052,
      2.4,
      returnWidth,
      -2.461,
      0.96,
      2.39 - returnWidth / 2,
    );
    const stone = siteFinish(0x817971);
    siteBox(
      root,
      stone,
      0.225,
      stepDown / 2,
      0.78,
      wetEdge - 0.1125,
      tileY + stepDown / 4,
      -1.84,
      0.006,
    ).name = "Intermediate tread";
  }
  const cover = siteFinish(0x4a5058, 0.51, 0.62);
  const black = siteFinish(0x272a2c);
  const steel = siteFinish(0xafafb0, 0.56, 0.43);
  const hatchX = -2.44 + wetWidth * 0.535;
  const hatchZ = -2.23 + mainRun * 0.56;
  siteBox(root, black, 0.51, 0.006, 0.51, hatchX, tileY + 0.002, hatchZ).name =
    "Square access cover";
  siteBox(root, cover, 0.496, 0.006, 0.496, hatchX, tileY + 0.006, hatchZ);
  for (const dz of [-0.111, 0.111]) {
    siteBox(root, black, 0.16, 0.004, 0.025, hatchX, tileY + 0.01, hatchZ + dz);
    siteBox(
      root,
      steel,
      0.126,
      0.009,
      0.009,
      hatchX,
      tileY + 0.018,
      hatchZ + dz,
    );
  }
  const grate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.076, 0.076, 0.008, 40),
    steel,
  );
  grate.position.set(hatchX, tileY + 0.004, hatchZ + 0.68);
  grate.name = "Floor drain";
  root.add(grate);
  for (let i = -5; i <= 5; i++)
    siteBox(
      root,
      black,
      0.007,
      0.005,
      2 * Math.sqrt(0.066 ** 2 - (i * 0.011) ** 2),
      hatchX + i * 0.011,
      tileY + 0.008,
      hatchZ + 0.68,
    );
  // Exposed rough-in is recorded in the survey. Assume concealed service runs in A.
  const utilities = new THREE.Group();
  utilities.visible = !fittedA;
  utilities.name = "Exposed services";
  root.add(utilities);
  const ivory = siteFinish(0xebe5cf);
  const brass = siteFinish(0xa58b62, 0.55);
  for (const [x, z, h] of [
    [wetEdge - 0.31, turnZ - 0.31, 0.48],
    [wetEdge - 0.085, -1.29, 0.35],
    [-2.28, -1.79, 0.61],
  ]) {
    siteBox(utilities, steel, 0.093, 0.012, 0.093, x, tileY + 0.007, z);
    sitePipe(utilities, ivory, [x, tileY, z], [x, tileY + h, z], 0.019);
    sitePipe(
      utilities,
      brass,
      [x, tileY + h, z],
      [x + 0.095, tileY + h, z],
      0.023,
    );
    sitePipe(
      utilities,
      steel,
      [x + 0.095, tileY + h, z],
      [x + 0.095, tileY + h - 0.067, z],
      0.014,
    );
    siteBox(
      utilities,
      steel,
      0.073,
      0.013,
      0.014,
      x + 0.042,
      tileY + h + 0.033,
      z,
    );
  }
  sitePipe(
    utilities,
    ivory,
    [wetEdge - 0.055, tileY + 0.18, -0.58],
    [wetEdge - 0.055, tileY + 0.18, 0.99],
    0.016,
  );
  for (const z of [-0.58, 0.06, 0.63, 0.99]) {
    sitePipe(
      utilities,
      black,
      [wetEdge - 0.055, tileY, z],
      [wetEdge - 0.055, tileY + 0.18, z],
      0.018,
    );
    sitePipe(
      utilities,
      steel,
      [wetEdge - 0.055, tileY + 0.18, z],
      [wetEdge - 0.156, tileY + 0.18, z],
      0.014,
    );
  }
  sitePipe(utilities, cover, [-2.42, 0.38, 1.03], [-2.31, 0.38, 1.03], 0.022);
  sitePipe(
    utilities,
    cover,
    [-2.31, 0.38, 1.03],
    [-2.31, tileY + 0.012, 1.03],
    0.013,
  );
  sitePipe(
    utilities,
    cover,
    [-2.31, tileY + 0.012, 1.03],
    [-2.31, tileY + 0.012, 0.07],
    0.013,
  );
  // Low door on the inside of the stair wall. The original full-height rear door stays absent.
  const doorX = 1.049;
  siteBox(root, black, 0.057, 1.535, 0.8, doorX, 0.7675, -2.2).name =
    "Under-stair storage frame";
  siteBox(
    root,
    siteFinish(0xd4bb93),
    0.021,
    1.476,
    0.737,
    doorX - 0.037,
    0.744,
    -2.2,
  );
  siteBox(root, brass, 0.035, 0.047, 0.037, doorX - 0.068, 0.695, -1.93);
  if (levelFit) return;
  if (fittedA) {
    siteBox(
      root,
      concrete,
      0.02,
      stepDown,
      4.62,
      -2.432,
      tileY + stepDown / 2,
      0.08,
    );
    return;
  }
  const wallPanel = siteFinish(0xb9b799);
  siteBox(root, wallPanel, 0.021, 1.135, 4.61, -2.407, tileY + 0.5675, 0.077);
  const vent = new THREE.Mesh(
    new THREE.CylinderGeometry(0.076, 0.076, 0.025, 32),
    steel,
  );
  vent.rotation.x = Math.PI / 2;
  vent.position.set(-2.065, 0.352, 2.353);
  root.add(vent);
  for (let i = -5; i <= 5; i++)
    siteBox(
      root,
      black,
      2 * Math.sqrt(0.069 ** 2 - (i * 0.012) ** 2),
      0.006,
      0.007,
      -2.065,
      0.352 + i * 0.012,
      2.338,
    );
  const stud = siteFinish(0xddbd96);
  for (let i = 0; i < 11; i++)
    siteBox(
      root,
      stud,
      0.034,
      1.47,
      0.036,
      -2.406,
      tileY + 1.87,
      -2.12 + i * 0.433,
    );
}
function sitePipe(parent, material, a, b, radius) {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const axis = end.clone().sub(start);
  const pipe = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, axis.length(), 20),
    material,
  );
  pipe.position.lerpVectors(start, end, 0.5);
  pipe.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    axis.normalize(),
  );
  parent.add(pipe);
}
