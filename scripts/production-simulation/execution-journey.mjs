import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { canonicalJson } from "../../packages/std/src/index.ts";
import { PRODUCTION_EXECUTION_MANIFEST as manifest } from "../../packages/production-simulation/src/execution-manifest.generated.ts";
import { runtimeModule } from "./build-execution-bundle.mjs";
import { collectingExecutionHost } from "./collecting-execution-host.mjs";

export function evidenceDirectory(message) {
  assert.equal(process.argv.length, 3, "Provide a fresh evidence directory");
  const output = resolve(process.argv[2]);
  assert.equal(
    existsSync(output),
    false,
    typeof message === "function" ? message(output) : message,
  );
  mkdirSync(output, { recursive: true });
  return output;
}

export function evidenceWriter(output) {
  return function save(name, data) {
    writeFileSync(join(output, name), `${canonicalJson(data)}\n`);
  };
}

export function value(result) {
  assert.equal(result.ok, true, JSON.stringify(result.error));
  return result.value;
}

export async function pinnedEngine() {
  const engineDirectory = resolve(
    `apps/portal/public/bakery-physics/executions/${manifest.bundle.id}`,
  );
  const runtime = resolve(
    `apps/portal/public/bakery-physics/bundles/${manifest.runtime.id}`,
  );
  const E = await import(
    pathToFileURL(join(engineDirectory, manifest.engine.file)).href
  );
  return { E, runtime, codec: textCodec() };
}

export function textCodec() {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  return {
    encode: encoder.encode.bind(encoder),
    decode: decoder.decode.bind(decoder),
  };
}

export async function executionHost({ E, runtime, codec }) {
  return collectingExecutionHost(
    E,
    E.wasmTransport(await runtimeModule(runtime), codec),
  );
}

export function beginRequest({
  bundle,
  cells,
  runId,
  executionId,
  hostSession,
  scenario,
  saved = null,
}) {
  return {
    kind: "begin",
    bundle,
    cells,
    identity: {
      runId,
      executionId,
      hostSession,
      parent:
        saved === null
          ? null
          : {
              snapshot: saved.document.snapshot,
              execution: saved.document.state.identity.executionId,
            },
    },
    origin:
      saved === null
        ? { kind: "scenario", scenario }
        : {
            kind: "snapshot",
            document: saved.document,
            checkpoints: saved.artifacts,
          },
  };
}

export async function beginRun(engine, request) {
  const host = await executionHost(engine);
  const reply = await host.handle(beginRequest(request));
  assert.equal(reply.kind, "began", JSON.stringify(reply));
  return host;
}

const BOUNDARIES = [
  "completed",
  "blocked",
  "stopped-at-limit",
  "awaiting-inspection",
];

export async function driveRun(
  host,
  { until, calls, bound, stops = BOUNDARIES },
) {
  for (let call = 0; call < calls; call++) {
    const reply = await host.handle({ kind: "drive", turns: 128, until });
    assert.equal(reply.kind, "drove", JSON.stringify(reply));
    if (reply.view.time >= until || stops.includes(reply.view.status.kind)) {
      const state = await host.handle({ kind: "state" });
      assert.equal(state.kind, "state");
      return { run: state.run, view: reply.view };
    }
  }
  throw new Error(bound);
}

export function pendingInspection(item) {
  return item.kind === "pending";
}

export function sameId(id, item) {
  return item.id === id;
}

export function reported(run, destination) {
  let amount = 0;
  for (const event of run.events) {
    if (
      event.kind === "quantity-reported" &&
      event.destination === destination
    ) {
      amount += event.quantity.amount;
    }
  }
  return amount;
}

export function processEvents(run) {
  const events = [];
  for (const { sequence, execution, ...event } of run.events) {
    if (!["command-admitted", "pause-settled"].includes(event.kind)) {
      events.push(event);
    }
  }
  return events;
}

export async function inspectPending(host, view, outcome, checkRefusals, note) {
  const pending = view.inspections.find(pendingInspection);
  assert.ok(pending);
  const request = {
    kind: "inspect",
    commandId: `inspect-${pending.task.replace(/[^a-z0-9-]/g, "-")}`,
    expectedControlRevision: view.controlRevision,
    task: pending.task,
    definition: pending.definition,
    lots: pending.lots,
    outcome,
    note,
  };
  if (checkRefusals) {
    const wrong = await host.handle({
      ...request,
      commandId: "wrong-tea-lot",
      lots: ["wrong-lot"],
    });
    assert.equal(wrong.receipt.reason, "inspection_binding_mismatch");
  }
  const reply = await host.handle(request);
  assert.equal(reply.kind, "commanded", JSON.stringify(reply));
  assert.equal(reply.receipt.status, "accepted", JSON.stringify(reply));
  const duplicate = await host.handle(request);
  assert.deepEqual(duplicate.receipt, reply.receipt);
}
