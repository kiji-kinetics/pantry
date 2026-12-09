#!/usr/bin/env node
// Plan 107 Phase 5 (D18): the pinned manifest of the curated component packs.
//
// crates/bakery-native/component-packs.json is compiled into the engine, and
// its SHA-256 is the engine's compile-time pin of every model input. A
// composed workcell names its parts by pack id and pack digest, and the
// engine accepts no other part. The list of the baked scenes (assets.json)
// is one pack, so the model hash of each baked cell stays the same.
//
// This script holds the curated list: which files make a pack, and the
// parameters that the composition reads. It writes:
//
// - crates/bakery-native/component-packs.json (each file with its SHA-256,
//   each pack with its digest);
// - packages/bakery-model/src/bakery-component-packs.ts (the pack ids and
//   digests for the TypeScript layout contract, and the display geometry of
//   each part in the part's own frame, read from the setup files of the
//   baked scenes: `workcellPresentation` places a scene from it).
//
//   node scripts/bakery-robots/component-packs.mjs --write   write both files
//   node scripts/bakery-robots/component-packs.mjs --check   fail on a difference
//   ... --root <directory>                                   another checkout
//
// --check needs no model file to prove that the two written files agree
// and that each pack digest is the digest of its list. When the model
// folders are present (after `repo-binaries.mjs fetch`), it also proves
// that each file has the recorded SHA-256.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import {
  composePose,
  relativePose,
  yawQuat,
} from "../../packages/bakery-model/src/bakery-pose.ts";

const MANIFEST = "crates/bakery-native/component-packs.json";
const CONTRACT = "packages/bakery-model/src/bakery-component-packs.ts";
const SCHEMA = "component_packs.v1";
const ROBOTS = "assets/bakery-robots";
const MODELS = "assets/bakery-mujoco";
const SCENES = `${MODELS}/fr10-workcell/native`;
/** The baked scenes that give the geometry of each part, with their poses. */
const PART_SOURCES = {
  parts: `${SCENES}/fairino-fr10/combined-nominal.json`,
  ur5eGripper: `${SCENES}/universal-robots-ur5e/combined-nominal.json`,
  table: [1.31, -0.35, 0],
  rack: [1.05, -0.9, 0],
  oven: [1.5, 0.4, 0.444],
  doorAngle: (100 * Math.PI) / 180,
};

/** The arms: the body that carries the tool flange, and the flange offset. */
const ROBOT_FLANGES = [
  ["fairino-fr10", "fairino-fr10__wrist3_link", [0, 0, 0.106]],
  ["fairino-fr5", "fairino-fr5__wrist3_link", [0, 0, 0.1]],
  ["ufactory-xarm6", "ufactory-xarm6__link6", [0, 0, 0]],
  ["fanuc-crx10ial", "fanuc-crx10ial__fanuc_flange", [0, 0, 0]],
  ["universal-robots-ur5e", "universal-robots-ur5e__tool0", [0, 0, 0]],
  ["dobot-cr10", "dobot-cr10__flange", [0, 0, 0]],
];
const FORK_ROBOTS = ROBOT_FLANGES.map(([slug]) => slug).filter(
  (slug) => slug !== "universal-robots-ur5e",
);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** JSON with sorted keys: the text that a pack digest covers. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

function packDigest(pack) {
  return sha256(
    canonical({
      id: pack.id,
      kind: pack.kind,
      files: pack.files,
      parameters: pack.parameters,
    }),
  );
}

/** The collision meshes that a robot model names, as repository paths. */
function collisionMeshes(root, model) {
  const text = readFileSync(join(root, model), "utf8");
  const meshes = new Set();
  for (const [, name, file] of text.matchAll(
    /<mesh\s+name="([^"]+)"\s+file="([^"]+)"/gu,
  ))
    if (name.endsWith("__collision"))
      meshes.add(posix.normalize(posix.join(posix.dirname(model), file)));
  if (meshes.size === 0) throw new Error(`${model} names no collision mesh.`);
  return [...meshes];
}

