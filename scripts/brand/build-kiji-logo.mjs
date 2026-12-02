// Builds the Kiji mark: the katakana キ (ki) drawn as five bars with round
// corners, turned 11 degrees to the left. The owner chose it on 2 December 2026
// in place of the cat mark.
//
//   node scripts/brand/build-kiji-logo.mjs [--out <folder>] [--no-png]
//
// --out <folder> writes each file below that folder, not into the repository.
// --no-png       keeps the PNG and ICO files of the icon pack as they are.
//
// kiji-mark-mono.svg has a tight box round the glyph (a mask in a wordmark
// sizes it); the other marks have a square box.
//
// The bars were measured on the owner's reference image, after it was turned
// upright: the units are pixels of that image, about the middle of the glyph.
// The stem holds the two strokes. The upper stroke runs right from the stem,
// and a short bar stands left of the stem across a gap. The lower stroke runs
// left from the stem, and a longer bar stands right of it across the same gap.
//
// Writes  docs/brand/kiji-mark/*.svg               the mark and the app icon
//         docs/brand/kiji-mark/icon-pack/*         favicons, app icons and PNG marks
//         foundation/ui/kiji-mark-paths.ts         the outline for KijiMark and KijiIcon
//         areas/integrations/server/control/routes/integrations/kiji-icon.ts
//                                                  the icon for the pages that the Worker serves
//         apps/portal/public/brand/favicon.*, apple-touch-icon.png
//                                                  the Portal's browser tab and home screen icons
//         apps/docs/src/public/brand/*             the same icons, and the marks for the docs
//                                                  site's logo and footer
//
// The PNG and ICO files need `sharp` (see icon-pack.mjs). If it is missing, run
// with --no-png for the other files.

import { existsSync } from "node:fs";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import prettier from "prettier";
import { writeIconPack } from "./icon-pack.mjs";

const { values: flags } = parseArgs({
  options: {
    out: { type: "string" },
    "no-png": { type: "boolean", default: false },
  },
});
const withPng = !flags["no-png"];

/* ---------- The drawing ---------- */
/** Degrees. A negative turn is to the left, against the clock. */
const TURN = -11;
/** The radius of each outer corner. */
const RADIUS = 3.5;
const STEM = { x0: -9.25, x1: 9.25, y0: -49.2, y1: 49.2 };
const UPPER = { y0: -26.1, y1: -8.7 };
const LOWER = { y0: 8.7, y1: 26.1 };
/**
 * The five bars. An arm starts at the far edge of the stem, so its square end
 * hides in the stem and the corners where they meet stay sharp.
 */
const BARS = [
  { ...STEM, round: "all" },
  { x0: STEM.x0, x1: 40, ...UPPER, round: "right" },
  { x0: -40.25, x1: -18, ...UPPER, round: "all" },
  { x0: -47, x1: STEM.x1, ...LOWER, round: "left" },
  { x0: 17.75, x1: 47.25, ...LOWER, round: "all" },
];
const COLOURS = { ink: "#000000", paper: "#FFFFFF" };

/** The tiles: a 1024 box, and the share of it that the glyph fills. */
const BOX = 1024;
const TILE_FILL = { icon: 0.6, favicon: 0.8, touch: 0.58, maskable: 0.5 };
const TILE_RADIUS = 228;

const round = (value) => Number(value.toFixed(2));
const radians = (TURN * Math.PI) / 180;
const turn = ([x, y]) => [
  x * Math.cos(radians) - y * Math.sin(radians),
  x * Math.sin(radians) + y * Math.cos(radians),
];
const point = (p) => turn(p).map(round).join(" ");

