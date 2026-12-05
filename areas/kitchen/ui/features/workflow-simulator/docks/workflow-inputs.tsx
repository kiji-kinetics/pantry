import { scenarioAssumptionFields } from "@kiji-kinetics/bakery-model/bakery-procedure";
import { fields, type SettingsField } from "@kiji-kinetics/bakery-model/bakery";
import React from "react";
import { ChevronRight } from "lucide-react";
import { Button, SideDrawer, Switch } from "@kiji-kinetics/ui/index";
import { VITRINE_RUSH_PRESETS } from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-demand";
import { stations } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-layout";
import { vitrineStockAt } from "@kiji-kinetics/production-simulation/recipes/bakery/vitrine-stock";
import { type Run } from "@kiji-kinetics/production-simulation/recipes/bakery/schedule-types";
import type { WorkflowSimulatorActions } from "../simulator-actions";
import type { WorkflowInputView } from "../simulator-state";
import { DockHeader, SegmentedControl, normalSchedule } from "./shared";
import { OrderArrivalsDrawer } from "./order-arrivals";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { SIMULATOR_WORDS } from "../../shared/simulator-words";
import {
  DETAILS_MESSAGES,
  presetDescription,
  presetName,
  vitrineText,
} from "./details-messages";
import "./workflow-inputs.css";
import {
  applyRecommendedVitrineCapacity,
  getActiveVitrineRushPreset,
  getAutoScaleVitrineBatches,
  getVitrineDemandRevision,
  setActiveVitrineRushPreset,
  setAutoScaleVitrineBatches,
  subscribeVitrineRushPreset,
  vitrineDemand,
} from "../vitrine-demand-store";

const MESSAGES = defineMessages({
  en: {
    closeInputs: "Close Edit inputs",
    demos: {
      morning: "Normal",
      oneWorker: "One worker",
      breakdown: "Oven breakdown",
    },
    orders: "Orders",
    presetTitle: (description: string, batches: number) =>
      `${description} · Recommended: ${batches} batches`,
    autoScaleHint: "Batches, workers and oven trays follow the orders",
    orderCount: (count: number, edited: number | null) =>
      `${count} orders${edited === null ? " · default times" : ` · ${edited} edited`}`,
    moreSettings: "More settings",
    fieldCount: (count: number) => `${count} fields`,
    done: "Done",
    apply: "Apply changes",
    discard: "Discard changes",
    /** A field that this lacks keeps the model's label. */
    field: {
      batchCount: "Batches",
      workerCount: "Workers",
      ovenTrays: "Trays in the oven",
      bake: "Bake time (min)",
    } as Partial<Record<SettingsField, string>>,
  },
  ja: {
    closeInputs: "詳細を閉じる",
    demos: {
      morning: "通常",
      oneWorker: "作業者1人",
      breakdown: "オーブン故障",
    },
    orders: "注文",
    presetTitle: (description, batches) =>
      `${description} · 推奨: ${batches}バッチ`,
    autoScaleHint: "バッチ数、作業者数、オーブン天板数を注文に合わせます",
    orderCount: (count, edited) =>
      `注文${count}件${edited === null ? "・初期の時刻" : `・${edited}件を変更`}`,
    moreSettings: "その他の設定",
    fieldCount: (count) => `${count}項目`,
    done: "完了",
    apply: "変更を適用",
    discard: "変更を破棄",
    field: {
      batchCount: "バッチ数",
      workerCount: "作業者数",
      rackTrays: "冷却ラックの容量（天板）",
      ovenTrays: "オーブンの天板数",
      traysPerBatch: "1バッチの天板数",
      piecesPerTray: "天板1枚のフィナンシェ数",
      loadWindow: "オーブンに入れる最大の時間幅（分）",
      loadSeconds: "1バッチをオーブンに入れる時間（秒）",
      unloadSeconds: "1バッチをオーブンから出す時間（秒）",
      stage: "休ませた生地の準備（分）",
      portion: "型への計量・分割（分）",
      bake: "焼成時間（分）",
      cool: "型のまま冷却（分）",
      demould: "型から外す（分）",
      finishCooling: "型から外した後の冷却（分）",
      pack: "包装（分）",
      horizonMinutes: "シフトの長さ（分）",
      outageStart: "停止の開始（06:00からの分）",
      outageEnd: "停止の終了（06:00からの分）",
    } satisfies Record<SettingsField, string>,
  },
});

