// Builds the Purin cat mark from its traced curves.
//
//   node scripts/brand/build-purin-logo.mjs [--mark cat] [--out <folder>] [--no-png]
//
// --mark cat     leaves the pudding out (Plan 100, decision N4). The brand files
//                go to docs/brand/kiji-mark, so the folder of the mark with the
//                pudding stays. This build also writes the mono mark.
// --out <folder> writes each file below that folder, not into the repository.
//
// Reads   docs/brand/purin-logo/paths.json   (from scripts/brand/trace-purin-logo.py)
// Writes  docs/brand/purin-logo/*.svg                  the mark and the app icon, static and animated
//         docs/brand/purin-logo/icon-pack/*            favicons, app icons and PNG marks
//         foundation/ui/purin-mark-paths.ts       the curves for the PurinMark component
//         foundation/ui/purin-mark.css            the motion for the PurinMark component
//         areas/integrations/server/control/routes/integrations/purin-icon.ts
//                                                      the icon for the pages that the Worker serves
//         apps/portal/public/brand/favicon.*, apple-touch-icon.png
//                                                      the Portal's browser tab and home screen icons
//         apps/docs/src/public/brand/*                 the same icons, and the mark and the icon
//                                                      for the docs site's logo and footer
//         with --mark cat: foundation/ui/purin-mark-mono-path.ts, the cat in one colour
//                                                      (trace-purin-wordmark.py makes the mono
//                                                      mark with the pudding)
//
// The PNG and ICO files need `sharp` (see icon-pack.mjs). If it is missing, run
// with --no-png for the other files; the PNG and ICO files in the icon pack
// then stay as they are.

import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import prettier from "prettier";
import { writeIconPack } from "./icon-pack.mjs";

const { values: flags } = parseArgs({
  options: {
    mark: { type: "string", default: "cat-and-pudding" },
    out: { type: "string" },
    "no-png": { type: "boolean", default: false },
  },
});
const withPng = !flags["no-png"];
const round = (value, digits = 3) => Number(value.toFixed(digits));

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const traced = JSON.parse(
  await readFile(path.join(root, "docs/brand/purin-logo/paths.json"), "utf8"),
);

const BOX = 1024;
const CAT_PIVOT = traced.catPivot; // the middle of the cat's bottom edge
const PUDDING_PIVOT = traced.puddingPivot; // the bottom of the pudding
const [LEFT, TOP, RIGHT, PUDDING_FOOT] = traced.bbox;
const CENTRE_X = Math.round((LEFT + RIGHT) / 2);

/**
 * The marks. `folder` gets the brand files, `centre` is the point of the
 * drawing that stands in the middle of a box, and `grow` is the size of the
 * cat against the cat that has a pudding.
 */
const MARKS = {
  "cat-and-pudding": {
    folder: "docs/brand/purin-logo",
    pudding: true,
    centre: [CENTRE_X, Math.round((TOP + PUDDING_FOOT) / 2)],
    grow: 1,
    viewBox: "67 97 860 860",
  },
  // The cat alone is shorter than the pair, so it is drawn larger: between the
  // same height as the pair (1.16) and the same area (1.07). It is wide at its
  // foot, so it stands a little above the middle of its box.
  cat: {
    folder: "docs/brand/kiji-mark",
    pudding: false,
    centre: [CENTRE_X, Math.round((TOP + CAT_PIVOT[1]) / 2) + 12],
    grow: 1.11,
    viewBox: "110 102 774 774",
  },
};
const MARK = MARKS[flags.mark];
if (!MARK)
  throw new Error(
    `No mark "${flags.mark}". The marks: ${Object.keys(MARKS).join(", ")}.`,
  );

