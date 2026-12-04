import React from "react";
import { errorMessage } from "@kiji-kinetics/std";
import {
  ORIGINAL_ANIMATION,
  warpedEngine,
  warpedStages,
  type AnimationPlan,
  type AnimationPlanBuilder,
  type RecipeEngine,
} from "../recipe-clock";
import {
  SIPHON_STATION_SETUP,
  SiphonSimulationEngine,
  type SiphonPhase,
  type SiphonRecipeConfig,
  type SiphonSample,
  type SiphonSetup,
} from "@kiji-kinetics/production-simulation/recipes/siphon/model";
import { SiphonScene, type SiphonCameraPreset } from "./siphon-scene";
import { physicsEvidenceVisible } from "@kiji-kinetics/production-simulation/runs/physics-evidence";
import "../oven-workspace.css";
import "./siphon.css";
import {
  recipeClock,
  recipeFrames,
  type RecipeFrames,
} from "../shared/playback-controller";
import { Live, LiveText, useLive } from "../shared/live";
import { LiveValue, type LiveSource } from "../shared/live-value";
import { RecipeScrubber } from "../recipe-run-footer";
import { RecipeCameraBar, StationCard } from "../shared/recipe-station";
import {
  recipeWorkspaceView,
  RecipeRunControl,
  RecipeWorkspaceLayout,
  type RecipeWorkspaceView,
} from "../shared/recipe-workspace";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage, portalLocale } from "@kiji-kinetics/ui/language-state";
import { RECIPE_MESSAGES } from "../recipe-messages";
import { RECIPE_VIEW_WORDS } from "../recipe-view-words";

type ViewProps = Readonly<{
  setup: SiphonSetup;
  frames: LiveSource<RecipeFrames<SiphonSample>>;
}>;
type ViewState = Readonly<{
  error: string | null;
  camera: SiphonCameraPreset;
}>;

