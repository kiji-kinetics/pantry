// Align the wall panels and trim with the storefront sill.
export const panelTop = 0.92;
export const sillCap = 0.024;
export const plinthTop = 0.085;
export const panelHeight = panelTop - plinthTop;
export const west = -2.43,
  frontZ = 0.035,
  rearZ = -0.665;
export const doughLength = 1.41,
  prepX = west + doughLength / 2,
  doughCentre = (frontZ + rearZ) / 2;
export const ovenX = -1.13,
  ovenZ = -1.81;
export const sinkCorner = {
  id: "prep-sink",
  x: 0.77,
  z: -2.2,
  rotY: -Math.PI / 2,
};
// JWE-300TB centred within the 470 mm gap. Reserve the full door sweep.
export const dishwasher = {
  x: (sinkCorner.x - 0.3) / 2,
  z: -3.035,
  width: 0.45,
  depth: 0.45,
  openDepth: 0.758,
};
// Span the full sink depth and continue into the adjoining angled wall.
const sinkFront = sinkCorner.x - 0.3;
const wallEnd = 1.29;
const sinkEnd = sinkCorner.z + 0.6;
const screenFace = -1.509;
export const washScreen = {
  width: wallEnd - sinkFront,
  rotY: 0,
  x: (wallEnd + sinkFront) / 2,
  z: (sinkEnd + screenFace) / 2,
  depth: screenFace - sinkEnd,
};
// Align the basin with the rear wall, left of the dishwasher.
const rearAngle = Math.atan2(0.23, 3.68);
const basinX = -0.255;
export const basinHome = {
  id: "hand-basin",
  x: basinX,
  z:
    -3.6 +
    (basinX + 2.52) * Math.tan(rearAngle) +
    (0.094 + 0.15) / Math.cos(rearAngle),
  rotY: -rearAngle,
};
export const counterX = 0,
  counterZ = 0;
export const start = west + doughLength,
  knee = start + 1.3,
  angle = Math.atan(0.3025);
// Both edges turn at the same X so the pie shelves stay rectangular.
// Project the vertical divider onto the normal of the angled counter.
export const radius = ((frontZ - rearZ) * Math.cos(angle)) / 2;
export function point(t, offset = 0) {
  const depth = radius - offset;
  return [
    knee + t * Math.cos(angle) + depth * Math.sin(angle),
    frontZ + t * Math.sin(angle) - depth * Math.cos(angle),
  ];
}
export const coffeeSplit = 0.34;
export const reach = coffeeSplit + 0.5;
const [cx, cz] = point(reach);
export const endCurve = Array.from({ length: 49 }, (_, i) => {
  const a = angle + Math.PI / 2 - (i * Math.PI) / 48;
  return [cx + radius * Math.cos(a), cz + radius * Math.sin(a)];
});
const [x, z] = point(coffeeSplit + 0.34, -0.055);
export const coffeePose = { x, z, rotY: Math.PI - angle };
export const displayFront = [
  [start, frontZ],
  [knee, frontZ],
  point(coffeeSplit, radius),
];
export const displayBack = [
  [start, rearZ],
  [knee, rearZ],
  point(coffeeSplit, -radius),
];
export const coffeeEdge = [displayFront[2], ...endCurve, displayBack[2]];
export const perimeter = [
  [west, frontZ],
  ...displayFront,
  ...endCurve,
  ...displayBack.slice().reverse(),
  [west, rearZ],
  [west, frontZ],
];
export const pieWidth = knee - start;
export const registerX = knee - 0.23;
export const pieRows = Array.from({ length: 4 }, (_, row) =>
  Array.from({ length: 6 }, (_, column) => [
    start + (column + 0.5) * (pieWidth / 6),
    doughCentre + (1.5 - row) * 0.157,
  ]),
);
export const seatX = -1.94,
  seatZ = 1.244,
  seatYaw = Math.PI / 2;
export const benchLength = 2.25,
  seats = 2,
  pitch = benchLength / seats;
const w = Math.atan2(0.74, 3.15);
const south = Math.atan2(0.27, 0.84);
const inset = 0.59;
const near = [1.4 - inset * Math.cos(w), 3.6 - inset * Math.sin(w)];
const trim =
  ((near[1] - 3.33) * Math.cos(south) -
    (near[0] - 0.56) * Math.sin(south) +
    0.08) /
  Math.cos(w - south);
// The angled return anchors the entrance end. Extend only toward the coffee bar.
export const windowLength = 2.56;
// Keep the coffee end fixed. Share the extra entrance clearance across both gaps.
export const entranceTableShift = 0.06;

const along = trim + windowLength / 2;
export const windowBench = {
  x: near[0] + along * Math.sin(w),
  z: near[1] - along * Math.cos(w),
  rotY: -Math.PI / 2 - w,
};
export const endSlope = Math.tan(w - south);
const sideGap =
  (2.14 - cx) * Math.cos(w) +
  (0.45 - cz) * Math.sin(w) -
  0.094 -
  radius -
  0.011;
export const tipGap = Math.min(
  sideGap,
  Math.hypot(cx - 2.14, cz - 0.45) - radius - 0.094 - 0.011,
);