/** One bar as a closed path, clockwise, so that the bars join (nonzero fill). */
function barPath({ x0, x1, y0, y1, round: side }) {
  const left = side === "all" || side === "left" ? RADIUS : 0;
  const right = side === "all" || side === "right" ? RADIUS : 0;
  const arc = (r, to) => (r ? `A${r} ${r} 0 0 1 ${point(to)}` : "");
  return (
    `M${point([x0 + left, y0])}` +
    `L${point([x1 - right, y0])}${arc(right, [x1, y0 + right])}` +
    `L${point([x1, y1 - right])}${arc(right, [x1 - right, y1])}` +
    `L${point([x0 + left, y1])}${arc(left, [x0, y1 - left])}` +
    `L${point([x0, y0 + left])}${arc(left, [x0 + left, y0])}Z`
  );
}
const PATH = BARS.map(barPath).join("");

/** The box of the turned glyph, from points on each edge and each corner. */
const EXTENT = (() => {
  const points = BARS.flatMap(({ x0, x1, y0, y1 }) => {
    const out = [];
    for (let step = 0; step <= 64; step += 1) {
      const t = step / 64;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      out.push([x, y0], [x, y1], [x0, y], [x1, y]);
    }
    return out.map(turn);
  });
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
})();
const CENTRE = [
  (EXTENT.left + EXTENT.right) / 2,
  (EXTENT.top + EXTENT.bottom) / 2,
];
const SIZE = Math.max(EXTENT.right - EXTENT.left, EXTENT.bottom - EXTENT.top);
/** A square box round the glyph, with a margin of 4 units. */
const MARK_VIEW_BOX = [
  round(CENTRE[0] - SIZE / 2 - 4),
  round(CENTRE[1] - SIZE / 2 - 4),
  round(SIZE + 8),
  round(SIZE + 8),
].join(" ");
/** The box of the glyph alone, with a margin of 1 unit, for the mono mark. */
const TIGHT_VIEW_BOX = [
  round(EXTENT.left - 1),
  round(EXTENT.top - 1),
  round(EXTENT.right - EXTENT.left + 2),
  round(EXTENT.bottom - EXTENT.top + 2),
].join(" ");

/* ---------- SVG texts ---------- */
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const outRoot = flags.out ? path.resolve(flags.out) : root;
const logoDir = path.join(outRoot, "docs/brand/kiji-mark");
const packDir = path.join(logoDir, "icon-pack");
const uiDir = path.join(outRoot, "foundation/ui");
const portalBrandDir = path.join(outRoot, "apps/portal/public/brand");
const docsBrandDir = path.join(outRoot, "apps/docs/src/public/brand");
const workerIconFile = path.join(
  outRoot,
  "areas/integrations/server/control/routes/integrations/kiji-icon.ts",
);
if (!withPng && !existsSync(path.join(packDir, "favicon.ico")))
  throw new Error(
    `${packDir} has no PNG and ICO files to keep. Run without --no-png.`,
  );

const glyph = (fill) => `<path d="${PATH}" fill="${fill}"/>`;
const svg = (viewBox, inner) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><title>Kiji</title>${inner}</svg>\n`;
const tileTransform = (fill) =>
  `translate(${BOX / 2} ${BOX / 2}) scale(${round((fill * BOX) / SIZE)}) translate(${round(-CENTRE[0])} ${round(-CENTRE[1])})`;
const TILE_VIEW_BOX = `0 0 ${BOX} ${BOX}`;
/** The white glyph on a black tile, with no <svg> wrapper. */
const tileBody = (fill, radius = TILE_RADIUS) =>
  `<rect width="${BOX}" height="${BOX}"${radius ? ` rx="${radius}"` : ""} fill="${COLOURS.ink}"/>` +
  `<g transform="${tileTransform(fill)}">${glyph(COLOURS.paper)}</g>`;
const tile = (fill, radius) => svg(TILE_VIEW_BOX, tileBody(fill, radius));

const written = [];
async function save(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  written.push(path.relative(outRoot, file));
}

// The files of the cat mark that this mark does not make again.
for (const old of ["kiji-mark-animated.svg", "kiji-icon-animated.svg"])
  await rm(path.join(logoDir, old), { force: true });
for (const old of ["kiji-mark-mono-path.ts", "kiji-mark.css"])
  await rm(path.join(uiDir, old), { force: true });

const sources = {
  mark: svg(MARK_VIEW_BOX, glyph(COLOURS.ink)),
  icon: tile(TILE_FILL.icon),
  favicon: tile(TILE_FILL.favicon),
  touch: tile(TILE_FILL.touch, 0),
  maskable: tile(TILE_FILL.maskable, 0),
};
await save(path.join(logoDir, "kiji-mark.svg"), sources.mark);
await save(
  path.join(logoDir, "kiji-mark-on-dark.svg"),
  svg(MARK_VIEW_BOX, glyph(COLOURS.paper)),
);
await save(
  path.join(logoDir, "kiji-mark-mono.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Kiji" viewBox="${TIGHT_VIEW_BOX}">` +
    `<path fill="currentColor" d="${PATH}"/></svg>\n`,
);
await save(path.join(logoDir, "kiji-icon.svg"), sources.icon);