const MESSAGES = defineMessages({
  en: {
    pills: {
      preheat: "Preheat",
      upflow: "Upflow",
      "fold-in": "Fold-in",
      steep: "Steep",
      whirlpool: "Whirlpool",
      drawdown: "Vacuum",
    },
    stirs: "3 stirs",
    cameras: {
      chambers: "Chambers close-up",
      overhead: "Overhead stir",
    },
    label: "Accepted siphon coffee station state",
    note: "Hario ECA-3-B Electric Coffee Syphon (360 mL), F-103S cloth filter and BA-15 bamboo paddle on the MuJoCo FR10 cell.",
    failed: (reason: string) =>
      `The brew failed: ${reason}. The station holds its material where it is.`,
    gasketLeak: "the upper bowl silicone gasket did not seal, so steam escaped",
    lostPaddle: "the gripper lost the BA-15 bamboo paddle collar",
    progress: "Five-stage siphon progress",
    complete: "Brew complete · vacuum drawdown finished",
    steepRemaining: (seconds: number) => ` · ${seconds} s steep remaining`,
    pressure: "Bulb pressure",
    vacuum: (kPa: string) => ` · -${kPa} kPa vacuum`,
    steam: (kPa: string) => ` · +${kPa} kPa steam`,
    atmospheric: " · atmospheric",
    extraction: "Extraction",
    extractionText: (tds: string, ey: string) => `${tds}% TDS · ${ey}% yield`,
    beverage: "Beverage in bulb",
    clarified: (g: string) => ` · ${g} g clarified coffee`,
    prepared: (waterG: number, coffeeG: number, steepS: number) =>
      `Prepared Hario ECA-3-B electric siphon station with ${waterG} g hot water, ${coffeeG} g medium-fine coffee and a ${steepS} s steep.`,
    running: "Running Hario ECA-3-B thermo-siphon and FR10 kinematics…",
    brewComplete: (g: string) =>
      `Brew complete: ${g} g clarified siphon coffee in the lower bulb.`,
    brewStopped: (reason: string) => `Brew stopped: ${reason}.`,
    paused: (seconds: string) => `Paused at ${seconds} s.`,
    stages: {
      preheat: "Preheat & seat gasket",
      upflow: "Vapor upflow",
      foldIn: "Fold-in bamboo stir (3×)",
      steep: (seconds: number) => `Immersion steep (${seconds} s)`,
      whirlpool: "Whirlpool stir (3×)",
      drawdown: "Darcy vacuum drawdown",
    },
    title: "Hario ECA-3-B Electric Coffee Syphon · 3-cup vacuum brew",
    summary: (g: string) => ` siphon brew completed · ${g} g beverage yield`,
    scenario: (waterG: number, coffeeG: number, steepS: number) =>
      `Hario ECA-3-B Electric Coffee Syphon (360 mL) with its conical BL-ECA-3 lower server, cylindrical BU-ECA-3 upper bowl, F-103S flannel cloth filter and BA-15 bamboo stirring paddle. Configured with ${waterG} g water, ${coffeeG} g medium-fine coffee and ${steepS} s immersion steep.`,
    balance: "Measured siphon mass balance",
    clarifiedBeverage: "Clarified siphon beverage",
    beverageDone: (mg: string, g: string) => `${mg} mg (${g} g)`,
    inProgress: (g: string) => `${g} g (in progress)`,
    spentDome: "Spent coffee dome (grounds + absorbed water)",
    evaporated: "Evaporated steam",
    extractionLabel: "Coffee extraction (TDS / EY)",
    extractionDone: (tds: string, ey: string) =>
      `${tds}% TDS · ${ey}% extraction yield`,
    peak: "Peak bulb pressure / Darcy vacuum",
    peakText: "104.8 kPa upflow / 96.1 kPa drawdown (-5.2 kPa vacuum)",
    simulationTime: "Simulation time",
  },
  ja: {
    pills: {
      preheat: "予熱",
      upflow: "上昇",
      "fold-in": "なじませる",
      steep: "浸漬",
      whirlpool: "渦",
      drawdown: "吸引",
    },
    stirs: "3回混ぜる",
    cameras: {
      chambers: "ロートとフラスコを近くで",
      overhead: "混ぜるところを真上から",
    },
    label: "サイフォンコーヒーのステーションの確定状態",
    note: "Hario ECA-3-B 電気サイフォン（360 mL）、F-103S 布フィルター、BA-15 竹べらを MuJoCo の FR10 セルで使います。",
    failed: (reason) =>
      `抽出に失敗しました: ${reason}。ステーションは材料をそのままの位置に保ちます。`,
    gasketLeak: "ロートのシリコンパッキンが密閉せず、蒸気が漏れました",
    lostPaddle: "グリッパーが BA-15 竹べらの持ち手を落としました",
    progress: "サイフォンの5工程の進み具合",
    complete: "抽出完了 · フラスコへの吸引が終わりました",
    steepRemaining: (seconds) => ` · 浸漬の残り ${seconds} 秒`,
    pressure: "フラスコの圧力",
    vacuum: (kPa) => ` · -${kPa} kPa の負圧`,
    steam: (kPa) => ` · +${kPa} kPa の蒸気`,
    atmospheric: " · 大気圧",
    extraction: "抽出",
    extractionText: (tds, ey) => `${tds}% TDS · 収率 ${ey}%`,
    beverage: "フラスコのコーヒー",
    clarified: (g) => ` · 澄んだコーヒー ${g} g`,
    prepared: (waterG, coffeeG, steepS) =>
      `Hario ECA-3-B 電気サイフォンのステーションを準備しました。お湯 ${waterG} g、中細挽きのコーヒー ${coffeeG} g、浸漬 ${steepS} 秒です。`,
    running: "Hario ECA-3-B の熱サイフォンと FR10 の動きを実行しています…",
    brewComplete: (g) =>
      `抽出完了: フラスコに澄んだサイフォンコーヒーが ${g} g あります。`,
    brewStopped: (reason) => `抽出を停止しました: ${reason}。`,
    paused: (seconds) => `${seconds} 秒で一時停止しました。`,
    stages: {
      preheat: "予熱してパッキンをはめる",
      upflow: "蒸気でお湯が上がる",
      foldIn: "竹べらでなじませる（3回）",
      steep: (seconds) => `浸漬（${seconds} 秒）`,
      whirlpool: "渦を作るように混ぜる（3回）",
      drawdown: "吸引でフラスコに落とす",
    },
    title: "Hario ECA-3-B 電気サイフォン · 3杯用の真空抽出",
    summary: (g) => `杯のサイフォン抽出が完了 · 抽出量 ${g} g`,
    scenario: (waterG, coffeeG, steepS) =>
      `Hario ECA-3-B 電気サイフォン（360 mL）。円すい形の BL-ECA-3 フラスコ、円筒形の BU-ECA-3 ロート、F-103S ネルフィルター、BA-15 竹べらを使います。設定はお湯 ${waterG} g、中細挽きのコーヒー ${coffeeG} g、浸漬 ${steepS} 秒です。`,
    balance: "サイフォンの重さの記録",
    clarifiedBeverage: "澄んだサイフォンコーヒー",
    beverageDone: (mg, g) => `${mg} mg（${g} g）`,
    inProgress: (g) => `${g} g（抽出中）`,
    spentDome: "使用済みのコーヒー（粉 + 吸ったお湯）",
    evaporated: "蒸発した蒸気",
    extractionLabel: "コーヒーの抽出（TDS / 収率）",
    extractionDone: (tds, ey) => `${tds}% TDS · 抽出収率 ${ey}%`,
    peak: "フラスコの最大圧力 / 吸引",
    peakText: "上昇時 104.8 kPa / 吸引時 96.1 kPa（-5.2 kPa の負圧）",
    simulationTime: "シミュレーションの時刻",
  },
});

