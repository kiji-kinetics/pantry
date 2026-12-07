// A station step that its controller cannot complete (Refactor 18 review).
// For the espresso and the pour-over station with a grinder, the journey
// saves a real cell early in its operation. It then moves the saved
// operation to the step before the grinder's dose must be done, while the
// grinder still grinds: at the next step the dose cannot finish. Before the
// fix the station put back the state and failed the same step on every
// advance, and the page reported the engine as unresponsive. Now the station
// ends the operation at that step as failed, and the next advance rests the
// idle cell. The engine's own reader takes each reply as a failed outcome,
// and the espresso cell starts a new cycle once its grinder has stopped.
// With PLAN_70_BROWSER_BUNDLE the journey runs on that browser runtime, as
// the Portal does.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { NativeHost, WasmHost } from "./engine-hosts.mjs";
import { runtimeModule } from "./build-execution-bundle.mjs";
import { parseStationReply } from "../../packages/production-simulation/src/native/station-replies.ts";
import { stationSpec } from "../../packages/production-simulation/src/native/station-registry.ts";

const output = resolve(process.argv[2]);
mkdirSync(output, { recursive: false });
const root = process.cwd();
const binary = resolve(
  process.env.BAKERY_NATIVE_BINARY ??
    "crates/bakery-native/target/release/bakery-native",
);
const STEPS = 32;
const GRINDER = "timemore-bricks-01s";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/** A number as the engine writes an f64 (serde_json), for the payload digest. */
function f64Text(value) {
  if (value === 0) return "0.0";
  const [mantissa, exponent] = Math.abs(value).toExponential().split("e");
  const digits = mantissa.replace(".", "");
  const kk = Number(exponent) + 1;
  const k = kk - digits.length;
  let text;
  if (k >= 0 && kk <= 16) text = `${digits}${"0".repeat(k)}.0`;
  else if (kk > 0 && kk <= 16)
    text = `${digits.slice(0, kk)}.${digits.slice(kk)}`;
  else if (kk > -5 && kk <= 0) text = `0.${"0".repeat(-kk)}${digits}`;
  else if (digits.length === 1) text = `${digits}e${kk - 1}`;
  else text = `${digits[0]}.${digits.slice(1)}e${kk - 1}`;
  return value < 0 ? `-${text}` : text;
}

/** The engine's canonical JSON of a checkpoint payload (`checkpoint.rs`). */
function canonical(value) {
  if (typeof value === "number") return f64Text(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

const runtime = process.env.PLAN_70_BROWSER_BUNDLE;
const host =
  runtime === undefined
    ? new NativeHost(root, binary, output)
    : new WasmHost(await runtimeModule(resolve(runtime)));

const STATIONS = [
  {
    namespace: "espresso",
    fixture: "persistent-espresso/1",
    definition: { fixture: "espresso", appliance: "linea", grinder: GRINDER },
    task: "espresso-cycle",
    // The default cup placement takes 5 s of 2 ms steps; the dose ends with
    // it. The saved operation counts the steps of its phase too.
    doseStep: 2500,
    move: (operation, step) => {
      assert.equal(operation.phase, "place-cup");
      operation.phaseSteps = step;
    },
    disposition: "unknown",
    restart: true,
  },
  {
    namespace: "pour-over",
    fixture: "persistent-pour-over/1",
    definition: {
      fixture: "pour-over",
      kettleWaterG: 500,
      drainage: "nominal",
      fault: "none",
      grinder: GRINDER,
    },
    task: "pour-over-brew",
    // The default grind takes 6.75 s; the dose ends 0.75 s after it.
    doseStep: 3375 + 375,
    move: () => {},
    // The station measures where the kettle is: still on its stand.
    disposition: "source",
    restart: false,
  },
];

async function stepFault(station) {
  const cell = `${station.namespace}-cell`;
  const send = async (command) => {
    const reply = await host.send({
      op: station.namespace,
      command: { cell, ...command },
    });
    assert.equal(
      reply.kind,
      station.namespace,
      JSON.stringify(reply).slice(0, 400),
    );
    const parsed = parseStationReply(station.namespace, reply.reply);
    assert.ok(parsed.ok, parsed.error);
    return reply.reply;
  };
  const rest = async (steps) => {
    for (let rested = 0; rested < steps; rested += STEPS)
      assert.equal((await send({ op: "advance", steps: STEPS })).stop, "idle");
  };

  const defined = await host.send({
    op: "define",
    definition: { cell, ...station.definition },
  });
  assert.equal(defined.kind, "defined", JSON.stringify(defined));
  await send({
    op: "open",
    opening: { kind: "create", definition: defined.definition },
  });
  // The idle cell rests longer than the moved operation, so that its saved
  // operation starts no earlier than the cell's first step.
  await rest(station.doseStep);
  const attemptId = `${station.namespace}-fault-attempt`;
  await send({ op: "start", attemptId, task: station.task });
  assert.equal((await send({ op: "advance", steps: STEPS })).stop, "allowance");

  // The save, with its operation moved to the step before the dose ends.
  const exported = await send({ op: "export" });
  const envelope = JSON.parse(exported.content);
  const operation = envelope.payload.operation;
  assert.deepEqual([operation.kind, operation.elapsed], ["running", STEPS]);
  operation.elapsed = station.doseStep - 1;
  station.move(operation, station.doseStep - 1);
  envelope.sha256 = sha256(canonical(envelope.payload));
  const moved = JSON.stringify(envelope);
  await send({ op: "dispose" });
  const reopened = await send({
    op: "open",
    opening: {
      kind: "restore",
      content: moved,
      digest: sha256(moved),
      sequence: exported.sequence,
    },
  });
  assert.equal(reopened.operation?.step, station.doseStep - 1);

  // The dose cannot finish at the next step: the operation ends there.
  const failed = await send({ op: "advance", steps: STEPS });
  assert.equal(failed.stop, "terminal");
  assert.deepEqual(failed.outcome, {
    kind: "failed",
    reason: "execution-error",
    disposition: station.disposition,
  });
  const segment = failed.segment;
  assert.equal(segment.attemptId, attemptId);
  assert.deepEqual(
    [segment.startStep, segment.endStep],
    [station.doseStep - 1, station.doseStep],
  );
  assert.equal(segment.checkpoint, failed.checkpoint.digest);
  const engineOutcome = stationSpec(station.fixture).parseOutcome(failed);
  assert.deepEqual(engineOutcome, {
    kind: "failed",
    disposition: station.disposition,
    reason: "execution-error",
  });

  // The cell no longer runs the operation: it rests. The grinder still runs
  // its grind program, so a new cycle starts after the grind ends.
  const after = await send({ op: "advance", steps: STEPS });
  assert.equal(after.stop, "idle");
  if (station.restart) {
    await rest(station.doseStep);
    const restarted = await send({
      op: "start",
      attemptId: `${station.namespace}-after-fault`,
      task: station.task,
    });
    assert.equal(restarted.kind, "started");
  }
  await send({ op: "dispose" });
  return {
    failedAt: segment.endStep,
    outcome: failed.outcome,
    engineOutcome,
    events: segment.events,
    restarted: station.restart,
  };
}

const summary = {};
for (const station of STATIONS)
  summary[station.namespace] = await stepFault(station);
await host.close();
writeFileSync(
  join(output, "summary.json"),
  `${JSON.stringify(summary, null, 2)}\n`,
);
console.log(JSON.stringify(summary));
