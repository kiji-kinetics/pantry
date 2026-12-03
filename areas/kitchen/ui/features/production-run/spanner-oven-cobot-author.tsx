import React from "react";
import {
  parseSettings,
  type Settings,
} from "@kiji-kinetics/bakery-model/bakery";
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import { ROBOTS } from "@kiji-kinetics/bakery-model/bakery-robots";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { preloadRobotVisual } from "../workflow-simulator/spatial/physics-robot-visual";
import { prepareRecipe, RecipeChoice } from "./shared/recipe-form";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { SIMULATOR_WORDS } from "../workflow-simulator/simulator-words";
import {
  SPANNER_ROBOT_ITEMS,
  ovenRouteText,
  preparePersistentOvenRoute,
  spannerRobotShortLabel,
  type SpannerLaunchRequest,
  type SpannerRobotModel,
  type SpannerRunMode,
  type SpannerScenario,
} from "./spanner-oven-cobot";

type BatchCountOption = "1" | "2" | "3";

type BatchItem = Readonly<{ value: BatchCountOption; label: string }>;

const MESSAGES = defineMessages({
  en: {
    batchItems: [
      { value: "1", label: "1 batch · 1 tray (fastest)" },
      { value: "2", label: "2 batches · 1 tray each" },
      { value: "3", label: "3 batches · 1 tray each" },
    ] as readonly BatchItem[],
    noFit: "The current bakery inputs do not fit this spanner-oven cell.",
    preparing: (robot: string) =>
      `Preparing persistent MBCO-4ME spanner-oven cell (${robot})…`,
    name: (robot: string) => `MBCO-4ME spanner oven · ${robot}`,
    note: (robot: string) =>
      `One shared Maruzen MBCO-4ME spanner-oven cell (${robot}) with 400 × 300 mm tray loading, retrieval, and cooling-rack transfer.`,
    notPrepared: "The spanner-oven cell could not be prepared.",
    transfer: "Live 3D cobot transfer (MBCO-4ME)",
    transferHeading: "Live 3D cobot transfer · MBCO-4ME",
    transferLead:
      "Runs the hardened Plan 24 overhead spanner controller in browser MuJoCo on a 400 × 300 mm baking tray, Maruzen MBCO-4ME Rail #2, and cooling rack.",
    cycle: "Cycle ",
    run: (robot: string) => `Run ${robot} in browser`,
    bake: "Persistent MBCO-4ME oven bake",
    bakeHeading: (robot: string) => `Persistent cobot bake run · ${robot}`,
    bakeLead:
      "Opens one live persistent spanner-oven cell on the production scheduler: baker staging, cobot oven loading, bake, retrieval, cooling-rack transfer, and live contact evidence.",
    batches: "Batches ",
    prepare: "Prepare persistent oven bake",
  },
  ja: {
    batchItems: [
      { value: "1", label: "1バッチ · 天板1枚 (最速)" },
      { value: "2", label: "2バッチ · 各天板1枚" },
      { value: "3", label: "3バッチ · 各天板1枚" },
    ],
    noFit: "現在のベーカリーの条件は、このスパナーオーブンのセルに合いません。",
    preparing: (robot) =>
      `MBCO-4ME スパナーオーブンのセル (${robot}) を準備中…`,
    name: (robot) => `MBCO-4ME スパナーオーブン · ${robot}`,
    note: (robot) =>
      `共有の Maruzen MBCO-4ME スパナーオーブンのセル1つ (${robot})。400 × 300 mm の天板の投入、取り出し、冷却ラックへの移動をします。`,
    notPrepared: "スパナーオーブンのセルを準備できませんでした。",
    transfer: "ライブ3Dの協働ロボットの移動 (MBCO-4ME)",
    transferHeading: "ライブ3Dの協働ロボットの移動 · MBCO-4ME",
    transferLead:
      "検証済みの Plan 24 頭上スパナーの制御を、ブラウザーの MuJoCo で実行します。対象は 400 × 300 mm の天板、Maruzen MBCO-4ME の Rail #2、冷却ラックです。",
    cycle: "サイクル ",
    run: (robot) => `${robot} をブラウザーで実行`,
    bake: "MBCO-4ME オーブンの焼成の実行",
    bakeHeading: (robot) => `協働ロボットの焼成の実行 · ${robot}`,
    bakeLead:
      "製造のスケジューラーで、スパナーオーブンのセルを1つ開きます: ベーカーの準備、協働ロボットのオーブン投入、焼成、取り出し、冷却ラックへの移動、ライブの接触データ。",
    batches: "バッチ数 ",
    prepare: "オーブンの焼成を準備",
  },
});

type Props = Readonly<{
  settings: Settings;
  procedure: CompiledProcedure | null;
  runInViewer(launch: SpannerLaunchRequest): void;
  preparedOven(source: OvenRunSource): void;
}>;

type State = Readonly<{
  robot: SpannerRobotModel;
  mode: SpannerRunMode;
  scenario: SpannerScenario;
  batches: BatchCountOption;
  preparing: boolean;
  notice: string;
}>;

