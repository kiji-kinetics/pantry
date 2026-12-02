import React from "react";
import type {
  GantrySample,
  GantryStationReceipt,
} from "@kiji-kinetics/production-simulation/recipes/gantry/sample";
import {
  GantryScene,
  type GantryCameraPreset,
  type GantrySetup,
} from "./gantry-scene";
import { RecipeSampleStation } from "../shared/recipe-station";

type Props = Readonly<{
  setup: GantrySetup;
  sample: GantrySample | null;
  samples?: readonly GantrySample[];
}>;

const CAMERAS: readonly (readonly [GantryCameraPreset, string])[] = [
  ["overview", "Overview"],
  ["oven", "Oven"],
  ["rack", "Rack"],
  ["overhead", "Top"],
];

const STAGES = [
  { id: "prep", label: "Prep" },
  { id: "oven-load", label: "Load" },
  { id: "bake", label: "Bake" },
  { id: "oven-unload", label: "Unload" },
  { id: "rack-place", label: "Rack" },
] as const;

function activeStageIndex(sample: GantrySample): number {
  const phase = sample.control.phase;
  const task = sample.control.task;
  if (sample.outcome?.kind === "completed") return STAGES.length;
  if (task === "idle") return -1;
  if (task === "bake-cycle" || phase.startsWith("Oven: Baking")) return 2;
  if (task === "unload-to-rack") {
    return phase.startsWith("Cooling Rack:") ||
      phase.startsWith("Rack:") ||
      phase.includes("Cooling Rack")
      ? 4
      : 3;
  }
  return phase.startsWith("Oven:") || phase.includes("Prep -> Oven") ? 1 : 0;
}

function failureText(reason: string): string {
  switch (reason) {
    case "oven-door-closed":
      return "the oven door stayed closed; the safety interlock halted tray insertion";
    case "rack-slot-blocked":
      return "an obstacle blocked Cooling Rack Slot #7";
    case "tray-dropped":
      return "the clamp lost its grip and the baking tray slipped";
    case "unexpected-arm-contact":
      return "an arm link contacted the workcell structure";
    case "oven-receipt-failed":
      return "the tray did not settle cleanly on Oven Rail #2";
    case "rack-receipt-failed":
      return "the tray did not settle cleanly on Cooling Rack Slot #7";
    default:
      return reason;
  }
}

function formatClock(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function receiptSummary(r: GantryStationReceipt): string {
  const status = r.passed ? "PASS" : "FAIL";
  const contact =
    r.station === "oven_rail2"
      ? `${r.ovenRail2TouchN.toFixed(1)} N rail touch`
      : `${r.rackSlot7Contacts} ledge contacts`;
  return `${status} · ${r.posErrMm.toFixed(1)} mm err · ${r.maxTiltDeg.toFixed(2)}° tilt · ${contact}`;
}

/** Live MuJoCo 4.0.0 ceiling gantry station driven strictly by accepted WASM samples. */
export function GantryPhysicsView(props: Props): React.ReactNode {
  const { sample, setup } = props;
  return (
    <RecipeSampleStation
      key={`${setup.mount}:${setup.mode}:${setup.fault}`}
      sample={sample}
      samples={props.samples}
      scene={(element) => new GantryScene(element, setup)}
      unavailable="The ceiling gantry visual is unavailable."
      label="Accepted ceiling gantry state"
      attributes={{
        "data-gantry-phase": sample?.control.phase,
        "data-gantry-step": sample?.step,
        "data-gantry-mount": setup.mount,
      }}
      camera="overview"
      cameras={CAMERAS}
    >
      {sample === null ? (
        <p>Waiting for an accepted ceiling gantry sample.</p>
      ) : (
        <GantryStatus setup={setup} sample={sample} />
      )}
      <p className="pour-over-note">
        Live MuJoCo 4.0.0 physics runs in WebAssembly (500 Hz). Every arm link,
        door angle, and freejoint tray pose comes from accepted solver steps.
      </p>
    </RecipeSampleStation>
  );
}

function GantryStatus(
  props: Readonly<{ setup: GantrySetup; sample: GantrySample }>,
): React.ReactNode {
  const { setup, sample } = props;
  const stageIndex = activeStageIndex(sample);
  const doorDeg = (sample.doorRad * 180) / Math.PI;
  const mountLabel =
    setup.mount === "option-a1"
      ? "Option A1 · Direct ceiling rail"
      : "Option A2 · Rear-wall C-frame";

  return (
    <div className="pour-over-status">
      {sample.outcome?.kind === "failed" && (
        <p role="alert" data-gantry-failure={sample.outcome.reason}>
          The gantry cycle halted: {failureText(sample.outcome.reason)}.
        </p>
      )}
      <div
        className="pour-over-steps"
        style={{ gridTemplateColumns: "repeat(5, minmax(0, 1fr))" }}
        aria-label="Ceiling gantry cycle stages"
      >
        {STAGES.map((stage, index) => {
          const state =
            stageIndex > index
              ? "done"
              : stageIndex === index
                ? "active"
                : "pending";
          return (
            <div
              key={stage.id}
              className="pour-over-step-pill"
              data-step-state={state}
            >
              <span>{stage.label}</span>
              <strong>{index + 1} / 5</strong>
            </div>
          );
        })}
      </div>
      <dl className="pour-over-kpi-strip">
        <dt>Mount</dt>
        <dd>{mountLabel}</dd>
        <dt>Phase</dt>
        <dd data-gantry-stage>
          {sample.outcome?.kind === "completed"
            ? "Cycle complete · settled receipts passed"
            : sample.outcome?.kind === "failed"
              ? "Halted after fault"
              : sample.control.phase}
        </dd>
        <dt>Elapsed</dt>
        <dd>
          {sample.control.elapsedS === null
            ? "Prepared"
            : formatClock(sample.control.elapsedS)}
        </dd>
        <dt>Overhead rail X</dt>
        <dd>{sample.railX.toFixed(3)} m</dd>
        <dt>Oven door</dt>
        <dd>{doorDeg.toFixed(1)}°</dd>
        <dt>Tray tilt</dt>
        <dd>{sample.trayTiltDeg.toFixed(2)}°</dd>
        <dt>Oven Rail #2 touch</dt>
        <dd>{sample.ovenRail2TouchN.toFixed(1)} N</dd>
        <dt>Rack Slot #7 contacts</dt>
        <dd>{sample.rackSlot7Contacts}</dd>
        <dt>Unexpected arm contacts</dt>
        <dd>{sample.unexpectedArmContacts}</dd>
      </dl>
      {sample.outcome?.kind === "completed" && (
        <section aria-label="Plan 24 settled receipts">
          <h4>Settled receipts</h4>
          <ul>
            {sample.outcome.ovenReceipt !== null && (
              <li data-gantry-receipt="oven">
                <strong>Oven Rail #2:</strong>{" "}
                {receiptSummary(sample.outcome.ovenReceipt)}
              </li>
            )}
            {sample.outcome.rackReceipt !== null && (
              <li data-gantry-receipt="rack">
                <strong>Cooling Rack Slot #7:</strong>{" "}
                {receiptSummary(sample.outcome.rackReceipt)}
              </li>
            )}
          </ul>
        </section>
      )}
    </div>
  );
}
