import { financierOperations } from "@kiji-kinetics/bakery-model/bakery";
import React from "react";
import {
  PLAN_61A_MASS_BALANCE,
  getActiveVitrineRushPreset,
  getAutoScaleVitrineBatches,
  getVitrineDemandRevision,
  humanResource,
  plan61AOperationSubsteps,
  subscribeVitrineRushPreset,
  taskAt,
  vitrineStockAt,
  type Run,
} from "@kiji-kinetics/production-simulation/recipes/bakery/schedule";
import {
  operationTask,
  selectionContext,
} from "@kiji-kinetics/production-simulation/simulator/selection";
import type { WorkflowSimulatorActions } from "../simulator-actions";
import type {
  SimulatorConnection,
  WorkflowInputView,
} from "../simulator-state";
import {
  DockHeader,
  SegmentedControl,
  scheduleForVariant,
  taskStatusLabel,
} from "./shared";
import {
  RECIPE_TASKS,
  WorkflowCatalog,
  catalogName,
  type CatalogSection,
} from "../workflow-catalog";
import { FactoryComparison } from "../../production-run/factory-comparison";
import {
  RecipeFilePicker,
  RecipeSetup,
  type FloorRecipes,
} from "../recipe-setup";
import "./workflow-dock.css";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import {
  batchName,
  stationName,
  substepAt,
  substepWords,
} from "../shift-words";
import { stationZoneName } from "../station-names";
import { vitrineText } from "./details-messages";
import type { StationId } from "@kiji-kinetics/bakery-model/bakery";

