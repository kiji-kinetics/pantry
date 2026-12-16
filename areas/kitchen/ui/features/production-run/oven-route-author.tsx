import {
  preparePersistentOvenRoute,
  type OvenDefinitionSource,
} from "./prepare-oven-route";
import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import { assertNever } from "@kiji-kinetics/std";
import type { StrictUnion } from "@kiji-kinetics/type-utils";
import { parseSettings } from "@kiji-kinetics/bakery-model/bakery";
import type { CompiledProcedure } from "@kiji-kinetics/bakery-model/bakery-procedure";
import {
  parseProductionManualTasks,
  productionTaskChoices,
  validProductionWorkflow,
  type ProductionManualTask,
  type ProductionTaskChoice,
} from "@kiji-kinetics/bakery-model/bakery-production-scenario";
import type { SimulatorConnection } from "../workflow-simulator/simulator-state";
import { saveProductionScenario } from "../workflow-simulator/production-scenario-api";
import type { OvenRunSource } from "@kiji-kinetics/production-simulation/runs/oven-run-file";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { RecipeNumber } from "./shared/recipe-form";
import {
  SPANNER_ROBOT_ITEMS,
  isSpannerRobot,
  ovenRouteText,
  type OvenRouteFixture,
  type SpannerRobotModel,
} from "./spanner-oven-cobot";

type DefinitionSource = OvenDefinitionSource;
type Choice = Readonly<{ value: string; label: string }>;

const MESSAGES = defineMessages({
  en: {
    variants: [
      { value: "normal", label: "Normal" },
      { value: "outage", label: "Assumed oven outage" },
    ] as readonly Choice[],
    name: "Oven production",
    note: "One shared oven cell. Worker handling and recipe timings are assumed.",
    review: "Review the route before saving or starting it.",
    reviewChanged: "Review the changed route before saving or starting it.",
    noFit: "The procedure inputs do not fit this oven cell.",
    invalid:
      "Review baker assignments, start times, and prerequisites. Dependencies must not form a cycle.",
    preparing: "Preparing the shared oven cell…",
    reviewed:
      "Route reviewed. The oven has one tray slot. Each batch performs loading, baking, retrieval, racking, and rack clearance.",
    saving: "Saving the oven route…",
    saved: (name: string) =>
      `Saved and verified “${name}”. Open its scenario ID to share this route.`,
    anyBaker: "Any available baker",
    baker: (worker: number) => `Baker ${worker}`,
    label: "Author persistent oven route",
    lead: "Each batch contains one tray. One UR5e cell has one carrier slot across the source table, oven, and rack. Bakers stage the source table and clear the rack to cooling. Recipe timings come from the loaded procedure.",
    scenarioId: "Scenario ID: ",
    scenarioIdLabel: "Oven scenario ID",
    rules: "Oven route and baker rules",
    routeName: "Oven route name",
    routeNote: "Oven route note",
    fixture: "Oven fixture",
    availability: "Oven availability",
    manualTask: "Oven route manual task",
    assignedBaker: "Assigned baker",
    earliest: "Earliest task start (s · after 06:00)",
    prerequisites: (count: number) =>
      `Additional task prerequisites (${count})`,
    reviewRoute: "Review oven route",
    saveCopy: "Save oven scenario copy",
    runRoute: "Run reviewed oven route",
    adminRequired: "Workspace admin access is required to save a shared route.",
    uncertain:
      "Open this scenario ID to confirm the save. Editing the route prepares a new copy with a different ID.",
  },
  ja: {
    variants: [
      { value: "normal", label: "通常" },
      { value: "outage", label: "オーブンの停止を想定" },
    ],
    name: "オーブンの製造",
    note: "共有のオーブンのセル1つ。作業者の運搬とレシピの時間は想定値です。",
    review: "保存や開始の前に、経路を確認してください。",
    reviewChanged: "保存や開始の前に、変更した経路を確認してください。",
    noFit: "手順の条件が、このオーブンのセルに合いません。",
    invalid:
      "ベーカーの割り当て、開始時刻、前提の作業を確認してください。依存関係が循環してはいけません。",
    preparing: "共有のオーブンのセルを準備中…",
    reviewed:
      "経路を確認しました。オーブンには天板の枠が1つあります。各バッチで、投入、焼成、取り出し、ラックへの格納、ラックの片付けをします。",
    saving: "オーブンの経路を保存中…",
    saved: (name) =>
      `「${name}」を保存して確認しました。この経路を共有するには、シナリオIDを開いてください。`,
    anyBaker: "空いているベーカー",
    baker: (worker) => `ベーカー${worker}`,
    label: "オーブンの経路を作成",
    lead: "各バッチは天板1枚です。UR5e のセル1つに、元の台、オーブン、ラックを通してキャリアの枠が1つあります。ベーカーが元の台を準備し、ラックを冷却へ空けます。レシピの時間は、読み込んだ手順から取ります。",
    scenarioId: "シナリオID: ",
    scenarioIdLabel: "オーブンのシナリオID",
    rules: "オーブンの経路とベーカーのルール",
    routeName: "オーブンの経路の名前",
    routeNote: "オーブンの経路のメモ",
    fixture: "オーブンの設備",
    availability: "オーブンの稼働",
    manualTask: "オーブンの経路の手作業",
    assignedBaker: "担当のベーカー",
    earliest: "作業の最も早い開始 (秒 · 06:00 から)",
    prerequisites: (count) => `追加の前提の作業 (${count})`,
    reviewRoute: "オーブンの経路を確認",
    saveCopy: "オーブンのシナリオのコピーを保存",
    runRoute: "確認したオーブンの経路を実行",
    adminRequired:
      "共有の経路を保存するには、ワークスペースの管理者権限が必要です。",
    uncertain:
      "保存を確かめるには、このシナリオIDを開いてください。経路を編集すると、別のIDで新しいコピーを用意します。",
  },
});

