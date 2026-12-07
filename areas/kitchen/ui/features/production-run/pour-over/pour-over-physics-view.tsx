import React from "react";
import { assertNever } from "@kiji-kinetics/std";
import type {
  PourOverDeviation,
  PourOverSample,
} from "@kiji-kinetics/production-simulation/recipes/pour-over/sample";
import {
  PourOverScene,
  type PourOverCameraPreset,
  type PourOverSetup,
} from "./pour-over-scene";
import { physicsEvidenceVisible } from "@kiji-kinetics/production-simulation/runs/physics-evidence";
import { RecipeSampleStation } from "../shared/recipe-station";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { RECIPE_MESSAGES } from "../recipe-messages";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type Props = Readonly<{
  setup: PourOverSetup;
  sample: PourOverSample | null;
  samples?: readonly PourOverSample[];
}>;

const MESSAGES = defineMessages({
  en: {
    bloom: "Bloom",
    pour: (pour: number) => `Pour ${pour}`,
    cameras: {
      closeup: "Dripper close-up",
      overhead: "Overhead spiral",
    },
    label: "Accepted pour-over station state",
    waiting: "Waiting for an accepted station sample.",
    note: "The scene shows recorded physics samples. It does not infer water transfer.",
    failed: (reason: string) =>
      `The brew failed: ${reason}. The station holds its material where it is. No beverage is reported.`,
    progress: "Four-pour recipe progress",
    brewComplete: "Brew complete · beverage in the server",
    notStarted: "Not started",
    scale: "Scale",
    notTared: "Not tared",
    settling: " · settling",
    kettle: "Kettle water",
    kettleText: (g: string, tempC: string) => `${g} g at ${tempC} °C`,
    server: "Beverage in server",
    measured: (g: string) => ` · ${g} g measured at completion`,
    pourOf: (pour: string, step: string) => `Pour ${pour} of 4 · ${step}`,
    pourSteps: {
      pretilt: "tilting to the start",
      approach: "waiting for flow",
      regulate: "spiral pour",
      "cut-off": "stopping the flow",
      settle: "reading the scale",
      "top-up": "small top-up pour",
      upright: "returning upright",
    },
    bloomRest: "Bloom rest",
    restBefore: (pour: string) => `Rest before pour ${pour}`,
    returning: "Returning the kettle to its stand",
    phases: {
      prepared: "Prepared station",
      approach: "Moving to the kettle handle",
      grasp: "Closing the fingers on the handle",
      lift: "Lifting the kettle",
      transfer: "Carrying the kettle to the dripper",
      tare: "Taring the scale",
      drainage: "Drainage",
      held: "Held after a failure",
    },
    failures: {
      "lost-grasp": "the kettle left the grip",
      collision: "an unexpected contact stopped the arm",
      unreachable: "the arm could not reach a target",
      "placement-failed": "the kettle did not rest on its stand",
      "drainage-timeout": "drainage did not finish before the timeout",
      "execution-error": "the station could not complete a step",
    },
    pourStart: (pour: number, offsetS: string) =>
      `Pour ${pour} started ${offsetS} s from its scheduled time.`,
    pourMass: (pour: number, errorG: string) =>
      `Pour ${pour} ended ${errorG} g from its cumulative target.`,
    pourDuration: (pour: number, seconds: string) =>
      `Pour ${pour} lasted ${seconds} s.`,
    brewTook: (time: string) =>
      `The brew took ${time}, outside the 2:30–3:30 window.`,
    kettleExhausted: (pour: number) =>
      `Pour ${pour} could not reach its target with the kettle water.`,
  },
  ja: {
    bloom: "蒸らし",
    pour: (pour) => `${pour}投目`,
    cameras: {
      closeup: "ドリッパーを近くで",
      overhead: "渦巻きの注ぎを真上から",
    },
    label: "ハンドドリップのステーションの確定状態",
    waiting: "ステーションの確定サンプルを待っています。",
    note: "この表示は記録した物理サンプルです。お湯の移動は推定していません。",
    failed: (reason) =>
      `抽出に失敗しました: ${reason}。ステーションは材料をそのままの位置に保ちます。抽出量は報告しません。`,
    progress: "4回注ぎのレシピの進み具合",
    brewComplete: "抽出完了 · サーバーにコーヒーがあります",
    notStarted: "未開始",
    scale: "はかり",
    notTared: "風袋引き前",
    settling: " · 安定待ち",
    kettle: "ケトルのお湯",
    kettleText: (g, tempC) => `${g} g · ${tempC} °C`,
    server: "サーバーのコーヒー",
    measured: (g) => ` · 完了時に ${g} g を計測`,
    pourOf: (pour, step) => `${pour}投目（全4回）· ${step}`,
    pourSteps: {
      pretilt: "注ぎ始めの位置に傾けています",
      approach: "お湯が出るのを待っています",
      regulate: "渦巻きに注いでいます",
      "cut-off": "お湯を止めています",
      settle: "はかりを読んでいます",
      "top-up": "少しだけ注ぎ足しています",
      upright: "まっすぐに戻しています",
    },
    bloomRest: "蒸らし中",
    restBefore: (pour) => `${pour}投目の前に待っています`,
    returning: "ケトルを台に戻しています",
    phases: {
      prepared: "ステーションを準備しました",
      approach: "ケトルの取っ手に向かっています",
      grasp: "取っ手を指でつかんでいます",
      lift: "ケトルを持ち上げています",
      transfer: "ケトルをドリッパーへ運んでいます",
      tare: "はかりの風袋を引いています",
      drainage: "落ちきるのを待っています",
      held: "失敗のため保留",
    },
    failures: {
      "lost-grasp": "ケトルがグリップから外れました",
      collision: "予期しない接触でアームが止まりました",
      unreachable: "アームが目標に届きませんでした",
      "placement-failed": "ケトルが台に戻りませんでした",
      "drainage-timeout": "時間内に落ちきりませんでした",
      "execution-error": "ステーションが 1 ステップを完了できませんでした",
    },
    pourStart: (pour, offsetS) =>
      `${pour}投目は予定より ${offsetS} 秒ずれて始まりました。`,
    pourMass: (pour, errorG) =>
      `${pour}投目は累計の目標から ${errorG} g ずれて終わりました。`,
    pourDuration: (pour, seconds) =>
      `${pour}投目に ${seconds} 秒かかりました。`,
    brewTook: (time) =>
      `抽出に ${time} かかり、2:30〜3:30 の範囲を外れました。`,
    kettleExhausted: (pour) =>
      `${pour}投目はケトルのお湯では目標に届きませんでした。`,
  },
});