/** The curated packs: id, kind, files and parameters. */
function curated(root) {
  const packs = [
    {
      id: "scenes/fr10-workcell-baked",
      kind: "scenes",
      paths: [`${MODELS}/fr10-workcell/native/assets.json`],
      parameters: {},
    },
  ];
  for (const [slug, flangeBody, flangeOffset] of ROBOT_FLANGES) {
    const model = `${ROBOTS}/${slug}/robot.xml`;
    packs.push({
      id: `robot/${slug}`,
      kind: "robot",
      paths: [
        model,
        `${ROBOTS}/${slug}/joints.json`,
        ...(root === null ? [] : collisionMeshes(root, model)),
      ],
      parameters: { slug, model, flangeBody, flangeOffset },
    });
  }
  const single = (id, kind, model, parameters = {}) => ({
    id,
    kind,
    paths: [model],
    parameters: { model, ...parameters },
  });
  packs.push(
    single(
      "gripper/fork-clamp",
      "gripper",
      `${MODELS}/fr10-workcell/gripper.xml`,
      {
        tool: "fork-clamp",
        robots: FORK_ROBOTS,
      },
    ),
    single(
      "gripper/ur5e-fork-clamp",
      "gripper",
      `${ROBOTS}/universal-robots-ur5e/tooling/gripper.xml`,
      { tool: "fork-clamp", robots: ["universal-robots-ur5e"] },
    ),
    single(
      "gripper/kettle-fingers",
      "gripper",
      `${MODELS}/pour-over-station/gripper.xml`,
      { tool: "kettle-fingers", robots: ROBOT_FLANGES.map(([slug]) => slug) },
    ),
    single(
      "fixture/steel-table-rack",
      "fixture",
      `${MODELS}/fr10-workcell/fixtures.xml`,
    ),
    {
      id: "appliance/maruzen-mbco-5e",
      kind: "appliance",
      paths: [
        `${MODELS}/maruzen-mbco-5e/oven.xml`,
        `${MODELS}/maruzen-mbco-5e/visual_assets.xml`,
        `${MODELS}/maruzen-mbco-5e/visual_mbco_door.xml`,
        `${MODELS}/maruzen-mbco-5e/visual_mbco_handle.xml`,
        `${MODELS}/maruzen-mbco-5e/visual_mbco_oven.xml`,
      ],
      parameters: {
        model: `${MODELS}/maruzen-mbco-5e/oven.xml`,
        shelves: 5,
        glb: `${MODELS}/maruzen-mbco-5e/maruzen-mbco-5e.glb`,
      },
    },
    single(
      "carrier/mbco-tray",
      "carrier",
      `${MODELS}/maruzen-mbco-5e/tray.xml`,
    ),
    single(
      "station/pour-over",
      "station",
      `${MODELS}/pour-over-station/station.xml`,
    ),
  );
  return packs;
}

/** The manifest from the model files on disk. */
function build(root) {
  return {
    schema: SCHEMA,
    packs: curated(root).map(({ id, kind, paths, parameters }) => {
      const pack = {
        id,
        kind,
        files: [...paths].sort().map((path) => ({
          path,
          sha256: sha256(readFileSync(join(root, path))),
        })),
        parameters,
      };
      return { ...pack, digest: packDigest(pack) };
    }),
  };
}

/** JSON in the layout that Prettier keeps: a short list on one line. */
function pretty(value, indent, used) {
  const pad = " ".repeat(indent);
  if (Array.isArray(value)) {
    const inline = `[${value.map((item) => JSON.stringify(item)).join(", ")}]`;
    if (
      value.every((item) => item === null || typeof item !== "object") &&
      used + inline.length <= 80
    )
      return inline;
    return `[\n${value
      .map((item) => `${pad}  ${pretty(item, indent + 2, indent + 2)}`)
      .join(",\n")}\n${pad}]`;
  }
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 0) return "{}";
    return `{\n${keys
      .map((key) => {
        const head = `${pad}  ${JSON.stringify(key)}: `;
        // One more column for the comma that follows the value.
        return `${head}${pretty(value[key], indent + 2, head.length + 1)}`;
      })
      .join(",\n")}\n${pad}}`;
  }
  return JSON.stringify(value);
}

