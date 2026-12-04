import React from "react";
import type {
  GantrySample,
  GantryStationReceipt,
} from "@kiji-kinetics/production-simulation/recipes/gantry/sample";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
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

const STAGE_IDS = [
  "prep",
  "oven-load",
  "bake",
  "oven-unload",
  "rack-place",
] as const;

const MESSAGES = defineMessages({
  en: {
    unavailable: "The ceiling gantry visual is unavailable.",
    label: "Accepted ceiling gantry state",
    waiting: "Waiting for an accepted ceiling gantry sample.",
    note: "Live MuJoCo 4.0.0 physics runs in WebAssembly (500 Hz). Every arm link, door angle, and freejoint tray pose comes from accepted solver steps.",
    cameras: {
      overview: "Overview",
      oven: "Oven",
      rack: "Rack",
      overhead: "Top",
    },
    stages: {
      prep: "Prep",
      "oven-load": "Load",
      bake: "Bake",
      "oven-unload": "Unload",
      "rack-place": "Rack",
    },
    stagesAria: "Ceiling gantry cycle stages",
    mounts: {
      a1: "Option A1 · Direct ceiling rail",
      a2: "Option A2 · Rear-wall C-frame",
    },
    kpi: {
      mount: "Mount",
      phase: "Phase",
      elapsed: "Elapsed",
      railX: "Overhead rail X",
      door: "Oven door",
      tilt: "Tray tilt",
      ovenTouch: "Oven Rail #2 touch",
      rackContacts: "Rack Slot #7 contacts",
      armContacts: "Unexpected arm contacts",
    },
    prepared: "Prepared",
    complete: "Cycle complete · settled receipts passed",
    halted: "Halted after fault",
    haltedBanner: (reason: string) => `The gantry cycle halted: ${reason}.`,
    receiptsAria: "Plan 24 settled receipts",
    receiptsHeading: "Settled receipts",
    ovenRail: "Oven Rail #2:",
    rackSlot: "Cooling Rack Slot #7:",
    pass: "PASS",
    fail: "FAIL",
    receiptSummary: (
      status: string,
      errMm: string,
      tiltDeg: string,
      contact: string,
    ) => `${status} · ${errMm} mm err · ${tiltDeg}° tilt · ${contact}`,
    railTouch: (n: string) => `${n} N rail touch`,
    ledgeContacts: (count: number) => `${count} ledge contacts`,
    failures: {
      ovenDoorClosed:
        "the oven door stayed closed; the safety interlock halted tray insertion",
      rackSlotBlocked: "an obstacle blocked Cooling Rack Slot #7",
      trayDropped: "the clamp lost its grip and the baking tray slipped",
      unexpectedArmContact: "an arm link contacted the workcell structure",
      ovenReceiptFailed: "the tray did not settle cleanly on Oven Rail #2",
      rackReceiptFailed:
        "the tray did not settle cleanly on Cooling Rack Slot #7",
    },
  },
  ja: {
    unavailable: "天井ガントリーの3D表示は利用できません。",
    label: "確定した天井ガントリーの状態",
    waiting: "確定した天井ガントリーのサンプルを待っています。",
    note: "WebAssembly 上で 500 Hz の MuJoCo 4.0.0 物理を実行しています。アームの各リンク、扉角度、自由関節の天板姿勢はすべて確定したソルバーステップ由来です。",
    cameras: {
      overview: "全体",
      oven: "オーブン",
      rack: "ラック",
      overhead: "俯瞰",
    },
    stages: {
      prep: "準備",
      "oven-load": "投入",
      bake: "焼成",
      "oven-unload": "取出",
      "rack-place": "冷却",
    },
    stagesAria: "天井ガントリーの工程段階",
    mounts: {
      a1: "案 A1 · 天井直付けレール",
      a2: "案 A2 · 背面壁 C フレーム",
    },
    kpi: {
      mount: "マウント",
      phase: "工程",
      elapsed: "経過",
      railX: "天井レール X",
      door: "オーブン扉",
      tilt: "天板傾き",
      ovenTouch: "オーブン段2 接触力",
      rackContacts: "ラック7段 接触数",
      armContacts: "予期しない接触",
    },
    prepared: "準備完了",
    complete: "サイクル完了 · 静定レシート合格",
    halted: "異常により停止",
    haltedBanner: (reason: string) =>
      `ガントリーのサイクルが停止しました: ${reason}。`,
    receiptsAria: "Plan 24 静定レシート",
    receiptsHeading: "静定レシート",
    ovenRail: "オーブン段2:",
    rackSlot: "冷却ラック7段:",
    pass: "合格",
    fail: "不合格",
    receiptSummary: (
      status: string,
      errMm: string,
      tiltDeg: string,
      contact: string,
    ) => `${status} · 誤差 ${errMm} mm · 傾き ${tiltDeg}° · ${contact}`,
    railTouch: (n: string) => `レール接触 ${n} N`,
    ledgeContacts: (count: number) => `棚受接触 ${count}点`,
    failures: {
      ovenDoorClosed:
        "オーブン扉が閉じたままのため安全インターロックが投入を停止しました",
      rackSlotBlocked: "冷却ラック7段に障害物を検知しました",
      trayDropped: "クランプの把持が外れて天板が落下しました",
      unexpectedArmContact: "アームのリンクが設備構造に接触しました",
      ovenReceiptFailed: "天板がオーブン段2に安定して静定しませんでした",
      rackReceiptFailed: "天板が冷却ラック7段に安定して静定しませんでした",
    },
  },
});