type Messages = (typeof MESSAGES)["en"];

const POUR_STEPS = [
  { pour: 1, targetG: 50 },
  { pour: 2, targetG: 150 },
  { pour: 3, targetG: 250 },
  { pour: 4, targetG: 350 },
] as const;

function cameras(
  m: Messages,
  benchView: string,
): readonly (readonly [PourOverCameraPreset, string])[] {
  return [
    ["bench", benchView],
    ["closeup", m.cameras.closeup],
    ["overhead", m.cameras.overhead],
  ];
}

/** Accepted station samples only: it has no reference to the execution worker. */
export function PourOverPhysicsView(props: Props): React.ReactNode {
  const { sample, setup } = props;
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  return (
    <RecipeSampleStation
      sample={sample}
      samples={props.samples}
      scene={(element) => new PourOverScene(element, setup)}
      unavailable={words.robotUnavailable}
      label={m.label}
      attributes={{
        "data-pour-over-phase": sample?.control.phase,
        "data-pour-over-step": sample?.step,
      }}
      camera="bench"
      cameras={cameras(m, words.benchView)}
    >
      {sample === null ? (
        <p>{m.waiting}</p>
      ) : (
        <PourOverStatus sample={sample} />
      )}
      <p className="pour-over-note">{m.note}</p>
    </RecipeSampleStation>
  );
}

