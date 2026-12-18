// The drawing is 230 pixels per metre. Remove hand-drawn jitter with one
// straight datum on each side and align the end cuts to the actual walls.
export type Point = [number, number];
type Sections = [Point[], Point[], Point[]];
export function along(a: Point, b: Point, t: number): Point {
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}
function onCoffeeWall(a: Point, b: Point) {
  const slope = (2.14 - 2.52) / 1.63;
  const xAtZero = 2.52 + slope * 1.18 - 0.08 * Math.hypot(1, slope);
  const t =
    (xAtZero + slope * a[1] - a[0]) / (b[0] - a[0] - slope * (b[1] - a[1]));
  return along(a, b, t);
}
// Align the tile face with the entrance lining. Both walls carry
// the same 11 mm finish beyond the inside plane of the recess.
const guestX = -1.05 + 0.08;
const staffX = guestX - 0.07;
const entry: Point = [guestX, 2.47 - 0.08];
const rearStart: Point = [staffX, entry[1]];
const shoulder: Point = [guestX, 0.822];
const base: Point = [staffX, shoulder[1]];
const corner: Point = [-0.25, 0.175];
const knee: Point = [0.405, -0.13];
const peak: Point = [0.445, -0.785];
const back: Point = [staffX, -0.166];
const end = onCoffeeWall(knee, [2.03, 0.197]);
const backEnd = onCoffeeWall(peak, [2.15, -0.443]);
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
const run = Math.atan2(end[1] - knee[1], end[0] - knee[0]);
// Distances along the drinks counter are measured from the checkout corner.
function barPoint(distance: number, depth: number): Point {
  return [
    knee[0] + distance * Math.cos(run) + depth * Math.sin(run),
    knee[1] + distance * Math.sin(run) - depth * Math.cos(run),
  ];
}
const fridgeCentre = barPoint(1.09, 0.316);
export const fridge = {
  id: "portion",
  x: fridgeCentre[0],
  z: fridgeCentre[1],
  rotY: Math.PI - run,
} as const;
const extensionEnd = barPoint(0.46, 0);
const extensionBack = barPoint(0.46, 0.65);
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
