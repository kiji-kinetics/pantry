import React from "react";
import type {
  KitchenFloorLayoutSummary,
  KitchenScenarioSummary,
  KitchenScenarioSweepResponse,
  KitchenScenarioSweepVariantResult,
} from "@kiji-kinetics/kitchen-control-api";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import {
  Button,
  CrmTable,
  SideDrawer,
  Switch,
  type CrmColumn,
} from "@kiji-kinetics/ui/index";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { Select } from "@kiji-kinetics/ui/select";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import type { SimulatorConnection } from "../simulator-state";
import {
  readFloorLayoutsAndScenarios,
  runScenarioSweepRequest,
  saveFloorLayoutRequest,
} from "./scenario-requests";
import { ServerPhysicsVerify } from "./server-physics-verify";
import { CustomScenarioForm } from "./custom-scenario-form";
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
    reachTitle: "Robot reach check",
    reachIntro:
      "The server builds the workcell around the robot cell of a saved floor layout. The arm carries a tray from the table to the oven and to the cooling rack, and you can play the recording.",
    reachLayoutLabel: "Floor layout for the reach check",
    scenariosTitle: "Compare scenarios (what-if sweep)",
    newScenarioButton: "New custom scenario",
    scenarioSaved: "Custom scenario saved.",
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
    reachTitle: "ロボットの到達範囲の確認",
    reachIntro:
      "サーバーが、保存済みの間取りのロボットセルを中心に作業セルを組み立てます。アームが台からオーブンとクーリングラックへトレイを運び、その記録を再生できます。",
    reachLayoutLabel: "到達範囲を確認する間取り",
    scenariosTitle: "シナリオ比較（複数条件スウィープ）",
    newScenarioButton: "新規カスタムシナリオ",
    scenarioSaved: "カスタムシナリオを保存しました。",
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

/**
 * A robot cell with its table and its cooling rack beside the oven of the
 * custom floor (Plan 107, Phase 5). The robot cell has no turn, so a floor
 * point (x, z) is the cell point (x, −z): the oven is 1.2 m in front of the
 * arm and 0.5 m to its left, the table 0.25 m to its right, and the rack
 * 0.75 m to its right.
 */
function robotCellEquipment(ovenX: number, ovenZ: number) {
  const x = ovenX - 1.2;
  const z = ovenZ + 0.5;
  const item = (
    instanceId: string,
    modelId: string,
    label: string,
    at: readonly [number, number],
    half: readonly [number, number],
  ) => ({
    instanceId,
    modelId,
    label,
    x: at[0],
    z: at[1],
    rotY: 0,
    halfWidth: half[0],
    halfDepth: half[1],
    handoffOffset: [0, 0],
    capacity: 1,
    ratedKw: 0,
  });
  return [
    item("robot-1", "robot-cell", "Robot cell", [x, z], [0.2, 0.2]),
    item("stage-1", "stage", "Table", [x + 1.2, z + 0.25], [0.32, 0.26]),
    item(
      "rack-1",
      "station-cooling-rack",
      "Cooling rack",
      [x + 0.95, z + 0.75],
      [0.34, 0.24],
    ),
  ];
}

function ScenarioSweepDrawer(props: DrawerProps): React.ReactNode {
  const text = useMessages(MESSAGES);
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

  const [selectedScenarioId, setSelectedScenarioId] = React.useState("");
  const [creatingScenario, setCreatingScenario] = React.useState(false);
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
        } else if (
          selectedScenarioId.length === 0 &&
          parsedScenarios.scenarios[0] !== undefined
        ) {
          setSelectedScenarioId(parsedScenarios.scenarios[0].scenarioId);
        }
      } catch (error) {
        setLoadError(errorText(error, text.loadFailed));
      } finally {
        setLoading(false);
      }
    },
    [props.organisationId, selectedScenarioId, text.loadFailed],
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
      const halfW = roomWidth / 2;
      const halfD = roomDepth / 2;
      const document = {
        schema: "floor_layout.v1",
        layoutId,
        locationId: "location_cafe",
        title: layoutTitle.trim() || "Custom bakery floor",
        templateRoomId: null,
        widthMeters: roomWidth,
        depthMeters: roomDepth,
        ceilingHeightMeters: 2.8,
        polygon: null,
        zones: [
          {
            id: "main-kitchen",
            label: "Kitchen",
            kind: "main",
            x0: -halfW,
            z0: -halfD,
            x1: halfW,
            z1: halfD,
          },
        ],
        walls: [],
        doors: [],
        windows: [],
        equipment: [
          {
            instanceId: "mixer-1",
            modelId: "station-mixer",
            label: "Mixer",
            x: -Math.max(0.8, halfW - 0.8),
            z: 0,
            rotY: Math.PI / 2,
            halfWidth: 0.6,
            halfDepth: 0.325,
            handoffOffset: [0, 0.76],
            capacity: 1,
            ratedKw: 0.75,
          },
          {
            instanceId: "oven-1",
            modelId: "station-oven",
            label: "Deck oven",
            x: Math.max(0.8, halfW - 0.8),
            z: -0.6,
            rotY: -Math.PI / 2,
            halfWidth: 0.55,
            halfDepth: 0.425,
            handoffOffset: [0, 0.84],
            capacity: ovenCapacity,
            ratedKw: 4.2,
          },
          {
            instanceId: "pack-1",
            modelId: "pack",
            label: "Packing bench",
            x: 0,
            z: Math.max(0.5, halfD - 0.6),
            rotY: 0,
            halfWidth: 0.6,
            halfDepth: 0.325,
            handoffOffset: [0, -0.76],
            capacity: 1,
            ratedKw: 0,
          },
          ...(withRobotCell
            ? robotCellEquipment(Math.max(0.8, halfW - 0.8), -0.6)
            : []),
        ],
      };
      await saveFloorLayoutRequest(
        props.organisationId,
        { document, expectedRevision: null },
        crypto.randomUUID(),
      );
      setLayoutNotice(text.layoutSaved);
      await loadAll();
    } catch (error) {
      setLayoutNotice(errorText(error, text.loadFailed));
    } finally {
      setSavingLayout(false);
    }
  }, [
    layoutTitle,
    loadAll,
    ovenCapacity,
    props.organisationId,
    roomDepth,
    roomWidth,
    text.layoutSaved,
    text.loadFailed,
    withRobotCell,
  ]);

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

  const existingScenarioIds = React.useMemo(
    () => new Set(scenarios.map((s) => s.scenarioId)),
    [scenarios],
  );

  const handleScenarioCreated = React.useCallback(
    async (scenarioId: string, runSweepImmediately: boolean) => {
      setCreatingScenario(false);
      setSelectedScenarioId(scenarioId);
      setScenarioNotice(text.scenarioSaved);
      await loadAll(scenarioId);
      if (runSweepImmediately) {
        await handleRunSweep(scenarioId);
      }
    },
    [handleRunSweep, loadAll, text.scenarioSaved],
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
            <h3>{text.scenariosTitle}</h3>
            {props.canManage && !creatingScenario && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setScenarioNotice(null);
                  setCreatingScenario(true);
                }}
              >
                {text.newScenarioButton}
              </Button>
            )}
          </div>
          {scenarioNotice !== null && <p role="status">{scenarioNotice}</p>}
          {creatingScenario && (
            <CustomScenarioForm
              organisationId={props.organisationId}
              canManage={props.canManage}
              layouts={layouts}
              existingScenarioIds={existingScenarioIds}
              onCancel={() => setCreatingScenario(false)}
              onSaved={handleScenarioCreated}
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