type InputsProps = Readonly<{
  state: Pick<
    WorkflowInputView,
    "shift" | "procedureLoad" | "assumptionDraft" | "error" | "time"
  >;
  actions: Pick<
    WorkflowSimulatorActions,
    | "closeDock"
    | "chooseDemo"
    | "runShift"
    | "discardAssumptions"
    | "changeAssumption"
  >;
}> &
  Readonly<{
    form: React.RefObject<HTMLFormElement | null>;
    run: Run;
    open: boolean;
    openInspector: () => void;
    selectInspector: WorkflowSimulatorActions["select"];
  }>;

export function InputsDock(props: InputsProps): React.ReactNode {
  const text = useMessages(MESSAGES);
  const details = useMessages(DETAILS_MESSAGES);
  const words = useMessages(SIMULATOR_WORDS);
  const [ordersOpen, setOrdersOpen] = React.useState(false);
  const activeRush = React.useSyncExternalStore(
    subscribeVitrineRushPreset,
    getActiveVitrineRushPreset,
    getActiveVitrineRushPreset,
  );
  const autoScaleBatches = React.useSyncExternalStore(
    subscribeVitrineRushPreset,
    getAutoScaleVitrineBatches,
    getAutoScaleVitrineBatches,
  );
  React.useSyncExternalStore(
    subscribeVitrineRushPreset,
    getVitrineDemandRevision,
    getVitrineDemandRevision,
  );
  const firstBatch = props.run.batches[0]?.id ?? "A";
  const firstWorker = props.run.resources[0]?.id ?? "human-1";
  const firstStation = stations[0]?.id ?? "stage";
  const vitrine = vitrineStockAt(
    props.run,
    props.state.time,
    vitrineDemand(activeRush),
  );
  const hasCapacityDeficit =
    vitrine.batchDeficit > 0 ||
    vitrine.workerDeficit > 0 ||
    vitrine.ovenTrayDeficit > 0;
  return (
    <section
      id="workflow-dock-inputs"
      className="workflow-dock workflow-dock-right workflow-input-panel"
      hidden={!props.open}
      aria-label={details.tabs.inputs}
    >
      <DockHeader
        label={words.details}
        id="workflow-heading-Edit-inputs"
        closeLabel={text.closeInputs}
        onClose={props.actions.closeDock}
      />
      <SegmentedControl
        ariaLabel={details.category}
        value="inputs"
        options={[
          {
            value: "inputs",
            label: details.tabs.inputs,
            onSelect: () => {},
          },
          {
            value: "batches",
            label: details.tabs.batches,
            onSelect: () => {
              props.selectInspector({ kind: "batch", id: firstBatch });
              props.openInspector();
            },
          },
          {
            value: "workers",
            label: details.tabs.workers,
            onSelect: () => {
              props.selectInspector({ kind: "resource", id: firstWorker });
              props.openInspector();
            },
          },
          {
            value: "equipment",
            label: details.tabs.equipment,
            onSelect: () => {
              props.selectInspector({ kind: "station", id: firstStation });
              props.openInspector();
            },
          },
        ]}
      />
      <p className="workflow-input-label" id="workflow-scenario-label">
        {words.scenario}
      </p>
      <div
        className="workflow-presets"
        role="group"
        aria-labelledby="workflow-scenario-label"
      >
        <button onClick={props.actions.chooseDemo.bind(null, "morning")}>
          {text.demos.morning}
        </button>
        <button onClick={props.actions.chooseDemo.bind(null, "one-worker")}>
          {text.demos.oneWorker}
        </button>
        <button onClick={props.actions.chooseDemo.bind(null, "breakdown")}>
          {text.demos.breakdown}
        </button>
      </div>
      <p className="workflow-input-label" id="workflow-orders-label">
        {text.orders}
      </p>
      <div
        className="workflow-presets"
        role="group"
        aria-labelledby="workflow-orders-label"
      >
        {VITRINE_RUSH_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={activeRush === preset.id}
            title={text.presetTitle(
              presetDescription(preset),
              preset.recommendedBatchCount,
            )}
            onClick={setActiveVitrineRushPreset.bind(null, preset.id)}
          >
            {presetName(preset)} · {preset.orderCount}
          </button>
        ))}
      </div>
      <div className="workflow-input-switch">
        <span>
          <strong id="workflow-autoscale-label">{details.autoScale}</strong>
          <small id="workflow-autoscale-hint">{text.autoScaleHint}</small>
        </span>
        <Switch
          aria-labelledby="workflow-autoscale-label"
          aria-describedby="workflow-autoscale-hint"
          checked={autoScaleBatches}
          onCheckedChange={(checked) => setAutoScaleVitrineBatches(checked)}
        />
      </div>
      {hasCapacityDeficit && (
        <button
          type="button"
          className="workflow-input-recommend"
          title={vitrineText(vitrine, props.run.end).capacity}
          onClick={applyRecommendedVitrineCapacity}
        >
          {details.applyRecommended(
            vitrine.recommendedBatchCount,
            vitrine.recommendedWorkerCount,
            vitrine.recommendedOvenTrays,
          )}
        </button>
      )}
      <ul className="workflow-input-rows">
        <li>
          <button
            type="button"
            className="workflow-input-row"
            onClick={() => setOrdersOpen(true)}
          >
            <span>
              <strong>{details.orderArrivals}</strong>
              <small>
                {text.orderCount(
                  vitrine.orders.length,
                  vitrine.hasCustomArrivals ? vitrine.customArrivalCount : null,
                )}
              </small>
            </span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </li>
      </ul>
      <OrderArrivalsDrawer
        open={ordersOpen}
        close={() => setOrdersOpen(false)}
        vitrine={vitrine}
      />
      <InputsForm {...props} />
    </section>
  );
}

