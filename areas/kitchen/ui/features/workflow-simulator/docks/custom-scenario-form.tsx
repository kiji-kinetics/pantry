import React from "react";
import type { FloorLayoutDocument } from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import type { KitchenFloorLayoutSummary } from "@kiji-kinetics/kitchen-control-api";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import { Button, Switch } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  buildCustomerScenarioDocument,
  defaultCustomScenarioDraft,
  draftFromCustomerScenario,
  isCustomMultiStepWorkflow,
  minutesToTimeString,
  pickEquipmentRoles,
  reconcileDraftWithLayout,
  slugifyScenarioId,
  timeStringToMinutes,
  type CustomScenarioDemandKind,
  type CustomScenarioFormDraft,
  type DraftArrivalRow,
  type DraftStaffRow,
  type DraftWorkflowRow,
  type WalkSpeedPreset,
} from "./custom-scenario-builder";
import {
  readCustomerScenarioDetail,
  readFloorLayoutDetail,
  saveCustomerScenarioRequest,
  type CustomerScenarioDetail,
} from "./scenario-requests";

type FormTab = "basics" | "staff" | "workflows" | "demand" | "calibration";
const FORM_TABS: readonly FormTab[] = [
  "basics",
  "staff",
  "workflows",
  "demand",
  "calibration",
];

const MESSAGES = defineMessages({
  en: {
    heading: "New custom scenario",
    editHeading: (revision: number) => `Edit scenario · r${revision}`,
    duplicateHeading: "Duplicate scenario",
    copySuffix: " (copy)",
    needLayout:
      "Save a custom floor layout above first so this scenario can place staff and equipment.",
    adminsOnly: "Workspace admins can create or edit custom scenarios.",
    loadingScenario: "Loading saved scenario…",
    scenarioLoadFailed: "Could not load the selected scenario.",
    loadingLayout: "Loading floor layout stations…",
    layoutLoadFailed: "Could not load the selected floor layout stations.",
    retry: "Try again",
    reloadLatest: "Reload latest revision",
    customStepsNote: (count: number) =>
      `Preserving ${count} custom workflow steps unless step timings or stations are changed.`,
    tabs: {
      basics: "1. Basics & floor",
      staff: "2. Staff",
      workflows: "3. Workflows",
      demand: "4. Demand",
      calibration: "5. Calibration",
    },
    titleLabel: "Scenario title",
    layoutLabel: "Floor layout",
    shiftStartLabel: "Shift start",
    horizonLabel: "Shift horizon",
    walkSpeedLabel: "Walk speed preset",
    walkStandard: "Standard (1.2 m/s)",
    walkBrisk: "Brisk (1.5 m/s)",
    walkCongested: "Congested aisle (0.85 m/s)",
    noteLabel: "Timing note",
    horizons: {
      h4: "4 hours",
      h6: "6 hours",
      h8: "8 hours",
      h12: "12 hours",
    },
    staffHeading: "Staff roster",
    addWorker: "Add worker",
    remove: "Remove",
    workerLabel: "Role / label",
    startStation: "Start station",
    shiftEndLabel: "Shift end",
    hourlyRateLabel: "Hourly rate (minor units)",
    workflowsHeading: "Product workflows",
    addWorkflow: "Add workflow",
    productNameLabel: "Product name",
    batchYieldLabel: "Batch yield (pcs)",
    destinationLabel: "Output destination",
    destServing: "Serving counter",
    destPacked: "Packing counter",
    prepMinLabel: "Prep (min)",
    bakeMinLabel: "Bake / hold (min)",
    packMinLabel: "Finish & pack (min)",
    prepStationLabel: "Prep station",
    bakeStationLabel: "Oven / main station",
    packStationLabel: "Finish station",
    demandModeLabel: "Demand source",
    modeWeekday: "Weekday average curve",
    modeHistorical: "Historical day",
    modeProductionPlan: "Bake targets",
    modeManual: "Manual arrivals",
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
    localDateLabel: "Local date",
    lookbackLabel: "Lookback days",
    demandScaleLabel: "Demand scale (%)",
    uncensoredLabel: "Include Plan 106 lost demand after sell-outs",
    arrivalsHeading: "Batch arrivals",
    addArrival: "Add arrival",
    arrivalWorkflowLabel: "Workflow",
    arrivalOffsetLabel: "Offset (min)",
    arrivalBatchesLabel: "Batches",
    rejectRateLabel: "Batch reject rate (%)",
    shelfWasteLabel: "Shelf waste (%)",
    slaLabel: "Order SLA (min)",
    electricityLabel: "Electricity rate (minor / kWh)",
    seedLabel: "Deterministic seed",
    back: "Back",
    next: "Next",
    cancel: "Cancel",
    save: "Save scenario",
    saveChanges: "Save changes",
    saveAndSweep: "Save & run 4-variant sweep",
    saving: "Saving scenario…",
    saveFailed: "Could not save custom scenario.",
    summaryText: (staff: number, workflows: number, arrivals: number) =>
      `${staff} staff · ${workflows} workflows · ${arrivals} arrival(s)`,
  },
  ja: {
    heading: "新規カスタムシナリオ",
    editHeading: (revision: number) => `シナリオを編集 · r${revision}`,
    duplicateHeading: "シナリオを複製",
    copySuffix: " (コピー)",
    needLayout:
      "先に上のフォームでカスタム間取りを保存すると、人員と機器を配置したシナリオを作成できます。",
    adminsOnly:
      "カスタムシナリオの作成・編集はワークスペース管理者のみ可能です。",
    loadingScenario: "保存済みシナリオを読み込み中…",
    scenarioLoadFailed: "選択したシナリオを読み込めませんでした。",
    loadingLayout: "間取りの機器構成を読み込み中…",
    layoutLoadFailed: "選択した間取りの機器構成を読み込めませんでした。",
    retry: "再試行",
    reloadLatest: "最新リビジョンを再読み込み",
    customStepsNote: (count: number) =>
      `工程の時間や機器を変更しない限り、保存済みの${count}ステップのカスタム工程を保持します。`,
    tabs: {
      basics: "1. 基本と間取り",
      staff: "2. 人員",
      workflows: "3. 工程",
      demand: "4. 需要",
      calibration: "5. 校正値",
    },
    titleLabel: "シナリオ名",
    layoutLabel: "間取り",
    shiftStartLabel: "シフト開始",
    horizonLabel: "シフト時間",
    walkSpeedLabel: "歩行速度プリセット",
    walkStandard: "標準 (1.2 m/s)",
    walkBrisk: "速歩 (1.5 m/s)",
    walkCongested: "混雑通路 (0.85 m/s)",
    noteLabel: "前提メモ",
    horizons: {
      h4: "4時間",
      h6: "6時間",
      h8: "8時間",
      h12: "12時間",
    },
    staffHeading: "人員構成",
    addWorker: "スタッフを追加",
    remove: "削除",
    workerLabel: "役割名",
    startStation: "開始位置",
    shiftEndLabel: "シフト終了",
    hourlyRateLabel: "時給（最小通貨単位）",
    workflowsHeading: "製品ワークフロー",
    addWorkflow: "ワークフローを追加",
    productNameLabel: "製品名",
    batchYieldLabel: "バッチ出来高（個）",
    destinationLabel: "出力先",
    destServing: "提供カウンター",
    destPacked: "梱包カウンター",
    prepMinLabel: "仕込み（分）",
    bakeMinLabel: "焼成・待機（分）",
    packMinLabel: "仕上げ・梱包（分）",
    prepStationLabel: "仕込み機器",
    bakeStationLabel: "オーブン・主機器",
    packStationLabel: "仕上げ機器",
    demandModeLabel: "需要ソース",
    modeWeekday: "曜日平均カーブ",
    modeHistorical: "過去の日",
    modeProductionPlan: "焼成目標",
    modeManual: "手動スケジュール",
    weekdayLabel: "対象曜日",
    weekdays: ["日曜", "月曜", "火曜", "水曜", "木曜", "金曜", "土曜"],
    localDateLabel: "対象日",
    lookbackLabel: "参照日数",
    demandScaleLabel: "需要倍率 (%)",
    uncensoredLabel: "Plan 106の売り切れ後推定需要を含める",
    arrivalsHeading: "バッチ投入予定",
    addArrival: "投入を追加",
    arrivalWorkflowLabel: "ワークフロー",
    arrivalOffsetLabel: "開始後（分）",
    arrivalBatchesLabel: "バッチ数",
    rejectRateLabel: "バッチ不良率 (%)",
    shelfWasteLabel: "棚廃棄率 (%)",
    slaLabel: "注文SLA（分）",
    electricityLabel: "電気料金（最小単位 / kWh）",
    seedLabel: "乱数シード",
    back: "戻る",
    next: "次へ",
    cancel: "キャンセル",
    save: "シナリオを保存",
    saveChanges: "変更を保存",
    saveAndSweep: "保存して4条件スウィープを実行",
    saving: "シナリオを保存中…",
    saveFailed: "カスタムシナリオを保存できませんでした。",
    summaryText: (staff: number, workflows: number, arrivals: number) =>
      `人員 ${staff}名 ・ 工程 ${workflows}件 ・ 投入 ${arrivals}件`,
  },
});