const MESSAGES = defineMessages({
  en: {
    workflow: "Workflow",
    back: "← Back",
    selectBatch: "Select batch",
    vitrine: (loose: number, boxes: number) =>
      `Vitrine · ${loose} loose · ${boxes} boxes`,
    demand: "Demand",
    batches: "Batches",
    batchCount: (
      scheduled: number,
      recommended: number,
      deficit: number,
      autoScale: boolean,
    ) =>
      `${scheduled} of ${recommended} · ${
        deficit > 0 ? `${deficit}-batch deficit` : "demand covered"
      } · auto-scale ${autoScale ? "on" : "off"}`,
    staffAndOven: "Staff and oven",
    showcase: "Showcase",
    loosePieces: "Loose pieces",
    stock: (
      pieces: number,
      capacity: number,
      sold: number,
      restocked: number,
    ) => `${pieces} of ${capacity} · ${sold} sold · +${restocked} restocked`,
    giftBoxes: "Gift boxes",
    orders: "Orders",
    orderCount: (done: number, waiting: number, toCome: number) =>
      `${done} done · ${waiting} waiting · ${toCome} to come`,
    barDrinks: "Bar drinks",
    arrivals: "Arrivals",
    refillWaves: "Refill waves",
    waveCount: (completed: number, waves: number) =>
      `${completed} of ${waves} · +5 loose and +2 boxes a batch`,
    massBalance: (grams: number) => `Mass balance · ${grams} g batch`,
    weighed: "Weighed",
    weighedValue: (grams: number) => `${grams} g · Ohaus scale`,
    brownButter: "Brown butter",
    brownButterValue: (input: number, output: number, steam: number) =>
      `${input} g → ${output} g (−${steam} g steam)`,
    batter: "Batter",
    batterValue: (grams: number, residue: number) =>
      `${grams} g · Hobart HL200 (−${residue} g in bowl)`,
    moulds: "Moulds",
    mouldsValue: (moulds: number, grams: number, kept: number) =>
      `${moulds} × 8 cavities = ${grams} g (${kept} g kept)`,
    baked: "Baked",
    bakedValue: (grams: number, loss: number) =>
      `${grams} g (−${loss} g bake loss) · 3 moulds washed`,
    packed: "Packed",
    packedValue: (
      grams: number,
      pieces: number,
      check: number,
      rejected: number,
    ) =>
      `${grams} g · ${pieces} pcs · ${check} g check · ${rejected} g rejected`,
    notScheduled: "Not scheduled",
    minutes: (minutes: number) => `${minutes} min`,
    substeps: (step: string) => `${step} sub-steps`,
    noWorker: "No worker",
    operations: {
      stage: "Stage batter",
      portion: "Fill moulds",
      cool: "Cool in moulds",
      demould: "Remove from moulds",
      finishCooling: "Cool before packing",
    } as Readonly<Record<string, string>>,
  },
  ja: {
    workflow: "ワークフロー",
    back: "← 戻る",
    selectBatch: "バッチを選ぶ",
    vitrine: (loose, boxes) => `ショーケース · バラ${loose}個 · ${boxes}箱`,
    demand: "需要",
    batches: "バッチ",
    batchCount: (scheduled, recommended, deficit, autoScale) =>
      `${recommended}件中${scheduled}件 · ${
        deficit > 0 ? `${deficit}バッチ不足` : "需要を満たしています"
      } · 自動調整${autoScale ? "オン" : "オフ"}`,
    staffAndOven: "人員とオーブン",
    showcase: "ショーケース",
    loosePieces: "バラ",
    stock: (pieces, capacity, sold, restocked) =>
      `${capacity}個中${pieces}個 · ${sold}個販売 · +${restocked}個補充`,
    giftBoxes: "ギフトボックス",
    orders: "注文",
    orderCount: (done, waiting, toCome) =>
      `完了${done}件 · 待ち${waiting}件 · 予定${toCome}件`,
    barDrinks: "バーのドリンク",
    arrivals: "来店",
    refillWaves: "補充の波",
    waveCount: (completed, waves) =>
      `${waves}回中${completed}回 · 1バッチでバラ+5個と+2箱`,
    massBalance: (grams) => `重量の収支 · 1バッチ ${grams} g`,
    weighed: "計量",
    weighedValue: (grams) => `${grams} g · Ohaus はかり`,
    brownButter: "焦がしバター",
    brownButterValue: (input, output, steam) =>
      `${input} g → ${output} g (蒸発 −${steam} g)`,
    batter: "生地",
    batterValue: (grams, residue) =>
      `${grams} g · Hobart HL200 (ボウルに −${residue} g)`,
    moulds: "型",
    mouldsValue: (moulds, grams, kept) =>
      `${moulds} × 8 個取り = ${grams} g (${kept} g を残す)`,
    baked: "焼成",
    bakedValue: (grams, loss) =>
      `${grams} g (焼成で −${loss} g) · 型 3枚を洗浄`,
    packed: "包装",
    packedValue: (grams, pieces, check, rejected) =>
      `${grams} g · ${pieces}個 · 確認用 ${check} g · 不合格 ${rejected} g`,
    notScheduled: "予定なし",
    minutes: (minutes) => `${minutes}分`,
    substeps: (step) => `${step}の細かいステップ`,
    noWorker: "作業者なし",
    operations: {
      stage: "生地の準備",
      portion: "型に充填",
      cool: "型のまま冷却",
      demould: "型から出す",
      finishCooling: "包装前の冷却",
    },
  },
});

type Messages = (typeof MESSAGES)["en"];

type WorkflowStepContext = Readonly<{
  state: Pick<WorkflowInputView, "shift" | "selection" | "time" | "variant">;
  actions: Pick<WorkflowSimulatorActions, "observeOperation">;
}>;

/** What the panel shows beside the catalog: the shift's steps or a setup. */
export type WorkflowDockDetail = "steps" | CatalogSection;

type WorkflowProps = WorkflowStepContext &
  Readonly<{
    connection: SimulatorConnection;
    actions: Pick<WorkflowSimulatorActions, "closeDock">;
    open: boolean;
    page: "catalog" | "detail";
    detail: WorkflowDockDetail;
    /**
     * False while a production shows: its own panel then holds the setups
     * and the file field, and the page must not hold them two times.
     */
    live: boolean;
    showCatalog(): void;
    showSteps(): void;
    openCatalogSection(section: CatalogSection): void;
    selectBatch: WorkflowSimulatorActions["select"];
    setup: Omit<React.ComponentProps<typeof RecipeSetup>, "section">;
    floor: Pick<
      FloorRecipes,
      "comparisons" | "captureComparison" | "clearComparisons"
    >;
    fileNotice: string;
    openFile(event: React.ChangeEvent<HTMLInputElement>): void;
  }>;