function activeStageIndex(sample: GantrySample): number {
  const phase = sample.control.phase;
  const task = sample.control.task;
  if (sample.outcome?.kind === "completed") return STAGE_IDS.length;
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

function failureText(
  reason: string,
  text: (typeof MESSAGES)["en"]["failures"],
): string {
  switch (reason) {
    case "oven-door-closed":
      return text.ovenDoorClosed;
    case "rack-slot-blocked":
      return text.rackSlotBlocked;
    case "tray-dropped":
      return text.trayDropped;
    case "unexpected-arm-contact":
      return text.unexpectedArmContact;
    case "oven-receipt-failed":
      return text.ovenReceiptFailed;
    case "rack-receipt-failed":
      return text.rackReceiptFailed;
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

function receiptSummary(
  r: GantryStationReceipt,
  text: (typeof MESSAGES)["en"],
): string {
  const status = r.passed ? text.pass : text.fail;
  const contact =
    r.station === "oven_rail2"
      ? text.railTouch(r.ovenRail2TouchN.toFixed(1))
      : text.ledgeContacts(r.rackSlot7Contacts);
  return text.receiptSummary(
    status,
    r.posErrMm.toFixed(1),
    r.maxTiltDeg.toFixed(2),
    contact,
  );
}

/** Live MuJoCo 4.0.0 ceiling gantry station driven strictly by accepted WASM samples. */
export function GantryPhysicsView(props: Props): React.ReactNode {
  const { sample, setup } = props;
  const text = useMessages(MESSAGES);
  const cameras: readonly (readonly [GantryCameraPreset, string])[] = [
    ["overview", text.cameras.overview],
    ["oven", text.cameras.oven],
    ["rack", text.cameras.rack],
    ["overhead", text.cameras.overhead],
  ];
  return (
    <RecipeSampleStation
      key={`${setup.mount}:${setup.mode}:${setup.fault}`}
      sample={sample}
      samples={props.samples}
      scene={(element) => new GantryScene(element, setup)}
      unavailable={text.unavailable}
      label={text.label}
      attributes={{
        "data-gantry-phase": sample?.control.phase,
        "data-gantry-step": sample?.step,
        "data-gantry-mount": setup.mount,
      }}
      camera="overview"
      cameras={cameras}
    >
      {sample === null ? (
        <p>{text.waiting}</p>
      ) : (
        <GantryStatus setup={setup} sample={sample} text={text} />
      )}
      <p className="pour-over-note">{text.note}</p>
    </RecipeSampleStation>
  );
}

function GantryStatus(
  props: Readonly<{
    setup: GantrySetup;
    sample: GantrySample;
    text: (typeof MESSAGES)["en"];
  }>,
): React.ReactNode {
  const { setup, sample, text } = props;
  const stageIndex = activeStageIndex(sample);
  const doorDeg = (sample.doorRad * 180) / Math.PI;
  const mountLabel =
    setup.mount === "option-a1" ? text.mounts.a1 : text.mounts.a2;

  return (
    <div className="pour-over-status">
      {sample.outcome?.kind === "failed" && (
        <p role="alert" data-gantry-failure={sample.outcome.reason}>
          {text.haltedBanner(failureText(sample.outcome.reason, text.failures))}
        </p>
      )}
      <div
        className="pour-over-steps"
        style={{ gridTemplateColumns: "repeat(5, minmax(0, 1fr))" }}
        aria-label={text.stagesAria}
      >
        {STAGE_IDS.map((id, index) => {
          const state =
            stageIndex > index
              ? "done"
              : stageIndex === index
                ? "active"
                : "pending";
          return (
            <div
              key={id}
              className="pour-over-step-pill"
              data-step-state={state}
            >
              <span>{text.stages[id]}</span>
              <strong>{index + 1} / 5</strong>
            </div>
          );
        })}
      </div>
      <dl className="pour-over-kpi-strip">
        <dt>{text.kpi.mount}</dt>
        <dd>{mountLabel}</dd>
        <dt>{text.kpi.phase}</dt>
        <dd data-gantry-stage>
          {sample.outcome?.kind === "completed"
            ? text.complete
            : sample.outcome?.kind === "failed"
              ? text.halted
              : sample.control.phase}
        </dd>
        <dt>{text.kpi.elapsed}</dt>
        <dd>
          {sample.control.elapsedS === null
            ? text.prepared
            : formatClock(sample.control.elapsedS)}
        </dd>
        <dt>{text.kpi.railX}</dt>
        <dd>{sample.railX.toFixed(3)} m</dd>
        <dt>{text.kpi.door}</dt>
        <dd>{doorDeg.toFixed(1)}°</dd>
        <dt>{text.kpi.tilt}</dt>
        <dd>{sample.trayTiltDeg.toFixed(2)}°</dd>
        <dt>{text.kpi.ovenTouch}</dt>
        <dd>{sample.ovenRail2TouchN.toFixed(1)} N</dd>
        <dt>{text.kpi.rackContacts}</dt>
        <dd>{sample.rackSlot7Contacts}</dd>
        <dt>{text.kpi.armContacts}</dt>
        <dd>{sample.unexpectedArmContacts}</dd>
      </dl>
      {sample.outcome?.kind === "completed" && (
        <section aria-label={text.receiptsAria}>
          <h4>{text.receiptsHeading}</h4>
          <ul>
            {sample.outcome.ovenReceipt !== null && (
              <li data-gantry-receipt="oven">
                <strong>{text.ovenRail}</strong>{" "}
                {receiptSummary(sample.outcome.ovenReceipt, text)}
              </li>
            )}
            {sample.outcome.rackReceipt !== null && (
              <li data-gantry-receipt="rack">
                <strong>{text.rackSlot}</strong>{" "}
                {receiptSummary(sample.outcome.rackReceipt, text)}
              </li>
            )}
          </ul>
        </section>
      )}
    </div>
  );
}