function defaultLocalDate(): string {
  const date = new Date(Date.now() - 86_400_000);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Tokyo";
  } catch {
    return "Asia/Tokyo";
  }
}

function formatError(error: unknown, fallback: string): string {
  return error instanceof ControlApiError && error.message.length > 0
    ? error.message
    : fallback;
}

function duplicateScenarioTitle(title: string, suffix: string): string {
  const trimmed = title.trim();
  const maxBase = Math.max(1, 120 - suffix.length);
  return `${trimmed.slice(0, maxBase)}${suffix}`;
}

export type CustomScenarioFormProps = Readonly<{
  organisationId: string;
  canManage: boolean;
  layouts: readonly KitchenFloorLayoutSummary[];
  existingScenarioIds: ReadonlySet<string>;
  editScenarioId?: string;
  duplicateScenarioId?: string;
  onCancel(): void;
  onSaved(
    scenarioId: string,
    runSweepImmediately: boolean,
    wasEdit: boolean,
  ): Promise<void>;
}>;

const WORKFLOW_STEP_FIELDS = new Set<keyof DraftWorkflowRow>([
  "prepMinutes",
  "bakeMinutes",
  "packMinutes",
  "prepEquipmentId",
  "bakeEquipmentId",
  "packEquipmentId",
]);

