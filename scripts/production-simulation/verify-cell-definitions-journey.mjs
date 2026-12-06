// Refactor 18, step 21 (F40): a stored cell definition had three readers,
// each with its own copy of the rules: the bakery model's
// `parsePersistentCell`, the engine's `parseNativeCell` and the replay's
// `cellConfiguration`, which a controller of another build defines the same
// cell from. The journey defines one cell of each fixture on the pinned
// runtime, adds the stored forms that older builds wrote and some damaged
// ones, and records what each reader makes of each definition. `parses.json`
// is the evidence that a change of the readers keeps their values: run the
// journey on the old code and on the new code and compare it.
//
// It also checks the round trip that a replay needs: the configuration of
// each stored definition defines the same cell again on this runtime.
//
// The controller names each new cell with a new run identity, so a
// comparison of two runs reads the definitions of the first: pass its
// `definitions.json` as the second argument.
//
// Usage: tsx scripts/production-simulation/verify-cell-definitions-journey.mjs <fresh output dir> [definitions.json]
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { canonicalJson } from "../../packages/std/src/index.ts";
import { parsePersistentCell } from "../../packages/bakery-model/src/bakery-physics.ts";
import { parseNativeCell } from "../../packages/production-simulation/src/native/cell-adapter.ts";
import { cellConfiguration } from "../../packages/production-simulation/src/replay.ts";
import { PRODUCTION_EXECUTION_MANIFEST as manifest } from "../../packages/production-simulation/src/execution-manifest.generated.ts";
import { defineCell, runtimeModule } from "./build-execution-bundle.mjs";

const out = process.argv[2];
if (!out) throw new Error("Give a fresh output directory.");
mkdirSync(out, { recursive: true });

const module = await runtimeModule(
  resolve(`apps/portal/public/bakery-physics/bundles/${manifest.runtime.id}`),
);

/** One cell of each fixture and option, as this runtime defines it. */
const CONFIGURATIONS = {
  rack: ["rack-cell", {}],
  "rack-ur5e": ["rack-cell", { robot: "universal-robots-ur5e" }],
  "oven-rack": ["oven-cell", { fixture: "oven-rack" }],
  "spanner-oven-rack": ["spanner-cell", { fixture: "spanner-oven-rack" }],
  "pan-staging": ["pan-cell", { fixture: "pan-staging" }],
  "espresso-linea": [
    "espresso-cell",
    { fixture: "espresso", appliance: "linea" },
  ],
  "espresso-eagle-grinder": [
    "espresso-cell",
    { fixture: "espresso", appliance: "eagle-one", grinder: "fellow-opus-2" },
  ],
  "pour-over": [
    "pour-over-cell",
    {
      fixture: "pour-over",
      kettleWaterG: 500,
      drainage: "nominal",
      fault: "none",
    },
  ],
  "pour-over-grinder": [
    "pour-over-cell",
    {
      fixture: "pour-over",
      kettleWaterG: 640,
      drainage: "reduced",
      fault: "lost-grip",
      grinder: "option-o-lagom-casa",
    },
  ],
  gantry: [
    "gantry-cell",
    {
      fixture: "gantry",
      mount: "option-a1",
      mode: "full-bake-cycle",
      fault: "none",
    },
  ],
  "gantry-trays": [
    "gantry-cell",
    {
      fixture: "gantry",
      mount: "option-a2",
      mode: "unload-to-rack",
      fault: "blocked-rack",
      trayCount: 3,
    },
  ],
};

const corpus = process.argv[3];
const defined = {};
if (corpus === undefined)
  for (const [name, [cell, options]] of Object.entries(CONFIGURATIONS))
    defined[name] = defineCell(module, cell, options);
else
  for (const name of Object.keys(CONFIGURATIONS))
    defined[name] = JSON.parse(readFileSync(corpus, "utf8"))[name];

