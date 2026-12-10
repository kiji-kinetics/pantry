import React from "react";
import type {
  KitchenFloorLayoutSummary,
  KitchenScenarioSummary,
  KitchenScenarioSweepResponse,
  KitchenScenarioSweepVariantResult,
} from "@kiji-kinetics/kitchen-control-api";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import { KITCHEN_SCENARIO_TEXTS } from "@kiji-kinetics/control-api/texts/kitchen-scenarios";
import { customFloorLayout } from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import { isRecord } from "@kiji-kinetics/std";
import {
  ActionMenu,
  Button,
  ConfirmInPlace,
  CrmTable,
  SideDrawer,
  Switch,
  type CrmColumn,
} from "@kiji-kinetics/ui/index";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { Select } from "@kiji-kinetics/ui/select";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import type { SimulatorConnection } from "../simulator-state";
import {
  deleteCustomerScenarioRequest,
  deleteFloorLayoutRequest,
  readFloorLayoutsAndScenarios,
  runScenarioSweepRequest,
  saveFloorLayoutRequest,
} from "./scenario-requests";
import { ServerPhysicsVerify } from "./server-physics-verify";
import { CustomScenarioForm } from "./custom-scenario-form";
import { ScenarioRevisionHistory } from "./scenario-revision-history";
import "./scenario-drawers.css";