function InputsForm(props: InputsProps): React.ReactNode {
  const text = useMessages(MESSAGES);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const advanced = fields.filter(isAdvancedField);
  // A refused value of a field in the drawer shows under its row too.
  const advancedError = advanced.some(
    (field) => field.key === props.state.error?.field,
  )
    ? props.state.error?.message
    : undefined;
  return (
    <form
      id="workflow-inputs"
      ref={props.form}
      onSubmit={props.actions.runShift}
      noValidate
    >
      <div className="workflow-fields">
        {fields
          .filter(isQuickField)
          .map(renderField.bind(null, props, text.field))}
      </div>
      <ul className="workflow-input-rows">
        <li>
          <button
            type="button"
            className="workflow-input-row"
            onClick={() => setMoreOpen(true)}
          >
            <span>
              <strong>{text.moreSettings}</strong>
              <small>{text.fieldCount(advanced.length)}</small>
            </span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </li>
      </ul>
      {advancedError !== undefined && (
        <p className="error-text" role="alert">
          {advancedError}
        </p>
      )}
      <SideDrawer
        open={moreOpen}
        title={text.moreSettings}
        close={() => setMoreOpen(false)}
        className="workflow-settings-drawer"
        footer={
          <Button variant="primary" onClick={() => setMoreOpen(false)}>
            {text.done}
          </Button>
        }
      >
        <div className="side-drawer-body workflow-fields">
          {advanced.map(renderField.bind(null, props, text.field))}
        </div>
      </SideDrawer>
      <div className="workflow-toolbar workflow-apply-actions">
        <button
          type="submit"
          className="primary-button"
          disabled={props.state.procedureLoad.kind === "loading"}
        >
          {text.apply}
        </button>
        <button
          type="button"
          onClick={props.actions.discardAssumptions}
          disabled={props.state.assumptionDraft.size === 0}
        >
          {text.discard}
        </button>
      </div>
    </form>
  );
}

function renderField(
  props: InputsProps,
  labels: Partial<Record<SettingsField, string>>,
  field: (typeof fields)[number],
): React.ReactNode {
  const error =
    props.state.error?.field === field.key ? props.state.error.message : null;
  return (
    <div key={field.key}>
      <label htmlFor={`workflow-field-${field.key}`}>
        {labels[field.key] ?? field.label}
      </label>
      <input
        id={`workflow-field-${field.key}`}
        name={field.key}
        type="number"
        min={field.min}
        max={field.max}
        step={1}
        required
        disabled={
          (props.state.shift.kind === "procedure" &&
            !scenarioAssumptionFields.has(field.key)) ||
          props.state.procedureLoad.kind === "loading"
        }
        value={
          props.state.assumptionDraft.get(field.key) ??
          normalSchedule(props.state.shift).settings[field.key]
        }
        onChange={props.actions.changeAssumption.bind(null, field.key)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `workflow-error-${field.key}` : undefined}
      />
      <span id={`workflow-error-${field.key}`} className="error-text">
        {error}
      </span>
    </div>
  );
}

function isQuickField(field: (typeof fields)[number]): boolean {
  return ["batchCount", "workerCount", "ovenTrays", "bake"].includes(field.key);
}

function isAdvancedField(field: (typeof fields)[number]): boolean {
  return !isQuickField(field);
}