/**
 * Plan 24 Maruzen MBCO-4ME spanner-oven cobot simulations in browser MuJoCo:
 * one-click 3D cobot runs across FR10, UR5e and FANUC CRX-10iA/L, plus a
 * persistent spanner-oven bake run in OvenWorkspace.
 */
export class SpannerOvenCobotAuthor extends React.Component<Props, State> {
  state: State = {
    robot: "fairino-fr10",
    mode: "rack-cycle",
    scenario: "nominal",
    batches: "1",
    preparing: false,
    notice: "",
  };
  private mounted = false;

  componentDidMount(): void {
    this.mounted = true;
    preloadRobotVisual(this.state.robot);
  }

  componentWillUnmount(): void {
    this.mounted = false;
  }

  private chooseRobot(robot: SpannerRobotModel): void {
    preloadRobotVisual(robot);
    this.setState({ robot });
  }

  private chooseMode(mode: SpannerRunMode): void {
    this.setState((state) => ({
      mode,
      scenario: mode === "transfer" ? state.scenario : "nominal",
    }));
  }

  private chooseScenario(scenario: SpannerScenario): void {
    this.setState({ scenario });
  }

  private chooseBatches(batches: BatchCountOption): void {
    this.setState({ batches });
  }

  private launchViewer(event: React.FormEvent): void {
    event.preventDefault();
    if (this.state.preparing) return;
    this.props.runInViewer({
      robot: this.state.robot,
      mode: this.state.mode,
      scenario:
        this.state.mode === "transfer" ? this.state.scenario : "nominal",
    });
  }

  private async preparePersistentBake(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (this.state.preparing) return;
    const baseSettings = this.props.procedure?.settings ?? this.props.settings;
    const settings = parseSettings({
      ...baseSettings,
      batchCount: Number(this.state.batches),
      ovenTrays: 1,
      traysPerBatch: 1,
    });
    if (settings.kind !== "valid") {
      this.setState({ notice: MESSAGES[portalLanguage()].noFit });
      return;
    }
    const robot = this.state.robot;
    const shortName = spannerRobotShortLabel(robot);
    const text = MESSAGES[portalLanguage()];
    this.setState({ preparing: true, notice: text.preparing(shortName) });
    await prepareRecipe(
      {
        mounted: () => this.mounted,
        prepared: (source) => {
          this.setState({ preparing: false, notice: "" });
          this.props.preparedOven(source);
        },
        failed: (notice) => {
          this.setState({ preparing: false, notice });
        },
      },
      () =>
        preparePersistentOvenRoute({
          id: `production-${crypto.randomUUID()}`,
          name: text.name(shortName),
          note: text.note(ROBOTS[robot].label),
          procedureId:
            this.props.procedure?.reference.entityId ??
            "spanner-oven-cobot-demo",
          sourceRevisionKey:
            this.props.procedure?.revisionKey ?? "spanner-oven-cobot-demo",
          settings: settings.settings,
          variant: "normal",
          manualTasks: [],
          cellId: "spanner-oven-cell-1",
          fixture: "spanner-oven-rack",
          robot,
        }),
      text.notPrepared,
    );
  }

  render(): React.ReactNode {
    const robotLabel = ROBOTS[this.state.robot].label;
    const text = MESSAGES[portalLanguage()];
    const route = ovenRouteText();
    return (
      <div className="production-subview-stack">
        <form
          aria-label={text.transfer}
          onSubmit={this.launchViewer.bind(this)}
        >
          <h3>{text.transferHeading}</h3>
          <p>{text.transferLead}</p>
          <fieldset disabled={this.state.preparing}>
            <RecipeChoice
              label={`${route.cobotArm} `}
              items={SPANNER_ROBOT_ITEMS}
              value={this.state.robot}
              choose={this.chooseRobot.bind(this)}
            />
            <RecipeChoice
              label={text.cycle}
              items={route.modes}
              value={this.state.mode}
              choose={this.chooseMode.bind(this)}
            />
            {this.state.mode === "transfer" && (
              <RecipeChoice
                label={`${SIMULATOR_WORDS[portalLanguage()].scenario} `}
                items={route.scenarios}
                value={this.state.scenario}
                choose={this.chooseScenario.bind(this)}
              />
            )}
            <button type="submit" className="production-primary">
              {text.run(spannerRobotShortLabel(this.state.robot))}
            </button>
          </fieldset>
        </form>
        <form
          aria-label={text.bake}
          onSubmit={this.preparePersistentBake.bind(this)}
        >
          <h3>{text.bakeHeading(robotLabel)}</h3>
          <p>{text.bakeLead}</p>
          <fieldset disabled={this.state.preparing}>
            <RecipeChoice
              label={text.batches}
              items={text.batchItems}
              value={this.state.batches}
              choose={this.chooseBatches.bind(this)}
            />
            <button type="submit">{text.prepare}</button>
          </fieldset>
          <p role="status">{this.state.notice}</p>
        </form>
      </div>
    );
  }
}