/* ---------- Icon pack ---------- */
if (withPng) await rm(packDir, { recursive: true, force: true });
await writeIconPack({
  packDir,
  name: "Kiji",
  sources,
  ground: COLOURS.ink,
  box: BOX,
  save,
  withPng,
});

/* ---------- Site files ---------- */
// The Portal and the docs site serve their own copies from their public
// folders. The docs site shows the black mark on its light theme and the
// white mark on its dark theme.
const tabIcons = ["favicon.svg", "favicon.ico", "apple-touch-icon.png"].map(
  (file) => path.join(packDir, file),
);
await rm(path.join(docsBrandDir, "kiji-icon.svg"), { force: true });
const siteCopies = [
  { dir: portalBrandDir, files: tabIcons },
  {
    dir: docsBrandDir,
    files: [
      ...tabIcons,
      path.join(logoDir, "kiji-mark.svg"),
      path.join(logoDir, "kiji-mark-on-dark.svg"),
    ],
  },
];
for (const { dir, files } of siteCopies) {
  await mkdir(dir, { recursive: true });
  for (const file of files) {
    const target = path.join(dir, path.basename(file));
    await copyFile(file, target);
    written.push(path.relative(outRoot, target));
  }
}

/* ---------- Portal component data ---------- */
const generated =
  "Generated by scripts/brand/build-kiji-logo.mjs. Do not edit: change the script, then run it.";
const data = `// ${generated}

/** The Kiji mark: the outline of the turned キ, and its icon tile. */
export const KIJI_MARK = ${JSON.stringify(
  {
    markViewBox: MARK_VIEW_BOX,
    iconViewBox: TILE_VIEW_BOX,
    iconTransform: tileTransform(TILE_FILL.icon),
    iconRadius: TILE_RADIUS,
    box: BOX,
    colours: COLOURS,
    path: PATH,
  },
  null,
  2,
)} as const;
`;
const options =
  (await prettier.resolveConfig(path.join(uiDir, "kiji-mark.tsx"))) ?? {};
await save(
  path.join(uiDir, "kiji-mark-paths.ts"),
  await prettier.format(data, { ...options, parser: "typescript" }),
);

/* ---------- Worker pages ---------- */
// The Worker imports no Portal code, so its static pages get their own copy.
// The black tile reads on a light page and on a dark page.
const workerIcon = `// ${generated}

/** The Kiji icon: the white mark on its black tile, for a page that the Worker serves. */
export const KIJI_ICON = ${JSON.stringify(
  { viewBox: TILE_VIEW_BOX, body: tileBody(TILE_FILL.icon) },
  null,
  2,
)} as const;
`;
await save(
  workerIconFile,
  await prettier.format(workerIcon, {
    ...((await prettier.resolveConfig(workerIconFile)) ?? {}),
    parser: "typescript",
  }),
);

console.log(written.join("\n"));