function text(): (typeof MESSAGES)["en"] {
  return MESSAGES[portalLanguage()];
}
type Draft = Readonly<{
  id: string;
  name: string;
  note: string;
  fixture: OvenRouteFixture;
  robot: SpannerRobotModel;
  variant: "normal" | "outage";
  manualTasks: readonly ProductionManualTask[];
}>;
type Review = StrictUnion<
  | Readonly<{ kind: "editing" | "preparing" }>
  | Readonly<{
      kind: "reviewed" | "saving" | "saved" | "uncertain";
      source: DefinitionSource;
    }>
>;
type State = Readonly<{
  draft: Draft;
  review: Review;
  taskId: string;
  notice: string;
}>;
type Props = Readonly<{
  procedure: CompiledProcedure;
  connection: SimulatorConnection;
  open(source: OvenRunSource): void;
}>;

export class OvenRouteAuthor extends React.Component<Props, State> {
  state: State = {
    draft: {
      id: `production-${crypto.randomUUID()}`,
      name: text().name,
      note: text().note,
      fixture: "oven-rack",
      robot: "universal-robots-ur5e",
      variant: "normal",
      manualTasks: [],
    },
    review: { kind: "editing" },
    taskId: "batch:A:process:stage",
    notice: text().review,
  };
  private mounted = false;

  componentDidMount(): void {
    this.mounted = true;
  }
  componentWillUnmount(): void {
    this.mounted = false;
  }

  private edit(draft: Draft): void {
    if (
      this.state.review.kind === "preparing" ||
      this.state.review.kind === "saving"
    )
      return;
    const id =
      this.state.review.kind === "saved" ||
      this.state.review.kind === "uncertain"
        ? `production-${crypto.randomUUID()}`
        : draft.id;
    this.setState({
      draft: {
        id,
        name: draft.name,
        note: draft.note,
        fixture: draft.fixture,
        robot: draft.robot,
        variant: draft.variant,
        manualTasks: draft.manualTasks,
      },
      review: { kind: "editing" },
      notice: text().reviewChanged,
    });
  }
  private name(event: React.ChangeEvent<HTMLInputElement>): void {
    this.edit({ ...this.state.draft, name: event.currentTarget.value });
  }
  private note(event: React.ChangeEvent<HTMLTextAreaElement>): void {
    this.edit({ ...this.state.draft, note: event.currentTarget.value });
  }
  private fixture(value: string | null): void {
    if (value !== "oven-rack" && value !== "spanner-oven-rack") return;
    this.edit({
      ...this.state.draft,
      fixture: value,
      robot:
        value === "oven-rack"
          ? "universal-robots-ur5e"
          : this.state.draft.fixture === "oven-rack"
            ? "fairino-fr10"
            : this.state.draft.robot,
    });
  }
  private robot(value: string | null): void {
    if (isSpannerRobot(value)) this.edit({ ...this.state.draft, robot: value });
  }
  private variant(variant: string | null): void {
    if (variant === "normal" || variant === "outage")
      this.edit({ ...this.state.draft, variant });
  }
  private chooseTask(taskId: string | null): void {
    if (taskId !== null) this.setState({ taskId });
  }
  private rule(): ProductionManualTask {
    for (const task of this.state.draft.manualTasks)
      if (task.bakeryTaskId === this.state.taskId) return task;
    return {
      bakeryTaskId: this.state.taskId,
      workerId: null,
      dependsOn: [],
      earliestStartSeconds: 0,
    };
  }
  private changeRule(rule: ProductionManualTask): void {
    const rules: ProductionManualTask[] = [];
    for (const task of this.state.draft.manualTasks)
      if (task.bakeryTaskId !== rule.bakeryTaskId) rules.push(task);
    if (
      rule.workerId !== null ||
      rule.dependsOn.length > 0 ||
      rule.earliestStartSeconds !== 0
    )
      rules.push(rule);
    this.edit({ ...this.state.draft, manualTasks: rules });
  }
  private worker(raw: string | null): void {
    if (raw === null) return;
    const workerId =
      raw === "automatic" ? null : (`human-${Number(raw)}` as const);
    this.changeRule({ ...this.rule(), workerId });
  }
  private earliest(event: React.ChangeEvent<HTMLInputElement>): void {
    this.changeRule({
      ...this.rule(),
      earliestStartSeconds: event.currentTarget.valueAsNumber,
    });
  }
  private prerequisite(
    id: string,
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    const rule = this.rule();
    const dependencies = new Set(rule.dependsOn);
    if (event.currentTarget.checked) dependencies.add(id);
    else dependencies.delete(id);
    this.changeRule({ ...rule, dependsOn: [...dependencies].sort() });
  }

