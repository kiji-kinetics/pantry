export const rearZ = -1.51,
  frontZ = -0.85,
  west = -2.43;
export const benchStart = frontZ + 0.0105,
  benchEnd = 2.36;
export const benchLength = benchEnd - benchStart;
export const pitch = benchLength / 3;
export const benchCentre = (benchStart + benchEnd) / 2;
export const counterX = -1.265,
  counterZ = (rearZ + frontZ) / 2;
export const left = -0.1,
  workEdge = left + 0.8;
export const caseEnd = -0.09;
export const gateWidth = 0.745;
export const doughLength = 1.2;
export const doughCentre = caseEnd + gateWidth + doughLength / 2;
export const hobStart = doughCentre + doughLength / 2;
export const hobWidth = 0.42;
export const ovenZ = 2.72;
const shift = 0.1 * Math.SQRT2;
const turn = 0.555 + shift;
export const bend = [
  [left - turn, frontZ],
  [left, frontZ + turn],
];
// The glass, support and lift-up top share a single 45-degree line in plan.
// Increase shelf depth perpendicular to the diagonal, keeping the guest aisle fixed.
const extraDepth = 0.12;
export const bevel = 0.1 + shift - extraDepth * Math.SQRT2;
export const jointGap = 0.004;
export const supportBack = bend[1][1];
const diagonal = workEdge - bevel - (caseEnd + jointGap);
export const back = [
  [diagonal + caseEnd, caseEnd],
  [diagonal + rearZ, rearZ],
];
export const supportTip = [diagonal + supportBack, supportBack];
export const guest = [[left, 3.16], bend[1], bend[0], [west, frontZ]];
export const perimeter = [
  ...guest,
  [west, rearZ],
  ...back.slice().reverse(),
  [workEdge, caseEnd + jointGap + bevel],
  [workEdge, hobStart + hobWidth],
  [0.76, ovenZ - 0.42],
  [0.76, ovenZ + 0.42],
  [left, 3.16],
];

export const sinkCorner = {
  id: "prep-sink",
  x: 1.728,
  z: -1.017,
  rotY: -Math.atan2(0.46, 1.36),
};

// Orient the basin parallel to the right wall, just clear of the double sink.
const wallAngle = Math.atan2(0.38, 1.63);
const basinZ = -0.344;
const basinX =
  2.52 -
  (basinZ + 1.18) * Math.tan(wallAngle) -
  (0.08 + 0.02 + 0.15) / Math.cos(wallAngle);
export const basinHome = {
  id: "hand-basin",
  x: basinX,
  z: basinZ,
  rotY: -Math.PI / 2 - wallAngle,
};