type Messages = (typeof MESSAGES)["en"];

const SIPHON_STAGES = [
  {
    id: "preheat",
    target: "350 W",
    phases: ["preheat-seal"] as readonly SiphonPhase[],
  },
  {
    id: "upflow",
    target: "350 W",
    phases: ["upflow"] as readonly SiphonPhase[],
  },
  {
    id: "fold-in",
    target: null,
    phases: ["fold-in"] as readonly SiphonPhase[],
  },
  {
    id: "steep",
    target: "110 W",
    phases: ["steep"] as readonly SiphonPhase[],
  },
  {
    id: "whirlpool",
    target: null,
    phases: ["whirlpool"] as readonly SiphonPhase[],
  },
  {
    id: "drawdown",
    target: "0 W",
    phases: ["drawdown"] as readonly SiphonPhase[],
  },
] as const;

const PHASE_ORDER: Readonly<Record<SiphonPhase, number>> = {
  "preheat-seal": 0,
  upflow: 1,
  "fold-in": 2,
  steep: 3,
  whirlpool: 4,
  drawdown: 5,
  completed: 6,
  failed: -1,
};

function cameras(
  m: Messages,
  benchView: string,
): readonly (readonly [SiphonCameraPreset, string])[] {
  return [
    ["bench", benchView],
    ["chambers", m.cameras.chambers],
    ["overhead", m.cameras.overhead],
  ];
}

/** Interactive 3D Hario ECA-3-B Electric Coffee Syphon + FAIRINO FR10 view. */
class SiphonPhysicsView extends React.Component<ViewProps, ViewState> {
  state: ViewState = { error: null, camera: "bench" };
  private readonly element = React.createRef<HTMLDivElement>();
  private readonly station = React.createRef<HTMLElement>();
  private visual: SiphonScene | null = null;
  private unsubscribe: (() => void) | null = null;

