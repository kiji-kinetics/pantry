import React from "react";
import type { TwoArmSample } from "@kiji-kinetics/production-simulation/recipes/two-arm/sample";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { RecipeSampleStation } from "../shared/recipe-station";
import {
  TwoArmScene,
  type TwoArmCameraPreset,
  type TwoArmSceneSetup,
} from "./two-arm-scene";

type Props = Readonly<{
  setup: TwoArmSceneSetup;
  sample: TwoArmSample | null;
  samples?: readonly TwoArmSample[];
}>;

const MESSAGES = defineMessages({
  en: {
    unavailable: "The two-arm cell visual is unavailable.",
    label: "Accepted coupled two-arm state",
    waiting: "Waiting for an accepted two-arm sample.",
    note: "Live 500 Hz MuJoCo 4.0.0 runs two FR10 arms and two independent 400 × 300 mm trays in one shared collision space.",
    cameras: {
      overview: "Overview",
      mouth: "Oven mouth",
      rack: "Cooling rack",
      overhead: "Top",
    },
    modes: {
      overlapped: "Overlapped swap (interlock on)",
      sequential: "Sequential baseline",
      conflict: "Interlock off (collision control)",
    },
    kpi: {
      mode: "Mode",
      elapsed: "Cycle time",
      c1Phase: "Cobot-1 (Loader)",
      c2Phase: "Cobot-2 (Unloader)",
      interlock: "Oven-mouth interlock",
      minArm: "Min arm-to-arm clearance",
      minDoor: "Min door clearance",
      minTray: "Min tray-to-tray clearance",
      contacts: "Inter-arm / tray contacts",
      doorContacts: "Door contacts",
      rackErr: "Baked tray at rack",
      rail2Err: "Fresh tray at Rail #2",
    },
    mouthOpen: "CLEAR",
    mouthHolding: (waitS: string) => `HOLDING (wait ${waitS} s)`,
    complete: "Swap complete · zero collisions",
    failed: (reason: string) => `Halted: ${reason}`,
    prepared: "Prepared",
    reasons: {
      interArmCollision:
        "Inter-arm or tray-to-tray collision detected in shared MuJoCo space",
      doorCollision: "Arm or tray contacted the open oven door",
      placementError: "Final tray placement exceeded tolerance",
      executionError: "A station could not complete a step",
    },
  },
  ja: {
    unavailable: "2台連動セルの3D表示は利用できません。",
    label: "確定した2台連動セルの状態",
    waiting: "確定した2台連動サンプルを待っています。",
    note: "500 Hz の MuJoCo 4.0.0 で2台の FR10 と独立した天板2枚を1つの衝突空間で実行します。",
    cameras: {
      overview: "全体",
      mouth: "オーブン口",
      rack: "冷却ラック",
      overhead: "俯瞰",
    },
    modes: {
      overlapped: "並行スワップ（インターロック有効）",
      sequential: "逐次ベースライン",
      conflict: "インターロック無効（衝突対照）",
    },
    kpi: {
      mode: "モード",
      elapsed: "サイクル時間",
      c1Phase: "Cobot-1（投入）",
      c2Phase: "Cobot-2（取出）",
      interlock: "オーブン口インターロック",
      minArm: "最小アーム間距離",
      minDoor: "最小扉クリアランス",
      minTray: "最小天板間距離",
      contacts: "アーム間・天板間の接触",
      doorContacts: "扉接触",
      rackErr: "冷却ラック上の焼成天板",
      rail2Err: "段2上の投入天板",
    },
    mouthOpen: "通過可",
    mouthHolding: (waitS: string) => `待機中（${waitS} 秒）`,
    complete: "スワップ完了 · 衝突ゼロ",
    failed: (reason: string) => `停止: ${reason}`,
    prepared: "準備完了",
    reasons: {
      interArmCollision:
        "共有衝突空間でアーム間または天板間の衝突を検知しました",
      doorCollision: "アームまたは天板がオーブン扉に接触しました",
      placementError: "天板の最終位置誤差が許容範囲を超えました",
      executionError: "ステーションが 1 ステップを完了できませんでした",
    },
  },
});