function PourOverStatus(props: Readonly<{ sample: PourOverSample }>) {
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const stageLabel = useMessages(RECIPE_MESSAGES).station.stage;
  const { control, scale, water, outcome } = props.sample;
  const activePour = /^pour-(\d)$/u.exec(control.phase);
  const activePourIndex = activePour !== null ? Number(activePour[1]) : null;
  return (
    <div className="pour-over-status">
      {outcome?.kind === "failed" && (
        <p role="alert" data-pour-over-failure={outcome.reason}>
          {m.failed(failureText(m, outcome.reason))}
        </p>
      )}
      <div className="pour-over-steps" aria-label={m.progress}>
        {POUR_STEPS.map((item) => {
          const done =
            outcome?.kind === "completed" ||
            (control.nextTargetG === null &&
              control.brewS !== null &&
              activePourIndex === null) ||
            (control.nextTargetG !== null &&
              control.nextTargetG > item.targetG);
          const active = activePourIndex === item.pour;
          const state = active ? "active" : done ? "done" : "pending";
          return (
            <div
              key={item.pour}
              className="pour-over-step-pill"
              data-step-state={state}
            >
              <span>{item.pour === 1 ? m.bloom : m.pour(item.pour)}</span>
              <strong>{item.targetG} g</strong>
            </div>
          );
        })}
      </div>
      <dl className="pour-over-kpi-strip">
        <dt>{stageLabel}</dt>
        <dd data-pour-over-stage>
          {outcome?.kind === "completed"
            ? m.brewComplete
            : outcome?.kind === "failed"
              ? words.stoppedAfterFailure
              : stageText(m, control.phase, control.stage)}
        </dd>
        <dt>{words.brewTime}</dt>
        <dd data-pour-over-brew-seconds={control.brewS ?? undefined}>
          {control.brewS === null ? m.notStarted : clock(control.brewS)}
        </dd>
        <dt>{m.scale}</dt>
        <dd data-pour-over-scale={scale.readingG ?? undefined}>
          {scale.readingG === null || !scale.tared
            ? m.notTared
            : `${scale.readingG.toFixed(1)} g${scale.stable ? "" : m.settling}`}
        </dd>
        <dt>{m.kettle}</dt>
        <dd data-pour-over-kettle={water.kettleG.toFixed(1)}>
          {m.kettleText(water.kettleG.toFixed(1), water.kettleC.toFixed(1))}
        </dd>
        <dt>{m.server}</dt>
        <dd data-pour-over-beverage={water.serverG.toFixed(3)}>
          {water.serverG.toFixed(1)} g
          {outcome?.kind === "completed" &&
            m.measured((outcome.beverageMg / 1000).toFixed(3))}
        </dd>
      </dl>
      {control.deviations.length > 0 && (
        <section aria-label={words.brewDeviations}>
          <h4>{words.deviations}</h4>
          <ul>
            {control.deviations.map((deviation, index) => (
              <li key={index} data-pour-over-deviation={deviation.kind}>
                {deviationText(m, deviation)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {physicsEvidenceVisible() && (
        <details>
          <summary>Water accounting</summary>
          <dl>
            <dt>Pour rate</dt>
            <dd>
              {water.flowGS > 0.05
                ? `${water.flowGS.toFixed(1)} g/s`
                : "0.0 g/s · idle"}
            </dd>
            <dt>Next target</dt>
            <dd>
              {control.nextTargetG === null
                ? "No pour remains"
                : `${control.nextTargetG} g cumulative`}
            </dd>
            <dt>Coffee bed</dt>
            <dd>
              {(water.absorbedG + water.freeG).toFixed(1)} g slurry at{" "}
              {water.bedC.toFixed(1)} °C
            </dd>
            <dt>Poured from the kettle</dt>
            <dd>{water.pouredG.toFixed(2)} g</dd>
            <dt>In the air</dt>
            <dd>{water.airborneG.toFixed(2)} g</dd>
            <dt>In the bed</dt>
            <dd>
              {(water.absorbedG + water.freeG).toFixed(2)} g (
              {water.freeG.toFixed(2)} g free)
            </dd>
            <dt>Off the bed area</dt>
            <dd>{water.offBedG.toFixed(2)} g</dd>
            <dt>Spilled</dt>
            <dd data-pour-over-spill={water.spillG.toFixed(3)}>
              {water.spillG.toFixed(2)} g
            </dd>
            <dt>Evaporated</dt>
            <dd>{water.evaporatedG.toFixed(2)} g</dd>
          </dl>
        </details>
      )}
    </div>
  );
}

function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function stageText(m: Messages, phase: string, stage: string | null): string {
  const pour = /^pour-(\d)$/u.exec(phase);
  if (pour !== null) {
    const step =
      stage === "pretilt" ||
      stage === "approach" ||
      stage === "regulate" ||
      stage === "cut-off" ||
      stage === "settle" ||
      stage === "top-up"
        ? m.pourSteps[stage]
        : m.pourSteps.upright;
    return m.pourOf(pour[1] ?? "", step);
  }
  const rest = /^rest-(\d)$/u.exec(phase);
  if (rest !== null)
    return rest[1] === "1" ? m.bloomRest : m.restBefore(rest[1] ?? "");
  if (phase.startsWith("return-")) return m.returning;
  switch (phase) {
    case "prepared":
      return m.phases.prepared;
    case "approach":
    case "insert":
      return m.phases.approach;
    case "grasp":
      return m.phases.grasp;
    case "lift":
      return m.phases.lift;
    case "transfer":
      return m.phases.transfer;
    case "tare":
      return m.phases.tare;
    case "drainage":
      return m.phases.drainage;
    case "brewed":
      return m.brewComplete;
    case "held":
      return m.phases.held;
    default:
      return phase;
  }
}

function failureText(m: Messages, reason: string): string {
  switch (reason) {
    case "lost-grasp":
    case "collision":
    case "unreachable":
    case "placement-failed":
    case "drainage-timeout":
    case "execution-error":
      return m.failures[reason];
    default:
      return reason;
  }
}

function deviationText(m: Messages, deviation: PourOverDeviation): string {
  switch (deviation.kind) {
    case "pour-start":
      return m.pourStart(deviation.pour + 1, deviation.offsetS.toFixed(1));
    case "pour-mass":
      return m.pourMass(deviation.pour + 1, deviation.errorG.toFixed(1));
    case "pour-duration":
      return m.pourDuration(deviation.pour + 1, deviation.seconds.toFixed(1));
    case "brew-time":
      return m.brewTook(clock(deviation.seconds));
    case "kettle-exhausted":
      return m.kettleExhausted(deviation.pour + 1);
    default:
      return assertNever(deviation);
  }
}