export function CustomScenarioForm(
  props: CustomScenarioFormProps,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const isEditMode = props.editScenarioId !== undefined;
  const isDuplicateMode =
    !isEditMode && props.duplicateScenarioId !== undefined;
  const sourceScenarioId = props.editScenarioId ?? props.duplicateScenarioId;
  const [tab, setTab] = React.useState<FormTab>("basics");
  const [selectedLayoutId, setSelectedLayoutId] = React.useState<string>(
    props.layouts[0]?.layoutId ?? "",
  );
  const [layoutDoc, setLayoutDoc] = React.useState<FloorLayoutDocument | null>(
    null,
  );
  const [editingDetail, setEditingDetail] =
    React.useState<CustomerScenarioDetail | null>(null);
  const [loadingScenario, setLoadingScenario] = React.useState(
    sourceScenarioId !== undefined,
  );
  const [scenarioError, setScenarioError] = React.useState<string | null>(null);
  const [loadingLayout, setLoadingLayout] = React.useState(false);
  const [layoutError, setLayoutError] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<CustomScenarioFormDraft | null>(
    null,
  );
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [saveStale, setSaveStale] = React.useState(false);
  const layoutCache = React.useRef<Map<string, FloorLayoutDocument>>(new Map());
  const nextCounter = React.useRef(10);

  const activeLayoutSummary = React.useMemo(
    () =>
      props.layouts.find((l) => l.layoutId === selectedLayoutId) ??
      props.layouts[0] ??
      null,
    [props.layouts, selectedLayoutId],
  );

  React.useEffect(() => {
    if (
      activeLayoutSummary !== null &&
      activeLayoutSummary.layoutId !== selectedLayoutId
    ) {
      setSelectedLayoutId(activeLayoutSummary.layoutId);
    }
  }, [activeLayoutSummary, selectedLayoutId]);

  const fetchLayoutDocument = React.useCallback(
    async (
      summary: KitchenFloorLayoutSummary,
    ): Promise<FloorLayoutDocument | null> => {
      const cacheKey = `${summary.layoutId}:${summary.currentDigest}`;
      const cached = layoutCache.current.get(cacheKey);
      if (cached !== undefined) return cached;
      const fetched = await readFloorLayoutDetail(
        props.organisationId,
        summary.layoutId,
      );
      if (fetched !== null) {
        layoutCache.current.set(cacheKey, fetched);
      }
      return fetched;
    },
    [props.organisationId],
  );

  const loadEditScenario = React.useCallback(async () => {
    if (sourceScenarioId === undefined) return;
    setLoadingScenario(true);
    setScenarioError(null);
    setSaveError(null);
    setSaveStale(false);
    try {
      const detail = await readCustomerScenarioDetail(
        props.organisationId,
        sourceScenarioId,
      );
      if (detail === null) {
        setScenarioError(text.scenarioLoadFailed);
        return;
      }
      const targetLayout =
        props.layouts.find(
          (l) => l.layoutId === detail.document.floorLayoutId,
        ) ??
        props.layouts[0] ??
        null;
      if (targetLayout === null) {
        setScenarioError(text.needLayout);
        return;
      }
      const fetchedLayout = await fetchLayoutDocument(targetLayout);
      if (fetchedLayout === null) {
        setScenarioError(text.layoutLoadFailed);
        return;
      }
      setEditingDetail(isEditMode ? detail : null);
      setSelectedLayoutId(targetLayout.layoutId);
      setLayoutDoc(fetchedLayout);
      const hydrated = draftFromCustomerScenario(
        detail.document,
        fetchedLayout,
        browserTimeZone(),
        defaultLocalDate(),
      );
      setDraft(
        isDuplicateMode
          ? {
              ...hydrated,
              title: duplicateScenarioTitle(hydrated.title, text.copySuffix),
            }
          : hydrated,
      );
    } catch (error) {
      setScenarioError(formatError(error, text.scenarioLoadFailed));
    } finally {
      setLoadingScenario(false);
    }
  }, [
    fetchLayoutDocument,
    isDuplicateMode,
    isEditMode,
    props.layouts,
    props.organisationId,
    sourceScenarioId,
    text.copySuffix,
    text.layoutLoadFailed,
    text.needLayout,
    text.scenarioLoadFailed,
  ]);

  React.useEffect(() => {
    if (sourceScenarioId === undefined) return;
    void loadEditScenario();
  }, [sourceScenarioId, loadEditScenario]);

  const loadLayout = React.useCallback(
    async (summary: KitchenFloorLayoutSummary) => {
      setLoadingLayout(true);
      setLayoutError(null);
      try {
        const fetched = await fetchLayoutDocument(summary);
        if (fetched === null) {
          setLayoutError(text.layoutLoadFailed);
          return;
        }
        setLayoutDoc(fetched);
        setDraft((prev) =>
          prev === null
            ? defaultCustomScenarioDraft(
                summary,
                fetched,
                browserTimeZone(),
                defaultLocalDate(),
              )
            : reconcileDraftWithLayout(prev, fetched),
        );
      } catch (error) {
        setLayoutError(formatError(error, text.layoutLoadFailed));
      } finally {
        setLoadingLayout(false);
      }
    },
    [fetchLayoutDocument, text.layoutLoadFailed],
  );

  React.useEffect(() => {
    if (activeLayoutSummary === null) return;
    if (sourceScenarioId !== undefined && draft === null) return;
    if (layoutDoc?.layoutId === activeLayoutSummary.layoutId) return;
    void loadLayout(activeLayoutSummary);
  }, [
    activeLayoutSummary,
    draft,
    layoutDoc?.layoutId,
    loadLayout,
    sourceScenarioId,
  ]);

  const layoutItems = React.useMemo(
    () =>
      props.layouts.map((l) => ({
        value: l.layoutId,
        label: `${l.title} (r${l.currentRevision})`,
      })),
    [props.layouts],
  );

  const equipmentItems = React.useMemo(
    () =>
      (layoutDoc?.equipment ?? []).map((eq) => ({
        value: eq.instanceId,
        label: `${eq.label} (${eq.instanceId})`,
      })),
    [layoutDoc],
  );

  const horizonItems = React.useMemo(
    () => [
      { value: "14400", label: text.horizons.h4 },
      { value: "21600", label: text.horizons.h6 },
      { value: "28800", label: text.horizons.h8 },
      { value: "43200", label: text.horizons.h12 },
    ],
    [text.horizons],
  );

  const walkItems = React.useMemo(
    () => [
      { value: "standard", label: text.walkStandard },
      { value: "brisk", label: text.walkBrisk },
      { value: "congested-aisle", label: text.walkCongested },
    ],
    [text.walkBrisk, text.walkCongested, text.walkStandard],
  );

  const demandModeItems = React.useMemo(
    () => [
      { value: "weekday_curve", label: text.modeWeekday },
      { value: "historical_day", label: text.modeHistorical },
      { value: "production_plan", label: text.modeProductionPlan },
      { value: "manual", label: text.modeManual },
    ],
    [
      text.modeHistorical,
      text.modeManual,
      text.modeProductionPlan,
      text.modeWeekday,
    ],
  );

  const weekdayItems = React.useMemo(
    () => text.weekdays.map((label, idx) => ({ value: String(idx), label })),
    [text.weekdays],
  );

  const destinationItems = React.useMemo(
    () => [
      { value: "serving", label: text.destServing },
      { value: "packed", label: text.destPacked },
    ],
    [text.destPacked, text.destServing],
  );

  const workflowOptionItems = React.useMemo(
    () =>
      (draft?.workflows ?? []).map((wf, index) => ({
        value: wf.key,
        label: wf.productName.trim() || `Product ${index + 1}`,
      })),
    [draft?.workflows],
  );

  const validation = React.useMemo(() => {
    if (draft === null || activeLayoutSummary === null || layoutDoc === null) {
      return null;
    }
    return buildCustomerScenarioDocument(
      draft,
      activeLayoutSummary,
      layoutDoc,
      editingDetail?.summary.scenarioId,
    );
  }, [
    activeLayoutSummary,
    draft,
    editingDetail?.summary.scenarioId,
    layoutDoc,
  ]);

  const handleSave = React.useCallback(
    async (runSweepImmediately: boolean) => {
      if (
        !props.canManage ||
        draft === null ||
        activeLayoutSummary === null ||
        layoutDoc === null
      ) {
        return;
      }
      const isEdit = editingDetail !== null;
      let targetId: string;
      let expectedRevision: number | null;
      if (isEdit) {
        targetId = editingDetail.summary.scenarioId;
        expectedRevision = editingDetail.summary.currentRevision;
      } else {
        const baseSlug = slugifyScenarioId(draft.title, "custom-scenario");
        targetId = props.existingScenarioIds.has(baseSlug)
          ? `${baseSlug.slice(0, 118)}-${Date.now().toString(36).slice(-4)}`
          : baseSlug;
        expectedRevision = null;
      }
      const built = buildCustomerScenarioDocument(
        draft,
        activeLayoutSummary,
        layoutDoc,
        targetId,
      );
      if (!built.ok) {
        setSaveError(built.message);
        return;
      }
      setSaving(true);
      setSaveError(null);
      setSaveStale(false);
      try {
        const savedId = await saveCustomerScenarioRequest(
          props.organisationId,
          { document: built.document, expectedRevision },
          crypto.randomUUID(),
        );
        await props.onSaved(savedId, runSweepImmediately, isEdit);
      } catch (error) {
        setSaveError(formatError(error, text.saveFailed));
        if (error instanceof ControlApiError && error.status === 409) {
          setSaveStale(true);
        }
      } finally {
        setSaving(false);
      }
    },
    [
      activeLayoutSummary,
      draft,
      editingDetail,
      layoutDoc,
      props,
      text.saveFailed,
    ],
  );

  if (!props.canManage) {
    return <p>{text.adminsOnly}</p>;
  }

  if (activeLayoutSummary === null) {
    return <p>{text.needLayout}</p>;
  }

  if (loadingScenario && draft === null) {
    return <p role="status">{text.loadingScenario}</p>;
  }

  if (scenarioError !== null && draft === null) {
    return (
      <div role="alert" className="workflow-operation-editor">
        <p>{scenarioError}</p>
        <div className="custom-scenario-action-group">
          <Button type="button" onClick={() => void loadEditScenario()}>
            {text.retry}
          </Button>
          <Button type="button" variant="secondary" onClick={props.onCancel}>
            {text.cancel}
          </Button>
        </div>
      </div>
    );
  }

  if (loadingLayout && draft === null) {
    return <p role="status">{text.loadingLayout}</p>;
  }

  if (layoutError !== null && draft === null) {
    return (
      <div role="alert" className="workflow-operation-editor">
        <p>{layoutError}</p>
        <Button
          type="button"
          onClick={() => void loadLayout(activeLayoutSummary)}
        >
          {text.retry}
        </Button>
      </div>
    );
  }

  if (draft === null || layoutDoc === null) {
    return null;
  }

  const updateDraft = (
    updater: (current: CustomScenarioFormDraft) => CustomScenarioFormDraft,
  ) => {
    setDraft((current) => (current === null ? null : updater(current)));
  };

  const updateStaffRow = (key: string, patch: Partial<DraftStaffRow>) => {
    updateDraft((curr) => ({
      ...curr,
      staff: curr.staff.map((row) =>
        row.key === key ? { ...row, ...patch } : row,
      ),
    }));
  };

  const updateWorkflowRow = (key: string, patch: Partial<DraftWorkflowRow>) => {
    const touchesSteps = (
      Object.keys(patch) as (keyof DraftWorkflowRow)[]
    ).some((field) => WORKFLOW_STEP_FIELDS.has(field));
    updateDraft((curr) => ({
      ...curr,
      workflows: curr.workflows.map((row) =>
        row.key === key
          ? {
              ...row,
              ...patch,
              ...(touchesSteps ? { stepsEdited: true } : {}),
            }
          : row,
      ),
    }));
  };

  const updateArrivalRow = (key: string, patch: Partial<DraftArrivalRow>) => {
    updateDraft((curr) => ({
      ...curr,
      arrivals: curr.arrivals.map((row) =>
        row.key === key ? { ...row, ...patch } : row,
      ),
    }));
  };

  const roles = pickEquipmentRoles(layoutDoc);
  const tabIndex = FORM_TABS.indexOf(tab);
  const canSubmit = !saving && validation?.ok === true;
  const headingText =
    editingDetail !== null
      ? text.editHeading(editingDetail.summary.currentRevision)
      : isDuplicateMode
        ? text.duplicateHeading
        : text.heading;

  return (
    <form
      className="custom-scenario-form"
      aria-label={headingText}
      onSubmit={(event) => {
        event.preventDefault();
        void handleSave(false);
      }}
    >
      <div className="custom-scenario-header-row">
        <h4>{headingText}</h4>
        <Button type="button" variant="secondary" onClick={props.onCancel}>
          {text.cancel}
        </Button>
      </div>

      <div
        className="custom-scenario-tabs"
        role="tablist"
        aria-label={headingText}
      >
        {FORM_TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className="custom-scenario-tab"
            onClick={() => setTab(key)}
          >
            {text.tabs[key]}
          </button>
        ))}
      </div>

      {layoutError !== null && <p role="alert">{layoutError}</p>}

      {tab === "basics" && (
        <div className="custom-scenario-grid">
          <div className="custom-scenario-field custom-scenario-field-span">
            <label htmlFor="custom-scenario-title">{text.titleLabel}</label>
            <input
              id="custom-scenario-title"
              type="text"
              maxLength={120}
              required
              value={draft.title}
              onChange={(e) => {
                const value = e.currentTarget.value;
                updateDraft((c) => ({ ...c, title: value }));
              }}
            />
          </div>

          <div className="custom-scenario-field custom-scenario-field-span">
            <label htmlFor="custom-scenario-layout">{text.layoutLabel}</label>
            <Select.Root
              items={layoutItems}
              value={activeLayoutSummary.layoutId}
              onValueChange={(value) => {
                if (value !== null) setSelectedLayoutId(value);
              }}
            >
              <Select.Trigger
                id="custom-scenario-layout"
                aria-label={text.layoutLabel}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.ItemsPopup items={layoutItems} />
            </Select.Root>
          </div>

          <div className="custom-scenario-field">
            <label htmlFor="custom-scenario-start">
              {text.shiftStartLabel}
            </label>
            <input
              id="custom-scenario-start"
              type="time"
              value={minutesToTimeString(draft.shiftStartMinute)}
              onChange={(e) => {
                const value = e.currentTarget.value;
                updateDraft((c) => ({
                  ...c,
                  shiftStartMinute: timeStringToMinutes(
                    value,
                    c.shiftStartMinute,
                  ),
                }));
              }}
            />
          </div>

          <div className="custom-scenario-field">
            <label htmlFor="custom-scenario-horizon">{text.horizonLabel}</label>
            <Select.Root
              items={horizonItems}
              value={String(draft.shiftHorizonSeconds)}
              onValueChange={(value) => {
                if (value === null) return;
                updateDraft((c) => ({
                  ...c,
                  shiftHorizonSeconds: Number(value),
                }));
              }}
            >
              <Select.Trigger
                id="custom-scenario-horizon"
                aria-label={text.horizonLabel}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.ItemsPopup items={horizonItems} />
            </Select.Root>
          </div>

          <div className="custom-scenario-field custom-scenario-field-span">
            <label htmlFor="custom-scenario-walk">{text.walkSpeedLabel}</label>
            <Select.Root
              items={walkItems}
              value={draft.walkSpeedPreset}
              onValueChange={(value) => {
                if (value === null) return;
                updateDraft((c) => ({
                  ...c,
                  walkSpeedPreset: value as WalkSpeedPreset,
                }));
              }}
            >
              <Select.Trigger
                id="custom-scenario-walk"
                aria-label={text.walkSpeedLabel}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.ItemsPopup items={walkItems} />
            </Select.Root>
          </div>

          <div className="custom-scenario-field custom-scenario-field-span">
            <label htmlFor="custom-scenario-note">{text.noteLabel}</label>
            <textarea
              id="custom-scenario-note"
              maxLength={2000}
              rows={2}
              value={draft.note}
              onChange={(e) => {
                const value = e.currentTarget.value;
                updateDraft((c) => ({ ...c, note: value }));
              }}
            />
          </div>
        </div>
      )}

      {tab === "staff" && (
        <div className="custom-scenario-card-list">
          <div className="custom-scenario-header-row">
            <strong>{text.staffHeading}</strong>
            <Button
              type="button"
              variant="secondary"
              disabled={draft.staff.length >= 24}
              onClick={() => {
                const n = nextCounter.current++;
                updateDraft((c) => ({
                  ...c,
                  staff: [
                    ...c.staff,
                    {
                      key: `staff-${n}`,
                      label: `Baker ${c.staff.length + 1}`,
                      initialStationId: roles.prepId,
                      shiftStartMinute: c.shiftStartMinute,
                      shiftEndMinute: Math.min(1440, c.shiftStartMinute + 360),
                      hourlyRateMinor: 1500,
                    },
                  ],
                }));
              }}
            >
              {text.addWorker}
            </Button>
          </div>

          {draft.staff.map((person, index) => (
            <div key={person.key} className="custom-scenario-row-card">
              <div className="custom-scenario-row-head">
                <span>{person.label.trim() || `Baker ${index + 1}`}</span>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={draft.staff.length <= 1}
                  onClick={() =>
                    updateDraft((c) => ({
                      ...c,
                      staff: c.staff.filter((r) => r.key !== person.key),
                    }))
                  }
                >
                  {text.remove}
                </Button>
              </div>
              <div className="custom-scenario-grid">
                <div className="custom-scenario-field">
                  <label htmlFor={`staff-label-${person.key}`}>
                    {text.workerLabel}
                  </label>
                  <input
                    id={`staff-label-${person.key}`}
                    type="text"
                    maxLength={120}
                    value={person.label}
                    onChange={(e) =>
                      updateStaffRow(person.key, {
                        label: e.currentTarget.value,
                      })
                    }
                  />
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor={`staff-station-${person.key}`}>
                    {text.startStation}
                  </label>
                  <Select.Root
                    items={equipmentItems}
                    value={person.initialStationId}
                    onValueChange={(value) => {
                      if (value !== null) {
                        updateStaffRow(person.key, { initialStationId: value });
                      }
                    }}
                  >
                    <Select.Trigger
                      id={`staff-station-${person.key}`}
                      aria-label={text.startStation}
                    >
                      <Select.Value />
                    </Select.Trigger>
                    <Select.ItemsPopup items={equipmentItems} />
                  </Select.Root>
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor={`staff-start-${person.key}`}>
                    {text.shiftStartLabel}
                  </label>
                  <input
                    id={`staff-start-${person.key}`}
                    type="time"
                    value={minutesToTimeString(person.shiftStartMinute)}
                    onChange={(e) =>
                      updateStaffRow(person.key, {
                        shiftStartMinute: timeStringToMinutes(
                          e.currentTarget.value,
                          person.shiftStartMinute,
                        ),
                      })
                    }
                  />
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor={`staff-end-${person.key}`}>
                    {text.shiftEndLabel}
                  </label>
                  <input
                    id={`staff-end-${person.key}`}
                    type="time"
                    value={minutesToTimeString(
                      Math.min(1439, person.shiftEndMinute),
                    )}
                    onChange={(e) =>
                      updateStaffRow(person.key, {
                        shiftEndMinute: timeStringToMinutes(
                          e.currentTarget.value,
                          person.shiftEndMinute,
                          1440,
                        ),
                      })
                    }
                  />
                </div>
                <div className="custom-scenario-field custom-scenario-field-span">
                  <label htmlFor={`staff-rate-${person.key}`}>
                    {text.hourlyRateLabel}
                  </label>
                  <input
                    id={`staff-rate-${person.key}`}
                    type="number"
                    min={0}
                    step={50}
                    value={person.hourlyRateMinor ?? ""}
                    onChange={(e) => {
                      const raw = e.currentTarget.value.trim();
                      if (raw.length === 0) {
                        updateStaffRow(person.key, { hourlyRateMinor: null });
                        return;
                      }
                      const num = Number(raw);
                      if (Number.isFinite(num) && num >= 0) {
                        updateStaffRow(person.key, {
                          hourlyRateMinor: Math.round(num),
                        });
                      }
                    }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "workflows" && (
        <div className="custom-scenario-card-list">
          <div className="custom-scenario-header-row">
            <strong>{text.workflowsHeading}</strong>
            <Button
              type="button"
              variant="secondary"
              disabled={draft.workflows.length >= 32}
              onClick={() => {
                const n = nextCounter.current++;
                const wfKey = `wf-${n}`;
                updateDraft((c) => ({
                  ...c,
                  workflows: [
                    ...c.workflows,
                    {
                      key: wfKey,
                      productName: `Custom bake ${c.workflows.length + 1}`,
                      commerceInventoryItemId: null,
                      batchYieldPieces: 12,
                      outputDestinationRole: "serving",
                      prepMinutes: 10,
                      bakeMinutes: 20,
                      packMinutes: 5,
                      prepEquipmentId: roles.prepId,
                      bakeEquipmentId: roles.bakeId,
                      packEquipmentId: roles.packId,
                    },
                  ],
                }));
              }}
            >
              {text.addWorkflow}
            </Button>
          </div>

          {draft.workflows.map((wf, index) => (
            <div key={wf.key} className="custom-scenario-row-card">
              <div className="custom-scenario-row-head">
                <span>{wf.productName.trim() || `Product ${index + 1}`}</span>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={draft.workflows.length <= 1}
                  onClick={() =>
                    updateDraft((c) => {
                      const remaining = c.workflows.filter(
                        (r) => r.key !== wf.key,
                      );
                      const fallbackKey = remaining[0]?.key ?? "";
                      return {
                        ...c,
                        workflows: remaining,
                        arrivals: c.arrivals.map((a) =>
                          a.workflowKey === wf.key
                            ? { ...a, workflowKey: fallbackKey }
                            : a,
                        ),
                      };
                    })
                  }
                >
                  {text.remove}
                </Button>
              </div>
              {isCustomMultiStepWorkflow(wf) &&
                wf.preservedSteps !== undefined && (
                  <p className="custom-scenario-hint">
                    {text.customStepsNote(wf.preservedSteps.length)}
                  </p>
                )}
              <div className="custom-scenario-grid">
                <div className="custom-scenario-field">
                  <label htmlFor={`wf-name-${wf.key}`}>
                    {text.productNameLabel}
                  </label>
                  <input
                    id={`wf-name-${wf.key}`}
                    type="text"
                    maxLength={120}
                    value={wf.productName}
                    onChange={(e) =>
                      updateWorkflowRow(wf.key, {
                        productName: e.currentTarget.value,
                      })
                    }
                  />
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor={`wf-yield-${wf.key}`}>
                    {text.batchYieldLabel}
                  </label>
                  <input
                    id={`wf-yield-${wf.key}`}
                    type="number"
                    min={1}
                    max={500}
                    value={wf.batchYieldPieces}
                    onChange={(e) => {
                      const v = Number(e.currentTarget.value);
                      if (Number.isFinite(v) && v >= 1) {
                        updateWorkflowRow(wf.key, {
                          batchYieldPieces: Math.round(v),
                        });
                      }
                    }}
                  />
                </div>
                <div className="custom-scenario-field custom-scenario-field-span">
                  <label htmlFor={`wf-dest-${wf.key}`}>
                    {text.destinationLabel}
                  </label>
                  <Select.Root
                    items={destinationItems}
                    value={wf.outputDestinationRole}
                    onValueChange={(value) => {
                      if (value === "serving" || value === "packed") {
                        updateWorkflowRow(wf.key, {
                          outputDestinationRole: value,
                        });
                      }
                    }}
                  >
                    <Select.Trigger
                      id={`wf-dest-${wf.key}`}
                      aria-label={text.destinationLabel}
                    >
                      <Select.Value />
                    </Select.Trigger>
                    <Select.ItemsPopup items={destinationItems} />
                  </Select.Root>
                </div>
              </div>
              <div className="custom-scenario-grid-3">
                <div className="custom-scenario-field">
                  <label htmlFor={`wf-prep-min-${wf.key}`}>
                    {text.prepMinLabel}
                  </label>
                  <input
                    id={`wf-prep-min-${wf.key}`}
                    type="number"
                    min={1}
                    max={240}
                    value={wf.prepMinutes}
                    onChange={(e) => {
                      const v = Number(e.currentTarget.value);
                      if (Number.isFinite(v) && v >= 1) {
                        updateWorkflowRow(wf.key, { prepMinutes: v });
                      }
                    }}
                  />
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor={`wf-bake-min-${wf.key}`}>
                    {text.bakeMinLabel}
                  </label>
                  <input
                    id={`wf-bake-min-${wf.key}`}
                    type="number"
                    min={1}
                    max={240}
                    value={wf.bakeMinutes}
                    onChange={(e) => {
                      const v = Number(e.currentTarget.value);
                      if (Number.isFinite(v) && v >= 1) {
                        updateWorkflowRow(wf.key, { bakeMinutes: v });
                      }
                    }}
                  />
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor={`wf-pack-min-${wf.key}`}>
                    {text.packMinLabel}
                  </label>
                  <input
                    id={`wf-pack-min-${wf.key}`}
                    type="number"
                    min={1}
                    max={240}
                    value={wf.packMinutes}
                    onChange={(e) => {
                      const v = Number(e.currentTarget.value);
                      if (Number.isFinite(v) && v >= 1) {
                        updateWorkflowRow(wf.key, { packMinutes: v });
                      }
                    }}
                  />
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor={`wf-prep-eq-${wf.key}`}>
                    {text.prepStationLabel}
                  </label>
                  <Select.Root
                    items={equipmentItems}
                    value={wf.prepEquipmentId}
                    onValueChange={(value) => {
                      if (value !== null) {
                        updateWorkflowRow(wf.key, { prepEquipmentId: value });
                      }
                    }}
                  >
                    <Select.Trigger
                      id={`wf-prep-eq-${wf.key}`}
                      aria-label={text.prepStationLabel}
                    >
                      <Select.Value />
                    </Select.Trigger>
                    <Select.ItemsPopup items={equipmentItems} />
                  </Select.Root>
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor={`wf-bake-eq-${wf.key}`}>
                    {text.bakeStationLabel}
                  </label>
                  <Select.Root
                    items={equipmentItems}
                    value={wf.bakeEquipmentId}
                    onValueChange={(value) => {
                      if (value !== null) {
                        updateWorkflowRow(wf.key, { bakeEquipmentId: value });
                      }
                    }}
                  >
                    <Select.Trigger
                      id={`wf-bake-eq-${wf.key}`}
                      aria-label={text.bakeStationLabel}
                    >
                      <Select.Value />
                    </Select.Trigger>
                    <Select.ItemsPopup items={equipmentItems} />
                  </Select.Root>
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor={`wf-pack-eq-${wf.key}`}>
                    {text.packStationLabel}
                  </label>
                  <Select.Root
                    items={equipmentItems}
                    value={wf.packEquipmentId}
                    onValueChange={(value) => {
                      if (value !== null) {
                        updateWorkflowRow(wf.key, { packEquipmentId: value });
                      }
                    }}
                  >
                    <Select.Trigger
                      id={`wf-pack-eq-${wf.key}`}
                      aria-label={text.packStationLabel}
                    >
                      <Select.Value />
                    </Select.Trigger>
                    <Select.ItemsPopup items={equipmentItems} />
                  </Select.Root>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "demand" && (
        <div className="custom-scenario-card-list">
          <div className="custom-scenario-grid">
            <div className="custom-scenario-field custom-scenario-field-span">
              <label htmlFor="custom-scenario-demand-mode">
                {text.demandModeLabel}
              </label>
              <Select.Root
                items={demandModeItems}
                value={draft.demandKind}
                onValueChange={(value) => {
                  if (value !== null) {
                    updateDraft((c) => ({
                      ...c,
                      demandKind: value as CustomScenarioDemandKind,
                    }));
                  }
                }}
              >
                <Select.Trigger
                  id="custom-scenario-demand-mode"
                  aria-label={text.demandModeLabel}
                >
                  <Select.Value />
                </Select.Trigger>
                <Select.ItemsPopup items={demandModeItems} />
              </Select.Root>
            </div>

            {draft.demandKind === "weekday_curve" && (
              <>
                <div className="custom-scenario-field">
                  <label htmlFor="custom-scenario-weekday">
                    {text.weekdayLabel}
                  </label>
                  <Select.Root
                    items={weekdayItems}
                    value={String(draft.targetWeekday)}
                    onValueChange={(value) => {
                      if (value !== null) {
                        updateDraft((c) => ({
                          ...c,
                          targetWeekday: Number(value),
                        }));
                      }
                    }}
                  >
                    <Select.Trigger
                      id="custom-scenario-weekday"
                      aria-label={text.weekdayLabel}
                    >
                      <Select.Value />
                    </Select.Trigger>
                    <Select.ItemsPopup items={weekdayItems} />
                  </Select.Root>
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor="custom-scenario-lookback">
                    {text.lookbackLabel}
                  </label>
                  <input
                    id="custom-scenario-lookback"
                    type="number"
                    min={7}
                    max={56}
                    value={draft.lookbackDays}
                    onChange={(e) => {
                      const v = Number(e.currentTarget.value);
                      if (Number.isFinite(v)) {
                        updateDraft((c) => ({
                          ...c,
                          lookbackDays: Math.max(
                            7,
                            Math.min(56, Math.round(v)),
                          ),
                        }));
                      }
                    }}
                  />
                </div>
              </>
            )}

            {draft.demandKind === "historical_day" && (
              <div className="custom-scenario-field">
                <label htmlFor="custom-scenario-date">
                  {text.localDateLabel}
                </label>
                <input
                  id="custom-scenario-date"
                  type="date"
                  value={draft.localDate}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    updateDraft((c) => ({
                      ...c,
                      localDate: value,
                    }));
                  }}
                />
              </div>
            )}

            {draft.demandKind !== "manual" && (
              <>
                <div className="custom-scenario-field">
                  <label htmlFor="custom-scenario-scale">
                    {text.demandScaleLabel}
                  </label>
                  <input
                    id="custom-scenario-scale"
                    type="number"
                    min={10}
                    max={500}
                    step={5}
                    value={draft.demandScalePct}
                    onChange={(e) => {
                      const v = Number(e.currentTarget.value);
                      if (Number.isFinite(v)) {
                        updateDraft((c) => ({
                          ...c,
                          demandScalePct: Math.max(
                            10,
                            Math.min(500, Math.round(v)),
                          ),
                        }));
                      }
                    }}
                  />
                </div>
                <div className="custom-scenario-field custom-scenario-field-span">
                  <div className="custom-scenario-switch-row">
                    <span id="custom-scenario-uncensored">
                      {text.uncensoredLabel}
                    </span>
                    <Switch
                      aria-labelledby="custom-scenario-uncensored"
                      checked={draft.includeUncensoredDemand}
                      onCheckedChange={(checked) =>
                        updateDraft((c) => ({
                          ...c,
                          includeUncensoredDemand: checked,
                        }))
                      }
                    />
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="custom-scenario-header-row">
            <strong>{text.arrivalsHeading}</strong>
            <Button
              type="button"
              variant="secondary"
              disabled={draft.arrivals.length >= 500}
              onClick={() => {
                const n = nextCounter.current++;
                const firstWf = draft.workflows[0]?.key ?? "";
                updateDraft((c) => ({
                  ...c,
                  arrivals: [
                    ...c.arrivals,
                    {
                      key: `arr-${n}`,
                      workflowKey: firstWf,
                      offsetMinutes: 30,
                      batches: 1,
                    },
                  ],
                }));
              }}
            >
              {text.addArrival}
            </Button>
          </div>

          {draft.arrivals.map((entry) => (
            <div key={entry.key} className="custom-scenario-row-card">
              <div className="custom-scenario-grid-3">
                <div className="custom-scenario-field">
                  <label htmlFor={`arr-wf-${entry.key}`}>
                    {text.arrivalWorkflowLabel}
                  </label>
                  <Select.Root
                    items={workflowOptionItems}
                    value={entry.workflowKey}
                    onValueChange={(value) => {
                      if (value !== null) {
                        updateArrivalRow(entry.key, { workflowKey: value });
                      }
                    }}
                  >
                    <Select.Trigger
                      id={`arr-wf-${entry.key}`}
                      aria-label={text.arrivalWorkflowLabel}
                    >
                      <Select.Value />
                    </Select.Trigger>
                    <Select.ItemsPopup items={workflowOptionItems} />
                  </Select.Root>
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor={`arr-off-${entry.key}`}>
                    {text.arrivalOffsetLabel}
                  </label>
                  <input
                    id={`arr-off-${entry.key}`}
                    type="number"
                    min={0}
                    max={1439}
                    value={entry.offsetMinutes}
                    onChange={(e) => {
                      const v = Number(e.currentTarget.value);
                      if (Number.isFinite(v) && v >= 0) {
                        updateArrivalRow(entry.key, {
                          offsetMinutes: Math.round(v),
                        });
                      }
                    }}
                  />
                </div>
                <div className="custom-scenario-field">
                  <label htmlFor={`arr-batches-${entry.key}`}>
                    {text.arrivalBatchesLabel}
                  </label>
                  <div className="custom-scenario-action-group">
                    <input
                      id={`arr-batches-${entry.key}`}
                      type="number"
                      min={1}
                      max={100}
                      value={entry.batches}
                      onChange={(e) => {
                        const v = Number(e.currentTarget.value);
                        if (Number.isFinite(v) && v >= 1) {
                          updateArrivalRow(entry.key, {
                            batches: Math.round(v),
                          });
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={draft.arrivals.length <= 1}
                      onClick={() =>
                        updateDraft((c) => ({
                          ...c,
                          arrivals: c.arrivals.filter(
                            (r) => r.key !== entry.key,
                          ),
                        }))
                      }
                    >
                      {text.remove}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "calibration" && (
        <div className="custom-scenario-grid">
          <div className="custom-scenario-field">
            <label htmlFor="custom-scenario-reject">
              {text.rejectRateLabel}
            </label>
            <input
              id="custom-scenario-reject"
              type="number"
              min={0}
              max={100}
              step={0.1}
              value={draft.rejectRatePct}
              onChange={(e) => {
                const v = Number(e.currentTarget.value);
                if (Number.isFinite(v) && v >= 0 && v <= 100) {
                  updateDraft((c) => ({ ...c, rejectRatePct: v }));
                }
              }}
            />
          </div>
          <div className="custom-scenario-field">
            <label htmlFor="custom-scenario-waste">
              {text.shelfWasteLabel}
            </label>
            <input
              id="custom-scenario-waste"
              type="number"
              min={0}
              max={100}
              step={0.1}
              value={draft.shelfWastePct}
              onChange={(e) => {
                const v = Number(e.currentTarget.value);
                if (Number.isFinite(v) && v >= 0 && v <= 100) {
                  updateDraft((c) => ({ ...c, shelfWastePct: v }));
                }
              }}
            />
          </div>
          <div className="custom-scenario-field">
            <label htmlFor="custom-scenario-sla">{text.slaLabel}</label>
            <input
              id="custom-scenario-sla"
              type="number"
              min={1}
              max={240}
              value={draft.orderSlaMinutes}
              onChange={(e) => {
                const v = Number(e.currentTarget.value);
                if (Number.isFinite(v) && v >= 1 && v <= 240) {
                  updateDraft((c) => ({
                    ...c,
                    orderSlaMinutes: Math.round(v),
                  }));
                }
              }}
            />
          </div>
          <div className="custom-scenario-field">
            <label htmlFor="custom-scenario-elec">
              {text.electricityLabel}
            </label>
            <input
              id="custom-scenario-elec"
              type="number"
              min={0}
              value={draft.electricityRateMinorPerKwh ?? ""}
              onChange={(e) => {
                const raw = e.currentTarget.value.trim();
                if (raw.length === 0) {
                  updateDraft((c) => ({
                    ...c,
                    electricityRateMinorPerKwh: null,
                  }));
                  return;
                }
                const v = Number(raw);
                if (Number.isFinite(v) && v >= 0) {
                  updateDraft((c) => ({
                    ...c,
                    electricityRateMinorPerKwh: Math.round(v),
                  }));
                }
              }}
            />
          </div>
          <div className="custom-scenario-field custom-scenario-field-span">
            <label htmlFor="custom-scenario-seed">{text.seedLabel}</label>
            <input
              id="custom-scenario-seed"
              type="number"
              min={0}
              max={2_147_483_647}
              value={draft.seed}
              onChange={(e) => {
                const v = Number(e.currentTarget.value);
                if (Number.isFinite(v) && v >= 0) {
                  updateDraft((c) => ({ ...c, seed: Math.round(v) }));
                }
              }}
            />
          </div>
        </div>
      )}

      <div className="custom-scenario-summary-bar">
        <span>
          {text.summaryText(
            draft.staff.length,
            draft.workflows.length,
            draft.arrivals.length,
          )}
        </span>
        {validation !== null && !validation.ok && (
          <span role="alert">{validation.message}</span>
        )}
      </div>

      {saveError !== null && (
        <div role="alert" className="workflow-operation-editor">
          <p>{saveError}</p>
          {saveStale && isEditMode && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => void loadEditScenario()}
            >
              {text.reloadLatest}
            </Button>
          )}
        </div>
      )}

      <div className="custom-scenario-actions">
        <div className="custom-scenario-action-group">
          <Button
            type="button"
            variant="secondary"
            disabled={tabIndex === 0}
            onClick={() => setTab(FORM_TABS[tabIndex - 1]!)}
          >
            {text.back}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={tabIndex === FORM_TABS.length - 1}
            onClick={() => setTab(FORM_TABS[tabIndex + 1]!)}
          >
            {text.next}
          </Button>
        </div>
        <div className="custom-scenario-action-group">
          <Button type="submit" variant="secondary" disabled={!canSubmit}>
            {saving
              ? text.saving
              : editingDetail !== null
                ? text.saveChanges
                : text.save}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!canSubmit}
            onClick={() => void handleSave(true)}
          >
            {saving ? text.saving : text.saveAndSweep}
          </Button>
        </div>
      </div>
    </form>
  );
}