const without = (record, key) => {
  const { [key]: _dropped, ...rest } = record;
  return rest;
};
const DEFINITIONS = {
  ...defined,
  // Stored forms of older builds.
  "platform-fixture-oven": JSON.parse(
    readFileSync(
      "workers/platform/tests/fixtures/persistent-oven-cell.json",
      "utf8",
    ),
  ),
  "espresso-before-eagle": without(defined["espresso-linea"], "appliance"),
  "gantry-before-trays": {
    ...defined.gantry,
    station: without(defined.gantry.station, "trayCount"),
  },
  // Damaged definitions.
  "extra-field": { ...defined.rack, note: "added" },
  "schema-version-2": { ...defined.rack, schemaVersion: 2 },
  "unknown-fixture": { ...defined.rack, fixture: "persistent-shelf/1" },
  "no-robot": without(defined.rack, "robot"),
  "pour-over-hot": {
    ...defined["pour-over"],
    station: { ...defined["pour-over"].station, kettleWaterG: 900 },
  },
  "pour-over-fraction": {
    ...defined["pour-over"],
    station: { ...defined["pour-over"].station, kettleWaterG: 500.5 },
  },
  "gantry-five-trays": {
    ...defined.gantry,
    station: { ...defined.gantry.station, trayCount: 5 },
  },
  "espresso-unknown-grinder": {
    ...defined["espresso-eagle-grinder"],
    grinder: "hand-mill",
  },
  "espresso-grinder-no-hash": without(
    defined["espresso-eagle-grinder"],
    "grinderModelHash",
  ),
};

const plain = (value) => JSON.parse(canonicalJson(value ?? null));
const parses = {};
const roundTrips = {};
for (const [name, definition] of Object.entries(DEFINITIONS)) {
  const configuration = cellConfiguration(definition);
  parses[name] = {
    persistent: plain(parsePersistentCell(definition)),
    native: plain(parseNativeCell(definition)),
    configuration: plain(configuration),
  };
  // A stored definition that every reader accepts defines its cell again.
  if (
    parses[name].persistent !== null &&
    parses[name].native.ok === true &&
    configuration.ok
  ) {
    const { fixture, cell, ...options } = configuration.value;
    // The model reads an older form with its defaults (a Linea, one tray).
    const inputs = (cell) => {
      const read = parsePersistentCell(cell);
      return canonicalJson({
        fixture: read?.fixture ?? null,
        robot: read?.robot ?? null,
        appliance: read?.appliance ?? null,
        grinder: read?.grinder ?? null,
        station: read?.station ?? null,
      });
    };
    const again = defineCell(module, cell, { fixture, ...options });
    roundTrips[name] = inputs(again) === inputs(definition);
  }
}

writeFileSync(
  resolve(out, "definitions.json"),
  `${JSON.stringify(DEFINITIONS, null, 2)}\n`,
);
writeFileSync(
  resolve(out, "parses.json"),
  `${JSON.stringify(parses, null, 2)}\n`,
);
writeFileSync(
  resolve(out, "round-trips.json"),
  `${JSON.stringify(roundTrips, null, 2)}\n`,
);
const accepted = Object.values(parses).filter(
  (parse) => parse.persistent !== null,
).length;
console.log(
  `cell definitions: ${Object.keys(DEFINITIONS).length} definitions, ${accepted} accepted by the bakery model, ${Object.keys(roundTrips).length} defined again`,
);
for (const name of Object.keys(defined))
  assert.notEqual(parses[name].persistent, null, `${name} must parse`);
for (const name of [
  "extra-field",
  "schema-version-2",
  "unknown-fixture",
  "pour-over-hot",
  "pour-over-fraction",
  "gantry-five-trays",
  "espresso-unknown-grinder",
  "espresso-grinder-no-hash",
])
  assert.equal(parses[name].persistent, null, `${name} must be refused`);
assert.deepEqual(
  Object.entries(roundTrips)
    .filter(([, same]) => !same)
    .map(([name]) => name),
  [],
  "the configuration of a stored definition defines the same cell",
);
