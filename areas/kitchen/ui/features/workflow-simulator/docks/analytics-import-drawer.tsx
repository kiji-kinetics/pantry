import React from "react";
import type {
  AnalyticsScenarioDemandMode,
  AnalyticsScenarioRunResponse,
  KitchenProductWorkflow,
  KitchenProductWorkflowListResponse,
} from "@kiji-kinetics/kitchen-control-api";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import { Button, SideDrawer, Switch } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import type { SimulatorConnection } from "../simulator-state";
import { ServerPhysicsVerify } from "./server-physics-verify";
import {
  deleteProductWorkflowBinding,
  putProductWorkflowBinding,
  readProductWorkflows,
  runAnalyticsScenarioRequest,
  simulatorRefusal,
} from "./scenario-requests";
import "./scenario-drawers.css";

const UNLINKED_VALUE = "__unlinked__";

const MESSAGES = defineMessages({
  en: {
    openButton: "Import from Pantry data",
    title: "Import from Pantry data",
    intro:
      "Replay real sales, live stock, and measured waste from Kiji Pantry. Simulation runs never change live stock or orders.",
    loading: "Loading Pantry catalog and workflow links…",
    loadFailed: "Could not load Pantry product-workflow links.",
    retry: "Try again",
    noLocations: "No Commerce locations are connected for this organisation.",
    locationLabel: "Location",
    timeZoneLabel: "Time zone",
    modeLabel: "Demand source",
    modeHistoricalDay: "Historical day (exact arrivals)",
    modeWeekdayCurve: "Weekday average curve",
    modeProductionPlan: "Bake targets",
    localDateLabel: "Local date",
    weekdayLabel: "Target weekday",
    weekdays: [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ],
    lookbackLabel: "Lookback days",
    demandScaleLabel: "Demand scale (%)",
    uncensoredLabel: "Include Plan 106 estimated demand after sell-outs",
    uncensoredHint:
      "Off by default. When enabled, estimated lost pieces after sell-outs are tagged as assumed.",
    bindingsTitle: "Product-workflow links",
    bindingsHint:
      "Link each Commerce inventory item to an applied workflow so Pantry sales replay through its schedule.",
    adminsManageLinks: "Workspace admins can edit product-workflow links.",
    noWorkflows: "Apply a Kitchen workflow first to link products.",
    unlinked: "Unlinked",
    productColumn: "Product",
    stockColumn: "Opening stock",
    yieldColumn: "Batch yield",
    workflowColumn: "Workflow",
    savingLink: "Saving link…",
    linkSaved: "Product-workflow link saved.",
    linkRemoved: "Product-workflow link removed.",
    runButton: "Run scenario",
    running: "Running analytics scenario…",
    runFailed: "Could not run analytics scenario.",
    verifyInBrowser: "Verify in browser WASM",
    calibrationTitle: "Measured waste and calibration",
    calibrationSummary: (
      rejectPct: number,
      shelfPct: number,
      days: number,
      orders: number,
      provenance: string,
    ) =>
      `Batch reject ${rejectPct.toFixed(1)}% · Shelf waste ${shelfPct.toFixed(1)}% · ${days} day(s), ${orders} order(s) (${provenance})`,
    linkedRunsTitle: "Linked SKUs",
    noLinkedRuns: "No linked products had workflows to run for this location.",
    demandColumn: "Demand",
    batchesColumn: "Batches",
    finishColumn: "Finish",
    physicsColumn: "Physics",
    unmodelledTitle: "Unmodelled SKUs",
    unmodelledHint:
      "These SKUs had sales in the selected window but no linked Kitchen workflow. They are never silently dropped.",
    unitsLabel: (observed: number, uncensored: number) =>
      uncensored > 0
        ? `${observed} sold + ${uncensored} assumed`
        : `${observed} sold`,
    verifiedSummary: (verified: number, unverified: number) =>
      `${verified} verified · ${unverified} unverified`,
    truncatedNote:
      "Order history reached the read limit; demand reflects the newest orders in the window.",
  },
  ja: {
    openButton: "Pantryデータから読み込む",
    title: "Pantryデータから読み込む",
    intro:
      "Kiji Pantryの実売・在庫・廃棄データを使ってシミュレーションを再実行します。ライブ在庫や注文は変更されません。",
    loading: "Pantryの商品とワークフローの紐づけを読み込み中…",
    loadFailed: "Pantryの商品とワークフローの紐づけを読み込めませんでした。",
    retry: "再試行",
    noLocations: "この組織にはCommerceの拠点が接続されていません。",
    locationLabel: "拠点",
    timeZoneLabel: "タイムゾーン",
    modeLabel: "需要データ",
    modeHistoricalDay: "過去の日（実測の来店時刻）",
    modeWeekdayCurve: "曜日平均カーブ",
    modeProductionPlan: "焼成目標数",
    localDateLabel: "対象日",
    weekdayLabel: "対象曜日",
    weekdays: ["日曜", "月曜", "火曜", "水曜", "木曜", "金曜", "土曜"],
    lookbackLabel: "参照日数",
    demandScaleLabel: "需要倍率（%）",
    uncensoredLabel: "Plan 106の売り切れ後の推定需要を含める",
    uncensoredHint:
      "既定ではオフです。オンにすると、売り切れ後の推定機会損失が「仮定」として加算されます。",
    bindingsTitle: "商品とワークフローの紐づけ",
    bindingsHint:
      "Commerceの在庫品目を適用済みワークフローに紐づけると、売上をスケジュールに反映できます。",
    adminsManageLinks: "紐づけの編集はワークスペース管理者のみ可能です。",
    noWorkflows: "商品を紐づける前にKitchenのワークフローを適用してください。",
    unlinked: "未紐づけ",
    productColumn: "商品",
    stockColumn: "期首在庫",
    yieldColumn: "バッチ出来高",
    workflowColumn: "ワークフロー",
    savingLink: "紐づけを保存中…",
    linkSaved: "商品とワークフローの紐づけを保存しました。",
    linkRemoved: "商品とワークフローの紐づけを解除しました。",
    runButton: "シナリオを実行",
    running: "分析シナリオを実行中…",
    runFailed: "分析シナリオを実行できませんでした。",
    verifyInBrowser: "ブラウザWASMで検証",
    calibrationTitle: "実測廃棄と校正値",
    calibrationSummary: (rejectPct, shelfPct, days, orders, provenance) =>
      `バッチ不良 ${rejectPct.toFixed(1)}% ・ 棚廃棄 ${shelfPct.toFixed(1)}% ・ ${days}日間、${orders}件 (${provenance})`,
    linkedRunsTitle: "紐づけ済みSKU",
    noLinkedRuns: "この拠点で実行できる紐づけ済みワークフローはありません。",
    demandColumn: "需要",
    batchesColumn: "バッチ数",
    finishColumn: "完了",
    physicsColumn: "物理検証",
    unmodelledTitle: "未モデル化SKU",
    unmodelledHint:
      "選択期間に売上があったものの、Kitchenワークフローに未紐づけのSKUです。黙って除外されることはありません。",
    unitsLabel: (observed, uncensored) =>
      uncensored > 0
        ? `実売 ${observed} + 仮定 ${uncensored}`
        : `実売 ${observed}`,
    verifiedSummary: (verified, unverified) =>
      `検証済 ${verified} ・ 未検証 ${unverified}`,
    truncatedNote:
      "注文履歴の読み取り上限に達したため、期間内の新しい注文を反映しています。",
  },
});

