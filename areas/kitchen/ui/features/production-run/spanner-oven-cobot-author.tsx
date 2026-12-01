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
import {
  SPANNER_MODE_ITEMS,
  SPANNER_ROBOT_ITEMS,
  SPANNER_SCENARIO_ITEMS,
  preparePersistentOvenRoute,
  spannerRobotShortLabel,
  type SpannerLaunchRequest,
  type SpannerRobotModel,
  type SpannerRunMode,
  type SpannerScenario,
} from "./spanner-oven-cobot";

type BatchCountOption = "1" | "2" | "3";

const BATCH_COUNT_ITEMS: readonly Readonly<{
  value: BatchCountOption;
  label: string;
}>[] = [
  { value: "1", label: "1 batch · 1 tray (fastest)" },
  { value: "2", label: "2 batches · 1 tray each" },
  { value: "3", label: "3 batches · 1 tray each" },
];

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
      this.setState({
        notice: "The current bakery inputs do not fit this spanner-oven cell.",
      });
      return;
    }
    const robot = this.state.robot;
    const shortName = spannerRobotShortLabel(robot);
    this.setState({
      preparing: true,
      notice: `Preparing persistent MBCO-4ME spanner-oven cell (${shortName})…`,
    });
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
          name: `MBCO-4ME spanner oven · ${shortName}`,
          note: `One shared Maruzen MBCO-4ME spanner-oven cell (${ROBOTS[robot].label}) with 400 × 300 mm tray loading, retrieval, and cooling-rack transfer.`,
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
      "The spanner-oven cell could not be prepared.",
    );
  }

  render(): React.ReactNode {
    const robotLabel = ROBOTS[this.state.robot].label;
    return (
      <div className="production-subview-stack">
        <form
          aria-label="Live 3D cobot transfer (MBCO-4ME)"
          onSubmit={this.launchViewer.bind(this)}
        >
          <h3>Live 3D cobot transfer · MBCO-4ME</h3>
          <p>
            Runs the hardened Plan 24 overhead spanner controller in browser
            MuJoCo on a 400 × 300 mm baking tray, Maruzen MBCO-4ME Rail #2, and
            cooling rack.
          </p>
          <fieldset disabled={this.state.preparing}>
            <RecipeChoice
              label="Cobot arm "
              items={SPANNER_ROBOT_ITEMS}
              value={this.state.robot}
              choose={this.chooseRobot.bind(this)}
            />
            <RecipeChoice
              label="Cycle "
              items={SPANNER_MODE_ITEMS}
              value={this.state.mode}
              choose={this.chooseMode.bind(this)}
            />
            {this.state.mode === "transfer" && (
              <RecipeChoice
                label="Scenario "
                items={SPANNER_SCENARIO_ITEMS}
                value={this.state.scenario}
                choose={this.chooseScenario.bind(this)}
              />
            )}
            <button type="submit" className="production-primary">
              Run {spannerRobotShortLabel(this.state.robot)} in browser
            </button>
          </fieldset>
        </form>
        <form
          aria-label="Persistent MBCO-4ME oven bake"
          onSubmit={this.preparePersistentBake.bind(this)}
        >
          <h3>Persistent cobot bake run · {robotLabel}</h3>
          <p>
            Opens one live persistent spanner-oven cell on the production
            scheduler: baker staging, cobot oven loading, bake, retrieval,
            cooling-rack transfer, and live contact evidence.
          </p>
          <fieldset disabled={this.state.preparing}>
            <RecipeChoice
              label="Batches "
              items={BATCH_COUNT_ITEMS}
              value={this.state.batches}
              choose={this.chooseBatches.bind(this)}
            />
            <button type="submit">Prepare persistent oven bake</button>
          </fieldset>
          <p role="status">{this.state.notice}</p>
        </form>
      </div>
    );
  }
}
