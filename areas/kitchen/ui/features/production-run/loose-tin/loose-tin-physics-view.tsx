import React from "react";
import { ROBOTS } from "@kiji-kinetics/bakery-model/bakery-robots";
import type { LooseTinSample } from "@kiji-kinetics/production-simulation/recipes/loose-tin/sample";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { RecipeSampleStation } from "../shared/recipe-station";
import {
  LooseTinScene,
  type LooseTinCameraPreset,
  type LooseTinSceneSetup,
} from "./loose-tin-scene";

type Props = Readonly<{
  setup: LooseTinSceneSetup;
  sample: LooseTinSample | null;
  samples?: readonly LooseTinSample[];
}>;

const MESSAGES = defineMessages({
  en: {
    unavailable: "The loose-tin cell visual is unavailable.",
    label: "Accepted loose-tin payload state",
    waiting: "Waiting for an accepted loose-tin sample.",
    note: "Live 500 Hz MuJoCo 4.0.0 simulates 8 independent free-joint tins (125 g each) on the 400 × 300 mm stainless tray deck.",
    cameras: {
      overview: "Overview",
      tray: "Tray close-up",
      oven: "Oven",
      overhead: "Top",
    },
    regimes: {
      financier: "8× financier tins (76 × 48 × 22 mm)",
      tallMould: "8× tall moulds (Ø36 × 48 mm)",
    },
    kpi: {
      robot: "Cobot arm",
      regime: "Tin regime",
      params: "Friction · speed",
      phase: "Phase",
      maxSlip: "Peak tin slip",
      maxTilt: "Peak tin tilt",
      trayAccel: "Peak horizontal accel",
      trayTilt: "Peak tray tilt",
      rimHits: "Rim impact steps",
      tipped: "Tipped / ejected",
      trayErr: "Oven Rail #2 error",
    },
    safe: "SAFE CARRY · < 5 mm slip, 0 tips",
    exceeded: "LIMIT EXCEEDED · slip, tip, or placement beyond safe threshold",
  },
  ja: {
    unavailable: "自由焼き型セルの3D表示は利用できません。",
    label: "確定した自由焼き型の搬送状態",
    waiting: "確定した焼き型搬送サンプルを待っています。",
    note: "500 Hz の MuJoCo 4.0.0 で独立した自由関節の焼き型8個（各 125 g）を天板上で物理シミュレーションします。",
    cameras: {
      overview: "全体",
      tray: "天板アップ",
      oven: "オーブン",
      overhead: "俯瞰",
    },
    regimes: {
      financier: "フィナンシェ型 8個（76 × 48 × 22 mm）",
      tallMould: "背高モールド 8個（Ø36 × 48 mm）",
    },
    kpi: {
      robot: "協働ロボット",
      regime: "焼き型の種類",
      params: "摩擦係数 · 倍速",
      phase: "工程",
      maxSlip: "最大滑り量",
      maxTilt: "焼き型最大傾き",
      trayAccel: "水平最大加速度",
      trayTilt: "天板最大傾き",
      rimHits: "縁衝突ステップ",
      tipped: "転倒 / 脱落",
      trayErr: "段2 位置誤差",
    },
    safe: "安全搬送 · 滑り 5 mm 未満、転倒 0",
    exceeded: "限界超過 · 滑り・転倒・配置誤差のいずれかが許容値を超えました",
  },
});

export function LooseTinPhysicsView({
  setup,
  sample,
  samples,
}: Props): React.ReactNode {
  const m = useMessages(MESSAGES);
  const cameras: readonly (readonly [LooseTinCameraPreset, string])[] = [
    ["overview", m.cameras.overview],
    ["tray", m.cameras.tray],
    ["oven", m.cameras.oven],
    ["overhead", m.cameras.overhead],
  ];

  const report = sample?.report ?? null;

  return (
    <RecipeSampleStation
      key={`${setup.robot}:${setup.regime}:${setup.geometry.length}`}
      sample={sample}
      samples={samples}
      scene={(container) => new LooseTinScene(container, setup)}
      unavailable={m.unavailable}
      label={m.label}
      attributes={{
        "data-loose-tin-robot": setup.robot,
        "data-loose-tin-regime": setup.regime,
        "data-loose-tin-step": sample?.step,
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
                <dt>{m.kpi.robot}</dt>
                <dd>{ROBOTS[setup.robot].label}</dd>
              </div>
              <div>
                <dt>{m.kpi.regime}</dt>
                <dd>
                  {setup.regime === "financier"
                    ? m.regimes.financier
                    : m.regimes.tallMould}
                </dd>
              </div>
              <div>
                <dt>{m.kpi.params}</dt>
                <dd>
                  μ={setup.tinFriction.toFixed(2)} ·{" "}
                  {setup.speedScale.toFixed(1)}×
                </dd>
              </div>
              <div>
                <dt>{m.kpi.phase}</dt>
                <dd>
                  {sample.control.phase}
                  {sample.control.elapsedS === null
                    ? ""
                    : ` (${sample.control.elapsedS.toFixed(1)} s)`}
                </dd>
              </div>
              <div>
                <dt>{m.kpi.maxSlip}</dt>
                <dd>{sample.maxTinSlipMm.toFixed(2)} mm</dd>
              </div>
              <div>
                <dt>{m.kpi.maxTilt}</dt>
                <dd>{sample.maxTinTiltDeg.toFixed(1)}°</dd>
              </div>
              <div>
                <dt>{m.kpi.trayAccel}</dt>
                <dd>{sample.maxTrayAccelMps2.toFixed(2)} m/s²</dd>
              </div>
              <div>
                <dt>{m.kpi.trayTilt}</dt>
                <dd>{sample.maxTrayTiltDeg.toFixed(2)}°</dd>
              </div>
              <div>
                <dt>{m.kpi.rimHits}</dt>
                <dd>{sample.rimImpactSteps}</dd>
              </div>
              <div>
                <dt>{m.kpi.tipped}</dt>
                <dd>
                  {sample.tippedCount} / {sample.ejectedCount}
                </dd>
              </div>
              {report !== null && (
                <div>
                  <dt>{m.kpi.trayErr}</dt>
                  <dd>{report.measurements.trayPlacedErrMm.toFixed(2)} mm</dd>
                </div>
              )}
            </dl>
            {report !== null && (
              <p className="pour-over-status" role="status">
                {report.measurements.safeCarry ? m.safe : m.exceeded}
              </p>
            )}
            <p className="pour-over-note">{m.note}</p>
          </>
        )}
      </div>
    </RecipeSampleStation>
  );
}