const MESSAGES = defineMessages({
  en: {
    openButton: "Compare scenarios & custom layouts",
    title: "Custom floor layouts & scenario sweeps",
    intro:
      "Save tenant floor layouts with custom room dimensions and appliance power ratings, and run bounded multi-variant Tier-1 sweeps to compare staffing, equipment, and demand.",
    loading: "Loading saved floor layouts and scenarios…",
    loadFailed: "Could not load saved floor layouts or scenarios.",
    retry: "Try again",
    layoutsTitle: "Tenant floor layouts",
    noLayouts: "No saved floor layouts yet.",
    layoutTitleLabel: "Layout title",
    layoutWidthLabel: "Room width (m)",
    layoutDepthLabel: "Room depth (m)",
    ovenCapacityLabel: "Oven capacity (trays)",
    robotCellLabel: "Add a robot cell with a table and a cooling rack",
    saveLayoutButton: "Save custom layout",
    layoutSaved: "Floor layout saved.",
    deleteLayout: (title: string) => `Delete ${title}…`,
    deleteQuestion: (title: string) => `Delete ${title}?`,
    deleteConsequence:
      "The layout goes away for every member. The recordings of earlier reach checks stay until they expire. This cannot be undone.",
    deleteConfirm: "Delete",
    layoutDeleted: "Floor layout deleted.",
    layoutNotDeleted: (reason: string) =>
      `The floor layout was not deleted: ${reason}`,
    layoutRefused: (reason: string) =>
      `The floor layout was not saved: ${reason}`,
    reachTitle: "Robot reach check",
    reachIntro:
      "The server builds the workcell around the robot cell of a saved floor layout. The arm carries a tray from the table to the oven and to the cooling rack, and you can play the recording.",
    reachLayoutLabel: "Floor layout for the reach check",
    scenariosTitle: "Compare scenarios (what-if sweep)",
    newScenarioButton: "New custom scenario",
    editScenarioButton: "Edit scenario",
    duplicateScenarioButton: "Duplicate scenario",
    versionHistoryButton: "Version history",
    historyPill: (revision: number) => `v${revision} · History`,
    moreScenarioActions: "More scenario actions",
    scenarioRestored: (revision: number) =>
      `Scenario revision restored as v${revision}.`,
    deleteScenario: (title: string) => `Delete ${title}…`,
    deleteScenarioQuestion: (title: string) => `Delete ${title}?`,
    deleteScenarioConsequence:
      "The scenario and its saved revisions go away for every member. This cannot be undone.",
    scenarioDeleted: "Custom scenario deleted.",
    scenarioNotDeleted: (reason: string) =>
      `The custom scenario was not deleted: ${reason}`,
    scenarioSaved: "Custom scenario saved.",
    scenarioUpdated: "Custom scenario updated.",
    noScenarios:
      "No saved customer scenarios yet. Create one below or via Sous Chef to sweep variants.",
    scenarioLabel: "Scenario",
    demandSpikeLabel: "Peak demand scale (%)",
    runSweepButton: "Run 4-variant sweep",
    runningSweep: "Running sweep…",
    sweepFailed: "Could not run scenario sweep.",
    tableLabel: "Compare scenarios sweep results",
    columns: {
      variant: "Variant",
      staff: "Staff",
      demand: "Demand",
      finish: "Finish",
      late: "Late",
      maxWait: "Max wait",
      stockouts: "Stockouts",
      waste: "Waste",
      util: "Worker util",
      energy: "Energy",
      impact: "Simulated cost",
      physics: "Physics",
    },
    baselineLabel: "Baseline (100%)",
    peakCurrentLabel: "Peak demand (current staff)",
    peakPlusOneLabel: "Peak demand (+1 staff)",
    peakPlusTwoLabel: "Peak demand (+2 staff)",
  },
  ja: {
    openButton: "シナリオ比較とカスタム間取り",
    title: "カスタム間取りとシナリオ比較スウィープ",
    intro:
      "店舗独自の部屋サイズと機器定格電力を備えた間取りを保存し、人員・設備・需要の複数条件をTier-1シミュレーションで一括比較します。",
    loading: "保存済み間取りとシナリオを読み込み中…",
    loadFailed: "間取りまたはシナリオを読み込めませんでした。",
    retry: "再試行",
    layoutsTitle: "保存済みの間取り",
    noLayouts: "保存済みの間取りはまだありません。",
    layoutTitleLabel: "間取り名",
    layoutWidthLabel: "部屋幅 (m)",
    layoutDepthLabel: "部屋奥行 (m)",
    ovenCapacityLabel: "オーブン容量（天板数）",
    robotCellLabel: "ロボットセル、台、クーリングラックを追加",
    saveLayoutButton: "カスタム間取りを保存",
    layoutSaved: "間取りを保存しました。",
    deleteLayout: (title) => `${title}を削除…`,
    deleteQuestion: (title) => `${title}を削除しますか？`,
    deleteConsequence:
      "この間取りはすべてのメンバーから見えなくなります。これまでの到達範囲確認の記録は期限まで残ります。元に戻せません。",
    deleteConfirm: "削除",
    layoutDeleted: "間取りを削除しました。",
    layoutNotDeleted: (reason) => `間取りを削除できませんでした: ${reason}`,
    layoutRefused: (reason) => `間取りを保存できませんでした: ${reason}`,
    reachTitle: "ロボットの到達範囲の確認",
    reachIntro:
      "サーバーが、保存済みの間取りのロボットセルを中心に作業セルを組み立てます。アームが台からオーブンとクーリングラックへトレイを運び、その記録を再生できます。",
    reachLayoutLabel: "到達範囲を確認する間取り",
    scenariosTitle: "シナリオ比較（複数条件スウィープ）",
    newScenarioButton: "新規カスタムシナリオ",
    editScenarioButton: "シナリオを編集",
    duplicateScenarioButton: "シナリオを複製",
    versionHistoryButton: "変更履歴",
    historyPill: (revision: number) => `v${revision} · 履歴`,
    moreScenarioActions: "その他のシナリオ操作",
    scenarioRestored: (revision: number) =>
      `シナリオのバージョンを v${revision} として復元しました。`,
    deleteScenario: (title) => `${title}を削除…`,
    deleteScenarioQuestion: (title) => `${title}を削除しますか？`,
    deleteScenarioConsequence:
      "このシナリオと保存済みの履歴はすべてのメンバーから見えなくなります。元に戻せません。",
    scenarioDeleted: "カスタムシナリオを削除しました。",
    scenarioNotDeleted: (reason) =>
      `カスタムシナリオを削除できませんでした: ${reason}`,
    scenarioSaved: "カスタムシナリオを保存しました。",
    scenarioUpdated: "カスタムシナリオを更新しました。",
    noScenarios:
      "保存済みのカスタムシナリオがありません。下のフォームまたはSous Chefで作成してから比較を実行してください。",
    scenarioLabel: "シナリオ",
    demandSpikeLabel: "ピーク需要倍率 (%)",
    runSweepButton: "4条件スウィープを実行",
    runningSweep: "スウィープを実行中…",
    sweepFailed: "スウィープを実行できませんでした。",
    tableLabel: "シナリオ比較スウィープ結果",
    columns: {
      variant: "条件",
      staff: "人員",
      demand: "需要",
      finish: "完了",
      late: "遅延",
      maxWait: "最大待ち",
      stockouts: "欠品",
      waste: "予測廃棄",
      util: "稼働率",
      energy: "電力",
      impact: "試算コスト",
      physics: "物理検証",
    },
    baselineLabel: "基準 (100%)",
    peakCurrentLabel: "ピーク需要（現行人員）",
    peakPlusOneLabel: "ピーク需要（+1名）",
    peakPlusTwoLabel: "ピーク需要（+2名）",
  },
});