export function TwoArmPhysicsView({
  setup,
  sample,
  samples,
}: Props): React.ReactNode {
  const m = useMessages(MESSAGES);
  const cameras: readonly (readonly [TwoArmCameraPreset, string])[] = [
    ["overview", m.cameras.overview],
    ["mouth", m.cameras.mouth],
    ["rack", m.cameras.rack],
    ["overhead", m.cameras.overhead],
  ];

  const report = sample?.report ?? null;
  const reasonLabel = (reason: string): string => {
    if (reason === "inter-arm-collision") return m.reasons.interArmCollision;
    if (reason === "door-collision") return m.reasons.doorCollision;
    if (reason === "placement-error") return m.reasons.placementError;
    if (reason === "execution-error") return m.reasons.executionError;
    return reason;
  };
  const totalContacts =
    (sample?.armToArmContacts ?? 0) + (sample?.trayToTrayContacts ?? 0);
  const minDoor = Math.min(
    sample?.minCobot1ToDoorMm ?? 500,
    sample?.minCobot2ToDoorMm ?? 500,
  );
  const modeLabel =
    setup.mode === "overlapped"
      ? m.modes.overlapped
      : setup.mode === "sequential"
        ? m.modes.sequential
        : m.modes.conflict;

  return (
    <RecipeSampleStation
      key={`${setup.mode}:${setup.geometry.length}`}
      sample={sample}
      samples={samples}
      scene={(container) => new TwoArmScene(container, setup)}
      unavailable={m.unavailable}
      label={m.label}
      attributes={{
        "data-two-arm-mode": setup.mode,
        "data-two-arm-step": sample?.step,
      }}
      camera="overview"
      cameras={cameras}
    >
      <div className="pour-over-status">
        {sample === null ? (
          <p>{m.waiting}</p>
        ) : (
          <>
            <dl className="pour-over-kpi-strip">
              <div>
                <dt>{m.kpi.mode}</dt>
                <dd>{modeLabel}</dd>
              </div>
              <div>
                <dt>{m.kpi.elapsed}</dt>
                <dd>
                  {sample.control.elapsedS === null
                    ? m.prepared
                    : `${sample.control.elapsedS.toFixed(1)} s`}
                </dd>
              </div>
              <div>
                <dt>{m.kpi.c1Phase}</dt>
                <dd>{sample.control.cobot1Phase}</dd>
              </div>
              <div>
                <dt>{m.kpi.c2Phase}</dt>
                <dd>{sample.control.cobot2Phase}</dd>
              </div>
              <div>
                <dt>{m.kpi.interlock}</dt>
                <dd>
                  {sample.mouthFree
                    ? m.mouthOpen
                    : m.mouthHolding(sample.c1InterlockWaitS.toFixed(1))}
                </dd>
              </div>
              <div>
                <dt>{m.kpi.minArm}</dt>
                <dd>{sample.minArmToArmMm.toFixed(1)} mm</dd>
              </div>
              <div>
                <dt>{m.kpi.minDoor}</dt>
                <dd>{minDoor.toFixed(1)} mm</dd>
              </div>
              <div>
                <dt>{m.kpi.minTray}</dt>
                <dd>{sample.minTrayToTrayMm.toFixed(1)} mm</dd>
              </div>
              <div>
                <dt>{m.kpi.contacts}</dt>
                <dd>
                  {totalContacts}
                  {sample.maxInterArmContactN > 0
                    ? ` (peak ${sample.maxInterArmContactN.toFixed(1)} N)`
                    : ""}
                </dd>
              </div>
              <div>
                <dt>{m.kpi.doorContacts}</dt>
                <dd>{sample.doorContacts}</dd>
              </div>
              {report !== null && (
                <>
                  <div>
                    <dt>{m.kpi.rackErr}</dt>
                    <dd>
                      {report.measurements.trayBakedAtRack.posErrMm.toFixed(2)}{" "}
                      mm ·{" "}
                      {report.measurements.trayBakedAtRack.tiltDeg.toFixed(2)}°
                    </dd>
                  </div>
                  <div>
                    <dt>{m.kpi.rail2Err}</dt>
                    <dd>
                      {report.measurements.trayFreshAtRail2.posErrMm.toFixed(2)}{" "}
                      mm ·{" "}
                      {report.measurements.trayFreshAtRail2.tiltDeg.toFixed(2)}°
                    </dd>
                  </div>
                </>
              )}
            </dl>
            {report !== null && (
              <p className="pour-over-status" role="status">
                {report.outcome.kind === "completed"
                  ? m.complete
                  : m.failed(reasonLabel(report.outcome.reason))}
              </p>
            )}
            <p className="pour-over-note">{m.note}</p>
          </>
        )}
      </div>
    </RecipeSampleStation>
  );
}