const outRoot = flags.out ? path.resolve(flags.out) : root;
const logoDir = path.join(outRoot, MARK.folder);
const packDir = path.join(logoDir, "icon-pack");
const uiDir = path.join(outRoot, "foundation/ui");
const portalBrandDir = path.join(outRoot, "apps/portal/public/brand");
const docsBrandDir = path.join(outRoot, "apps/docs/src/public/brand");
const workerIconFile = path.join(
  outRoot,
  "areas/integrations/server/control/routes/integrations/purin-icon.ts",
);
if (!withPng && !existsSync(path.join(packDir, "favicon.ico")))
  throw new Error(
    `${packDir} has no PNG and ICO files to keep. Run without --no-png.`,
  );

// The cat alone has empty pudding curves, so the PurinMark component draws no
// pudding and cuts no gap.
const PATHS = {
  cat: traced.cat,
  face: traced.face.join(""),
  pudding: MARK.pudding ? traced.pudding : "",
  caramel: MARK.pudding ? traced.caramel.join("") : "",
  gap: MARK.pudding ? traced.gap : "",
};
const COLOURS = {
  cat: "#301D17",
  cream: "#FBF0DC",
  custard: "#F0B141",
  caramel: "#B54D1F",
};
// Where each ear meets the head. An ear is the part of the cat over `cut`, at
// one side of `left` or `right`; it leans about the line `base`.
const EARS = traced.ears;
// How large the mark is on a tile. A favicon is small, so its mark is larger.
// A maskable icon keeps the mark inside the middle 80%.
const TILE_SCALE = { icon: 0.9, favicon: 1.12, touch: 0.88, maskable: 0.78 };
const TILE_RADIUS = 228;

const SWAY = { period: 4.8, lean: 2.6, tilt: 0.5 };
const JIGGLE = {
  lean: 5,
  hz: 2.4,
  fade: 0.55,
  squash: 0.05,
  squashHz: 3.1,
  squashFade: 0.35,
};
// One ear flicks, then the other, one time in two sways. An ear leans away
// from the head about its base, and springs back.
const FLICK = {
  period: 2 * SWAY.period,
  start: 3.8, // seconds into the loop: the pudding is almost at rest
  gap: 0.55, // seconds from the left ear to the right ear
  // [seconds after the start, lean in degrees, height]
  steps: [
    [0.098, 17, 0.9],
    [0.224, -6, 1.02],
    [0.336, 3, 1],
  ],
  end: 0.448,
};

/** One burst of jelly wobble at `t` seconds: a lean and a squash that both fade. */
function wobble(t, direction) {
  const lean =
    direction *
    JIGGLE.lean *
    Math.exp(-t / JIGGLE.fade) *
    Math.sin(2 * Math.PI * JIGGLE.hz * t);
  const squash =
    JIGGLE.squash *
    Math.exp(-t / JIGGLE.squashFade) *
    Math.sin(2 * Math.PI * JIGGLE.squashHz * t);
  return `skewX(${round(lean, 2)}deg) scale(${round(1 + 0.6 * squash)},${round(1 - squash)})`;
}

/**
 * The flick of one ear. `out` is 1 for the left ear and -1 for the right ear,
 * so each ear leans away from the head. A lean keeps the base line of the ear
 * in its place, so the ear stays joined to the head.
 */
function flick(name, start, out) {
  const at = (seconds) =>
    `${round(((start + seconds) / FLICK.period) * 100, 2)}%`;
  const steps = FLICK.steps
    .map(
      ([seconds, lean, height]) =>
        `${at(seconds)}{transform:skewX(${out * lean}deg) scaleY(${height})}`,
    )
    .join("");
  return (
    `@keyframes ${name}{0%,${at(0)}{transform:none}${steps}` +
    `${at(FLICK.end)},100%{transform:none}}`
  );
}

/** The pudding wobbles each time the cat turns round: two bursts in one sway. */
function jiggleKeyframes(name) {
  const half = SWAY.period / 2;
  const steps = 24;
  let jiggle = "";
  for (let burst = 0; burst < 2; burst += 1) {
    for (let step = 0; step < steps; step += 1) {
      const t = (step * half) / steps;
      const percent = round(((burst * half + t) / SWAY.period) * 100, 2);
      jiggle += `${percent}%{transform:${wobble(t, burst ? -1 : 1)}}`;
    }
  }
  jiggle += `100%{transform:${wobble(0, 1)}}`;
  return `@keyframes ${name}-jiggle{${jiggle}}`;
}