function manifestText(manifest) {
  return `${pretty(manifest, 0, 0)}\n`;
}

/**
 * The display geometry of each part in the part's own frame, from the setup
 * files of the baked scenes (the engine reports the same geometry for a
 * composed workcell).
 */
function partGeometry(root) {
  const setup = (path) =>
    JSON.parse(readFileSync(join(root, path), "utf8")).geometry;
  const oven = readFileSync(
    join(root, `${MODELS}/maruzen-mbco-5e/oven.xml`),
    "utf8",
  );
  const hinge = /<body name="mbco_door" pos="([^"]+)"/u
    .exec(oven)[1]
    .split(" ")
    .map(Number);
  const half = Math.SQRT1_2;
  const ovenPose = [...PART_SOURCES.oven, half, 0, 0, -half];
  // The hinge turns about the oven's −z axis.
  const doorPose = composePose(ovenPose, [
    ...hinge,
    ...yawQuat(-PART_SOURCES.doorAngle),
  ]);
  const at = (origin) => [...origin, 1, 0, 0, 0];
  const parts = {
    pedestal: [],
    table: [],
    rack: [],
    ovenStand: [],
    oven: [],
    door: [],
    tray: [],
  };
  const grippers = { "gripper/fork-clamp": [], "gripper/ur5e-fork-clamp": [] };
  const local = (item, frame) => ({
    ...item,
    pose: frame === null ? item.pose : relativePose(frame, item.pose),
  });
  for (const item of setup(PART_SOURCES.parts)) {
    const { name, body } = item;
    if (body === "tray") parts.tray.push(local(item, null));
    else if (body !== "world")
      grippers["gripper/fork-clamp"].push(local(item, null));
    else if (name.startsWith("pedestal_"))
      parts.pedestal.push(local(item, at([0, 0, 0])));
    else if (name.startsWith("table_"))
      parts.table.push(local(item, at(PART_SOURCES.table)));
    else if (name.startsWith("rack_"))
      parts.rack.push(local(item, at(PART_SOURCES.rack)));
    else if (name === "oven_stand")
      parts.ovenStand.push(
        local(item, at([PART_SOURCES.oven[0], PART_SOURCES.oven[1], 0])),
      );
    else if (name.startsWith("mbco_door_") || name.startsWith("mbco_handle_"))
      parts.door.push(local(item, doorPose));
    else if (name.startsWith("mbco_")) parts.oven.push(local(item, ovenPose));
    else throw new Error(`No part owns the geometry ${name}.`);
  }
  for (const item of setup(PART_SOURCES.ur5eGripper))
    if (item.body === "tool" || item.body === "jaw")
      grippers["gripper/ur5e-fork-clamp"].push(local(item, null));
  return { ...parts, doorHinge: hinge, grippers };
}

/**
 * The TypeScript contract: the pack ids and digests, the display model of
 * a pack that has one, and the part geometry, in the repository's style.
 */
async function contractText(root, manifest) {
  const signed = JSON.parse(
    readFileSync(join(root, `${SCENES}/assets.json`), "utf8"),
  );
  const rows = manifest.packs
    .map(({ id, kind, digest, parameters }) =>
      [
        `  ${JSON.stringify(id)}: {`,
        `    kind: ${JSON.stringify(kind)},`,
        `    digest: ${JSON.stringify(digest)},`,
        ...(parameters.glb === undefined
          ? []
          : [`    glbSha256: ${JSON.stringify(signed[parameters.glb])},`]),
        "  },",
      ].join("\n"),
    )
    .join("\n");
  const prettier = await import("prettier");
  const lines = [
    "// Written by scripts/bakery-robots/component-packs.mjs from",
    `// ${MANIFEST}. Do not edit by hand:`,
    "// `pnpm lint:component-packs` refuses a difference.",
    "",
    "/** The curated component packs that a composed workcell may name (D5, D18). */",
    "export const COMPONENT_PACKS = {",
    rows,
    "} as const;",
    "",
    "export type ComponentPackId = keyof typeof COMPONENT_PACKS;",
    "",
    "/**",
    " * The display geometry of each part of a transfer workcell, in the part's",
    " * own frame: the pedestal, the table, the rack with rails at 0.79 m, the",
    " * oven stand, the oven body, its door (in the frame of the door hinge),",
    " * the tray with its contents, and each fork gripper.",
    " */",
    `export const WORKCELL_PARTS = ${JSON.stringify(partGeometry(root))} as const;`,
    "",
  ];
  return prettier.format(lines.join("\n"), { parser: "typescript" });
}