/**
 * The Recipes panel of the floor plan: the catalog with its file field, the
 * setup of one recipe, and the steps of the Financier morning shift with its
 * vitrine and its mass balance. The floor stays in view behind each of them.
 */
export function WorkflowDock(props: WorkflowProps): React.ReactNode {
  // A loaded procedure opens on its steps; Back still returns to the catalog.
  const depth = props.page === "detail" ? 1 : 0;
  const open = props.openCatalogSection;
  const messages = useMessages(MESSAGES);
  const language = useLanguage();
  // The list keeps its place: a person who goes back finds the same rows.
  const panel = React.useRef<HTMLElement>(null);
  const listScroll = React.useRef(0);
  const keepListScroll = (event: React.UIEvent<HTMLElement>): void => {
    if (depth === 0) listScroll.current = event.currentTarget.scrollTop;
  };
  // A closed panel loses its scroll place, so an open panel gets it again.
  React.useLayoutEffect(() => {
    if (props.open && panel.current !== null)
      panel.current.scrollTop = depth === 0 ? listScroll.current : 0;
  }, [depth, props.detail, props.open]);
  return (
    <section
      id="workflow-dock-workflow"
      ref={panel}
      className="workflow-dock workflow-dock-left workflow-overview"
      hidden={!props.open}
      aria-label={messages.workflow}
      onScroll={keepListScroll}
    >
      <DockHeader
        id="workflow-heading-Workflow"
        label={messages.workflow}
        onClose={props.actions.closeDock}
      />
      <div className="production-menu-viewport">
        <div className="production-menu-track" data-depth={depth}>
          <div className="production-menu-page" data-active={depth === 0}>
            <WorkflowCatalog
              current="financier-morning"
              rows={[
                {
                  id: "rehearsal-production",
                  open: open.bind(null, "rehearsal-production"),
                },
                {
                  id: "ceiling-gantry",
                  open: open.bind(null, "ceiling-gantry"),
                },
                {
                  id: "spanner-oven-cobot",
                  open: open.bind(null, "spanner-oven-cobot"),
                },
                {
                  id: "appliance-rehearsals",
                  open: open.bind(null, "appliance-rehearsals"),
                },
                ...RECIPE_TASKS.map((id) => ({
                  id,
                  open: open.bind(null, id),
                })),
                {
                  id: "financier-morning",
                  open: props.showSteps,
                },
                {
                  id: "active-production",
                  open: open.bind(null, "active-production"),
                },
                { id: "cafe-shift", open: open.bind(null, "cafe-shift") },
                ...(props.connection.kind === "workspace"
                  ? [
                      {
                        id: "shared-runs" as const,
                        open: open.bind(null, "shared-runs"),
                      },
                    ]
                  : []),
              ]}
            />
            {props.live && (
              <>
                {props.floor.comparisons.length > 0 && (
                  <FactoryComparison
                    results={props.floor.comparisons}
                    current={null}
                    capture={props.floor.captureComparison}
                    clear={props.floor.clearComparisons}
                  />
                )}
                <RecipeFilePicker disabled={false} onChange={props.openFile} />
                <p className="workflow-catalog-file-notice" role="status">
                  {props.fileNotice}
                </p>
              </>
            )}
          </div>
          <div
            className="production-menu-page"
            data-active={depth === 1}
            data-detail={props.detail}
          >
            <div className="production-section-header">
              <button
                type="button"
                className="production-menu-back"
                onClick={props.showCatalog}
              >
                {messages.back}
              </button>
              <h3>
                {catalogName(
                  props.detail === "steps" ? "financier-morning" : props.detail,
                  language,
                )}
              </h3>
            </div>
            {props.detail === "steps" ? (
              <>
                <SegmentedControl
                  ariaLabel={messages.selectBatch}
                  value={workflowBatch(props.state)}
                  options={scheduleForVariant(
                    props.state.shift,
                    props.state.variant,
                  ).batches.map((batch) => ({
                    value: batch.id,
                    label: batchName({ unit: "batch" }, batch.id),
                    onSelect: props.selectBatch.bind(null, {
                      kind: "batch",
                      id: batch.id,
                    }),
                  }))}
                />
                <ol className="workflow-step-list">
                  {financierOperations.map(
                    renderWorkflowStep.bind(null, props, messages),
                  )}
                </ol>
                <VitrineStock state={props.state} />
                <MassBalance />
              </>
            ) : (
              props.live && (
                <div
                  className="production-menu-subview recipe-setup"
                  key={props.detail}
                >
                  <RecipeSetup section={props.detail} {...props.setup} />
                </div>
              )
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function FactList(
  props: Readonly<{
    title: string;
    rows: readonly (readonly [string, React.ReactNode])[];
  }>,
): React.ReactNode {
  return (
    <section className="workflow-fact-section" aria-label={props.title}>
      <h4>{props.title}</h4>
      <dl className="workflow-fact-list">
        {props.rows.map(([term, value]) => (
          <React.Fragment key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </React.Fragment>
        ))}
      </dl>
    </section>
  );
}

function VitrineStock(
  props: Readonly<{ state: WorkflowStepContext["state"] }>,
): React.ReactNode {
  const activeRush = React.useSyncExternalStore(
    subscribeVitrineRushPreset,
    getActiveVitrineRushPreset,
    getActiveVitrineRushPreset,
  );
  React.useSyncExternalStore(
    subscribeVitrineRushPreset,
    getAutoScaleVitrineBatches,
    getAutoScaleVitrineBatches,
  );
  React.useSyncExternalStore(
    subscribeVitrineRushPreset,
    getVitrineDemandRevision,
    getVitrineDemandRevision,
  );
  const messages = useMessages(MESSAGES);
  const run = scheduleForVariant(props.state.shift, props.state.variant);
  const vitrine = vitrineStockAt(run, props.state.time, activeRush);
  const text = vitrineText(vitrine, run.end);
  const completedWaves = vitrine.refillWaves.filter(
    (wave) => wave.status === "completed",
  ).length;
  return (
    <FactList
      title={messages.vitrine(vitrine.loosePieces, vitrine.ballotinBoxes)}
      rows={[
        [messages.demand, text.demand],
        [
          messages.batches,
          messages.batchCount(
            vitrine.scheduledBatchCount,
            vitrine.recommendedBatchCount,
            vitrine.batchDeficit,
            vitrine.autoScaleBatches,
          ),
        ],
        [messages.staffAndOven, text.capacity],
        [messages.showcase, text.status],
        [
          messages.loosePieces,
          messages.stock(
            vitrine.loosePieces,
            vitrine.looseCapacity,
            vitrine.soldLoosePieces,
            vitrine.restockedLoosePieces,
          ),
        ],
        [
          messages.giftBoxes,
          messages.stock(
            vitrine.ballotinBoxes,
            vitrine.ballotinCapacity,
            vitrine.soldBallotinBoxes,
            vitrine.restockedBallotinBoxes,
          ),
        ],
        [
          messages.orders,
          messages.orderCount(
            vitrine.fulfilledOrders.length,
            vitrine.waitingOrders.length,
            vitrine.upcomingOrders.length,
          ),
        ],
        [messages.barDrinks, text.bar],
        [messages.arrivals, text.arrivals],
        [
          messages.refillWaves,
          messages.waveCount(completedWaves, vitrine.refillWaves.length),
        ],
      ]}
    />
  );
}

function MassBalance(): React.ReactNode {
  const mass = PLAN_61A_MASS_BALANCE;
  const messages = useMessages(MESSAGES);
  return (
    <FactList
      title={messages.massBalance(mass.inputGrams)}
      rows={[
        [messages.weighed, messages.weighedValue(mass.inputGrams)],
        [
          messages.brownButter,
          messages.brownButterValue(
            mass.brownButterInputGrams,
            mass.brownButterOutputGrams,
            mass.brownButterEvaporationGrams,
          ),
        ],
        [
          messages.batter,
          messages.batterValue(
            mass.transferableBatterGrams,
            mass.bowlResidueGrams,
          ),
        ],
        [
          messages.moulds,
          messages.mouldsValue(
            mass.mouldCount,
            mass.trayDepositedGrams,
            mass.retainedBatterGrams,
          ),
        ],
        [
          messages.baked,
          messages.bakedValue(mass.bakedPiecesGrams, mass.bakeEvaporationGrams),
        ],
        [
          messages.packed,
          messages.packedValue(
            mass.acceptedPackedGrams,
            mass.acceptedPieceCount,
            mass.sampledPieceGrams,
            mass.rejectedPiecesGrams,
          ),
        ],
      ]}
    />
  );
}

function renderWorkflowStep(
  props: WorkflowStepContext,
  messages: Messages,
  item: (typeof financierOperations)[number],
): React.ReactNode {
  const label = operationLabel(messages, item);
  const run = scheduleForVariant(props.state.shift, props.state.variant);
  const task = operationTask(
    run,
    props.state.selection,
    props.state.time,
    item.operation,
  );
  const selected = selectionContext(
    run,
    props.state.selection,
    props.state.time,
  ).task;
  const stepKind =
    task === null ? "queued" : taskAt(run, task, props.state.time).kind;
  const substeps = plan61AOperationSubsteps(item.operation);
  const activeSubstep =
    task !== null && task.kind === "process" && stepKind === "running"
      ? substepAt(task, props.state.time)
      : null;
  return (
    <li key={item.operation}>
      <button
        className="workflow-step"
        aria-pressed={task !== null && selected?.id === task.id}
        onClick={props.actions.observeOperation.bind(null, item.operation)}
      >
        <strong>{label}</strong>
        <span
          className="workflow-step-status workflow-status-pill"
          data-tone={stepKind}
        >
          {task === null ? messages.notScheduled : taskStatusLabel(stepKind)}
        </span>
        <small>
          {messages.minutes(run.settings[item.operation])}
          {task === null ? "" : assignmentLabel(messages, run, task)}
        </small>
      </button>
      <ul
        className="workflow-substep-list"
        aria-label={messages.substeps(label)}
      >
        {substeps.map(substepWords).map((sub) => (
          <li
            key={sub.id}
            className="workflow-substep-item"
            data-active={activeSubstep?.id === sub.id ? "true" : undefined}
            title={`${sub.label} — ${sub.massNote}`}
          >
            {sub.shortLabel}
          </li>
        ))}
      </ul>
    </li>
  );
}

/** The worker and the place of a step: "Baker 1 · Prep & Portioning". */
function assignmentLabel(
  messages: Messages,
  run: Run,
  task: NonNullable<ReturnType<typeof operationTask>>,
): string {
  const place = stationZoneName(task.station).replace(/ ?(Zone|ゾーン)$/u, "");
  return task.attended
    ? ` · ${humanResource(run, task.executor).name} · ${place}`
    : ` · ${messages.noWorker} · ${place}`;
}

function operationLabel(
  messages: Messages,
  item: Readonly<{ operation: string; station: StationId }>,
): string {
  return messages.operations[item.operation] ?? stationName(item.station);
}

function workflowBatch(state: WorkflowStepContext["state"]): string {
  const run = scheduleForVariant(state.shift, state.variant);
  const batch =
    selectionContext(run, state.selection, state.time).batch ?? run.batches[0];
  if (batch === undefined) throw new Error("the schedule has no batches");
  return batch.id;
}