function formatSecondsCompact(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hours}h ${String(mins).padStart(2, "0")}m`;
}

const LAYOUT_REFUSALS: ReadonlySet<unknown> = new Set([
  "floor_layout_invalid",
  "floor_layout_stale",
  "floor_layout_not_found",
  "floor_layout_in_use",
]);

/**
 * The reason that the server gives when it refuses a floor layout change, in
 * the person's language.
 */
function refusedLayout(error: unknown, language: Language): string | null {
  if (!(error instanceof ControlApiError)) return null;
  const body = error.details;
  return isRecord(body) &&
    LAYOUT_REFUSALS.has(body.error) &&
    typeof body.message === "string"
    ? KITCHEN_SCENARIO_TEXTS.in(language, body.message)
    : null;
}

const SCENARIO_REFUSALS: ReadonlySet<unknown> = new Set([
  "customer_scenario_invalid",
  "customer_scenario_stale",
  "customer_scenario_not_found",
]);

function refusedScenario(error: unknown, language: Language): string | null {
  if (!(error instanceof ControlApiError)) return null;
  const body = error.details;
  return isRecord(body) &&
    SCENARIO_REFUSALS.has(body.error) &&
    typeof body.message === "string"
    ? KITCHEN_SCENARIO_TEXTS.in(language, body.message)
    : null;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ControlApiError && error.message.length > 0
    ? error.message
    : fallback;
}

type TriggerProps = Readonly<{
  connection: SimulatorConnection;
}>;

/**
 * Plan 107 Phase 2: Custom floor layouts & multi-variant Compare Scenarios
 * drawer mounted in the Scenarios dock.
 */
export function ScenarioSweepTrigger(props: TriggerProps): React.ReactNode {
  const text = useMessages(MESSAGES);
  const [open, setOpen] = React.useState(false);
  if (props.connection.kind !== "workspace") return null;

  return (
    <section className="workflow-scenario-panel">
      <h2>{text.title}</h2>
      <p>{text.intro}</p>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        {text.openButton}
      </Button>
      <ScenarioSweepDrawer
        open={open}
        close={() => setOpen(false)}
        organisationId={props.connection.organisationId}
        canManage={props.connection.canManage}
      />
    </section>
  );
}

type DrawerProps = Readonly<{
  open: boolean;
  close(): void;
  organisationId: string;
  canManage: boolean;
}>;

function ScenarioSweepDrawer(props: DrawerProps): React.ReactNode {
  const text = useMessages(MESSAGES);
  const language = useLanguage();
  const [layouts, setLayouts] = React.useState<
    readonly KitchenFloorLayoutSummary[]
  >([]);
  const [scenarios, setScenarios] = React.useState<
    readonly KitchenScenarioSummary[]
  >([]);
  const [loading, setLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [layoutTitle, setLayoutTitle] = React.useState("Custom bakery floor");
  const [roomWidth, setRoomWidth] = React.useState(6);
  const [roomDepth, setRoomDepth] = React.useState(4);
  const [ovenCapacity, setOvenCapacity] = React.useState(2);
  const [withRobotCell, setWithRobotCell] = React.useState(false);
  const [reachLayoutId, setReachLayoutId] = React.useState<string | null>(null);
  const [layoutNotice, setLayoutNotice] = React.useState<string | null>(null);
  const [savingLayout, setSavingLayout] = React.useState(false);
  const [deletingLayoutId, setDeletingLayoutId] = React.useState<string | null>(
    null,
  );

  const [selectedScenarioId, setSelectedScenarioId] = React.useState("");
  const [scenarioEditor, setScenarioEditor] = React.useState<
    | null
    | { kind: "create" }
    | { kind: "edit"; scenarioId: string }
    | { kind: "duplicate"; scenarioId: string }
    | { kind: "history"; scenarioId: string }
  >(null);
  const [deletingScenarioId, setDeletingScenarioId] = React.useState<
    string | null
  >(null);
  const [scenarioNotice, setScenarioNotice] = React.useState<string | null>(
    null,
  );
  const [peakDemandPct, setPeakDemandPct] = React.useState(150);
  const [runningSweep, setRunningSweep] = React.useState(false);
  const [sweepError, setSweepError] = React.useState<string | null>(null);
  const [sweepResult, setSweepResult] =
    React.useState<KitchenScenarioSweepResponse | null>(null);

  const loadAll = React.useCallback(
    async (preferredScenarioId?: string) => {
      setLoading(true);
      setLoadError(null);
      try {
        const { layouts: parsedLayouts, scenarios: parsedScenarios } =
          await readFloorLayoutsAndScenarios(props.organisationId);
        if (parsedLayouts === null || parsedScenarios === null) {
          setLoadError(text.loadFailed);
          return;
        }
        setLayouts(parsedLayouts.layouts);
        setScenarios(parsedScenarios.scenarios);
        if (
          preferredScenarioId !== undefined &&
          preferredScenarioId.length > 0
        ) {
          setSelectedScenarioId(preferredScenarioId);
        } else {
          setSelectedScenarioId((current) =>
            parsedScenarios.scenarios.some((s) => s.scenarioId === current)
              ? current
              : (parsedScenarios.scenarios[0]?.scenarioId ?? ""),
          );
        }
      } catch (error) {
        setLoadError(errorText(error, text.loadFailed));
      } finally {
        setLoading(false);
      }
    },
    [props.organisationId, text.loadFailed],
  );

  React.useEffect(() => {
    if (!props.open) return;
    void loadAll();
  }, [props.open, props.organisationId]);

  const handleSaveCustomLayout = React.useCallback(async () => {
    setSavingLayout(true);
    setLayoutNotice(null);
    try {
      const slug =
        layoutTitle
          .toLowerCase()
          .replace(/[^a-z0-9]+/gu, "-")
          .replace(/^-+|-+$/gu, "")
          .slice(0, 60) || "custom-floor";
      const layoutId = `${slug}-${Date.now().toString(36).slice(-4)}`;
      const document = customFloorLayout({
        layoutId,
        title: layoutTitle.trim() || "Custom bakery floor",
        widthMeters: roomWidth,
        depthMeters: roomDepth,
        ovenCapacity,
        robotCell: withRobotCell,
      });
      await saveFloorLayoutRequest(
        props.organisationId,
        { document, expectedRevision: null },
        crypto.randomUUID(),
      );
      setLayoutNotice(text.layoutSaved);
      await loadAll();
    } catch (error) {
      const refused = refusedLayout(error, language);
      setLayoutNotice(
        refused === null
          ? errorText(error, text.loadFailed)
          : text.layoutRefused(refused),
      );
    } finally {
      setSavingLayout(false);
    }
  }, [
    language,
    layoutTitle,
    loadAll,
    ovenCapacity,
    props.organisationId,
    roomDepth,
    roomWidth,
    text.layoutRefused,
    text.layoutSaved,
    text.loadFailed,
    withRobotCell,
  ]);

  const handleDeleteLayout = React.useCallback(
    async (layout: KitchenFloorLayoutSummary) => {
      setDeletingLayoutId(layout.layoutId);
      setLayoutNotice(null);
      try {
        await deleteFloorLayoutRequest(
          props.organisationId,
          layout.layoutId,
          layout.currentRevision,
          crypto.randomUUID(),
        );
        setLayoutNotice(text.layoutDeleted);
        await loadAll();
      } catch (error) {
        const refused = refusedLayout(error, language);
        setLayoutNotice(
          refused === null
            ? errorText(error, text.loadFailed)
            : text.layoutNotDeleted(refused),
        );
      } finally {
        setDeletingLayoutId(null);
      }
    },
    [
      language,
      loadAll,
      props.organisationId,
      text.layoutDeleted,
      text.layoutNotDeleted,
      text.loadFailed,
    ],
  );

  const handleRunSweep = React.useCallback(
    async (scenarioIdOverride?: string) => {
      const targetScenarioId = scenarioIdOverride ?? selectedScenarioId;
      if (targetScenarioId.length === 0) return;
      setRunningSweep(true);
      setSweepError(null);
      try {
        const parsed = await runScenarioSweepRequest(
          props.organisationId,
          targetScenarioId,
          [
            {
              variantId: "baseline",
              label: text.baselineLabel,
              staffCount: null,
              equipmentCapacityOverrides: {},
              demandScalePct: 100,
              walkSpeedPreset: null,
            },
            {
              variantId: "peak-current",
              label: text.peakCurrentLabel,
              staffCount: null,
              equipmentCapacityOverrides: {},
              demandScalePct: peakDemandPct,
              walkSpeedPreset: null,
            },
            {
              variantId: "peak-staff-2",
              label: text.peakPlusOneLabel,
              staffCount: 2,
              equipmentCapacityOverrides: {},
              demandScalePct: peakDemandPct,
              walkSpeedPreset: null,
            },
            {
              variantId: "peak-staff-3",
              label: text.peakPlusTwoLabel,
              staffCount: 3,
              equipmentCapacityOverrides: {},
              demandScalePct: peakDemandPct,
              walkSpeedPreset: null,
            },
          ],
        );
        if (parsed === null) {
          setSweepError(text.sweepFailed);
          return;
        }
        setSweepResult(parsed);
      } catch (error) {
        setSweepError(errorText(error, text.sweepFailed));
      } finally {
        setRunningSweep(false);
      }
    },
    [
      peakDemandPct,
      props.organisationId,
      selectedScenarioId,
      text.baselineLabel,
      text.peakCurrentLabel,
      text.peakPlusOneLabel,
      text.peakPlusTwoLabel,
      text.sweepFailed,
    ],
  );

  const handleDeleteScenario = React.useCallback(
    async (scenario: KitchenScenarioSummary) => {
      setDeletingScenarioId(scenario.scenarioId);
      setScenarioNotice(null);
      try {
        await deleteCustomerScenarioRequest(
          props.organisationId,
          scenario.scenarioId,
          scenario.currentRevision,
          crypto.randomUUID(),
        );
        setSweepResult((current) =>
          current?.scenarioId === scenario.scenarioId ? null : current,
        );
        setScenarioNotice(text.scenarioDeleted);
        await loadAll();
      } catch (error) {
        const refused = refusedScenario(error, language);
        setScenarioNotice(
          refused === null
            ? errorText(error, text.loadFailed)
            : text.scenarioNotDeleted(refused),
        );
      } finally {
        setDeletingScenarioId(null);
      }
    },
    [
      language,
      loadAll,
      props.organisationId,
      text.loadFailed,
      text.scenarioDeleted,
      text.scenarioNotDeleted,
    ],
  );

  const selectedScenario = React.useMemo(
    () => scenarios.find((s) => s.scenarioId === selectedScenarioId) ?? null,
    [scenarios, selectedScenarioId],
  );

  const existingScenarioIds = React.useMemo(
    () => new Set(scenarios.map((s) => s.scenarioId)),
    [scenarios],
  );

  const handleScenarioSaved = React.useCallback(
    async (
      scenarioId: string,
      runSweepImmediately: boolean,
      wasEdit: boolean,
    ) => {
      setScenarioEditor(null);
      setSelectedScenarioId(scenarioId);
      setScenarioNotice(wasEdit ? text.scenarioUpdated : text.scenarioSaved);
      await loadAll(scenarioId);
      if (runSweepImmediately) {
        await handleRunSweep(scenarioId);
      }
    },
    [handleRunSweep, loadAll, text.scenarioSaved, text.scenarioUpdated],
  );

  const handleScenarioRestored = React.useCallback(
    async (summary: KitchenScenarioSummary) => {
      setScenarioEditor(null);
      setSelectedScenarioId(summary.scenarioId);
      setScenarioNotice(text.scenarioRestored(summary.currentRevision));
      await loadAll(summary.scenarioId);
    },
    [loadAll, text],
  );

  const scenarioItems = React.useMemo(
    () =>
      scenarios.map((s) => ({
        value: s.scenarioId,
        label: `${s.title} (r${s.currentRevision})`,
      })),
    [scenarios],
  );

  const sweepColumns = React.useMemo<
    readonly CrmColumn<KitchenScenarioSweepVariantResult>[]
  >(
    () => [
      {
        id: "variant",
        label: text.columns.variant,
        kind: "text",
        value: (row) => row.label,
        render: (row) => row.label,
      },
      {
        id: "staff",
        label: text.columns.staff,
        kind: "number",
        align: "end",
        value: (row) => row.staffCount,
        render: (row) => row.staffCount,
      },
      {
        id: "demand",
        label: text.columns.demand,
        kind: "number",
        align: "end",
        value: (row) => row.demandScalePct,
        render: (row) => `${row.demandScalePct}%`,
      },
      {
        id: "finish",
        label: text.columns.finish,
        kind: "text",
        value: (row) =>
          row.status === "completed"
            ? formatSecondsCompact(row.completedAtSeconds)
            : row.status,
        render: (row) =>
          row.status === "completed"
            ? formatSecondsCompact(row.completedAtSeconds)
            : row.status,
      },
      {
        id: "late",
        label: text.columns.late,
        kind: "number",
        align: "end",
        value: (row) => row.lateOrders,
        render: (row) => row.lateOrders,
      },
      {
        id: "maxWait",
        label: text.columns.maxWait,
        kind: "number",
        align: "end",
        value: (row) => Math.round(row.maxWaitSeconds),
        render: (row) => `${Math.round(row.maxWaitSeconds)}s`,
      },
      {
        id: "stockouts",
        label: text.columns.stockouts,
        kind: "number",
        align: "end",
        value: (row) => row.stockoutPieces,
        render: (row) => row.stockoutPieces,
      },
      {
        id: "waste",
        label: text.columns.waste,
        kind: "number",
        align: "end",
        value: (row) => row.predictedWastePieces,
        render: (row) => row.predictedWastePieces,
      },
      {
        id: "util",
        label: text.columns.util,
        kind: "number",
        align: "end",
        value: (row) => row.workerUtilizationPct,
        render: (row) => `${row.workerUtilizationPct.toFixed(1)}%`,
      },
      {
        id: "energy",
        label: text.columns.energy,
        kind: "number",
        align: "end",
        value: (row) => row.energyKwh,
        render: (row) => `${row.energyKwh.toFixed(2)} kWh`,
      },
      {
        id: "impact",
        label: text.columns.impact,
        kind: "number",
        align: "end",
        value: (row) => row.estimatedImpactMinor,
        render: (row) =>
          formatMoneyMinor(row.estimatedImpactMinor, row.currency),
      },
      {
        id: "physics",
        label: text.columns.physics,
        kind: "text",
        value: (row) =>
          `${row.verifiedNativeTasks}v / ${row.unverifiedNativeTasks}u`,
        render: (row) =>
          `${row.verifiedNativeTasks}v / ${row.unverifiedNativeTasks}u`,
      },
    ],
    [text.columns],
  );

  const reachLayouts = React.useMemo(
    () =>
      layouts.map((layout) => ({
        value: layout.layoutId,
        label: layout.title,
      })),
    [layouts],
  );
  // The newest layout, until the person chooses one.
  const reachLayout =
    layouts.find((layout) => layout.layoutId === reachLayoutId)?.layoutId ??
    layouts[0]?.layoutId ??
    null;

  return (
    <SideDrawer
      open={props.open}
      title={text.title}
      close={props.close}
      className="workflow-sweep-drawer"
    >
      <div className="side-drawer-body">
        <p>{text.intro}</p>
        {loading && <p role="status">{text.loading}</p>}
        {loadError !== null && (
          <div role="alert">
            <p>{loadError}</p>
            <Button type="button" onClick={() => void loadAll()}>
              {text.retry}
            </Button>
          </div>
        )}

        <section className="workflow-scenario-panel">
          <h3>{text.layoutsTitle}</h3>
          {layouts.length === 0 ? (
            <p>{text.noLayouts}</p>
          ) : (
            <ul>
              {layouts.map((layout) => (
                <li key={layout.layoutId}>
                  <strong>{layout.title}</strong> ({layout.layoutId} · r
                  {layout.currentRevision})
                  {props.canManage && (
                    <ConfirmInPlace
                      label={text.deleteLayout(layout.title)}
                      question={text.deleteQuestion(layout.title)}
                      consequence={text.deleteConsequence}
                      confirmLabel={text.deleteConfirm}
                      labelVariant="secondary"
                      busy={deletingLayoutId !== null}
                      onConfirm={() => handleDeleteLayout(layout)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="workflow-operation-editor">
            <label htmlFor="custom-layout-title">{text.layoutTitleLabel}</label>
            <input
              id="custom-layout-title"
              type="text"
              maxLength={120}
              value={layoutTitle}
              onChange={(e) => setLayoutTitle(e.currentTarget.value)}
            />
            <label htmlFor="custom-layout-width">{text.layoutWidthLabel}</label>
            <input
              id="custom-layout-width"
              type="number"
              min={3}
              max={30}
              step={0.5}
              value={roomWidth}
              onChange={(e) => {
                const v = Number(e.currentTarget.value);
                if (Number.isFinite(v) && v >= 3 && v <= 30) setRoomWidth(v);
              }}
            />
            <label htmlFor="custom-layout-depth">{text.layoutDepthLabel}</label>
            <input
              id="custom-layout-depth"
              type="number"
              min={3}
              max={30}
              step={0.5}
              value={roomDepth}
              onChange={(e) => {
                const v = Number(e.currentTarget.value);
                if (Number.isFinite(v) && v >= 3 && v <= 30) setRoomDepth(v);
              }}
            />
            <label htmlFor="custom-layout-oven">{text.ovenCapacityLabel}</label>
            <input
              id="custom-layout-oven"
              type="number"
              min={1}
              max={16}
              step={1}
              value={ovenCapacity}
              onChange={(e) => {
                const v = Number(e.currentTarget.value);
                if (Number.isFinite(v) && v >= 1 && v <= 16)
                  setOvenCapacity(Math.round(v));
              }}
            />
            <span id="custom-layout-robot-cell">{text.robotCellLabel}</span>
            <Switch
              aria-labelledby="custom-layout-robot-cell"
              checked={withRobotCell}
              onCheckedChange={setWithRobotCell}
            />
            <Button
              type="button"
              variant="secondary"
              disabled={savingLayout}
              onClick={() => void handleSaveCustomLayout()}
            >
              {text.saveLayoutButton}
            </Button>
            {layoutNotice !== null && <p role="status">{layoutNotice}</p>}
          </div>
        </section>

        {layouts.length > 0 && (
          <section className="workflow-scenario-panel">
            <h3>{text.reachTitle}</h3>
            <p>{text.reachIntro}</p>
            <div className="workflow-operation-editor">
              <label htmlFor="reach-check-layout">
                {text.reachLayoutLabel}
              </label>
              <Select.Root
                items={reachLayouts}
                value={reachLayout}
                onValueChange={(value) => {
                  if (value !== null) setReachLayoutId(value);
                }}
              >
                <Select.Trigger
                  id="reach-check-layout"
                  aria-label={text.reachLayoutLabel}
                >
                  <Select.Value />
                </Select.Trigger>
                <Select.ItemsPopup items={reachLayouts} />
              </Select.Root>
            </div>
            {reachLayout !== null && (
              <ServerPhysicsVerify
                key={reachLayout}
                organisationId={props.organisationId}
                canManage={props.canManage}
                target={{ kind: "layout", layoutId: reachLayout }}
                onVerified={() => undefined}
              />
            )}
          </section>
        )}

        <section className="workflow-scenario-panel">
          <div className="custom-scenario-header-row">
            <div className="custom-scenario-action-group">
              <h3>{text.scenariosTitle}</h3>
              {scenarioEditor === null && selectedScenario !== null && (
                <button
                  type="button"
                  className="scenario-history-pill"
                  onClick={() => {
                    setScenarioNotice(null);
                    setScenarioEditor({
                      kind: "history",
                      scenarioId: selectedScenario.scenarioId,
                    });
                  }}
                >
                  {text.historyPill(selectedScenario.currentRevision)}
                </button>
              )}
            </div>
            {props.canManage && scenarioEditor === null && (
              <div className="custom-scenario-action-group">
                {selectedScenario !== null && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setScenarioNotice(null);
                      setScenarioEditor({
                        kind: "edit",
                        scenarioId: selectedScenario.scenarioId,
                      });
                    }}
                  >
                    {text.editScenarioButton}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setScenarioNotice(null);
                    setScenarioEditor({ kind: "create" });
                  }}
                >
                  {text.newScenarioButton}
                </Button>
                {selectedScenario !== null && (
                  <ActionMenu
                    label={text.moreScenarioActions}
                    align="end"
                    trigger={
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={text.moreScenarioActions}
                      >
                        ⋯
                      </Button>
                    }
                    sections={[
                      {
                        id: "scenario-more",
                        items: [
                          {
                            id: "history",
                            label: text.versionHistoryButton,
                            onSelect: () => {
                              setScenarioNotice(null);
                              setScenarioEditor({
                                kind: "history",
                                scenarioId: selectedScenario.scenarioId,
                              });
                            },
                          },
                          {
                            id: "duplicate",
                            label: text.duplicateScenarioButton,
                            onSelect: () => {
                              setScenarioNotice(null);
                              setScenarioEditor({
                                kind: "duplicate",
                                scenarioId: selectedScenario.scenarioId,
                              });
                            },
                          },
                        ],
                      },
                    ]}
                  />
                )}
              </div>
            )}
          </div>
          {scenarioNotice !== null && <p role="status">{scenarioNotice}</p>}
          {scenarioEditor !== null && scenarioEditor.kind === "history" && (
            <ScenarioRevisionHistory
              key={`history:${scenarioEditor.scenarioId}`}
              organisationId={props.organisationId}
              scenarioId={scenarioEditor.scenarioId}
              scenarioTitle={
                scenarios.find(
                  (s) => s.scenarioId === scenarioEditor.scenarioId,
                )?.title ?? scenarioEditor.scenarioId
              }
              currentRevision={
                scenarios.find(
                  (s) => s.scenarioId === scenarioEditor.scenarioId,
                )?.currentRevision ?? 1
              }
              canManage={props.canManage}
              onBack={() => setScenarioEditor(null)}
              onRestored={handleScenarioRestored}
            />
          )}
          {scenarioEditor !== null && scenarioEditor.kind !== "history" && (
            <CustomScenarioForm
              key={
                scenarioEditor.kind === "create"
                  ? "create"
                  : `${scenarioEditor.kind}:${scenarioEditor.scenarioId}`
              }
              organisationId={props.organisationId}
              canManage={props.canManage}
              layouts={layouts}
              existingScenarioIds={existingScenarioIds}
              editScenarioId={
                scenarioEditor.kind === "edit"
                  ? scenarioEditor.scenarioId
                  : undefined
              }
              duplicateScenarioId={
                scenarioEditor.kind === "duplicate"
                  ? scenarioEditor.scenarioId
                  : undefined
              }
              onOpenHistory={
                scenarioEditor.kind === "edit"
                  ? () => {
                      setScenarioNotice(null);
                      setScenarioEditor({
                        kind: "history",
                        scenarioId: scenarioEditor.scenarioId,
                      });
                    }
                  : undefined
              }
              onCancel={() => setScenarioEditor(null)}
              onSaved={handleScenarioSaved}
            />
          )}
          {scenarios.length === 0 ? (
            <p>{text.noScenarios}</p>
          ) : (
            <div className="workflow-operation-editor">
              <label htmlFor="sweep-scenario-select">
                {text.scenarioLabel}
              </label>
              <Select.Root
                items={scenarioItems}
                value={selectedScenarioId}
                onValueChange={(value) => {
                  if (value !== null) setSelectedScenarioId(value);
                }}
              >
                <Select.Trigger
                  id="sweep-scenario-select"
                  aria-label={text.scenarioLabel}
                >
                  <Select.Value />
                </Select.Trigger>
                <Select.Popup>
                  {scenarioItems.map((item) => (
                    <Select.Item key={item.value} value={item.value}>
                      {item.label}
                    </Select.Item>
                  ))}
                </Select.Popup>
              </Select.Root>

              <label htmlFor="sweep-peak-pct">{text.demandSpikeLabel}</label>
              <input
                id="sweep-peak-pct"
                type="number"
                min={50}
                max={400}
                step={10}
                value={peakDemandPct}
                onChange={(e) => {
                  const v = Number(e.currentTarget.value);
                  if (Number.isFinite(v) && v >= 50 && v <= 400)
                    setPeakDemandPct(Math.round(v));
                }}
              />

              <Button
                type="button"
                variant="primary"
                disabled={runningSweep || selectedScenarioId.length === 0}
                onClick={() => void handleRunSweep()}
              >
                {runningSweep ? text.runningSweep : text.runSweepButton}
              </Button>
              {props.canManage &&
                scenarioEditor === null &&
                selectedScenario !== null && (
                  <ConfirmInPlace
                    key={`delete-scenario:${selectedScenario.scenarioId}`}
                    label={text.deleteScenario(selectedScenario.title)}
                    question={text.deleteScenarioQuestion(
                      selectedScenario.title,
                    )}
                    consequence={text.deleteScenarioConsequence}
                    confirmLabel={text.deleteConfirm}
                    labelVariant="secondary"
                    busy={deletingScenarioId !== null}
                    onConfirm={() => handleDeleteScenario(selectedScenario)}
                  />
                )}
            </div>
          )}

          {sweepError !== null && <p role="alert">{sweepError}</p>}

          {sweepResult !== null && (
            <CrmTable
              label={text.tableLabel}
              rows={sweepResult.variants}
              columns={sweepColumns}
              rowId={(row) => row.variantId}
              rowLabel={(row) => row.label}
              emptyTitle={text.scenariosTitle}
              emptyDescription={text.noScenarios}
            />
          )}
        </section>
      </div>
    </SideDrawer>
  );
}