async function check(root) {
  const problems = [];
  const text = readFileSync(join(root, MANIFEST), "utf8");
  const manifest = JSON.parse(text);
  if (manifest.schema !== SCHEMA)
    problems.push(`${MANIFEST} has another schema.`);
  const expected = new Map(curated(null).map((pack) => [pack.id, pack]));
  const seen = new Set();
  for (const pack of manifest.packs) {
    if (seen.has(pack.id)) problems.push(`${pack.id} is listed twice.`);
    seen.add(pack.id);
    const recipe = expected.get(pack.id);
    if (recipe === undefined) {
      problems.push(`${pack.id} is not a curated pack of this script.`);
      continue;
    }
    if (
      pack.kind !== recipe.kind ||
      canonical(pack.parameters) !== canonical(recipe.parameters)
    )
      problems.push(`${pack.id} differs from its curated kind or parameters.`);
    if (pack.digest !== packDigest(pack))
      problems.push(
        `${pack.id} has a digest that is not the digest of its list.`,
      );
    const paths = pack.files.map((file) => file.path);
    for (const path of recipe.paths)
      if (!paths.includes(path)) problems.push(`${pack.id} lacks ${path}.`);
    for (const { path, sha256: recorded } of pack.files) {
      const file = join(root, path);
      // The model folders are not in git; a checkout without them proves
      // the lists only.
      if (existsSync(file) && sha256(readFileSync(file)) !== recorded)
        problems.push(`${path} changed: ${pack.id} records another SHA-256.`);
    }
  }
  for (const id of expected.keys())
    if (!seen.has(id)) problems.push(`${MANIFEST} lacks the pack ${id}.`);
  const contract = existsSync(join(root, CONTRACT))
    ? readFileSync(join(root, CONTRACT), "utf8")
    : "";
  // The model folders give the part geometry and the display model of a
  // pack; a checkout without them proves that the contract names the
  // digest of each pack.
  if (existsSync(join(root, ROBOTS, "robots.json"))) {
    if (manifestText(build(root)) !== text)
      problems.push(`${MANIFEST} differs from the model files.`);
    if (contract !== (await contractText(root, manifest)))
      problems.push(`${CONTRACT} differs from ${MANIFEST}.`);
  } else if (manifest.packs.some((pack) => !contract.includes(pack.digest)))
    problems.push(`${CONTRACT} differs from ${MANIFEST}.`);
  return problems;
}

const args = process.argv.slice(2);
const rootIndex = args.indexOf("--root");
const root =
  rootIndex >= 0
    ? args[rootIndex + 1]
    : join(dirname(fileURLToPath(import.meta.url)), "../..");
if (args.includes("--write")) {
  const manifest = build(root);
  const text = manifestText(manifest);
  writeFileSync(join(root, MANIFEST), text);
  writeFileSync(join(root, CONTRACT), await contractText(root, manifest));
  console.log(`component packs: wrote ${manifest.packs.length} packs.`);
} else if (args.includes("--check")) {
  const problems = await check(root);
  if (problems.length > 0) {
    for (const problem of problems)
      console.error(`component packs: ${problem}`);
    console.error(
      "Run `node scripts/bakery-robots/component-packs.mjs --write`, then rebuild the engine.",
    );
    process.exit(1);
  }
  console.log("component packs: the manifest and its contract agree.");
} else {
  console.error("Use --write or --check.");
  process.exit(2);
}