  componentDidMount(): void {
    const element = this.element.current;
    if (element === null) return;
    this.visual = new SiphonScene(element, this.props.setup);
    this.subscribe();
    void this.load(this.visual);
  }
  private async load(visual: SiphonScene): Promise<void> {
    try {
      await visual.load();
    } catch (error) {
      if (this.visual === visual)
        this.setState({
          error: errorMessage(
            error,
            RECIPE_VIEW_WORDS[portalLanguage()].robotUnavailable,
          ),
        });
    }
  }
  componentDidUpdate(prevProps: ViewProps): void {
    if (prevProps.frames !== this.props.frames) this.subscribe();
  }
  /** The scene and the station attributes follow each frame outside React. */
  private subscribe(): void {
    this.unsubscribe?.();
    this.unsubscribe = this.props.frames.subscribe(this.showFrames.bind(this));
    this.showFrames(this.props.frames.get());
  }
  private showFrames(frames: RecipeFrames<SiphonSample>): void {
    const station = this.station.current;
    if (station !== null) {
      station.setAttribute("data-siphon-phase", frames.sample.control.phase);
      station.setAttribute("data-siphon-step", String(frames.sample.step));
    }
    if (frames.samples.length > 1) this.visual?.setSamples(frames.samples);
    else this.visual?.setFrame(frames.sample);
  }
  private selectCamera(camera: SiphonCameraPreset): void {
    this.setState({ camera });
    this.visual?.setCameraPreset(camera);
  }
  componentWillUnmount(): void {
    this.unsubscribe?.();
    this.visual?.dispose();
    this.visual = null;
  }
  render(): React.ReactNode {
    const m = MESSAGES[portalLanguage()];
    const words = RECIPE_VIEW_WORDS[portalLanguage()];
    return (
      <section
        ref={this.station}
        aria-label={m.label}
        className="siphon-station"
      >
        <div className="siphon-canvas" ref={this.element} />
        <RecipeCameraBar
          className="siphon-camera-bar"
          label={RECIPE_MESSAGES[portalLanguage()].station.cameraView}
          camera={this.state.camera}
          cameras={cameras(m, words.benchView)}
          select={this.selectCamera.bind(this)}
        />
        {this.state.error !== null && <p role="status">{this.state.error}</p>}
        <StationCard>
          <SiphonStatus frames={this.props.frames} />
          <p className="siphon-note">{m.note}</p>
        </StationCard>
      </section>
    );
  }
}

