import React from "react";
import { isRecord, parseJsonOrNull, sha256Hex } from "@kiji-kinetics/std";
import {
  readCellRecordingDocument,
  type PhysicsView,
} from "@kiji-kinetics/production-simulation";
import {
  parseApplianceSample,
  type ApplianceSample,
} from "@kiji-kinetics/bakery-model/bakery-appliance-protocol";
import {
  espressoVisualHash,
  type PersistentEspressoCell,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import type { EspressoMachine } from "@kiji-kinetics/bakery-model/bakery-cell-definition";
import {
  EspressoScene,
  parseEspressoLiveTelemetry,
  type EspressoCameraPreset,
} from "./espresso-scene";
import { physicsEvidenceVisible } from "@kiji-kinetics/production-simulation/runs/physics-evidence";
import { RecipeSampleStation } from "../shared/recipe-station";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { RECIPE_MESSAGES } from "../recipe-messages";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type Props = Readonly<{
  sample: ApplianceSample | null;
  samples?: readonly ApplianceSample[];
  appliance: EspressoMachine;
}>;

const MESSAGES = defineMessages({
  en: {
    steps: {
      place: { label: "Place cup", detail: "Drip grate" },
      brew: { label: "Extract", detail: "18 s · 36 g" },
      serve: { label: "Serve cup", detail: "Service mat" },
    },
    cameras: {
      group: "Group head close-up",
      overhead: "Overhead bar",
    },
    unavailable: "The appliance visual is unavailable.",
    label: "Accepted espresso machine state",
    note: "Accepted Rust/MuJoCo state. Guided cup movement and beverage yield remain uncalibrated.",
    progress: "Espresso cycle progress",
    stages: {
      knocking: "Knocking spent puck & dosing 18 g portafilter",
      placing: "FR10 placing demitasse cup on drip grate",
      seated: "Cup seated · pressing group brew button",
      extracting: (elapsedS: string, durationS: string) =>
        `9-bar dual-spout extraction (${elapsedS} s / ${durationS} s)`,
      transferring: "FR10 transferring espresso cup to service mat",
      served: "Order served · station ready",
      ready: "Preheated station · ready for order",
    },
    pressure: "Group pressure",
    timer: "Shot timer",
    idle: "0.0 s · idle",
    cupYield: "Cup yield",
    cupYieldText: (g: string, tempC: string) => `${g} g at ${tempC} °C`,
    served: "Total served",
    servedText: (cups: number, g: string) =>
      `${cups} ${cups === 1 ? "cup" : "cups"} · ${g} g`,
  },
  ja: {
    steps: {
      place: { label: "カップを置く", detail: "ドリップトレイ" },
      brew: { label: "抽出", detail: "18 s · 36 g" },
      serve: { label: "カップを出す", detail: "提供用マット" },
    },
    cameras: {
      group: "グループヘッドを近くで",
      overhead: "カウンターを真上から",
    },
    unavailable: "機器を表示できません。",
    label: "エスプレッソマシンの確定状態",
    note: "Rust/MuJoCo で確定した状態です。カップの移動と抽出量はまだ校正していません。",
    progress: "エスプレッソの進み具合",
    stages: {
      knocking:
        "使用済みのパックを捨て、ポルタフィルターに 18 g を詰めています",
      placing: "FR10 がデミタスカップをドリップトレイに置いています",
      seated: "カップを置きました · グループの抽出ボタンを押しています",
      extracting: (elapsedS, durationS) =>
        `9 bar のダブルスパウトで抽出中（${elapsedS} s / ${durationS} s）`,
      transferring: "FR10 がエスプレッソのカップを提供用マットに運んでいます",
      served: "注文を提供しました · ステーションは準備完了",
      ready: "予熱済み · 注文を待っています",
    },
    pressure: "グループの圧力",
    timer: "抽出タイマー",
    idle: "0.0 s · 待機中",
    cupYield: "カップの抽出量",
    cupYieldText: (g, tempC) => `${g} g · ${tempC} °C`,
    served: "提供の合計",
    servedText: (cups, g) => `${cups}杯 · ${g} g`,
  },
});

type Messages = (typeof MESSAGES)["en"];

function cameras(
  m: Messages,
  stationView: string,
): readonly (readonly [EspressoCameraPreset, string])[] {
  return [
    ["station", stationView],
    ["group", m.cameras.group],
    ["overhead", m.cameras.overhead],
  ];
}

const STEP_IDS = ["place", "brew", "serve"] as const;

export function EspressoPhysicsView(props: Props): React.ReactNode {
  const { sample, appliance } = props;
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  return (
    <RecipeSampleStation
      sample={sample}
      samples={props.samples}
      scene={(element) => new EspressoScene(element, appliance)}
      unavailable={m.unavailable}
      showAfterLoad
      label={m.label}
      camera="station"
      cameras={cameras(m, words.stationView)}
    >
      {sample !== null && (
        <EspressoStatus sample={sample} appliance={appliance} />
      )}
      <p className="pour-over-note">{m.note}</p>
    </RecipeSampleStation>
  );
}

function EspressoStatus(
  props: Readonly<{ sample: ApplianceSample; appliance: EspressoMachine }>,
) {
  const m = useMessages(MESSAGES);
  const stageLabel = useMessages(RECIPE_MESSAGES).station.stage;
  const telemetry = parseEspressoLiveTelemetry(props.sample);
  const { leftCup, leftShot } = telemetry;
  const placing =
    leftCup.position === "placed" &&
    leftShot.kind === "idle" &&
    leftCup.massG < 0.5;
  const brewing = leftShot.kind === "dispensing";
  const removing =
    (leftCup.position === "removed" && leftCup.travelM < 0.178) ||
    (leftCup.position === "placed" && leftShot.kind === "complete");
  const completedOrder =
    leftCup.position === "removed" &&
    leftCup.travelM >= 0.178 &&
    (telemetry.servedG > 0 || leftCup.massG >= 35);

  const stepState = (id: "place" | "brew" | "serve") => {
    if (id === "place") {
      if (placing) return "active";
      if (brewing || removing || completedOrder || leftCup.travelM < 0.01)
        return "done";
      return "pending";
    }
    if (id === "brew") {
      if (brewing) return "active";
      if (removing || completedOrder || leftShot.kind === "complete")
        return "done";
      return "pending";
    }
    if (removing) return "active";
    if (completedOrder) return "done";
    return "pending";
  };

  const servedOrders = Math.min(4, Math.floor((telemetry.servedG + 0.5) / 36));
  const stageDescription = placing
    ? servedOrders > 0 && leftCup.travelM > 0.145
      ? m.stages.knocking
      : leftCup.travelM > 0.004
        ? m.stages.placing
        : m.stages.seated
    : brewing
      ? m.stages.extracting(
          leftShot.elapsedS.toFixed(1),
          leftShot.durationS.toFixed(0),
        )
      : removing
        ? m.stages.transferring
        : completedOrder
          ? m.stages.served
          : m.stages.ready;

  return (
    <div className="pour-over-status">
      <div
        className="pour-over-steps"
        style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}
        aria-label={m.progress}
      >
        {STEP_IDS.map((id) => (
          <div
            key={id}
            className="pour-over-step-pill"
            data-step-state={stepState(id)}
          >
            <span>{m.steps[id].label}</span>
            <strong>{m.steps[id].detail}</strong>
          </div>
        ))}
      </div>
      <dl className="pour-over-kpi-strip">
        <dt>{stageLabel}</dt>
        <dd>{stageDescription}</dd>
        <dt>{m.pressure}</dt>
        <dd>{telemetry.brewPressureBar.toFixed(1)} bar</dd>
        <dt>{m.timer}</dt>
        <dd>
          {leftShot.kind === "idle"
            ? m.idle
            : `${leftShot.elapsedS.toFixed(1)} s / ${leftShot.durationS.toFixed(0)} s`}
        </dd>
        <dt>{m.cupYield}</dt>
        <dd>
          {m.cupYieldText(
            (leftCup.massG > 0.1
              ? leftCup.massG
              : completedOrder
                ? Math.min(36, telemetry.servedG)
                : 0
            ).toFixed(1),
            leftCup.temperatureC.toFixed(1),
          )}
        </dd>
        <dt>{m.served}</dt>
        <dd>{m.servedText(servedOrders, telemetry.servedG.toFixed(1))}</dd>
      </dl>
      {physicsEvidenceVisible() && (
        <details>
          <summary>Equipment &amp; thermal details</summary>
          <dl>
            <dt>Machine</dt>
            <dd>
              {props.appliance === "linea"
                ? "La Marzocco Linea Classic S"
                : "Victoria Arduino Eagle One"}
            </dd>
            <dt>Boilers</dt>
            <dd>
              {telemetry.coffeeC.toFixed(1)} °C coffee ·{" "}
              {telemetry.steamC.toFixed(1)} °C steam
            </dd>
            <dt>Knock-box</dt>
            <dd>
              {servedOrders} {servedOrders === 1 ? "spent puck" : "spent pucks"}
            </dd>
          </dl>
        </details>
      )}
    </div>
  );
}