  private async prepare(): Promise<void> {
    if (
      this.state.review.kind === "preparing" ||
      this.state.review.kind === "saving" ||
      this.state.review.kind === "uncertain"
    )
      return;
    const draft = this.state.draft;
    const settings = parseSettings({
      ...this.props.procedure.settings,
      ovenTrays: 1,
      traysPerBatch: 1,
    });
    if (settings.kind !== "valid") {
      this.setState({
        notice: text().noFit,
      });
      return;
    }
    const rules = parseProductionManualTasks(
      draft.manualTasks,
      settings.settings,
      [],
      "oven-rack",
    );
    if (
      rules === null ||
      !validProductionWorkflow(settings.settings, [], rules, "oven-rack")
    ) {
      this.setState({
        notice: text().invalid,
      });
      return;
    }
    this.setState({
      review: { kind: "preparing" },
      notice: text().preparing,
    });
    const prepared = await preparePersistentOvenRoute({
      id: draft.id,
      name: draft.name,
      note: draft.note,
      procedureId: this.props.procedure.reference.entityId,
      sourceRevisionKey: this.props.procedure.revisionKey,
      settings: settings.settings,
      variant: draft.variant,
      manualTasks: rules,
      cellId:
        draft.fixture === "spanner-oven-rack"
          ? "spanner-oven-cell-1"
          : "oven-cell-1",
      fixture: draft.fixture,
      robot:
        draft.fixture === "spanner-oven-rack"
          ? draft.robot
          : "universal-robots-ur5e",
    });
    if (!this.mounted) return;
    if (prepared.ok)
      this.setState({
        review: { kind: "reviewed", source: prepared.value },
        notice: text().reviewed,
      });
    else
      this.setState({
        review: { kind: "editing" },
        notice: prepared.error,
      });
  }

  private async save(): Promise<void> {
    const connection = this.props.connection;
    if (
      connection.kind !== "workspace" ||
      !connection.canManage ||
      this.state.review.kind !== "reviewed"
    )
      return;
    const source = this.state.review.source;
    this.setState({
      review: { kind: "saving", source },
      notice: text().saving,
    });
    const result = await saveProductionScenario(
      connection.organisationId,
      connection.mutate,
      source.definition,
    );
    if (!this.mounted) return;
    switch (result.kind) {
      case "verified":
        this.setState({
          review: { kind: "saved", source },
          notice: text().saved(source.definition.name),
        });
        return;
      case "saved-readback-failed":
      case "outcome-unknown":
        this.setState({
          review: { kind: "uncertain", source },
          notice: result.message,
        });
        return;
      case "failed-before-save":
        this.setState({
          review: { kind: "reviewed", source },
          notice: result.message,
        });
        return;
      default:
        return assertNever(result);
    }
  }
  private run(): void {
    if (
      this.state.review.kind === "reviewed" ||
      this.state.review.kind === "saved"
    )
      this.props.open(this.state.review.source);
  }
  private dependency(task: ProductionTaskChoice): React.ReactNode {
    if (task.id === this.state.taskId) return null;
    return (
      <label key={task.id}>
        <input
          type="checkbox"
          checked={this.rule().dependsOn.includes(task.id)}
          onChange={this.prerequisite.bind(this, task.id)}
        />
        {task.label}
      </label>
    );
  }