function keyframes(name) {
  return (
    `@keyframes ${name}-sway{0%,100%{transform:skewX(${SWAY.lean}deg) rotate(${-SWAY.tilt}deg)}` +
    `50%{transform:skewX(${-SWAY.lean}deg) rotate(${SWAY.tilt}deg)}}` +
    (MARK.pudding ? jiggleKeyframes(name) : "") +
    flick(`${name}-flick-left`, FLICK.start, 1) +
    flick(`${name}-flick-right`, FLICK.start + FLICK.gap, -1)
  );
}

/** The groups that move: the keyframes, the seconds and the timing of each one. */
const MOTION = {
  cat: ["sway", SWAY.period, "ease-in-out"],
  ...(MARK.pudding && { pudding: ["jiggle", SWAY.period, "linear"] }),
  "ear-left": ["flick-left", FLICK.period, "linear"],
  "ear-right": ["flick-right", FLICK.period, "linear"],
};
const MOVING = Object.keys(MOTION);
const animation = (name, part) => {
  const [frames, seconds, timing] = MOTION[part];
  return `${name}-${frames} ${seconds}s ${timing} infinite`;
};

/** A group that turns about `pivot`. It needs no transform-origin in user units. */
const about = (pivot, className, inner) =>
  `<g transform="translate(${pivot[0]} ${pivot[1]})"><g class="${className}">` +
  `<g transform="translate(${-pivot[0]} ${-pivot[1]})">${inner}</g></g></g>`;

/**
 * The clip shapes that divide the cat into its body and its two ears. The
 * shapes reach past the box, because a lean moves an ear.
 */
const EAR_CLIPS = (() => {
  const far = 2 * BOX;
  const sheet = `M${-far} ${-far}H${far}V${far}H${-far}Z`;
  return {
    body: `${sheet}M${-far} ${-far}H${EARS.left}V${EARS.cut}H${-far}ZM${EARS.right} ${-far}H${far}V${EARS.cut}H${EARS.right}Z`,
    left: `M${-far} ${-far}H${EARS.left}V${EARS.base}H${-far}Z`,
    right: `M${EARS.right} ${-far}H${far}V${EARS.base}H${EARS.right}Z`,
  };
})();

/** The drawing with no <svg> wrapper. `id` keeps the mask and clip names apart. */
function artwork(id, animated) {
  const pudding = (inner) =>
    animated ? about(PUDDING_PIVOT, `${id}-pudding`, inner) : inner;
  // The cat that moves is one shape that is drawn three times: the body, and
  // each ear in a group that leans about the base of the ear.
  const part = (name) =>
    `<use href="#${id}-shape" clip-path="url(#${id}-clip-${name})"/>`;
  const ear = (side) =>
    about([EARS[side], EARS.base], `${id}-ear-${side}`, part(side));
  const cat =
    (animated
      ? `<g fill="${COLOURS.cat}">${part("body")}${ear("left")}${ear("right")}</g>`
      : `<path d="${PATHS.cat}" fill="${COLOURS.cat}"/>`) +
    `<path d="${PATHS.face}" fill="${COLOURS.cream}"/>`;
  const style = animated
    ? `<style>` +
      MOVING.map(
        (part) =>
          `.${id}-${part}{transform-origin:0 0;animation:${animation(id, part)}}`,
      ).join("") +
      keyframes(id) +
      `@media (prefers-reduced-motion:reduce){${MOVING.map((part) => `.${id}-${part}`).join(",")}{animation:none}}</style>`
    : "";
  const earDefs = animated
    ? `<path id="${id}-shape" d="${PATHS.cat}"/>` +
      `<clipPath id="${id}-clip-body"><path clip-rule="evenodd" d="${EAR_CLIPS.body}"/></clipPath>` +
      `<clipPath id="${id}-clip-left"><path d="${EAR_CLIPS.left}"/></clipPath>` +
      `<clipPath id="${id}-clip-right"><path d="${EAR_CLIPS.right}"/></clipPath>`
    : "";
  const catGroup = animated ? about(CAT_PIVOT, `${id}-cat`, cat) : cat;
  if (!MARK.pudding)
    return style + (earDefs && `<defs>${earDefs}</defs>`) + catGroup;
  return (
    style +
    // The cream gap round the pudding is a cut-out in the cat, so the ground shows through.
    `<defs><mask id="${id}-gap" maskUnits="userSpaceOnUse" x="0" y="0" width="${BOX}" height="${BOX}">` +
    `<rect width="${BOX}" height="${BOX}" fill="#fff"/>${pudding(`<path d="${PATHS.gap}" fill="#000"/>`)}</mask>` +
    `<clipPath id="${id}-rim"><path d="${PATHS.pudding}"/></clipPath>${earDefs}</defs>` +
    `<g mask="url(#${id}-gap)">${catGroup}</g>` +
    pudding(
      `<path d="${PATHS.pudding}" fill="${COLOURS.custard}"/>` +
        `<path d="${PATHS.caramel}" fill="${COLOURS.caramel}" fill-rule="evenodd" clip-path="url(#${id}-rim)"/>`,
    )
  );
}

