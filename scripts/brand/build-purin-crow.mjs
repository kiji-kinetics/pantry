import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeIconPack } from "./icon-pack.mjs";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const logoDir = path.join(root, "docs/brand/purin-crow");
const packDir = path.join(logoDir, "icon-pack");
const withPng = !process.argv.includes("--no-png");

const traced = JSON.parse(
  await readFile(path.join(logoDir, "paths.json"), "utf8"),
);
const COLOURS = {
  ink: "#301D17",
  beak: "#5E4B41",
  feet: "#A8978A",
  cream: "#FBF0DC",
  brown: "#8B7868",
  custard: "#F0B141",
  caramel: "#B54D1F",
};
const BOX = 1024;
const TILE_RADIUS = 228;
const [left, top, right, bottom] = traced.bbox;
const CENTRE = [(left + right) / 2, (top + bottom) / 2];
const SPAN = Math.max(right - left, bottom - top);
const FILL = {
  mark: 0.96,
  icon: 0.74,
  favicon: 0.9,
  touch: 0.72,
  maskable: 0.6,
};

function artwork(id, cream = false) {
  const [cx, cy, r, pupilX, pupilY, pupilR] = traced.eye;
  const eye = (ring, pupil) =>
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${ring}"/>` +
    `<circle cx="${pupilX}" cy="${pupilY}" r="${pupilR}" fill="${pupil}"/>`;
  const body = (fill, mask = "") =>
    `<path d="${traced.ink.join("")}" fill="${fill}" fill-rule="evenodd"${mask}/>`;
  const crow = cream
    ? `<mask id="${id}-eye" maskUnits="userSpaceOnUse" x="0" y="0" width="${BOX}" height="${BOX}">` +
      `<rect width="${BOX}" height="${BOX}" fill="#fff"/>${eye("#000", "#fff")}</mask>` +
      body(COLOURS.cream, ` mask="url(#${id}-eye)"`)
    : body(COLOURS.ink) + eye(COLOURS.cream, COLOURS.ink);
  return (
    crow +
    `<path d="${traced.beak.join("")}" fill="${cream ? COLOURS.brown : COLOURS.beak}"/>` +
    `<path d="${traced.feet.join("")}" fill="${cream ? COLOURS.brown : COLOURS.feet}"/>` +
    `<clipPath id="${id}-rim"><path d="${traced.pudding}"/></clipPath>` +
    `<path d="${traced.pudding}" fill="${COLOURS.custard}"/>` +
    `<path d="${traced.caramel.join("")}" fill="${COLOURS.caramel}" fill-rule="evenodd" clip-path="url(#${id}-rim)"/>`
  );
}

const svg = (inner) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BOX} ${BOX}"><title>Purin crow</title>${inner}</svg>\n`;
const place = (id, fill, cream) =>
  `<g transform="translate(${BOX / 2} ${BOX / 2}) scale(${Number(((fill * BOX) / SPAN).toFixed(2))}) ` +
  `translate(${-CENTRE[0]} ${-CENTRE[1]})">${artwork(id, cream)}</g>`;
const tile = (id, fill, radius = TILE_RADIUS) =>
  svg(
    `<rect width="${BOX}" height="${BOX}"${radius ? ` rx="${radius}"` : ""} fill="${COLOURS.cream}"/>` +
      place(id, fill),
  );

const written = [];
async function save(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  written.push(path.relative(root, file));
}

const sources = {
  mark: svg(place("crow", FILL.mark)),
  icon: tile("crow", FILL.icon),
  favicon: tile("crow", FILL.favicon),
  touch: tile("crow", FILL.touch, 0),
  maskable: tile("crow", FILL.maskable, 0),
};
await save(path.join(logoDir, "crow-mark.svg"), sources.mark);
await save(
  path.join(logoDir, "crow-mark-cream.svg"),
  svg(place("crow-cream", FILL.mark, true)),
);
await save(path.join(logoDir, "crow-icon.svg"), sources.icon);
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

console.log(written.join("\n"));
