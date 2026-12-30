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

const BOX = 1024;
const TILE_FILL = { icon: 0.5, favicon: 0.62, touch: 0.5, maskable: 0.44 };
const TILE_RADIUS = 224;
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
const MARK_VIEW_BOX = [
  round(CENTRE[0] - SIZE * (0.5 + MARK_MARGIN)),
  round(CENTRE[1] - SIZE * (0.5 + MARK_MARGIN)),
  round(SIZE * (1 + 2 * MARK_MARGIN)),
  round(SIZE * (1 + 2 * MARK_MARGIN)),
].join(" ");
const TIGHT_VIEW_BOX = [
  round(EXTENT.left),
  round(EXTENT.top),
  round(EXTENT.right - EXTENT.left),
  round(EXTENT.bottom - EXTENT.top),
].join(" ");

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
  "foundation/control/worker/card-page/kiji-icon.ts",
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