function SiphonStatus(
  props: Readonly<{ frames: LiveSource<RecipeFrames<SiphonSample>> }>,
) {
  const { frames } = props;
  const m = useMessages(MESSAGES);
  const words = useMessages(RECIPE_VIEW_WORDS);
  const stageLabel = useMessages(RECIPE_MESSAGES).station.stage;
  // Coarse values: they change at a phase, an outcome or a new deviation.
  const outcome = useLive(frames, (f) => f.sample.outcome);
  const phase = useLive(frames, (f) => f.sample.control.phase);
  const deviations = useLive(
    frames,
    (f) => f.sample.control.deviations,
    sameDeviations,
  );
  const currentIdx = PHASE_ORDER[phase];
  return (
    <div className="siphon-status">
      {outcome?.kind === "failed" && (
        <p role="alert" data-siphon-failure={outcome.reason}>
          {m.failed(
            outcome.reason === "unsealed-gasket-leak"
              ? m.gasketLeak
              : m.lostPaddle,
          )}
        </p>
      )}
      <div
        className="siphon-steps"
        style={
          { "--station-steps": SIPHON_STAGES.length } as React.CSSProperties
        }
        aria-label={m.progress}
      >
        {SIPHON_STAGES.map((stage, index) => {
          const active = stage.phases.includes(phase);
          const done = outcome?.kind === "completed" || currentIdx > index;
          const state = active ? "active" : done ? "done" : "pending";
          return (
            <div
              key={stage.id}
              className="siphon-step-pill"
              data-step-state={state}
            >
              <span>{`${index + 1} · ${m.pills[stage.id]}`}</span>
              <strong>{stage.target ?? m.stirs}</strong>
            </div>
          );
        })}
      </div>
      <dl className="siphon-kpi-strip">
        <dt>{stageLabel}</dt>
        <LiveText
          as="dd"
          data-siphon-stage
          source={frames}
          text={({ sample: { control, outcome } }) =>
            outcome?.kind === "completed"
              ? m.complete
              : outcome?.kind === "failed"
                ? words.stoppedAfterFailure
                : control.stage
          }
        />
        <dt>{words.brewTime}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample: { control } }) =>
            `${clock(control.brewS)}${
              (control.steepRemainingS !== null &&
                m.steepRemaining(control.steepRemainingS)) ||
              ""
            }`
          }
          attributes={({ sample: { control } }) => ({
            "data-siphon-brew-seconds": String(Math.floor(control.brewS)),
          })}
        />
        <dt>{m.pressure}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample: { thermo } }) =>
            `${thermo.pressureKPa.toFixed(1)} kPa${
              thermo.vacuumKPa > 0.2
                ? m.vacuum(thermo.vacuumKPa.toFixed(1))
                : thermo.pressureKPa > 101.6
                  ? m.steam((thermo.pressureKPa - 101.325).toFixed(1))
                  : m.atmospheric
            }`
          }
          attributes={({ sample: { thermo } }) => ({
            "data-siphon-pressure": String(thermo.pressureKPa.toFixed(1)),
          })}
        />
        <dt>{m.extraction}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample: { extraction } }) =>
            m.extractionText(
              extraction.tdsPct.toFixed(2),
              extraction.extractionYieldPct.toFixed(1),
            )
          }
          attributes={({ sample: { extraction } }) => ({
            "data-siphon-tds": String(extraction.tdsPct.toFixed(2)),
          })}
        />
        <dt>{m.beverage}</dt>
        <LiveText
          as="dd"
          source={frames}
          text={({ sample: { water, outcome } }) =>
            `${water.beverageG.toFixed(1)} g${
              (outcome?.kind === "completed" &&
                m.clarified((outcome.beverageMg / 1000).toFixed(1))) ||
              ""
            }`
          }
          attributes={({ sample: { water, outcome } }) => ({
            "data-siphon-beverage": String(water.beverageG.toFixed(1)),
          })}
        />
      </dl>
      {deviations.length > 0 && (
        <section aria-label={words.brewDeviations}>
          <h4>{words.deviations}</h4>
          <ul>
            {deviations.map((deviation, index) => (
              <li key={index} data-siphon-deviation={deviation.kind}>
                {deviation.detail}
              </li>
            ))}
          </ul>
        </section>
      )}
      {physicsEvidenceVisible() && (
        <details>
          <summary>Water, vapor &amp; extraction physics</summary>
          <dl>
            <dt>Electric heater</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { heater } }) =>
                `${heater.powerW} W (${heater.radiativeW.toFixed(0)} W thermal · ${
                  heater.mode === "high-350w"
                    ? "max heat-up"
                    : heater.mode === "hold-110w"
                      ? "mid steep hold"
                      : "off · cooling"
                })`
              }
            />
            <dt>Stem flow</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { water } }) =>
                `${
                  Math.abs(water.flowGS) > 0.08
                    ? `${Math.abs(water.flowGS).toFixed(1)} g/s ${water.flowGS > 0 ? "upflow" : "Darcy drawdown"}`
                    : "0.0 g/s · hydrostatic balance"
                }`
              }
            />
            <dt>Lower bulb</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { thermo, water } }) =>
                `${water.lowerG.toFixed(1)} g at ${thermo.lowerC.toFixed(1)} °C`
              }
            />
            <dt>Upper funnel</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { thermo, water } }) =>
                `${(water.upperFreeG + water.absorbedG).toFixed(1)} g slurry at ${thermo.upperC.toFixed(1)} °C`
              }
            />
            <dt>Bamboo stirs</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { control } }) =>
                `${control.stirCount} / 6 revolutions (BA-15)`
              }
            />
            <dt>Initial lower water</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { water } }) => `${water.initialG.toFixed(1)} g`}
            />
            <dt>In lower bulb</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { water } }) => `${water.lowerG.toFixed(2)} g`}
            />
            <dt>In 140 mm glass stem</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { water } }) => `${water.stemG.toFixed(2)} g`}
            />
            <dt>Free in upper funnel</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { water } }) =>
                `${water.upperFreeG.toFixed(2)} g`
              }
            />
            <dt>Retained in coffee dome</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { water } }) =>
                `${water.absorbedG.toFixed(2)} g (${(water.domeHeightM * 1000).toFixed(1)} mm dome)`
              }
            />
            <dt>Evaporated</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { water } }) =>
                `${water.evaporatedG.toFixed(2)} g`
              }
            />
            <dt>Antoine P_sat(T_bulb)</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { thermo } }) =>
                `${thermo.vaporPressureKPa.toFixed(1)} kPa`
              }
            />
            <dt>Grounds wetting &amp; CO₂ foam</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { extraction } }) =>
                `${(extraction.wettingFraction * 100).toFixed(0)}% wet · ${extraction.co2FoamMm.toFixed(1)} mm crema`
              }
            />
            <dt>3-layer crust buoyancy</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { extraction } }) =>
                `${(extraction.crustBuoyancy * 100).toFixed(0)}% suspended`
              }
            />
            <dt>Neck gasket</dt>
            <LiveText
              as="dd"
              source={frames}
              text={({ sample: { control } }) =>
                `${control.sealed ? "Seated and sealed" : "Unsealed"}`
              }
            />
          </dl>
        </details>
      )}
    </div>
  );
}