export function readEspressoObservation(
  raw: unknown,
  cell: PersistentEspressoCell,
): ApplianceSample {
  if (cell.visualHash !== espressoVisualHash(cell.appliance))
    throw new Error("This Portal cannot display the saved espresso visual.");
  if (
    !isRecord(raw) ||
    raw.kind !== "observed" ||
    raw.modelHash !== cell.modelHash
  )
    throw new Error("The espresso observation differs from its model.");
  return parseApplianceSample(raw.sample);
}

export async function readEspressoSamples(
  view: Exclude<PhysicsView, { kind: "unavailable" }>,
  cell: PersistentEspressoCell,
): Promise<readonly ApplianceSample[]> {
  if (
    view.cell !== cell.cellId ||
    (await sha256Hex(view.content)) !== view.digest
  )
    throw new Error("The espresso recording differs from its accepted digest.");
  let raw: unknown = parseJsonOrNull(view.content);
  if (view.kind === "cell-recorded")
    raw = parseJsonOrNull(readCellRecordingDocument(raw).native);
  if (
    !isRecord(raw) ||
    raw.kind !== "espresso-physics-recording" ||
    raw.modelHash !== cell.modelHash ||
    raw.runId !== cell.runId ||
    raw.runnerSha256 !== cell.execution.controllerHash ||
    raw.runtimeSha256 !== cell.execution.runtimeHash ||
    !Array.isArray(raw.samples) ||
    raw.samples.length === 0
  )
    throw new Error("Invalid espresso recording.");
  const samples = raw.samples;
  const stride = Math.max(1, Math.floor(samples.length / 8));
  const result: ApplianceSample[] = [];
  for (let index = 0; index < samples.length; index += stride) {
    const item: unknown = samples[index];
    if (!isRecord(item)) throw new Error("Missing espresso sample.");
    result.push(parseApplianceSample(item.appliance));
  }
  const last: unknown = samples.at(-1);
  if (!isRecord(last)) throw new Error("Missing espresso sample.");
  const finalSample = parseApplianceSample(last.appliance);
  if (result.at(-1)?.timeSeconds !== finalSample.timeSeconds) {
    result.push(finalSample);
  }
  return result;
}
