// Builds the Kiji mark: the katakana キ (ki) of the Kiji logo pack, three
// shapes with sharp corners that lean to the left. The owner chose the first
// キ mark on 2 December 2026 in place of the cat mark, and the logo pack
// replaced its drawing on 3 December 2026.
//
//   node scripts/brand/build-kiji-logo.mjs [--out <folder>] [--no-png]
//
// --out <folder> writes each file below that folder, not into the repository.
// --no-png       keeps the PNG and ICO files of the icon pack as they are.
//
// kiji-mark-mono.svg has a tight box round the glyph (a mask in a wordmark
// sizes it); the other marks have a square box.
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
/**
 * The three shapes of the logo pack (mark/svg/kiji-mark-mono.svg), as corner
 * points in the units of the pack. The first shape is the stem with the right
 * half of the upper stroke and the left half of the lower stroke. The second
 * is the short bar left of the stem, and the third is the bar right of it.
 */
const SHAPES = [
  [
    [24.953, 10.5],
    [31.953, 10.5],
    [33.659, 20.843],
    [50, 18.31],
    [50, 24.91],
    [34.721, 27.278],
    [39.047, 53.5],
    [32.047, 53.5],
    [30.309, 42.962],
    [10.8, 45.986],
    [10.8, 39.386],
    [29.247, 36.527],
  ],
  [
    [14, 23.89],
    [23.128, 22.475],
    [24.19, 28.911],
    [14, 30.49],
  ],
  [
    [39.778, 34.894],
    [53.2, 32.814],
    [53.2, 39.414],
    [40.839, 41.33],
  ],
];
const COLOURS = { ink: "#000000", paper: "#FFFFFF" };

/** The tiles: a 1024 box, and the share of it that the glyph fills. */
const BOX = 1024;
/** The pack fills half of its tile. A browser tab is small, so its mark is larger. */
const TILE_FILL = { icon: 0.5, favicon: 0.62, touch: 0.5, maskable: 0.44 };
const TILE_RADIUS = 224;
/** The margin round the glyph in the square mark, as a share of the glyph. */
const MARK_MARGIN = 0.04;

const round = (value) => Number(value.toFixed(3));
const PATH = SHAPES.map(
  (shape) => `M${shape.map((p) => p.join(" ")).join("L")}Z`,
).join("");

const EXTENT = (() => {
  const xs = SHAPES.flat().map(([x]) => x);
  const ys = SHAPES.flat().map(([, y]) => y);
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
/** A square box round the glyph. */
const MARK_VIEW_BOX = [
  round(CENTRE[0] - SIZE * (0.5 + MARK_MARGIN)),
  round(CENTRE[1] - SIZE * (0.5 + MARK_MARGIN)),
  round(SIZE * (1 + 2 * MARK_MARGIN)),
  round(SIZE * (1 + 2 * MARK_MARGIN)),
].join(" ");
/** The box of the glyph alone, for the mono mark. */
const TIGHT_VIEW_BOX = [
  round(EXTENT.left),
  round(EXTENT.top),
  round(EXTENT.right - EXTENT.left),
  round(EXTENT.bottom - EXTENT.top),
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