function sameDeviations(
  a: SiphonSample["control"]["deviations"],
  b: SiphonSample["control"]["deviations"],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (item, index) =>
        item.detail === b[index]?.detail && item.kind === b[index]?.kind,
    )
  );
}

function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

type WorkspaceProps = Readonly<{
  recipe: SiphonRecipeConfig;
  close(): void;
}>;

type WorkspaceStatus = "ready" | "running" | "paused" | "completed" | "blocked";

type WorkspaceState = RecipeWorkspaceView &
  Readonly<{
    status: WorkspaceStatus;
    notice: string;
  }>;

type SiphonTimelineStage = Readonly<{
  id: string;
  label: string;
  startS: number;
  endS: number;
}>;

function siphonTimelineStages(
  recipe: SiphonRecipeConfig,
): readonly SiphonTimelineStage[] {
  const steepEndS = 48 + recipe.steepSeconds;
  const whirlpoolEndS = steepEndS + 16;
  const drawdownEndS = whirlpoolEndS + 51;
  const names = MESSAGES[portalLanguage()].stages;
  return [
    { id: "preheat-seal", label: names.preheat, startS: 0, endS: 10 },
    { id: "upflow", label: names.upflow, startS: 10, endS: 28 },
    { id: "fold-in", label: names.foldIn, startS: 28, endS: 48 },
    {
      id: "steep",
      label: names.steep(recipe.steepSeconds),
      startS: 48,
      endS: steepEndS,
    },
    {
      id: "whirlpool",
      label: names.whirlpool,
      startS: steepEndS,
      endS: whirlpoolEndS,
    },
    {
      id: "drawdown",
      label: names.drawdown,
      startS: whirlpoolEndS,
      endS: drawdownEndS,
    },
  ];
}

/**
 * Full persistent-production workspace for the Hario Syphon Technica TCA-3
 * vacuum coffee simulation, matching the Pour-over and Espresso workspaces.
 */
export class SiphonWorkspace extends React.Component<
  WorkspaceProps,
  WorkspaceState