function defaultYesterdayDate(): string {
  const date = new Date(Date.now() - 86_400_000);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Tokyo";
  } catch {
    return "Asia/Tokyo";
  }
}

function formatFinishSeconds(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hours}h ${String(mins).padStart(2, "0")}m`;
}

function formatControlError(error: unknown, fallback: string): string {
  return error instanceof ControlApiError && error.message.length > 0
    ? error.message
    : fallback;
}

type Props = Readonly<{
  connection: SimulatorConnection;
  onVerifyInBrowser?: () => void;
}>;

/**
 * Plan 107 Phase 1B: "Import from Pantry data" panel + side drawer in the
 * Workflow Simulator's Scenarios dock.
 */
export function AnalyticsImportTrigger(props: Props): React.ReactNode {
  const text = useMessages(MESSAGES);
  const [open, setOpen] = React.useState(false);

  if (props.connection.kind !== "workspace") {
    return null;
  }

  return (
    <section className="workflow-scenario-panel">
      <h2>{text.title}</h2>
      <p>{text.intro}</p>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        {text.openButton}
      </Button>
      <AnalyticsImportDrawer
        open={open}
        close={() => setOpen(false)}
        organisationId={props.connection.organisationId}
        canManage={props.connection.canManage}
        onVerifyInBrowser={props.onVerifyInBrowser}
      />
    </section>
  );
}

type DrawerProps = Readonly<{
  open: boolean;
  close(): void;
  organisationId: string;
  canManage: boolean;
  onVerifyInBrowser?: () => void;
}>;

function AnalyticsImportDrawer(props: DrawerProps): React.ReactNode {
  const text = useMessages(MESSAGES);
  const language = useLanguage();
  const [board, setBoard] =
    React.useState<KitchenProductWorkflowListResponse | null>(null);
  const [loadingBoard, setLoadingBoard] = React.useState(false);
  const [boardError, setBoardError] = React.useState<string | null>(null);
  const [locationId, setLocationId] = React.useState<string>("");
  const [mode, setMode] =
    React.useState<AnalyticsScenarioDemandMode>("historical_day");
  const [localDate, setLocalDate] =
    React.useState<string>(defaultYesterdayDate);
  const [targetWeekday, setTargetWeekday] = React.useState<number>(
    new Date().getDay(),
  );
  const [lookbackDays, setLookbackDays] = React.useState<number>(28);
  const [demandScalePct, setDemandScalePct] = React.useState<number>(100);
  const [includeUncensoredDemand, setIncludeUncensoredDemand] =
    React.useState<boolean>(false);
  const [linkStatus, setLinkStatus] = React.useState<string | null>(null);
  const [savingItemId, setSavingItemId] = React.useState<string | null>(null);
  const [running, setRunning] = React.useState<boolean>(false);
  const [runError, setRunError] = React.useState<string | null>(null);
  const [runResult, setRunResult] =
    React.useState<AnalyticsScenarioRunResponse | null>(null);

  const loadBoard = React.useCallback(
    async (requestedLocationId?: string) => {
      setLoadingBoard(true);
      setBoardError(null);
      try {
        const parsed = await readProductWorkflows(
          props.organisationId,
          requestedLocationId,
        );
        if (parsed === null) {
          setBoardError(text.loadFailed);
          return;
        }
        setBoard(parsed);
        const nextLocation =
          requestedLocationId && requestedLocationId.length > 0
            ? requestedLocationId
            : (parsed.locationId ?? parsed.locations[0]?.locationId ?? "");
        setLocationId(nextLocation);
      } catch (error) {
        setBoardError(formatControlError(error, text.loadFailed));
      } finally {
        setLoadingBoard(false);
      }
    },
    [props.organisationId, text.loadFailed],
  );

  React.useEffect(() => {
    if (!props.open) return;
    void loadBoard(locationId || undefined);
  }, [props.open, props.organisationId]);

  const activeTimeZone = React.useMemo(() => {
    const loc = board?.locations.find(
      (entry) => entry.locationId === locationId,
    );
    return loc?.timeZone ?? browserTimeZone();
  }, [board, locationId]);

  const bindingsByItem = React.useMemo(() => {
    const map = new Map<string, KitchenProductWorkflow>();
    for (const row of board?.bindings ?? []) {
      map.set(row.inventoryItemId, row);
    }
    return map;
  }, [board]);

  const handleWorkflowBindingChange = React.useCallback(
    async (inventoryItemId: string, nextWorkflowId: string) => {
      if (!props.canManage || locationId.length === 0) return;
      const existing = bindingsByItem.get(inventoryItemId);
      setSavingItemId(inventoryItemId);
      setLinkStatus(text.savingLink);
      try {
        if (nextWorkflowId === UNLINKED_VALUE) {
          if (existing === undefined) return;
          await deleteProductWorkflowBinding(
            props.organisationId,
            {
              locationId,
              inventoryItemId,
              expectedRevision: existing.revision,
            },
            crypto.randomUUID(),
          );
          setLinkStatus(text.linkRemoved);
        } else {
          await putProductWorkflowBinding(
            props.organisationId,
            {
              locationId,
              inventoryItemId,
              workflowId: nextWorkflowId,
              outputDestinationId: existing?.outputDestinationId ?? null,
              expectedRevision: existing?.revision ?? null,
            },
            crypto.randomUUID(),
          );
          setLinkStatus(text.linkSaved);
        }
        await loadBoard(locationId);
      } catch (error) {
        setLinkStatus(
          simulatorRefusal(error, language) ??
            formatControlError(error, text.loadFailed),
        );
      } finally {
        setSavingItemId(null);
      }
    },
    [
      bindingsByItem,
      language,
      loadBoard,
      locationId,
      props.canManage,
      props.organisationId,
      text.linkRemoved,
      text.linkSaved,
      text.loadFailed,
      text.savingLink,
    ],
  );

  // A server job verifies one workflow: the first with a step of assumed timing.
  const unverifiedWorkflowId =
    runResult?.linkedRuns.find((entry) => entry.unverifiedNativeTasks > 0)
      ?.workflowId ?? null;

  const handleRunScenario = React.useCallback(async () => {
    if (locationId.length === 0) return;
    setRunning(true);
    setRunError(null);
    try {
      const parsed = await runAnalyticsScenarioRequest(props.organisationId, {
        locationId,
        timeZone: activeTimeZone,
        mode,
        localDate: mode === "historical_day" ? localDate : null,
        targetWeekday: mode === "weekday_curve" ? targetWeekday : null,
        lookbackDays: mode === "weekday_curve" ? lookbackDays : null,
        demandScalePct,
        shiftStartMinute: null,
        shiftHorizonSeconds: null,
        includeUncensoredDemand,
        seed: null,
      });
      if (parsed === null) {
        setRunError(text.runFailed);
        return;
      }
      setRunResult(parsed);
    } catch (error) {
      setRunError(formatControlError(error, text.runFailed));
    } finally {
      setRunning(false);
    }
  }, [
    activeTimeZone,
    demandScalePct,
    includeUncensoredDemand,
    localDate,
    locationId,
    lookbackDays,
    mode,
    props.organisationId,
    targetWeekday,
    text.runFailed,
  ]);

  const locationItems = React.useMemo(
    () =>
      (board?.locations ?? []).map((loc) => ({
        value: loc.locationId,
        label: loc.name,
      })),
    [board],
  );

  const modeItems = React.useMemo(
    () => [
      { value: "historical_day", label: text.modeHistoricalDay },
      { value: "weekday_curve", label: text.modeWeekdayCurve },
      { value: "production_plan", label: text.modeProductionPlan },
    ],
    [text.modeHistoricalDay, text.modeProductionPlan, text.modeWeekdayCurve],
  );

  const weekdayItems = React.useMemo(
    () =>
      text.weekdays.map((label, index) => ({
        value: String(index),
        label,
      })),
    [text.weekdays],
  );

  const workflowItems = React.useMemo(
    () => [
      { value: UNLINKED_VALUE, label: text.unlinked },
      ...(board?.appliedWorkflows ?? []).map((wf) => ({
        value: wf.workflowId,
        label: `${wf.title} (${wf.workflowId})`,
      })),
    ],
    [board, text.unlinked],
  );

  return (
    <SideDrawer
      open={props.open}
      title={text.title}
      close={props.close}
      className="workflow-analytics-drawer"
    >
      <div className="side-drawer-body">
        <p>{text.intro}</p>
        {loadingBoard && board === null && <p role="status">{text.loading}</p>}
        {boardError !== null && (
          <div role="alert">
            <p>{boardError}</p>
            <Button
              type="button"
              onClick={() => void loadBoard(locationId || undefined)}
            >
              {text.retry}
            </Button>
          </div>
        )}
        {board !== null && board.locations.length === 0 && (
          <p>{text.noLocations}</p>
        )}
        {board !== null && board.locations.length > 0 && (
          <>
            <div className="workflow-operation-editor">
              <label htmlFor="analytics-location">{text.locationLabel}</label>
              <Select.Root
                items={locationItems}
                value={locationId}
                onValueChange={(value) => {
                  if (value === null) return;
                  setLocationId(value);
                  void loadBoard(value);
                }}
              >
                <Select.Trigger
                  id="analytics-location"
                  aria-label={text.locationLabel}
                >
                  <Select.Value />
                </Select.Trigger>
                <Select.Popup>
                  {locationItems.map((item) => (
                    <Select.Item key={item.value} value={item.value}>
                      {item.label}
                    </Select.Item>
                  ))}
                </Select.Popup>
              </Select.Root>
              <p>
                {text.timeZoneLabel}: <code>{activeTimeZone}</code>
              </p>

              <label htmlFor="analytics-mode">{text.modeLabel}</label>
              <Select.Root
                items={modeItems}
                value={mode}
                onValueChange={(value) => {
                  if (value === null) return;
                  setMode(value as AnalyticsScenarioDemandMode);
                }}
              >
                <Select.Trigger id="analytics-mode" aria-label={text.modeLabel}>
                  <Select.Value />
                </Select.Trigger>
                <Select.Popup>
                  {modeItems.map((item) => (
                    <Select.Item key={item.value} value={item.value}>
                      {item.label}
                    </Select.Item>
                  ))}
                </Select.Popup>
              </Select.Root>

              {mode === "historical_day" && (
                <>
                  <label htmlFor="analytics-local-date">
                    {text.localDateLabel}
                  </label>
                  <input
                    id="analytics-local-date"
                    type="date"
                    value={localDate}
                    onChange={(event) =>
                      setLocalDate(event.currentTarget.value)
                    }
                  />
                </>
              )}

              {mode === "weekday_curve" && (
                <>
                  <label htmlFor="analytics-weekday">{text.weekdayLabel}</label>
                  <Select.Root
                    items={weekdayItems}
                    value={String(targetWeekday)}
                    onValueChange={(value) => {
                      if (value === null) return;
                      setTargetWeekday(Number(value));
                    }}
                  >
                    <Select.Trigger
                      id="analytics-weekday"
                      aria-label={text.weekdayLabel}
                    >
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Popup>
                      {weekdayItems.map((item) => (
                        <Select.Item key={item.value} value={item.value}>
                          {item.label}
                        </Select.Item>
                      ))}
                    </Select.Popup>
                  </Select.Root>

                  <label htmlFor="analytics-lookback">
                    {text.lookbackLabel}
                  </label>
                  <input
                    id="analytics-lookback"
                    type="number"
                    min={7}
                    max={56}
                    value={lookbackDays}
                    onChange={(event) => {
                      const val = Number(event.currentTarget.value);
                      if (Number.isFinite(val)) {
                        setLookbackDays(
                          Math.max(7, Math.min(56, Math.round(val))),
                        );
                      }
                    }}
                  />
                </>
              )}

              <label htmlFor="analytics-scale">{text.demandScaleLabel}</label>
              <input
                id="analytics-scale"
                type="number"
                min={10}
                max={500}
                step={5}
                value={demandScalePct}
                onChange={(event) => {
                  const val = Number(event.currentTarget.value);
                  if (Number.isFinite(val)) {
                    setDemandScalePct(
                      Math.max(10, Math.min(500, Math.round(val))),
                    );
                  }
                }}
              />

              {mode !== "production_plan" && (
                <div>
                  <span id="analytics-uncensored-label">
                    {text.uncensoredLabel}
                  </span>
                  <Switch
                    aria-labelledby="analytics-uncensored-label"
                    aria-describedby="analytics-uncensored-hint"
                    checked={includeUncensoredDemand}
                    onCheckedChange={(checked) =>
                      setIncludeUncensoredDemand(checked)
                    }
                  />
                  <p id="analytics-uncensored-hint">{text.uncensoredHint}</p>
                </div>
              )}

              <Button
                type="button"
                variant="primary"
                disabled={running || locationId.length === 0}
                onClick={() => void handleRunScenario()}
              >
                {running ? text.running : text.runButton}
              </Button>
            </div>

            {runError !== null && <p role="alert">{runError}</p>}

            <section className="workflow-scenario-panel">
              <h3>{text.bindingsTitle}</h3>
              <p>{text.bindingsHint}</p>
              {!props.canManage && <p>{text.adminsManageLinks}</p>}
              {board.appliedWorkflows.length === 0 && <p>{text.noWorkflows}</p>}
              {linkStatus !== null && <p role="status">{linkStatus}</p>}
              {board.catalogProducts.length > 0 && (
                <div className="workflow-drawer-table-wrap">
                  <table className="workflow-drawer-table">
                    <thead>
                      <tr>
                        <th scope="col">{text.productColumn}</th>
                        <th scope="col" className="workflow-drawer-num">
                          {text.stockColumn}
                        </th>
                        <th scope="col" className="workflow-drawer-num">
                          {text.yieldColumn}
                        </th>
                        <th scope="col">{text.workflowColumn}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {board.catalogProducts.map((product) => {
                        const binding = bindingsByItem.get(
                          product.inventoryItemId,
                        );
                        const currentValue =
                          binding?.workflowId ?? UNLINKED_VALUE;
                        const disabled =
                          !props.canManage ||
                          savingItemId === product.inventoryItemId ||
                          board.appliedWorkflows.length === 0;
                        return (
                          <tr key={product.inventoryItemId}>
                            <th scope="row">{product.productName}</th>
                            <td className="workflow-drawer-num">
                              {product.availablePieces}
                            </td>
                            <td className="workflow-drawer-num">
                              {product.batchYieldPieces}
                            </td>
                            <td>
                              <Select.Root
                                items={workflowItems}
                                value={currentValue}
                                disabled={disabled}
                                onValueChange={(value) => {
                                  if (value === null) return;
                                  void handleWorkflowBindingChange(
                                    product.inventoryItemId,
                                    value,
                                  );
                                }}
                              >
                                <Select.Trigger
                                  aria-label={`${text.workflowColumn}: ${product.productName}`}
                                >
                                  <Select.Value />
                                </Select.Trigger>
                                <Select.Popup>
                                  {workflowItems.map((item) => (
                                    <Select.Item
                                      key={item.value}
                                      value={item.value}
                                    >
                                      {item.label}
                                    </Select.Item>
                                  ))}
                                </Select.Popup>
                              </Select.Root>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {runResult !== null && (
              <section className="workflow-scenario-panel" aria-live="polite">
                {runResult.unverifiedBanner !== null && (
                  <div role="status">
                    <p>{runResult.unverifiedBanner}</p>
                    {props.onVerifyInBrowser !== undefined && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          props.close();
                          props.onVerifyInBrowser?.();
                        }}
                      >
                        {text.verifyInBrowser}
                      </Button>
                    )}
                    {unverifiedWorkflowId !== null && (
                      <ServerPhysicsVerify
                        organisationId={props.organisationId}
                        canManage={props.canManage}
                        target={{
                          kind: "workflow",
                          workflowId: unverifiedWorkflowId,
                        }}
                        onVerified={() => void handleRunScenario()}
                      />
                    )}
                  </div>
                )}

                {runResult.truncated && (
                  <p role="status">{text.truncatedNote}</p>
                )}

                <h3>{text.calibrationTitle}</h3>
                <p>
                  {text.calibrationSummary(
                    runResult.calibration.rejectRatePct,
                    runResult.calibration.shelfWastePct,
                    runResult.calibration.sampleDays,
                    runResult.calibration.orderCount,
                    runResult.calibration.provenance,
                  )}
                </p>

                <h3>{text.linkedRunsTitle}</h3>
                {runResult.linkedRuns.length === 0 ? (
                  <p>{text.noLinkedRuns}</p>
                ) : (
                  <div className="workflow-drawer-table-wrap">
                    <table className="workflow-drawer-table">
                      <thead>
                        <tr>
                          <th scope="col">{text.productColumn}</th>
                          <th scope="col">{text.demandColumn}</th>
                          <th scope="col" className="workflow-drawer-num">
                            {text.batchesColumn}
                          </th>
                          <th scope="col" className="workflow-drawer-num">
                            {text.finishColumn}
                          </th>
                          <th scope="col">{text.physicsColumn}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {runResult.linkedRuns.map((entry) => (
                          <tr
                            key={`${entry.inventoryItemId}:${entry.workflowId}`}
                          >
                            <th scope="row">
                              {entry.productName} ({entry.workflowId})
                            </th>
                            <td>
                              {text.unitsLabel(
                                entry.observedUnits,
                                entry.uncensoredAddedUnits,
                              )}
                            </td>
                            <td className="workflow-drawer-num">
                              {entry.scheduledBatches}
                            </td>
                            <td className="workflow-drawer-num">
                              {entry.runStatus === "completed"
                                ? formatFinishSeconds(entry.completedAtSeconds)
                                : entry.runStatus}
                            </td>
                            <td>
                              {text.verifiedSummary(
                                entry.verifiedNativeTasks,
                                entry.unverifiedNativeTasks,
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {runResult.unmodelledSkus.length > 0 && (
                  <>
                    <h3>{text.unmodelledTitle}</h3>
                    <p>{text.unmodelledHint}</p>
                    <div className="workflow-drawer-table-wrap">
                      <table className="workflow-drawer-table">
                        <thead>
                          <tr>
                            <th scope="col">{text.productColumn}</th>
                            <th scope="col">{text.demandColumn}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {runResult.unmodelledSkus.map((sku) => (
                            <tr key={sku.variantId}>
                              <th scope="row">{sku.title}</th>
                              <td>
                                {text.unitsLabel(
                                  sku.observedUnits,
                                  sku.uncensoredAddedUnits,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </SideDrawer>
  );
}