  render(): React.ReactNode {
    const settings = this.props.procedure.settings;
    const words = text();
    const route = ovenRouteText();
    const choices = productionTaskChoices(settings, [], "oven-rack");
    const tasks = choices.filter(manualChoice).map(taskItem);
    const workers: Choice[] = [{ value: "automatic", label: words.anyBaker }];
    for (let worker = 1; worker <= settings.workerCount; worker++)
      workers.push({ value: String(worker), label: words.baker(worker) });
    const busy =
      this.state.review.kind === "preparing" ||
      this.state.review.kind === "saving";
    const reviewed =
      this.state.review.kind === "reviewed" ||
      this.state.review.kind === "saved";
    const canSave =
      this.props.connection.kind === "workspace" &&
      this.props.connection.canManage;
    const rule = this.rule();
    return (
      <section aria-label={words.label}>
        <p>{words.lead}</p>
        <p role="status">{this.state.notice}</p>
        <p>
          {words.scenarioId}
          <output aria-label={words.scenarioIdLabel}>
            {this.state.draft.id}
          </output>
        </p>
        <fieldset className="production-assignment" disabled={busy}>
          <legend>{words.rules}</legend>
          <label>
            {words.routeName}
            <input
              value={this.state.draft.name}
              maxLength={80}
              onChange={this.name.bind(this)}
            />
          </label>
          <label>
            {words.routeNote}
            <textarea
              value={this.state.draft.note}
              maxLength={2000}
              onChange={this.note.bind(this)}
            />
          </label>
          <label>
            {words.fixture}
            <Select.Root
              items={route.fixtures}
              value={this.state.draft.fixture}
              onValueChange={this.fixture.bind(this)}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{route.fixtures.map(choiceItem)}</Select.Popup>
            </Select.Root>
          </label>
          {this.state.draft.fixture === "spanner-oven-rack" && (
            <label>
              {route.cobotArm}
              <Select.Root
                items={SPANNER_ROBOT_ITEMS}
                value={this.state.draft.robot}
                onValueChange={this.robot.bind(this)}
              >
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Popup>
                  {SPANNER_ROBOT_ITEMS.map(choiceItem)}
                </Select.Popup>
              </Select.Root>
            </label>
          )}
          <label>
            {words.availability}
            <Select.Root
              items={words.variants}
              value={this.state.draft.variant}
              onValueChange={this.variant.bind(this)}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{words.variants.map(choiceItem)}</Select.Popup>
            </Select.Root>
          </label>
          <label>
            {words.manualTask}
            <Select.Root
              items={tasks}
              value={this.state.taskId}
              onValueChange={this.chooseTask.bind(this)}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{tasks.map(choiceItem)}</Select.Popup>
            </Select.Root>
          </label>
          <label>
            {words.assignedBaker}
            <Select.Root
              items={workers}
              value={
                rule.workerId === null ? "automatic" : rule.workerId.slice(6)
              }
              onValueChange={this.worker.bind(this)}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>{workers.map(choiceItem)}</Select.Popup>
            </Select.Root>
          </label>
          <RecipeNumber
            label={words.earliest}
            min={0}
            max={settings.horizonMinutes * 60 - 1}
            step={1}
            value={rule.earliestStartSeconds}
            onChange={this.earliest.bind(this)}
          />
          <details>
            <summary>{words.prerequisites(rule.dependsOn.length)}</summary>
            <div className="production-predecessors">
              {choices.map(this.dependency.bind(this))}
            </div>
          </details>
        </fieldset>
        <button
          disabled={busy || this.state.review.kind === "uncertain"}
          onClick={this.prepare.bind(this)}
        >
          {words.reviewRoute}
        </button>
        <button
          disabled={!canSave || this.state.review.kind !== "reviewed"}
          onClick={this.save.bind(this)}
        >
          {words.saveCopy}
        </button>
        <button disabled={!reviewed} onClick={this.run.bind(this)}>
          {words.runRoute}
        </button>
        {!canSave && <p>{words.adminRequired}</p>}
        {this.state.review.kind === "uncertain" && <p>{words.uncertain}</p>}
      </section>
    );
  }
}

function manualChoice(task: ProductionTaskChoice): boolean {
  return task.kind === "manual";
}
function taskItem(task: ProductionTaskChoice): Choice {
  return { value: task.id, label: task.label };
}
function choiceItem(choice: Choice): React.ReactNode {
  return (
    <Select.Item key={choice.value} value={choice.value}>
      {choice.label}
    </Select.Item>
  );
}