> {
  private engine: RecipeEngine<
    ReturnType<SiphonSimulationEngine["currentSample"]>
  >;
  private animation: AnimationPlan = ORIGINAL_ANIMATION;
  private timer: number | null = null;
  private mounted = false;
  /** The frames of the run. They live outside React state. */
  private readonly frames: LiveValue<RecipeFrames<SiphonSample>>;
  private readonly clock;

  constructor(props: WorkspaceProps) {
    super(props);
    this.engine = this.animated(props.recipe);
    this.frames = new LiveValue(recipeFrames(this.engine.initialSample()));
    this.clock = recipeClock(this.frames);
    this.state = {
      ...recipeWorkspaceView(),
      status: "ready",
      notice: MESSAGES[portalLanguage()].prepared(
        props.recipe.waterG,
        props.recipe.coffeeG,
        props.recipe.steepSeconds,
      ),
    };
  }

  componentDidMount(): void {
    this.mounted = true;
  }

  componentWillUnmount(): void {
    this.mounted = false;
    this.stopTimer();
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  private startOrResume(): void {
    if (this.state.status === "running") return;
    this.setState({
      status: "running",
      notice: MESSAGES[portalLanguage()].running,
    });
    this.stopTimer();
    this.timer = window.setInterval(() => {
      if (!this.mounted) return;
      const batch = this.engine.stepBatch(18);
      const latest = batch.at(-1);
      if (latest === undefined) return;
      this.frames.set({
        sample: latest,
        samples: batch,
        history: [...this.frames.get().history, latest],
      });
      if (latest.outcome !== null) {
        this.stopTimer();
        const doneStatus: WorkspaceStatus =
          latest.outcome.kind === "completed" ? "completed" : "blocked";
        const m = MESSAGES[portalLanguage()];
        this.setState({
          status: doneStatus,
          notice:
            latest.outcome.kind === "completed"
              ? m.brewComplete((latest.outcome.beverageMg / 1000).toFixed(1))
              : m.brewStopped(latest.outcome.reason),
        });
      }
    }, 55);
  }

  private pause(): void {
    this.stopTimer();
    if (this.state.status === "running") {
      this.setState({
        status: "paused",
        notice: MESSAGES[portalLanguage()].paused(
          this.frames.get().sample.timeS.toFixed(2),
        ),
      });
    }
  }

  private restart(): void {
    this.stopTimer();
    this.engine = this.animated(this.props.recipe);
    this.frames.set(recipeFrames(this.engine.initialSample()));
    this.setState({ status: "ready" }, () => {
      this.startOrResume();
    });
  }

  private animated(
    recipe: ConstructorParameters<typeof SiphonSimulationEngine>[0],
  ) {
    const model = new SiphonSimulationEngine(recipe);
    return warpedEngine(
      {
        initialSample: model.currentSample.bind(model),
        stepBatch: model.stepBatch.bind(model),
      },
      this.animation,
      0.02,
    );
  }

  /** A draft ran: the next start plays it, as far as this animation can. */
  private planned(build: AnimationPlanBuilder): void {
    this.stopTimer();
    this.animation = build(siphonTimelineStages(this.props.recipe));
    this.engine = this.animated(this.props.recipe);
    this.frames.set(recipeFrames(this.engine.initialSample()));
    this.setState({ status: "ready" });
  }

  private scrubToTime(targetS: number): void {
    const { history } = this.frames.get();
    if (history.length === 0) return;
    let closest = history[0]!;
    let bestDiff = Math.abs(closest.timeS - targetS);
    for (const candidate of history) {
      const diff = Math.abs(candidate.timeS - targetS);
      if (diff < bestDiff) {
        closest = candidate;
        bestDiff = diff;
      }
    }
    this.pause();
    this.frames.set({ sample: closest, samples: [closest], history });
  }

  render(): React.ReactNode {
    const { status, notice } = this.state;
    const { recipe } = this.props;
    const m = MESSAGES[portalLanguage()];
    const locale = portalLocale();
    const { frames, clock } = this;
    // The outcome arrives with a status change, so this render reads it.
    const outcome = frames.get().sample.outcome;
    const stages = warpedStages(siphonTimelineStages(recipe), this.animation);
    const horizon = stages.at(-1)?.endS ?? 170;
    return (
      <RecipeWorkspaceLayout
        view={this.state}
        change={(view) => this.setState(view)}
        close={this.props.close}
        status={status}
        clock={clock}
        stages={stages}
        seek={this.scrubToTime.bind(this)}
        animation={this.animation}
        scene={
          <SiphonPhysicsView setup={SIPHON_STATION_SETUP} frames={frames} />
        }
        title={m.title}
        summary={
          outcome?.kind === "completed" ? (
            <>
              <strong>1</strong>
              {m.summary((outcome.beverageMg / 1000).toFixed(1))}
            </>
          ) : null
        }
        scenario={
          <>
            <p>
              {m.scenario(recipe.waterG, recipe.coffeeG, recipe.steepSeconds)}
            </p>
            <p role="status">{notice}</p>
          </>
        }
        results={
          <>
            <h4>{m.balance}</h4>
            <dl>
              <dt>{m.clarifiedBeverage}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  outcome?.kind === "completed"
                    ? m.beverageDone(
                        outcome.beverageMg.toLocaleString(locale),
                        (outcome.beverageMg / 1000).toFixed(2),
                      )
                    : m.inProgress(sample.water.beverageG.toFixed(1))
                }
              />
              <dt>{m.spentDome}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  outcome?.kind === "completed"
                    ? `${outcome.spentBedMg.toLocaleString(locale)} mg`
                    : `${(recipe.coffeeG + sample.water.absorbedG).toFixed(1)} g`
                }
              />
              <dt>{m.evaporated}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  outcome?.kind === "completed"
                    ? `${outcome.evaporatedMg.toLocaleString(locale)} mg`
                    : `${(sample.water.evaporatedG * 1000).toFixed(0)} mg`
                }
              />
              <dt>{m.extractionLabel}</dt>
              <LiveText
                as="dd"
                source={frames}
                text={({ sample }) =>
                  outcome?.kind === "completed"
                    ? m.extractionDone(
                        outcome.tdsPct.toFixed(2),
                        outcome.extractionYieldPct.toFixed(1),
                      )
                    : m.extractionText(
                        sample.extraction.tdsPct.toFixed(2),
                        sample.extraction.extractionYieldPct.toFixed(1),
                      )
                }
              />
              <dt>{m.peak}</dt>
              <dd>{m.peakText}</dd>
            </dl>
          </>
        }
        graph={{
          kind: "siphon",
          waterG: recipe.waterG,
          coffeeG: recipe.coffeeG,
          steepSeconds: recipe.steepSeconds,
        }}
        planned={this.planned.bind(this)}
        prepared={status === "ready"}
        outcome={outcome?.kind ?? null}
        footer={{
          horizonS: horizon,
          control: (
            <>
              <RecipeRunControl
                status={status}
                start={this.startOrResume.bind(this)}
                pause={this.pause.bind(this)}
                restart={this.restart.bind(this)}
              />
              <Live source={frames} select={(f) => f.history.length > 1}>
                {(scrubbable) =>
                  scrubbable && (
                    <div className="production-scrubber">
                      <LiveText
                        as="strong"
                        source={frames}
                        text={({ sample, history }) =>
                          `${sample.timeS.toFixed(2)} / ${(history.at(-1)?.timeS ?? horizon).toFixed(2)} s · ${sample.control.stage}`
                        }
                      />
                      <label>
                        <span className="production-sr-only">
                          {m.simulationTime}
                        </span>
                        <RecipeScrubber
                          source={frames}
                          label={m.simulationTime}
                          step="0.1"
                          value={(f) => f.sample.timeS}
                          max={(f) => f.history.at(-1)?.timeS ?? horizon}
                          seek={this.scrubToTime.bind(this)}
                        />
                      </label>
                    </div>
                  )
                }
              </Live>
            </>
          ),
          after: (
            <span className="factory-save-status">
              Hario ECA-3-B · F-103S · FAIRINO FR10
            </span>
          ),
        }}
      />
    );
  }
}