const svg = (viewBox, inner) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><title>Purin</title>${inner}</svg>\n`;
const tileTransform = (scale) =>
  `translate(${BOX / 2} ${BOX / 2}) scale(${round(scale * MARK.grow)}) translate(${-MARK.centre[0]} ${-MARK.centre[1]})`;
const mark = (id, animated = false) => svg(MARK.viewBox, artwork(id, animated));
const TILE_VIEW_BOX = `0 0 ${BOX} ${BOX}`;
/** The tile and the mark with no <svg> wrapper. */
const tileBody = (id, scale, { radius = TILE_RADIUS, animated = false } = {}) =>
  `<rect width="${BOX}" height="${BOX}"${radius ? ` rx="${radius}"` : ""} fill="${COLOURS.cream}"/>` +
  `<g transform="${tileTransform(scale)}">${artwork(id, animated)}</g>`;
/** The mark on a cream tile. `radius` 0 gives a full square for the systems that cut their own shape. */
const tile = (id, scale, options) =>
  svg(TILE_VIEW_BOX, tileBody(id, scale, options));

const written = [];
async function save(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  written.push(path.relative(outRoot, file));
}

/* ---------- SVG files ---------- */
const sources = {
  mark: mark("purin"),
  icon: tile("purin", TILE_SCALE.icon),
  favicon: tile("purin", TILE_SCALE.favicon),
  touch: tile("purin", TILE_SCALE.touch, { radius: 0 }),
  maskable: tile("purin", TILE_SCALE.maskable, { radius: 0 }),
};
await save(path.join(logoDir, "purin-mark.svg"), sources.mark);
await save(
  path.join(logoDir, "purin-mark-animated.svg"),
  mark("purin-live", true),
);
await save(path.join(logoDir, "purin-icon.svg"), sources.icon);
await save(
  path.join(logoDir, "purin-icon-animated.svg"),
  tile("purin-live", TILE_SCALE.icon, { animated: true }),
);

/* ---------- icon pack ---------- */
// Without `sharp` the PNG and ICO files cannot be made again, so they stay.
if (withPng) await rm(packDir, { recursive: true, force: true });
await writeIconPack({
  packDir,
  name: "Purin",
  sources,
  ground: COLOURS.cream,
  box: BOX,
  save,
  withPng,
});

/* ---------- Site files ---------- */
// The Portal and the docs site serve their own copies from their public
// folders. Without `sharp` the PNG and ICO files in the pack stay, so the
// copies still work. The docs site shows the mark on a light theme and the
// icon on a dark theme.
const tabIcons = ["favicon.svg", "favicon.ico", "apple-touch-icon.png"].map(
  (file) => path.join(packDir, file),
);
const siteCopies = [
  { dir: portalBrandDir, files: tabIcons },
  {
    dir: docsBrandDir,
    files: [
      ...tabIcons,
      path.join(logoDir, "purin-mark.svg"),
      path.join(logoDir, "purin-icon.svg"),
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
  "Generated by scripts/brand/build-purin-logo.mjs. Do not edit: change the script, then run it" +
  (MARK.pudding ? "." : ` with --mark ${flags.mark}.`);
const data = `// ${generated}

