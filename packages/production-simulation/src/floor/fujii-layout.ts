// The drawing is 230 pixels per metre. Remove hand-drawn jitter with one
// straight datum on each side and align the end cuts to the actual walls.
export type Point = [number, number];
type Sections = [Point[], Point[], Point[]];
export function along(a: Point, b: Point, t: number): Point {
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}
export const coffeeWall = {
  id: "wall-east-ne-solid",
  x0: 2.52,
  z0: -1.18,
  x1: 2.14,
  z1: 0.45,
  thickness: 0.16,
  height: 1.15,
  exterior: true,
} as const;
const wallDX = coffeeWall.x1 - coffeeWall.x0;
const wallDZ = coffeeWall.z1 - coffeeWall.z0;
// Project each long edge of the bar onto the finished face of the wall.
const run = Math.atan2(-wallDX, wallDZ);
function onCoffeeWall([x, z]: Point): Point {
  const nx = Math.cos(run);
  const nz = Math.sin(run);
  const length =
    (coffeeWall.x0 - x) * nx +
    (coffeeWall.z0 - z) * nz -
    coffeeWall.thickness / 2;
  return [x + nx * length, z + nz * length];
}
// Align the tile face with the entrance lining. Both walls carry
// the same 11 mm finish beyond the inside plane of the recess.
const guestX = -1.05 + 0.08;
const staffX = guestX - 0.07;
const entry: Point = [guestX, 2.47 - 0.08];
const rearStart: Point = [staffX, entry[1]];
const shoulder: Point = [staffX + 0.39, 0.822];
const base: Point = [staffX, shoulder[1]];
const corner: Point = [-0.42, 0.175];
const knee: Point = [0.405, -0.13];
// The back edges meet on the angle bisector so the glass top stays
// 600 mm deep through the transition from checkout to drinks.
const depth = 0.6;
const checkoutRun = Math.atan2(knee[1] - corner[1], knee[0] - corner[0]);
const peak = barPoint(-depth * Math.tan((run - checkoutRun) / 2), depth);
const back: Point = [
  staffX,
  peak[1] + (staffX - peak[0]) * Math.tan(checkoutRun),
];
const end = onCoffeeWall(knee);
const backEnd = onCoffeeWall(peak);
export const points = {
  entry,
  rearStart,
  base,
  shoulder,
  corner,
  knee,
  end,
  backEnd,
  peak,
  back,
};
export const counterPose = {
  id: "pack",
  x: 0.92,
  z: -0.38,
  rotY: Math.PI,
} as const;
// Circular fillets with tangency at both ends. Only the two changes of
// direction between display, register and drinks station get a radius.
const radius = 0.18;
function fillet(a: Point, b: Point, c: Point): Point[] {
  const incoming = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const outgoing = Math.atan2(c[1] - b[1], c[0] - b[0]);
  const turn = outgoing - incoming;
  const trim = radius * Math.tan(turn / 2);
  const cx = b[0] - trim * Math.cos(incoming) - radius * Math.sin(incoming);
  const cz = b[1] - trim * Math.sin(incoming) + radius * Math.cos(incoming);
  return Array.from({ length: 33 }, (_, i) => {
    const angle = incoming + (turn * i) / 32;
    return [cx + radius * Math.sin(angle), cz - radius * Math.cos(angle)];
  });
}
function straight(a: Point, b: Point) {
  const n = Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 0.02);
  return Array.from({ length: n + 1 }, (_, i) => along(a, b, i / n));
}
function join(...spans: Point[][]) {
  return spans.flatMap((span, i) => (i ? span.slice(1) : span));
}
function sections(a: Point, b: Point, c: Point, d: Point): Sections {
  const first = fillet(a, b, c);
  const second = fillet(b, c, d);
  return [
    join(straight(a, first[0]!), first.slice(0, 17)),
    join(
      first.slice(16),
      straight(first.at(-1)!, second[0]!),
      second.slice(0, 17),
    ),
    join(second.slice(16), straight(second.at(-1)!, d)),
  ];
}
export const fronts = sections(shoulder, corner, knee, end);
export const backs = sections(base, back, peak, backEnd);

// Distances along the drinks counter are measured from the checkout corner.
function barPoint(distance: number, depth: number): Point {
  return [
    knee[0] + distance * Math.cos(run) + depth * Math.sin(run),
    knee[1] + distance * Math.sin(run) - depth * Math.cos(run),
  ];
}
// The counter tile projects 11 mm beyond the glass. Start the bench
// there and follow the window toward the entrance.
// Intersect the bench centre line with the inside of the 160 mm front wall.
const benchStart = barPoint(1.227, -0.011);
const frontWallAngle = Math.atan2(0.27, 0.84);
const distanceToWall =
  (3.33 - benchStart[1]) * Math.cos(frontWallAngle) +
  (benchStart[0] - 0.56) * Math.sin(frontWallAngle) -
  0.08;
export const benchEndSlope = Math.tan(run - frontWallAngle);
export const benchLength = distanceToWall / Math.cos(run - frontWallAngle);
export const seatPitch = benchLength / 3;
export const seatOffsets = [-seatPitch, 0, seatPitch] as const;
const benchCentre = barPoint(1.227, -0.011 - benchLength / 2);
export const benchPose = {
  id: "decor-bench",
  x: benchCentre[0],
  z: benchCentre[1],
  rotY: -Math.PI / 2 - run,
} as const;
const fridgeCentre = barPoint(1.09, 0.316);
export const fridge = {
  id: "portion",
  x: fridgeCentre[0],
  z: fridgeCentre[1],
  rotY: Math.PI - run,
} as const;
const extensionEnd = barPoint(0.46, 0);
const extensionBack = barPoint(0.46, depth);
function extendDisplay(path: Sections, cut: Point) {
  const index = path[2].findIndex((p) => p[0] >= cut[0]);
  path[1].push(...path[2].slice(1, index), cut);
  path[2] = [cut, ...path[2].slice(index)];
}
extendDisplay(fronts, extensionEnd);
extendDisplay(backs, extensionBack);
export const zones = [
  [entry, shoulder, base, rearStart],
  ...fronts.map((edge, i) => [...edge, ...backs[i]!.slice().reverse()]),
];
function simplify(paths: Sections) {
  return join(...paths).filter(
    (p, i, path) => i % 4 === 0 || i === path.length - 1,
  );
}
const limits: Point[] = [
  entry,
  ...simplify(fronts),
  ...simplify(backs).reverse(),
  rearStart,
  entry,
];
export const walls = limits.slice(1).map(([x1, z1], i) => ({
  id: "glass-oven-" + i,
  x0: limits[i]![0],
  z0: limits[i]![1],
  x1,
  z1,
  thickness: 0.024,
  height: i === 0 || i >= limits.length - 3 ? 2.65 : 1.19,
  exterior: false,
}));