/** The traced curves of the Purin cat mark, in a 1024 box. */
export const PURIN_MARK = ${JSON.stringify(
  {
    markViewBox: MARK.viewBox,
    iconViewBox: `0 0 ${BOX} ${BOX}`,
    iconTransform: tileTransform(TILE_SCALE.icon),
    iconRadius: TILE_RADIUS,
    box: BOX,
    catPivot: CAT_PIVOT,
    puddingPivot: PUDDING_PIVOT,
    ears: EARS,
    earClips: EAR_CLIPS,
    colours: COLOURS,
    paths: PATHS,
  },
  null,
  2,
)} as const;
`;
const partClass = (part) => `.purin-mark-${part}`;
const movingClass = (part) => `.purin-mark[data-animated] ${partClass(part)}`;
const notes = {
  cat: MARK.pudding
    ? "The cat sways. Each time it turns round, the pudding jiggles."
    : "The cat sways.",
  "ear-left": "One ear flicks, then the other, one time in two sways.",
};
const movingRule = (part) =>
  (notes[part] ? `/* ${notes[part]} */\n` : "") +
  `${movingClass(part)} { animation: ${animation("purin-mark", part)}; }`;
const css = `/* ${generated} */

${MOVING.map(partClass).join(", ")} { transform-origin: 0 0; }

${MOVING.map(movingRule).join("\n\n")}

${keyframes("purin-mark")}

@media (prefers-reduced-motion: reduce) {
  ${MOVING.map(movingClass).join(", ")} { animation: none; }
}
`;
const options =
  (await prettier.resolveConfig(path.join(uiDir, "purin-mark.css"))) ?? {};
await save(
  path.join(uiDir, "purin-mark-paths.ts"),
  await prettier.format(data, { ...options, parser: "typescript" }),
);
await save(
  path.join(uiDir, "purin-mark.css"),
  await prettier.format(css, { ...options, parser: "css" }),
);

/* ---------- Mono mark ---------- */
// The cat in one colour: the face is open. The mono mark with the pudding is a
// trace of its own (trace-purin-wordmark.py), so this script leaves it alone.
if (!MARK.pudding) {
  const margin = 12;
  const box = [
    Math.round(LEFT - margin),
    Math.round(TOP - margin),
    Math.round(RIGHT - LEFT + 2 * margin),
    Math.round(CAT_PIVOT[1] - TOP + 2 * margin),
  ];
  const mono = { viewBox: box.join(" "), path: PATHS.cat + PATHS.face };
  await save(
    path.join(logoDir, "purin-mark-mono.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Purin" width="${box[2]}" height="${box[3]}" viewBox="${mono.viewBox}">` +
      `<path fill="currentColor" fill-rule="evenodd" d="${mono.path}"/></svg>\n`,
  );
  await save(
    path.join(uiDir, "purin-mark-mono-path.ts"),
    await prettier.format(
      `// ${generated}\nexport const PURIN_MARK_MONO = ${JSON.stringify(mono)} as const;\n`,
      { ...options, parser: "typescript" },
    ),
  );
}

/* ---------- Worker pages ---------- */
// The Worker imports no Portal code, so its static pages get their own copy.
// The tile carries its cream ground, so the icon reads on a light page and
// on a dark page.
const workerIcon = `// ${generated}

/** The Purin icon: the cat mark on its cream tile, for a page that the Worker serves. */
export const PURIN_ICON = ${JSON.stringify(
  { viewBox: TILE_VIEW_BOX, body: tileBody("purin", TILE_SCALE.icon) },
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
