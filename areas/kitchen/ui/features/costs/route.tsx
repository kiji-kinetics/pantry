import { CostsPagePlace } from "./costs-page-place";
import React from "react";
import { ArrowUpRight, ChevronRight, PanelRight, Zap } from "lucide-react";
import { Link } from "react-router";
import { ChangedFrames } from "@kiji-kinetics/collaboration/portal/changed-frames";
import {
  calculateBakery12WeekForecast,
  calculateBakeryCostsAndMargins,
  calculateBakeryPlanVsActuals,
  calculateProductOptions,
  isFormulaExpression,
  parseCostsOverview,
  parseCostsSheetSaved,
  type ActualsWindowDays,
  type CalculatedProductMargin,
  type CostFormulaColumn,
  type CostUnit,
  type CostsOverview,
  type PlanVsActualVarianceDriver,
  type SupplyCostItem,
  type SupplyLotCost,
} from "@kiji-kinetics/kitchen-control-api";
import {
  FORECAST_CAPEX_MINOR_CELL_KEY,
  FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY,
  FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY,
  FORECAST_OPENING_CASH_CELL_KEY,
  OVERHEAD_LABOR_CELL_KEY,
  OVERHEAD_RENT_CELL_KEY,
  SCENARIO_BAKE_WASTE_CELL_KEY,
  SCENARIO_CHANNEL_FEE_CELL_KEY,
  SCENARIO_INCLUDED_TAX_CELL_KEY,
  SCENARIO_PREP_REJECT_CELL_KEY,
  forecastWeekIndexCellKey,
  productDayCellKey,
  productFormulaCellKey,
  type CostsSheetCellChange,
  type CostsSheetSelection,
  type CostsSheetTab,
} from "@kiji-kinetics/costs-sheet-crdt";
import {
  controlRead,
  controlRefusal,
  forgetControlReads,
} from "@kiji-kinetics/control/portal/control-client";
import type { Language } from "@kiji-kinetics/std/language";
import {
  formatMoneyMinor,
  formatSignedMoneyRounded as formatSignedMoneyMinor,
} from "@kiji-kinetics/ui/formatting";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { PageHeadingActions } from "@kiji-kinetics/ui/page-heading-actions";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";
import {
  type CrmColumn,
  type CrmRowAction,
  handleSheetCellMouseDown,
  handleSheetKeyDown,
  Select,
  selectInputSafely,
  SheetGrid,
  SheetHistoryButtons,
  sheetHistoryStep,
} from "@kiji-kinetics/ui/index";
import {
  costsError,
  costsPath,
  partlySavedNotice,
  savedNotice,
  sectionName,
  type CostsMutation,
} from "./api";
import { COSTS_MESSAGES, type CostsText } from "./costs-messages";
import {
  CostsActualsKpiStrip,
  CostsActualsSheet,
  CostsMarginBridgeBar,
} from "./costs-actuals-sheet";
import {
  CostsForecastControlsBar,
  CostsForecastKpiStrip,
  CostsForecastSheet,
  CostsForecastTrajectoryChart,
} from "./costs-forecast-sheet";
import { CostsBomDrawer } from "./costs-bom-drawer";
import { CostsLotsDrawer } from "./costs-lots-drawer";
import { CostsSuppliesSheet } from "./costs-supplies-sheet";
import {
  CostsFormulaBar,
  commitEditableProductCell,
  formattedCellDisplayValue,
  isColumnOverridden,
  parseProductColumnFromCellKey,
  rawCellEditSeed,
  selectionKeyForProductColumn,
  type CostFormulaBarColumn,
} from "./costs-formula-bar";
import { isCostsUndoRedoTarget } from "./costs-sheet-focus";
import {
  buildSheetWritePayload,
  inspectDirtyCells,
  type DirtyInspection,
} from "./costs-sheet-grid";
import { CostsPageViewSource } from "./costs-page-view";
import { costsViewCommandState } from "./costs-view-commands";
import type { CostsViewCommand } from "@kiji-kinetics/control-api";
import type { SurfaceCommandOutcome } from "@kiji-kinetics/ui/features/surface-observation";
import {
  CostsSheetClient,
  INITIAL_COSTS_SHEET_VIEW,
  type CostsSheetView,
} from "./costs-sheet-client";
import {
  changesForAssumptions,
  changesForForecastCapexMinor,
  changesForForecastDemandCurve,
  changesForForecastExtraShiftThresholdPct,
  changesForForecastExtraShiftWeeklyMinor,
  changesForForecastOpeningCashMinor,
  changesForForecastSupplierTerms,
  changesForForecastWeekDemandPct,
  changesForLaborMinor,
  changesForLotInvoicePatch,
  changesForMultiplierPreset,
  changesForRentMinor,
  changesForSupplyPatch,
  changesForWeekDayUnits,
  currencyDigits,
  minorToMajorString,
  type LotInvoiceRowDraft,
  type PresetId,
  type ProjectedCostsSheet,
  type SupplyRowDraft,
} from "./costs-sheet-draft";
import {
  CostsPresenceBar,
  SheetCellPeerTag,
  SheetFollower,
  SheetFollowFrame,
  SheetPointers,
  buildCostsPresence,
  costsPlace,
  revealSheetCell,
  sheetPeerCellStyle,
  type CostsPresenceIndex,
} from "./costs-presence";
import { CostsAssumptionsPopover, CostsKpiStrip } from "./costs-ui";
import { ProductThumb, SearchField } from "@kiji-kinetics/ui/index";
import { CostsGoogleSheetsPopover } from "./costs-google-sheets-popover";
import {
  CostsChainStrip,
  CostsStageViews,
  stageOfTab,
  stageTabs,
} from "./costs-chain";
import { COSTS_CHAIN_MESSAGES } from "./costs-chain-messages";
import { calculateSheet, cellsWith, whatIfResult } from "./costs-what-if";
import { costsViewFromAddress, recordHref } from "./costs-address";
import {
  dirtyRecipeCellKeys,
  quantityOfText,
  recipeEditsOf,
  recipeWritesOf,
} from "./costs-recipe-cells";
import { CostsRecipesStage } from "./costs-recipes-stage";
import { CostsPriceTest } from "./costs-price-test";
import "./styles.css";
import type { Variant } from "@kiji-kinetics/type-utils";

type Props = Readonly<{
  organisationId: string;
  canEdit: boolean;
  mutate: CostsMutation;
  recipesHref: string;
  productsHref: string;
  suppliesHref: string;
  integrationsHref: string;
}>;

type WorkbookProps = Props & Readonly<{ language: Language }>;

/** What the Margins and the 7d views of the Menu tab show. */
type MenuSheet = Readonly<{
  rows: readonly CalculatedProductMargin[];
  calculation: ReturnType<typeof calculateBakeryCostsAndMargins>;
  projected: ProjectedCostsSheet;
  dirtyInfo: DirtyInspection;
  presence: CostsPresenceIndex;
  canEdit: boolean;
}>;

type FocusedCell = Readonly<{
  cellKey: string;
  raw: string;
  seed: string;
}>;

type State =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
  | {
      kind: "ready";
      overview: CostsOverview;
      sheetView: CostsSheetView;
      focusedCell: FocusedCell | null;
      tab: CostsSheetTab;
      /** The view of the Recipes stage: one recipe or all recipes. */
      recipesView?: RecipesView;
      sectionFilter: string;
      search: string;
      selectedProductId: string | null;
      selectedSupplyItemId?: string | null;
      actualsWindowDays?: ActualsWindowDays;
      activeFormulaColumn: CostFormulaBarColumn;
      bomOpen: boolean;
      lotsOpen?: boolean;
      assumptionsOpen: boolean;
      saving: boolean;
      pendingSaveKey: string | null;
      notice: string;
      noticeIsError: boolean;
    };

const PRESETS: readonly PresetId[] = ["saved", "weekend", "rainy", "custom"];

type RecipesView = "one" | "all";
const RECIPE_VIEWS: readonly RecipesView[] = ["one", "all"];

const ASSUMPTION_INPUT_CELL_KEYS: ReadonlySet<string> = new Set([
  SCENARIO_BAKE_WASTE_CELL_KEY,
  SCENARIO_PREP_REJECT_CELL_KEY,
  SCENARIO_CHANNEL_FEE_CELL_KEY,
  SCENARIO_INCLUDED_TAX_CELL_KEY,
]);

/** The page in the person's language: a new language renders the sheet again. */
export function CostsPage(props: Props): React.ReactNode {
  return <CostsWorkbook {...props} language={useLanguage()} />;
}

// A PureComponent: opening or closing the chat beside the page renders the
// Portal again with the same props, and rendering the 36-row sheet again cost
// about 70 ms before the chat could move.
class CostsWorkbook extends React.PureComponent<WorkbookProps, State> {
  state: State = { kind: "loading" };
  private mounted = false;
  private readonly surfaceRef = React.createRef<HTMLDivElement>();
  /** Whom the page follows (Plan 111, phase 4). */
  private readonly follower = new SheetFollower();
  private sheetClient: CostsSheetClient | null = null;
  private initialSyncSeen = false;
  private lastObservedSavedAt: string | null = null;
  private focusEditSeq = 0;
  private activeFocusMergeKey: string | null = null;
  private activeFocusCommittedLive = false;
  private readonly pageView = new CostsPageViewSource(this);
  /** The `changed` frames of the room: one read after a short wait. */
  private readonly changedFrames = new ChangedFrames(() =>
    this.readAfterChange(),
  );
  /**
   * A change of the saved data came while the page saved: the read that
   * starts next covers it, and a change after that start reads again.
   */
  private changedDuringSave = false;
  /** The number of the newest read: only its answer sets the page's data. */
  private loadSeq = 0;

  private get text(): CostsText {
    return COSTS_MESSAGES[this.props.language];
  }

  componentDidMount(): void {
    this.mounted = true;
    this.pageView.register();
    window.addEventListener("keydown", this.handleWindowKeyDown);
    void this.load();
  }

  componentDidUpdate(prevProps: WorkbookProps): void {
    if (prevProps.organisationId !== this.props.organisationId) {
      this.disposeSheetClient();
      this.clearFocusSession();
      this.setState({ kind: "loading" });
      void this.load();
      return;
    }
    this.ensureSheetClient();
  }

  componentWillUnmount(): void {
    this.mounted = false;
    window.removeEventListener("keydown", this.handleWindowKeyDown);
    this.pageView.unregister();
    this.disposeSheetClient();
  }

  private ensureSheetClient(): void {
    if (!this.mounted || this.state.kind !== "ready") return;
    if (this.sheetClient !== null) return;
    const surface = this.surfaceRef.current;
    if (surface === null) return;
    this.initialSyncSeen = false;
    this.lastObservedSavedAt = null;
    this.sheetClient = new CostsSheetClient(
      this.props.organisationId,
      this.state.tab,
      surface,
      this.handleSheetView,
      () => this.changedFrames.note(),
    );
  }

  private disposeSheetClient(): void {
    this.changedFrames.settle();
    this.sheetClient?.dispose();
    this.sheetClient = null;
    this.initialSyncSeen = false;
    this.lastObservedSavedAt = null;
  }

  private readonly handleSheetView = (sheetView: CostsSheetView): void => {
    if (!this.mounted) return;
    let shouldReloadBaseline = false;
    if (!this.initialSyncSeen) {
      if (sheetView.kind === "syncing" || sheetView.kind === "synced") {
        this.initialSyncSeen = true;
        this.lastObservedSavedAt = sheetView.savedAt;
      }
    } else if (
      sheetView.savedAt !== null &&
      sheetView.savedAt !== this.lastObservedSavedAt
    ) {
      this.lastObservedSavedAt = sheetView.savedAt;
      shouldReloadBaseline = true;
    }

    this.setState((prev) =>
      prev.kind === "ready"
        ? {
            ...prev,
            sheetView,
            pendingSaveKey: null,
          }
        : prev,
    );
    if (shouldReloadBaseline) this.readAfterChange();
  };

  /**
   * Someone saved data that the page shows: read it again. During a save,
   * the read waits until the save ends, so the change is not lost.
   */
  private readAfterChange(): void {
    if (this.state.kind !== "ready") return;
    if (this.state.saving) {
      this.changedDuringSave = true;
      return;
    }
    forgetControlReads();
    void this.load(this.state.notice, this.state.noticeIsError);
  }

  /**
   * The save ended: a change that came after the start of the last read
   * gets its own read, after the page shows the save's end.
   */
  private readChangeOfSave(): void {
    if (!this.changedDuringSave) return;
    this.changedDuringSave = false;
    this.changedFrames.note();
  }

  private readonly handleWindowKeyDown = (event: KeyboardEvent): void => {
    const step = event.defaultPrevented ? null : sheetHistoryStep(event);
    if (step === null) {
      return;
    }
    const state = this.state;
    if (state.kind !== "ready" || state.saving || !this.canEditSheet(state)) {
      return;
    }
    if (!isCostsUndoRedoTarget(this.surfaceRef.current, event.target)) {
      return;
    }
    event.preventDefault();
    this.applyHistoryStep(step);
  };

  private beginFocusSession(cellKey: string): void {
    this.focusEditSeq += 1;
    this.activeFocusMergeKey = `cell:${this.focusEditSeq}:${cellKey}`;
    this.activeFocusCommittedLive = false;
  }

  private clearFocusSession(): void {
    this.activeFocusMergeKey = null;
    this.activeFocusCommittedLive = false;
  }

  private hasUncommittedFocusEdit(state: Variant<State, "ready">): boolean {
    return (
      state.focusedCell !== null &&
      state.focusedCell.raw !== state.focusedCell.seed &&
      !this.activeFocusCommittedLive
    );
  }

  private applyHistoryStep(direction: "undo" | "redo"): void {
    const state = this.state;
    if (state.kind !== "ready" || state.saving || !this.canEditSheet(state)) {
      return;
    }
    const cancelOnly =
      direction === "undo" && this.hasUncommittedFocusEdit(state);
    this.clearFocusSession();
    this.setState((prev) =>
      prev.kind === "ready"
        ? {
            ...prev,
            focusedCell: null,
            pendingSaveKey: null,
            notice: "",
            noticeIsError: false,
          }
        : prev,
    );
    if (!cancelOnly) {
      if (direction === "undo") {
        this.sheetClient?.undo();
      } else {
        this.sheetClient?.redo();
      }
    }
    this.reselectActiveWorkbookInput();
  }

  private reselectActiveWorkbookInput(): void {
    const active = document.activeElement;
    if (
      active instanceof HTMLInputElement &&
      isCostsUndoRedoTarget(this.surfaceRef.current, active)
    ) {
      requestAnimationFrame(() => {
        if (document.activeElement === active) {
          selectInputSafely(active);
        }
      });
    }
  }

  private async load(
    preserveNotice = "",
    noticeIsError = false,
  ): Promise<void> {
    if (this.state.kind !== "ready") {
      this.setState({ kind: "loading" });
    }
    // A newer read replaces this one; this read covers each change before it.
    const seq = ++this.loadSeq;
    this.changedDuringSave = false;
    try {
      const path = costsPath(this.props.organisationId);
      const overview = parseCostsOverview(await controlRead(path));
      if (!this.mounted || seq !== this.loadSeq) return;
      const prev = this.state.kind === "ready" ? this.state : null;
      // A link from Stock levels or Recipes names the record of the first view.
      const linked =
        prev === null
          ? costsViewFromAddress(overview, window.location.search)
          : null;
      this.setState({
        kind: "ready",
        overview,
        sheetView: prev?.sheetView ?? INITIAL_COSTS_SHEET_VIEW,
        focusedCell: prev?.focusedCell ?? null,
        tab: prev?.tab ?? "supplies",
        sectionFilter: prev?.sectionFilter ?? "all",
        search: prev?.search ?? "",
        selectedProductId:
          prev?.selectedProductId ?? overview.products[0]?.productId ?? null,
        selectedSupplyItemId: prev?.selectedSupplyItemId ?? null,
        ...linked,
        activeFormulaColumn: prev?.activeFormulaColumn ?? "margin",
        bomOpen: prev?.bomOpen ?? false,
        assumptionsOpen: prev?.assumptionsOpen ?? false,
        saving: false,
        pendingSaveKey: null,
        notice: preserveNotice,
        noticeIsError,
      });
      this.readChangeOfSave();
    } catch (error) {
      if (this.mounted && seq === this.loadSeq) {
        this.setState({ kind: "failed", message: costsError(error) });
      }
    }
  }

  private canEditSheet(state: Variant<State, "ready">): boolean {
    if (!this.props.canEdit) return false;
    if (
      state.sheetView.kind === "synced" ||
      state.sheetView.kind === "syncing"
    ) {
      return state.sheetView.access === "edit";
    }
    return true;
  }

  private applyCellChanges(
    changes: readonly CostsSheetCellChange[],
    options?: Readonly<{ mergeKey?: string | null; live?: boolean }>,
  ): void {
    if (this.state.kind !== "ready" || changes.length === 0) return;
    if (options?.live === true) {
      this.activeFocusCommittedLive = true;
    }
    if (this.sheetClient !== null) {
      this.sheetClient.setCells(changes, {
        mergeKey: options?.mergeKey ?? null,
      });
      return;
    }
    this.setState((prev) => {
      if (prev.kind !== "ready") return prev;
      const nextCells: Record<string, string> = { ...prev.sheetView.cells };
      for (const change of changes) {
        if (change.value === null) {
          delete nextCells[change.cellKey];
        } else {
          nextCells[change.cellKey] = change.value;
        }
      }
      return {
        ...prev,
        sheetView: { ...prev.sheetView, cells: nextCells },
        pendingSaveKey: null,
      };
    });
  }

  /** Runs an agent's view command as the person's own click does (Plan 87). */
  runViewCommand(command: CostsViewCommand): Promise<SurfaceCommandOutcome> {
    if (this.state.kind !== "ready")
      return Promise.resolve({
        kind: "rejected",
        message: "Costs & margins is still loading.",
      });
    const step = costsViewCommandState(this.state, command);
    if (step.kind === "rejected") return Promise.resolve(step);
    if (command.name === "open_tab")
      this.sheetClient?.select(command.tab, null);
    return new Promise(this.settleViewCommand.bind(this, step.state));
  }

  private settleViewCommand(
    next: State,
    resolve: (outcome: SurfaceCommandOutcome) => void,
  ): void {
    this.setState(next, resolve.bind(null, { kind: "done" }));
  }

  private selectTab(tab: CostsSheetTab): void {
    if (this.state.kind !== "ready") return;
    this.clearFocusSession();
    this.setState({
      ...this.state,
      tab,
      focusedCell: null,
    });
    this.sheetClient?.select(tab, null);
  }

  /**
   * Takes the page to a person's place, for a jump and a follow: the tab and
   * what shows the cell there (`costsPlace`).
   */
  private showPlace(selection: CostsSheetSelection): void {
    const state = this.state;
    if (state.kind !== "ready") return;
    const place = costsPlace(state.overview, selection);
    const moved = place.sheet !== state.tab;
    if (moved) this.clearFocusSession();
    this.setState({
      ...state,
      tab: place.sheet,
      ...(moved ? { focusedCell: null } : {}),
      ...(selection.cellKey === null
        ? {}
        : { search: "", sectionFilter: "all" }),
      ...(place.productId === undefined
        ? {}
        : { selectedProductId: place.productId }),
      ...(place.supplyItemId === undefined
        ? {}
        : { selectedSupplyItemId: place.supplyItemId }),
      ...(place.lotsOpen ? { lotsOpen: true } : {}),
    });
    if (moved) this.sheetClient?.select(place.sheet, null);
  }

  private inspectSupplyFromBom(inventoryItemId: string): void {
    this.setState((prev) => {
      if (prev.kind !== "ready") return prev;
      return {
        ...prev,
        tab: "supplies",
        search: "",
        selectedSupplyItemId: inventoryItemId,
        lotsOpen: true,
      };
    });
    this.sheetClient?.select("supplies", null);
  }

  private selectProductFromSupplyDrawer(productId: string): void {
    this.setState((prev) => {
      if (prev.kind !== "ready") return prev;
      const prod = prev.overview.products.find(
        (candidate) => candidate.productId === productId,
      );
      const nextFilter =
        prod !== undefined &&
        prev.sectionFilter !== "all" &&
        prev.sectionFilter !== prod.productType
          ? "all"
          : prev.sectionFilter;
      return {
        ...prev,
        tab: "margins",
        sectionFilter: nextFilter,
        search: "",
        selectedProductId: productId,
        activeFormulaColumn: "cogs",
        lotsOpen: false,
        bomOpen: true,
      };
    });
    this.sheetClient?.select(
      "margins",
      selectionKeyForProductColumn(productId, "cogs"),
    );
  }

  private focusCell(
    cellKey: string,
    raw: string,
    selectElement?: HTMLInputElement,
  ): void {
    if (this.state.kind !== "ready") return;
    this.beginFocusSession(cellKey);
    if (selectElement !== undefined) {
      selectInputSafely(selectElement);
      requestAnimationFrame(() => {
        if (
          document.activeElement === selectElement &&
          selectElement.value === raw
        ) {
          selectInputSafely(selectElement);
        }
      });
    }
    const parsed = parseProductColumnFromCellKey(cellKey);
    this.setState((prev) =>
      prev.kind === "ready"
        ? {
            ...prev,
            focusedCell: { cellKey, raw, seed: raw },
            ...(parsed !== null
              ? {
                  selectedProductId: parsed.productId,
                  activeFormulaColumn: parsed.column,
                }
              : {}),
          }
        : prev,
    );
    this.sheetClient?.select(this.state.tab, cellKey);
  }

  private updateFocusedRaw(cellKey: string, raw: string): void {
    if (this.state.kind !== "ready") return;
    if (
      this.state.focusedCell === null ||
      this.state.focusedCell.cellKey !== cellKey
    ) {
      this.beginFocusSession(cellKey);
    }
    this.setState((prev) => {
      if (prev.kind !== "ready") return prev;
      if (prev.focusedCell?.cellKey === cellKey) {
        return {
          ...prev,
          focusedCell: { ...prev.focusedCell, raw },
          pendingSaveKey: null,
        };
      }
      if (prev.focusedCell === null) {
        return {
          ...prev,
          focusedCell: { cellKey, raw, seed: raw === "" ? "\0" : "" },
          pendingSaveKey: null,
        };
      }
      return prev;
    });
  }

  private blurCell(cellKey: string, onCommit?: () => void): void {
    onCommit?.();
    if (
      this.state.kind === "ready" &&
      this.state.focusedCell?.cellKey === cellKey
    ) {
      this.clearFocusSession();
      this.sheetClient?.select(this.state.tab, null);
    }
    this.setState((prev) =>
      prev.kind === "ready" && prev.focusedCell?.cellKey === cellKey
        ? { ...prev, focusedCell: null }
        : prev,
    );
  }

  private resetSheet(): void {
    if (this.state.kind !== "ready") return;
    this.clearFocusSession();
    this.setState((prev) =>
      prev.kind === "ready"
        ? {
            ...prev,
            focusedCell: null,
            pendingSaveKey: null,
            notice: "",
            noticeIsError: false,
          }
        : prev,
    );
    this.sheetClient?.clearAll();
    this.sheetClient?.select(this.state.tab, null);
  }

  private applyMultiplierPreset(preset: "saved" | "weekend" | "rainy"): void {
    if (this.state.kind !== "ready" || !this.canEditSheet(this.state)) return;
    this.applyCellChanges(
      changesForMultiplierPreset(this.state.overview, preset),
    );
  }

  private handleProductCellChange(
    projected: ProjectedCostsSheet,
    allRows: readonly CalculatedProductMargin[],
    row: CalculatedProductMargin,
    rowIndex: number,
    column: CostFormulaColumn,
    raw: string,
  ): void {
    if (this.state.kind !== "ready") return;
    const cellKey = selectionKeyForProductColumn(row.productId, column);
    this.updateFocusedRaw(cellKey, raw);
    const trimmed = raw.trim();
    if (trimmed.length === 0 || isFormulaExpression(trimmed)) {
      return;
    }
    if (
      column === "units" ||
      column === "spoil" ||
      column === "price" ||
      column === "cogs" ||
      column === "waste"
    ) {
      const outcome = commitEditableProductCell({
        overview: this.state.overview,
        projected,
        row,
        rowNumber1Based: rowIndex + 1,
        allRows,
        column,
        raw,
      });
      if (outcome.ok && outcome.changes.length > 0) {
        this.applyCellChanges(outcome.changes, {
          mergeKey: this.activeFocusMergeKey,
          live: true,
        });
      }
    }
  }

  private commitProductCell(
    projected: ProjectedCostsSheet,
    allRows: readonly CalculatedProductMargin[],
    row: CalculatedProductMargin,
    rowIndex: number,
    column: CostFormulaColumn,
    explicitRaw?: string,
  ): void {
    if (this.state.kind !== "ready") return;
    const cellKey = selectionKeyForProductColumn(row.productId, column);
    const fxBarKey = productFormulaCellKey(row.productId, column);
    const focused = this.state.focusedCell;
    const rawToCommit =
      explicitRaw !== undefined
        ? explicitRaw
        : focused !== null &&
            (focused.cellKey === cellKey || focused.cellKey === fxBarKey)
          ? focused.raw
          : null;
    if (rawToCommit === null) return;
    if (
      explicitRaw === undefined &&
      focused !== null &&
      focused.raw === focused.seed
    ) {
      return;
    }
    const outcome = commitEditableProductCell({
      overview: this.state.overview,
      projected,
      row,
      rowNumber1Based: rowIndex + 1,
      allRows,
      column,
      raw: rawToCommit,
    });
    const mergeKey = this.activeFocusMergeKey;
    this.clearFocusSession();
    if (!outcome.ok) {
      this.setState((prev) =>
        prev.kind === "ready"
          ? {
              ...prev,
              focusedCell: null,
              notice: outcome.error,
              noticeIsError: true,
            }
          : prev,
      );
      this.sheetClient?.select(this.state.tab, null);
      return;
    }
    this.setState((prev) =>
      prev.kind === "ready"
        ? {
            ...prev,
            focusedCell: null,
            pendingSaveKey: null,
            notice: "",
            noticeIsError: false,
          }
        : prev,
    );
    this.sheetClient?.select(this.state.tab, null);
    if (outcome.changes.length > 0) {
      this.applyCellChanges(outcome.changes, { mergeKey });
    }
  }

  private updateWeekDayUnits(
    projected: ProjectedCostsSheet,
    productId: string,
    dayIndex: number,
    raw: string,
  ): void {
    if (this.state.kind !== "ready") return;
    const cellKey = productDayCellKey(productId, dayIndex);
    this.updateFocusedRaw(cellKey, raw);
    if (raw.trim().length === 0) return;
    const parsed = parseNonNegativeInteger(raw);
    this.applyCellChanges(
      changesForWeekDayUnits(
        this.state.overview,
        projected.weeklyTargets,
        productId,
        dayIndex,
        parsed,
      ),
      { mergeKey: this.activeFocusMergeKey, live: true },
    );
  }

  private updateSupplyField(
    item: SupplyCostItem,
    defaultCurrency: string,
    cellKey: string,
    raw: string,
    patch: Partial<SupplyRowDraft>,
  ): void {
    if (this.state.kind !== "ready") return;
    this.updateFocusedRaw(cellKey, raw);
    this.applyCellChanges(
      changesForSupplyPatch(item, defaultCurrency, patch),
      patch.packUnit === undefined
        ? { mergeKey: this.activeFocusMergeKey, live: true }
        : undefined,
    );
  }

  /** A recipe line quantity (Plan 109): the saved value removes the cell. */
  private updateRecipeQuantity(
    cellKey: string,
    raw: string,
    savedText: string,
    unit: CostUnit,
  ): void {
    if (this.state.kind !== "ready") return;
    this.updateFocusedRaw(cellKey, raw);
    const quantity = quantityOfText(raw, unit);
    if (quantity === null) return;
    const value = String(quantity.amount / 10 ** quantity.scale);
    this.applyCellChanges(
      [{ cellKey, value: value === savedText ? null : value }],
      { mergeKey: this.activeFocusMergeKey, live: true },
    );
  }

  private updateLotField(
    lot: SupplyLotCost,
    defaultCurrency: string,
    cellKey: string,
    raw: string,
    patch: Partial<LotInvoiceRowDraft>,
  ): void {
    if (this.state.kind !== "ready") return;
    this.updateFocusedRaw(cellKey, raw);
    this.applyCellChanges(
      changesForLotInvoicePatch(lot, defaultCurrency, patch),
      { mergeKey: this.activeFocusMergeKey, live: true },
    );
  }

  private async saveChanges(projected: ProjectedCostsSheet): Promise<void> {
    if (
      this.state.kind !== "ready" ||
      this.state.saving ||
      !this.canEditSheet(this.state)
    ) {
      return;
    }
    const built = buildSheetWritePayload(this.state.overview, projected);
    if (!built.ok) {
      this.setState({
        ...this.state,
        notice: built.error,
        noticeIsError: true,
      });
      return;
    }
    const recipeWrites = recipeWritesOf(
      this.state.overview,
      recipeEditsOf(this.state.sheetView.cells),
    );
    if (
      built.planWrite === null &&
      built.priceWrites.length === 0 &&
      built.supplyWrites.length === 0 &&
      built.lotWrites.length === 0 &&
      recipeWrites.length === 0
    ) {
      return;
    }

    const idempotencyKey = this.state.pendingSaveKey ?? crypto.randomUUID();
    this.setState({
      ...this.state,
      saving: true,
      pendingSaveKey: idempotencyKey,
      notice: "",
      noticeIsError: false,
    });

    try {
      const path = costsPath(this.props.organisationId);
      const saveResponse = await this.props.mutate(
        path,
        {
          kind: "save_sheet",
          merchantRevision: this.state.overview.merchantRevision,
          requestedAt: new Date().toISOString(),
          planWrite: built.planWrite,
          priceWrites: built.priceWrites,
          supplyWrites: built.supplyWrites,
          ...(built.lotWrites.length > 0 ? { lotWrites: built.lotWrites } : {}),
          ...(recipeWrites.length > 0 ? { recipeWrites } : {}),
        },
        { kind: "prepared", idempotencyKey },
      );
      const words = this.text.saved;
      const parts: string[] = [];
      if (built.priceWrites.length > 0) {
        parts.push(words.prices(built.priceWrites.length));
      }
      if (built.planWrite !== null) {
        parts.push(words.costPlan);
      }
      if (built.supplyWrites.length > 0) {
        parts.push(words.packs(built.supplyWrites.length));
      }
      if (built.lotWrites.length > 0) {
        parts.push(words.lotInvoices(built.lotWrites.length));
      }
      if (recipeWrites.length > 0) {
        parts.push(words.recipes(recipeWrites.length));
      }
      const saved = savedNotice(words.summary(parts), saveResponse);
      this.sheetClient?.clearHistory();
      forgetControlReads();
      await this.load(saved.notice, saved.isError);
    } catch (error) {
      if (!this.mounted || this.state.kind !== "ready") return;
      // A refused save can keep the records that saved before the refusal:
      // the page reads them again, and the next save sends only the rest.
      const saved = parseCostsSheetSaved(controlRefusal(error)?.body);
      if (saved !== null) {
        forgetControlReads();
        await this.load(partlySavedNotice(saved, costsError(error)), true);
        return;
      }
      this.setState({
        ...this.state,
        saving: false,
        notice: costsError(error),
        noticeIsError: true,
      });
      this.readChangeOfSave();
    }
  }

  private readonly reloadWithNotice = async (
    notice: string,
    isError: boolean,
  ): Promise<void> => {
    forgetControlReads();
    await this.load(notice, isError);
  };

  render(): React.ReactNode {
    const state = this.state;
    const text = this.text;
    const words = text.page;
    if (state.kind === "loading") {
      return <PageSkeleton label={words.loading} />;
    }
    if (state.kind === "failed") {
      return (
        <RecoverableError
          message={state.message}
          action={
            <button type="button" onClick={() => void this.load()}>
              {COMMON_MESSAGES[this.props.language].tryAgain}
            </button>
          }
        />
      );
    }

    const canEdit = this.canEditSheet(state);
    const stage = stageOfTab(state.tab);
    const chain = COSTS_CHAIN_MESSAGES[this.props.language];
    const sheetViewLabels: Readonly<Record<CostsSheetTab, string>> = {
      ...chain.view,
      supplies: "",
      recipes: "",
    };
    const sheet = calculateSheet(
      state.overview,
      state.sheetView.cells,
      state.tab === "weekly" ? "weekly" : "daily",
    );
    const { projected, effectiveOverview, calculation } = sheet;
    const presence = buildCostsPresence(
      state.sheetView.participants,
      state.sheetView.agents,
    );
    const dirtyRecipeKeys = dirtyRecipeCellKeys(
      state.overview,
      sheet.recipeEdits,
    );

    const actualsWindowDays: ActualsWindowDays = state.actualsWindowDays ?? 7;
    const actualsCalculation = calculateBakeryPlanVsActuals({
      ...sheet.engine,
      windowDays: actualsWindowDays,
    });

    const forecastCalculation = calculateBakery12WeekForecast({
      ...sheet.engine,
      forecastPlan: projected.forecast,
    });

    const dirtyInfo = inspectDirtyCells(state.overview, projected);
    const hasAnyDraftCell = hasNonMetaDraftCells(state.sheetView.cells);
    const currency = calculation.summary.currency;
    const digits = currencyDigits(currency);
    const currencySymbol = formatCurrencySymbol(currency);

    const sections = distinctProductTypes(state.overview);
    const searchLower = state.search.trim().toLowerCase();

    // One recipe has no search row: the menu on its name lists each product.
    const oneRecipe =
      state.tab === "recipes" && (state.recipesView ?? "one") === "one";
    const filteredProducts = calculation.products.filter((row) => {
      if (oneRecipe) return true;
      if (
        state.sectionFilter !== "all" &&
        row.productType !== state.sectionFilter
      ) {
        return false;
      }
      if (searchLower.length === 0) return true;
      return (
        row.productTitle.toLowerCase().includes(searchLower) ||
        row.productType.toLowerCase().includes(searchLower) ||
        (row.recipeName?.toLowerCase().includes(searchLower) ?? false)
      );
    });

    const filteredActualsRows = actualsCalculation.products.filter((row) => {
      if (
        state.sectionFilter !== "all" &&
        row.productType !== state.sectionFilter
      ) {
        return false;
      }
      if (searchLower.length === 0) return true;
      return (
        row.productTitle.toLowerCase().includes(searchLower) ||
        row.productType.toLowerCase().includes(searchLower) ||
        row.primaryNote.toLowerCase().includes(searchLower)
      );
    });
    const leakCount = actualsCalculation.drivers.filter(
      (driver) => driver.profitImpactMinor < 0,
    ).length;

    const allSupplies = state.overview.items.filter(
      (item) => item.category !== "finished_good",
    );
    const filteredSupplies = allSupplies.filter((item) => {
      if (searchLower.length === 0) return true;
      return (
        item.name.toLowerCase().includes(searchLower) ||
        item.merchantCode.toLowerCase().includes(searchLower) ||
        item.category.toLowerCase().includes(searchLower)
      );
    });

    const selectedProduct =
      filteredProducts.find(
        (row) => row.productId === state.selectedProductId,
      ) ??
      filteredProducts[0] ??
      calculation.products.find(
        (row) => row.productId === state.selectedProductId,
      ) ??
      null;
    const selectedRecipe =
      selectedProduct?.recipeId != null
        ? (calculation.recipes.find(
            (recipe) => recipe.recipeId === selectedProduct.recipeId,
          ) ?? null)
        : null;
    const selectedActualsRow =
      state.tab === "actuals" && selectedProduct !== null
        ? (actualsCalculation.products.find(
            (row) => row.productId === selectedProduct.productId,
          ) ?? null)
        : null;

    const showDrawer =
      state.bomOpen &&
      selectedProduct !== null &&
      state.tab !== "supplies" &&
      state.tab !== "recipes" &&
      state.tab !== "forecast";
    const selectedSupplyItem =
      allSupplies.find((item) => item.id === state.selectedSupplyItemId) ??
      filteredSupplies[0] ??
      allSupplies[0] ??
      null;
    const selectedSupplyUsage =
      selectedSupplyItem !== null
        ? (calculation.supplies.find(
            (usage) => usage.inventoryItemId === selectedSupplyItem.id,
          ) ?? null)
        : null;
    const selectedSupplyLots =
      selectedSupplyItem !== null
        ? (state.overview.lots ?? []).filter(
            (lot) => lot.inventoryItemId === selectedSupplyItem.id,
          )
        : [];
    const showLotsDrawer =
      state.lotsOpen === true &&
      selectedSupplyItem !== null &&
      state.tab === "supplies";
    const shownSupplies = new Set(filteredSupplies.map((item) => item.id));
    this.pageView.snapshot = {
      state,
      projected,
      calculation,
      engine: sheet.engine,
      selectedProduct,
      unsaved: dirtyInfo.totalDirtyCount + dirtyInfo.whatIfPriceCount > 0,
      products: filteredProducts,
      actuals: actualsCalculation,
      actualsRows: filteredActualsRows,
      forecast: forecastCalculation,
      supplies: effectiveOverview.items.filter((item) =>
        shownSupplies.has(item.id),
      ),
    };

    const actualShelfText =
      state.overview.measuredWaste.measuredShelfWastePct !== null
        ? words.shelf(
            state.overview.measuredWaste.measuredShelfWastePct.toFixed(1),
          )
        : words.noShelf;
    const actualRejectText =
      state.overview.measuredWaste.measuredBatchRejectPct !== null
        ? words.reject(
            state.overview.measuredWaste.measuredBatchRejectPct.toFixed(1),
          )
        : words.noReject;

    const laborFormatted = minorToMajorString(
      projected.dailyLaborMinor,
      digits,
    );
    const rentFormatted = minorToMajorString(projected.dailyRentMinor, digits);

    const hasUncommittedFocusEdit = this.hasUncommittedFocusEdit(state);
    const menuSheet: MenuSheet = {
      rows: filteredProducts,
      calculation,
      projected,
      dirtyInfo,
      presence,
      canEdit,
    };
    const headerActions = (
      <>
        {dirtyInfo.whatIfPriceCount > 0 && !state.overview.canEditPrices && (
          <span className="costs-whatif-pill">
            {words.whatIf(currencySymbol)}
          </span>
        )}
        <CostsGoogleSheetsPopover
          organisationId={this.props.organisationId}
          mutate={this.props.mutate}
          status={state.overview.googleSheet}
          canEdit={canEdit}
          saving={state.saving}
          integrationsHref={this.props.integrationsHref}
          onDone={this.reloadWithNotice}
        />
        {canEdit && (
          <SheetHistoryButtons
            canUndo={
              !state.saving &&
              (state.sheetView.canUndo || hasUncommittedFocusEdit)
            }
            canRedo={!state.saving && state.sheetView.canRedo}
            onUndo={() => this.applyHistoryStep("undo")}
            onRedo={() => this.applyHistoryStep("redo")}
          />
        )}
        {/* Reset and Save changes show only while the draft has a change. */}
        {canEdit &&
          !state.saving &&
          (hasAnyDraftCell ||
            dirtyInfo.totalDirtyCount > 0 ||
            dirtyInfo.whatIfPriceCount > 0 ||
            projected.preset !== "saved") && (
            <button
              type="button"
              className="costs-ghost-btn"
              onClick={() => this.resetSheet()}
            >
              {words.reset}
            </button>
          )}
        {canEdit &&
          (state.saving ||
            dirtyInfo.saveableDirtyCount + dirtyRecipeKeys.size > 0) && (
            <button
              type="button"
              className="costs-save-pill-btn"
              disabled={state.saving}
              onClick={() => void this.saveChanges(projected)}
            >
              {state.saving ? text.saving : words.save}
            </button>
          )}
      </>
    );
    // The view switch of a stage. It opens the search row, except in Profit,
    // where it stands above the figures that it switches.
    const stageViews =
      stage === "recipes" ? (
        <CostsStageViews
          views={RECIPE_VIEWS}
          value={state.recipesView ?? "one"}
          labels={chain.view}
          onChange={(recipesView) => this.setState({ ...state, recipesView })}
        />
      ) : (
        <CostsStageViews
          views={stageTabs(stage)}
          value={state.tab}
          labels={sheetViewLabels}
          onChange={(tab) => this.selectTab(tab)}
        />
      );

    return (
      <div ref={this.surfaceRef} className="costs-sheet-page">
        <CostsPagePlace
          state={state}
          sections={sections}
          filters={!oneRecipe}
          draft={this.pageView.snapshot.unsaved}
          product={showDrawer || oneRecipe ? selectedProduct : null}
          supply={showLotsDrawer ? selectedSupplyItem : null}
          show={(tab) => this.selectTab(tab)}
          change={(next) => this.setState({ ...state, ...next })}
        />
        <SheetPointers
          participants={state.sheetView.participants}
          colorBySession={presence.colorBySession}
          sheet={state.tab}
        />
        <SheetFollowFrame
          follower={this.follower}
          participants={state.sheetView.participants}
          colorBySession={presence.colorBySession}
          surface={this.surfaceRef}
          go={(selection) => this.showPlace(selection)}
        />

        <div className="costs-workspace-split">
          <div className="costs-page-canvas">
            {state.notice.length > 0 && (
              <div
                className={`costs-notice-banner${state.noticeIsError ? " is-error" : ""}`}
                role="status"
              >
                <span>{state.notice}</span>
                <button
                  type="button"
                  className="costs-ghost-btn"
                  onClick={() =>
                    this.setState({
                      ...state,
                      notice: "",
                      noticeIsError: false,
                    })
                  }
                >
                  {words.dismiss}
                </button>
              </div>
            )}

            <PageHeadingActions>
              <CostsPresenceBar
                view={state.sheetView}
                presence={presence}
                unsavedCount={dirtyInfo.totalDirtyCount + dirtyRecipeKeys.size}
                onJump={(selection) => {
                  this.showPlace(selection);
                  if (selection.cellKey !== null)
                    revealSheetCell(this.surfaceRef, selection.cellKey);
                }}
                follower={this.follower}
                onRetry={() => this.sheetClient?.retry()}
                actions={headerActions}
              />
            </PageHeadingActions>

            <CostsChainStrip
              tab={state.tab}
              calculation={calculation}
              supplyCount={allSupplies.length}
              supplierCount={
                new Set(
                  allSupplies.flatMap((item) =>
                    item.costTerms?.supplierId == null
                      ? []
                      : [item.costTerms.supplierId],
                  ),
                ).size
              }
              recipeCount={state.overview.recipes.length}
              presence={presence}
              profitAlert={
                forecastCalculation.summary.hasCashShortfall
                  ? words.shortfall
                  : leakCount > 0
                    ? words.leaks(leakCount)
                    : null
              }
              onSelectTab={(tab) => this.selectTab(tab)}
            />

            {stage === "profit" && stageViews}

            {stage === "profit" && (
              <CostsKpiStrip
                calculation={calculation}
                productCount={state.overview.products.length}
                currency={currency}
                currencySymbol={currencySymbol}
                dailyLaborMinor={projected.dailyLaborMinor}
                dailyRentMinor={projected.dailyRentMinor}
                laborFormatted={laborFormatted}
                rentFormatted={rentFormatted}
                laborDirty={dirtyInfo.laborDirty}
                rentDirty={dirtyInfo.rentDirty}
                canEdit={canEdit}
                focusedCell={state.focusedCell}
                presence={presence}
                onFocusCell={(key, raw, input) =>
                  this.focusCell(key, raw, input)
                }
                onBlurCell={(key) => this.blurCell(key)}
                onChangeLaborRaw={(raw) => {
                  this.updateFocusedRaw(OVERHEAD_LABOR_CELL_KEY, raw);
                  const cleaned = raw.replace(/,/gu, "").trim();
                  if (cleaned.length === 0) return;
                  const num = Number(cleaned);
                  if (!Number.isFinite(num) || num < 0) return;
                  const minor = Math.max(0, Math.round(num * 10 ** digits));
                  this.applyCellChanges(
                    changesForLaborMinor(state.overview, minor),
                    { mergeKey: this.activeFocusMergeKey, live: true },
                  );
                }}
                onChangeRentRaw={(raw) => {
                  this.updateFocusedRaw(OVERHEAD_RENT_CELL_KEY, raw);
                  const cleaned = raw.replace(/,/gu, "").trim();
                  if (cleaned.length === 0) return;
                  const num = Number(cleaned);
                  if (!Number.isFinite(num) || num < 0) return;
                  const minor = Math.max(0, Math.round(num * 10 ** digits));
                  this.applyCellChanges(
                    changesForRentMinor(state.overview, minor),
                    { mergeKey: this.activeFocusMergeKey, live: true },
                  );
                }}
              />
            )}
            {state.tab === "actuals" && (
              <CostsActualsKpiStrip actuals={actualsCalculation} />
            )}
            {state.tab === "forecast" && (
              <CostsForecastKpiStrip
                forecast={forecastCalculation}
                organisationId={this.props.organisationId}
              />
            )}

            {state.tab === "forecast" ? (
              <>
                <CostsForecastControlsBar
                  plan={projected.forecast}
                  currency={currency}
                  currencySymbol={currencySymbol}
                  digits={digits}
                  canEdit={canEdit}
                  focusedCell={state.focusedCell}
                  presence={presence}
                  onFocusCell={(key, raw, input) =>
                    this.focusCell(key, raw, input)
                  }
                  onBlurCell={(key) => this.blurCell(key)}
                  onSelectDemandCurve={(curve) =>
                    this.applyCellChanges(
                      changesForForecastDemandCurve(state.overview, curve),
                    )
                  }
                  onSelectSupplierTerms={(terms) =>
                    this.applyCellChanges(
                      changesForForecastSupplierTerms(state.overview, terms),
                    )
                  }
                  onChangeOpeningCashRaw={(raw) => {
                    this.updateFocusedRaw(FORECAST_OPENING_CASH_CELL_KEY, raw);
                    const cleaned = raw.replace(/,/gu, "").trim();
                    if (cleaned.length === 0) return;
                    const num = Number(cleaned);
                    if (!Number.isFinite(num) || num < 0) return;
                    const minor = Math.max(0, Math.round(num * 10 ** digits));
                    this.applyCellChanges(
                      changesForForecastOpeningCashMinor(state.overview, minor),
                      { mergeKey: this.activeFocusMergeKey, live: true },
                    );
                  }}
                  onChangeExtraShiftThresholdRaw={(raw) => {
                    this.updateFocusedRaw(
                      FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY,
                      raw,
                    );
                    const cleaned = raw.trim();
                    if (cleaned.length === 0) return;
                    const num = Number(cleaned);
                    if (!Number.isFinite(num) || num < 101) return;
                    this.applyCellChanges(
                      changesForForecastExtraShiftThresholdPct(
                        state.overview,
                        Math.round(num),
                      ),
                      { mergeKey: this.activeFocusMergeKey, live: true },
                    );
                  }}
                  onChangeExtraShiftWeeklyRaw={(raw) => {
                    this.updateFocusedRaw(
                      FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY,
                      raw,
                    );
                    const cleaned = raw.replace(/,/gu, "").trim();
                    if (cleaned.length === 0) return;
                    const num = Number(cleaned);
                    if (!Number.isFinite(num) || num < 0) return;
                    const minor = Math.max(0, Math.round(num * 10 ** digits));
                    this.applyCellChanges(
                      changesForForecastExtraShiftWeeklyMinor(
                        state.overview,
                        minor,
                      ),
                      { mergeKey: this.activeFocusMergeKey, live: true },
                    );
                  }}
                  onChangeCapexRaw={(raw) => {
                    this.updateFocusedRaw(FORECAST_CAPEX_MINOR_CELL_KEY, raw);
                    const cleaned = raw.replace(/,/gu, "").trim();
                    if (cleaned.length === 0) return;
                    const num = Number(cleaned);
                    if (!Number.isFinite(num) || num < 0) return;
                    const minor = Math.max(0, Math.round(num * 10 ** digits));
                    this.applyCellChanges(
                      changesForForecastCapexMinor(state.overview, minor),
                      { mergeKey: this.activeFocusMergeKey, live: true },
                    );
                  }}
                />
                <CostsForecastTrajectoryChart
                  forecast={forecastCalculation}
                  currencySymbol={currencySymbol}
                />
              </>
            ) : (
              <div
                className={`costs-toolbar-row${oneRecipe ? " is-brief" : ""}`}
              >
                {stage !== "profit" && stageViews}
                {oneRecipe ? null : (
                  <SearchField
                    className="costs-search-box"
                    label={
                      state.tab === "supplies"
                        ? words.searchSupplies
                        : words.searchMenu
                    }
                    value={state.search}
                    onChange={(event) =>
                      this.setState({
                        ...state,
                        search: event.currentTarget.value,
                      })
                    }
                  />
                )}

                {state.tab !== "supplies" && !oneRecipe && (
                  <Select.Root
                    name="categoryFilter"
                    items={[
                      {
                        value: "all",
                        label: words.allCategories(
                          state.overview.products.length,
                        ),
                      },
                      ...sections.map((section) => ({
                        value: section,
                        label: sectionName(section, text),
                      })),
                    ]}
                    value={state.sectionFilter}
                    onValueChange={(next) => {
                      if (typeof next === "string" && next.length > 0) {
                        this.setState({ ...state, sectionFilter: next });
                      }
                    }}
                  >
                    <Select.Trigger
                      size="sm"
                      className="costs-scenario-select costs-category-select"
                      aria-label={words.categoryFilter}
                      data-surface-target={
                        state.sectionFilter === "all"
                          ? "category:all"
                          : `category:${state.sectionFilter}`
                      }
                    >
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Popup align="start" alignItemWithTrigger={false}>
                      <Select.Item value="all">
                        {words.allCategories(state.overview.products.length)}
                      </Select.Item>
                      {sections.map((section) => (
                        <Select.Item key={section} value={section}>
                          {sectionName(section, text)}
                        </Select.Item>
                      ))}
                    </Select.Popup>
                  </Select.Root>
                )}

                {(state.tab === "margins" || state.tab === "weekly") && (
                  <Select.Root
                    name="scenario"
                    items={PRESETS.map((preset) => ({
                      value: preset,
                      label: words.preset[preset],
                    }))}
                    disabled={!canEdit}
                    value={projected.preset}
                    onValueChange={(next) => {
                      if (
                        next === "saved" ||
                        next === "weekend" ||
                        next === "rainy"
                      ) {
                        this.applyMultiplierPreset(next);
                      }
                    }}
                  >
                    <Select.Trigger
                      size="sm"
                      className="costs-scenario-select"
                      aria-label={words.scenario}
                    >
                      <Zap
                        size={13.5}
                        className="costs-scenario-icon"
                        aria-hidden="true"
                      />
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Popup align="end" alignItemWithTrigger={false}>
                      {(["saved", "weekend", "rainy"] as const).map(
                        (preset) => (
                          <Select.Item key={preset} value={preset}>
                            {words.preset[preset]}
                          </Select.Item>
                        ),
                      )}
                      {projected.preset === "custom" && (
                        <Select.Item value="custom" disabled>
                          {words.preset.custom}
                        </Select.Item>
                      )}
                    </Select.Popup>
                  </Select.Root>
                )}

                {state.tab !== "actuals" && (
                  <CostsAssumptionsPopover
                    open={state.assumptionsOpen}
                    canEdit={canEdit}
                    assumptions={projected.assumptions}
                    focusedCell={state.focusedCell}
                    presence={presence}
                    actualShelfText={actualShelfText}
                    actualRejectText={actualRejectText}
                    onOpenChange={(assumptionsOpen) =>
                      this.setState({ ...state, assumptionsOpen })
                    }
                    onFocusCell={(key, raw) => this.focusCell(key, raw)}
                    onBlurCell={(key) => this.blurCell(key)}
                    onUpdateRaw={(key, raw) => this.updateFocusedRaw(key, raw)}
                    onCommitAssumptions={(next) => {
                      const focusedKey =
                        this.state.kind === "ready"
                          ? (this.state.focusedCell?.cellKey ?? null)
                          : null;
                      const isLiveInput =
                        focusedKey !== null &&
                        ASSUMPTION_INPUT_CELL_KEYS.has(focusedKey);
                      this.applyCellChanges(
                        changesForAssumptions(state.overview, next),
                        isLiveInput
                          ? { mergeKey: this.activeFocusMergeKey, live: true }
                          : undefined,
                      );
                    }}
                  />
                )}

                {state.tab === "supplies" && selectedSupplyItem !== null && (
                  <button
                    type="button"
                    className="costs-control-btn"
                    aria-expanded={state.lotsOpen === true}
                    onClick={() =>
                      this.setState({
                        ...state,
                        lotsOpen: !(state.lotsOpen === true),
                      })
                    }
                  >
                    <PanelRight size={14} aria-hidden="true" />
                    <span>{words.lots}</span>
                  </button>
                )}
              </div>
            )}

            {state.tab === "actuals" && (
              <CostsMarginBridgeBar
                actuals={actualsCalculation}
                windowDays={actualsWindowDays}
                onChangeWindowDays={(nextWindow) =>
                  this.setState({ ...state, actualsWindowDays: nextWindow })
                }
                onSelectDriver={(driver) =>
                  this.handleVarianceDriverSelect(driver)
                }
              />
            )}

            <div className="costs-sheet-frame">
              {state.tab === "margins" &&
                selectedProduct !== null &&
                this.renderFormulaBarForProduct(
                  selectedProduct,
                  filteredProducts,
                  calculation,
                  projected,
                  canEdit,
                )}
              {state.tab === "margins" && this.renderMarginsSheet(menuSheet)}
              {state.tab === "weekly" && this.renderWeeklySheet(menuSheet)}
              {state.tab === "pricing" && (
                <CostsPriceTest
                  overview={state.overview}
                  engine={sheet.engine}
                  calculation={calculation}
                  cells={state.sheetView.cells}
                  rows={filteredProducts}
                  sensitivities={projected.priceSensitivities}
                  selectedProductId={state.selectedProductId}
                  canEdit={canEdit}
                  presence={presence}
                  onSelectProduct={(productId) =>
                    this.setState({ ...state, selectedProductId: productId })
                  }
                  onApplyChanges={(changes) => this.applyCellChanges(changes)}
                />
              )}
              {state.tab === "actuals" && (
                <CostsActualsSheet
                  actuals={actualsCalculation}
                  rows={filteredActualsRows}
                  selectedProductId={state.selectedProductId}
                  bomOpen={state.bomOpen}
                  presence={presence}
                  onSelectProduct={(productId) =>
                    this.setState({ ...state, selectedProductId: productId })
                  }
                  onOpenBomDrawer={(productId, open) =>
                    this.setState({
                      ...state,
                      selectedProductId: productId,
                      bomOpen: open,
                    })
                  }
                  onEditOnMarginsTab={(productId) => {
                    this.setState({
                      ...state,
                      tab: "margins",
                      selectedProductId: productId,
                    });
                    this.sheetClient?.select("margins", null);
                  }}
                  onFocusCell={(key, raw) => this.focusCell(key, raw)}
                  onBlurCell={(key) => this.blurCell(key)}
                />
              )}
              {state.tab === "forecast" && (
                <CostsForecastSheet
                  forecast={forecastCalculation}
                  canEdit={canEdit}
                  focusedCell={state.focusedCell}
                  presence={presence}
                  onFocusCell={(key, raw, input) =>
                    this.focusCell(key, raw, input)
                  }
                  onBlurCell={(key) => this.blurCell(key)}
                  onChangeWeekDemandPct={(weekIndex, raw) => {
                    const cellKey = forecastWeekIndexCellKey(weekIndex);
                    this.updateFocusedRaw(cellKey, raw);
                    const cleaned = raw.trim();
                    if (cleaned.length === 0) return;
                    const num = Number(cleaned);
                    if (!Number.isFinite(num) || num < 10) return;
                    this.applyCellChanges(
                      changesForForecastWeekDemandPct(
                        state.overview,
                        projected.forecast,
                        weekIndex,
                        Math.round(num),
                      ),
                      { mergeKey: this.activeFocusMergeKey, live: true },
                    );
                  }}
                />
              )}
              {state.tab === "recipes" && (
                <CostsRecipesStage
                  view={state.recipesView ?? "one"}
                  calculation={calculation}
                  overview={effectiveOverview}
                  savedOverview={state.overview}
                  products={filteredProducts}
                  selectedProduct={selectedProduct}
                  canEdit={canEdit}
                  focusedCell={state.focusedCell}
                  presence={presence}
                  dirtyRecipeKeys={dirtyRecipeKeys}
                  whatIf={(changes, productId) =>
                    whatIfResult(
                      calculation,
                      calculateSheet(
                        state.overview,
                        cellsWith(state.sheetView.cells, changes),
                        "daily",
                      ).calculation,
                      productId,
                    )
                  }
                  onSelectProduct={(productId) =>
                    this.setState({ ...state, selectedProductId: productId })
                  }
                  onOpenPriceTest={() => this.selectTab("pricing")}
                  onFocusCell={(key, raw, input) =>
                    this.focusCell(key, raw, input)
                  }
                  onBlurCell={(key) => this.blurCell(key)}
                  onChangeRecipeQuantity={(key, raw, savedText, unit) =>
                    this.updateRecipeQuantity(key, raw, savedText, unit)
                  }
                  onApplyChanges={(changes) => this.applyCellChanges(changes)}
                />
              )}
              {state.tab === "supplies" && (
                <CostsSuppliesSheet
                  items={filteredSupplies}
                  usages={calculation.supplies}
                  projected={projected}
                  dirtyInfo={dirtyInfo}
                  presence={presence}
                  focusedCell={state.focusedCell}
                  canEdit={canEdit}
                  currency={currency}
                  currencySymbol={currencySymbol}
                  digits={digits}
                  selectedItemId={state.selectedSupplyItemId ?? null}
                  onFocusCell={(key, raw, input) =>
                    this.focusCell(key, raw, input)
                  }
                  onBlurCell={(key) => this.blurCell(key)}
                  onUpdateSupplyField={(item, cur, key, raw, patch) =>
                    this.updateSupplyField(item, cur, key, raw, patch)
                  }
                  onInspectSupplyLots={(itemId) =>
                    this.setState({
                      ...state,
                      selectedSupplyItemId: itemId,
                      lotsOpen: true,
                    })
                  }
                />
              )}
            </div>

            <div className="costs-bottom-bar">
              <nav className="costs-bottom-links" aria-label={words.related}>
                <Link
                  to={recordHref(
                    this.props.recipesHref,
                    "recipe",
                    selectedProduct?.recipeId,
                  )}
                >
                  <span>
                    {
                      workspacePageText("recipes", this.props.language)
                        .navigationLabel
                    }
                  </span>
                  <ArrowUpRight size={12} aria-hidden="true" />
                </Link>
                <Link to={this.props.productsHref}>
                  <span>
                    {
                      workspacePageText("products", this.props.language)
                        .navigationLabel
                    }
                  </span>
                  <ArrowUpRight size={12} aria-hidden="true" />
                </Link>
                <Link
                  to={recordHref(
                    this.props.suppliesHref,
                    "inventoryItem",
                    state.tab === "supplies"
                      ? state.selectedSupplyItemId
                      : null,
                  )}
                >
                  <span>
                    {
                      workspacePageText("inventory", this.props.language)
                        .navigationLabel
                    }
                  </span>
                  <ArrowUpRight size={12} aria-hidden="true" />
                </Link>
              </nav>
            </div>
          </div>

          <CostsBomDrawer
            open={showDrawer}
            organisationId={this.props.organisationId}
            product={selectedProduct}
            recipe={selectedRecipe}
            actualsRow={selectedActualsRow}
            options={
              selectedProduct === null
                ? []
                : calculateProductOptions(
                    state.overview.options,
                    selectedProduct.productId,
                    calculation,
                  )
            }
            recipesHref={recordHref(
              this.props.recipesHref,
              "recipe",
              selectedProduct?.recipeId,
            )}
            onClose={() => this.setState({ ...state, bomOpen: false })}
            onInspectSupply={(itemId) => this.inspectSupplyFromBom(itemId)}
          />

          <CostsLotsDrawer
            products={state.overview.products}
            dailyUnitsByProduct={
              new Map(
                calculation.products.map((product) => [
                  product.productId,
                  product.dailyTargetUnits,
                ]),
              )
            }
            open={showLotsDrawer}
            item={selectedSupplyItem}
            usage={selectedSupplyUsage}
            lots={selectedSupplyLots}
            projected={projected}
            dirtyLots={dirtyInfo.dirtyLots}
            presence={presence}
            participants={state.sheetView.participants}
            focusedCell={state.focusedCell}
            canEdit={canEdit}
            currency={currency}
            currencySymbol={currencySymbol}
            stockHref={recordHref(
              this.props.suppliesHref,
              "inventoryItem",
              selectedSupplyItem?.id,
            )}
            organisationId={this.props.organisationId}
            onMarketIndicatorChanged={() => this.load()}
            onClose={() => this.setState({ ...state, lotsOpen: false })}
            onFocusCell={(key, raw, input) => this.focusCell(key, raw, input)}
            onBlurCell={(key) => this.blurCell(key)}
            onUpdateLotField={(lot, cellKey, raw, patch) =>
              this.updateLotField(lot, currency, cellKey, raw, patch)
            }
            onUpdateSupplyField={(item, cur, cellKey, raw, patch) =>
              this.updateSupplyField(item, cur, cellKey, raw, patch)
            }
            onSelectProduct={(productId) =>
              this.selectProductFromSupplyDrawer(productId)
            }
          />
        </div>
      </div>
    );
  }

  private renderFormulaBarForProduct(
    selectedProduct: CalculatedProductMargin,
    filteredProducts: readonly CalculatedProductMargin[],
    calculation: ReturnType<typeof calculateBakeryCostsAndMargins>,
    projected: ProjectedCostsSheet,
    canEdit: boolean,
  ): React.ReactNode {
    const state = this.state;
    if (state.kind !== "ready") return null;
    const filteredIdx = filteredProducts.findIndex(
      (row) => row.productId === selectedProduct.productId,
    );
    const allIdx = calculation.products.findIndex(
      (row) => row.productId === selectedProduct.productId,
    );
    const rowIndex = filteredIdx >= 0 ? filteredIdx : Math.max(0, allIdx);
    const activeRows =
      filteredIdx >= 0 ? filteredProducts : calculation.products;
    const column = state.activeFormulaColumn;
    const cellKey = selectionKeyForProductColumn(
      selectedProduct.productId,
      column,
    );
    const fxBarKey =
      column === "taxFee"
        ? cellKey
        : productFormulaCellKey(selectedProduct.productId, column);
    const isEditing =
      column !== "taxFee" &&
      (state.focusedCell?.cellKey === fxBarKey ||
        (state.focusedCell?.cellKey === cellKey &&
          state.focusedCell.raw !== state.focusedCell.seed));
    const draftValue = isEditing ? (state.focusedCell?.raw ?? "") : "";
    const { fmtMoney } = sheetMoney(calculation.summary.currency);

    return (
      <CostsFormulaBar
        row={selectedProduct}
        rowNumber1Based={rowIndex + 1}
        allRows={activeRows}
        column={column}
        assumptions={projected.assumptions}
        draftValue={draftValue}
        isEditing={isEditing}
        canEdit={canEdit}
        formatMoney={fmtMoney}
        onFocusBar={(seed) => {
          this.beginFocusSession(fxBarKey);
          this.setState((prev) =>
            prev.kind === "ready"
              ? {
                  ...prev,
                  focusedCell: { cellKey: fxBarKey, raw: seed, seed },
                }
              : prev,
          );
          this.sheetClient?.select(state.tab, cellKey);
        }}
        onChangeDraft={(next) => {
          if (this.state.kind === "ready" && this.state.focusedCell === null) {
            this.beginFocusSession(fxBarKey);
          }
          this.setState((prev) => {
            if (prev.kind !== "ready") return prev;
            const activeKey =
              prev.focusedCell?.cellKey === cellKey ? cellKey : fxBarKey;
            const prevSeed =
              prev.focusedCell?.seed ?? (next === "" ? "\0" : "");
            return {
              ...prev,
              focusedCell: { cellKey: activeKey, raw: next, seed: prevSeed },
              pendingSaveKey: null,
            };
          });
        }}
        onCommit={(raw) => {
          if (column === "taxFee") return;
          this.commitProductCell(
            projected,
            activeRows,
            selectedProduct,
            rowIndex,
            column,
            raw,
          );
        }}
        onCancel={() => {
          this.clearFocusSession();
          this.setState((prev) =>
            prev.kind === "ready" ? { ...prev, focusedCell: null } : prev,
          );
          this.sheetClient?.select(state.tab, null);
        }}
        onResetColumn={() => {
          if (column === "taxFee") return;
          this.commitProductCell(
            projected,
            activeRows,
            selectedProduct,
            rowIndex,
            column,
            "",
          );
        }}
        onOpenBom={() =>
          this.setState({
            ...state,
            selectedProductId: selectedProduct.productId,
            bomOpen: true,
          })
        }
      />
    );
  }

  private renderEditableMarginCell(
    opts: Readonly<{
      row: CalculatedProductMargin;
      rowIndex: number;
      allRows: readonly CalculatedProductMargin[];
      projected: ProjectedCostsSheet;
      dirtyInfo: DirtyInspection;
      presence: CostsPresenceIndex;
      canEdit: boolean;
      column: CostFormulaColumn;
      ariaLabel: string;
      prefix?: string;
      suffix?: string;
      narrow?: boolean;
      compact?: boolean;
      toneClass?: string;
      tooltip?: string;
      leadAdornment?: React.ReactNode;
    }>,
  ): React.ReactNode {
    const state = this.state;
    if (state.kind !== "ready") return null;
    const {
      row,
      rowIndex,
      allRows,
      projected,
      dirtyInfo,
      presence,
      canEdit,
      column,
      ariaLabel,
      prefix,
      suffix,
      narrow,
      compact,
      toneClass,
      tooltip,
      leadAdornment,
    } = opts;
    const cellKey = selectionKeyForProductColumn(row.productId, column);
    const peers = presence.peersByCell.get(cellKey);
    const formatted = formattedCellDisplayValue(row, column);
    const editSeed = rawCellEditSeed(row, column);
    const currentVal = cellValue(state.focusedCell, cellKey, formatted);
    const isTypingFormula = isFormulaExpression(currentVal);
    const hasCustomFx = row.activeFormulas[column] !== undefined;
    const isOverridden = isColumnOverridden(
      row,
      column,
      dirtyInfo.dirtySpoilProducts.has(row.productId),
      dirtyInfo.dirtyPriceProducts.has(row.productId),
      dirtyInfo.dirtyUnitProducts.has(row.productId),
    );
    const isDirty =
      (column === "units" && dirtyInfo.dirtyUnitProducts.has(row.productId)) ||
      (column === "spoil" && dirtyInfo.dirtySpoilProducts.has(row.productId)) ||
      (column === "price" && dirtyInfo.dirtyPriceProducts.has(row.productId)) ||
      (column === "cogs" && dirtyInfo.dirtyCogsProducts.has(row.productId)) ||
      (column === "waste" && dirtyInfo.dirtyWasteProducts.has(row.productId)) ||
      dirtyInfo.dirtyFormulaCellKeys.has(`${row.productId}:${column}`);
    const isActiveBarTarget =
      state.selectedProductId === row.productId &&
      state.activeFormulaColumn === column;

    const titleText = hasCustomFx
      ? this.text.page.formulaTip(row.activeFormulas[column] ?? "", tooltip)
      : tooltip;

    return (
      <div
        className={`sheet-cell${compact ? " is-compact" : ""}${peers?.length ? " has-peer" : ""}${hasCustomFx ? " has-formula" : ""}${isOverridden ? " is-overridden" : ""}${isActiveBarTarget ? " is-target" : ""}`}
        style={sheetPeerCellStyle(peers)}
        data-sheet-key={cellKey}
        title={titleText}
        onMouseDown={handleSheetCellMouseDown}
      >
        <SheetCellPeerTag peers={peers} below={rowIndex === 0} />
        {leadAdornment}
        {isDirty ? (
          <span className="costs-dirty-dot" aria-hidden="true" />
        ) : hasCustomFx ? (
          <span className="costs-fx-dot" aria-hidden="true">
            fx
          </span>
        ) : null}
        {prefix !== undefined && !isTypingFormula && (
          <span className="costs-cell-affix">{prefix}</span>
        )}
        <input
          type="text"
          inputMode="decimal"
          className={`costs-cell-input${narrow && !isTypingFormula ? " is-narrow" : ""}${toneClass ? ` ${toneClass}` : ""}`}
          disabled={!canEdit}
          data-sheet-row={rowIndex}
          data-sheet-col={column}
          aria-label={ariaLabel}
          value={currentVal}
          onFocus={(event) =>
            this.focusCell(cellKey, editSeed, event.currentTarget)
          }
          onBlur={() =>
            this.blurCell(cellKey, () =>
              this.commitProductCell(projected, allRows, row, rowIndex, column),
            )
          }
          onChange={(event) =>
            this.handleProductCellChange(
              projected,
              allRows,
              row,
              rowIndex,
              column,
              event.currentTarget.value,
            )
          }
          onKeyDown={(event) =>
            handleSheetKeyDown(event, rowIndex, column, () =>
              this.commitProductCell(projected, allRows, row, rowIndex, column),
            )
          }
        />
        {suffix !== undefined && !isTypingFormula && (
          <span className="costs-cell-affix">{suffix}</span>
        )}
      </div>
    );
  }

  private renderMarginsSheet(sheet: MenuSheet): React.ReactNode {
    const state = this.state;
    if (state.kind !== "ready") return null;
    const { rows, projected, dirtyInfo, presence, canEdit } = sheet;
    const sym = formatCurrencySymbol(sheet.calculation.summary.currency);
    const { fmtMoney, fmtSignedMoney } = sheetMoney(
      sheet.calculation.summary.currency,
    );
    const text = this.text;
    const words = text.page;
    const cell = words.cell;

    const actions: readonly CrmRowAction<CalculatedProductMargin>[] = [
      {
        id: "bom",
        label: text.inspectBom,
        onSelect: (row) =>
          this.setState({
            ...state,
            selectedProductId: row.productId,
            bomOpen:
              state.selectedProductId === row.productId ? !state.bomOpen : true,
          }),
      },
    ];

    const columns: readonly CrmColumn<CalculatedProductMargin>[] = [
      {
        id: "product",
        label: text.column.product,
        kind: "text",
        width: 248,
        minWidth: 196,
        value: (row) => row.productTitle,
        render: (row) => {
          const runSub =
            row.fulfillmentKind === "stocked"
              ? words.runs(
                  row.batchYield,
                  row.batchesPerDay,
                  Math.round(row.producedUnits),
                )
              : words.prepToOrder(row.dailyTargetUnits);
          const meta =
            runSub +
            (row.missingCostItemIds.length > 0
              ? words.unpricedCount(row.missingCostItemIds.length)
              : "");
          return (
            <div
              className="costs-product-cell"
              onClick={(event) => {
                event.stopPropagation();
                this.setState({
                  ...state,
                  selectedProductId: row.productId,
                  bomOpen:
                    state.selectedProductId === row.productId
                      ? !state.bomOpen
                      : true,
                });
              }}
            >
              <ProductThumb title={row.productTitle} imageUrl={row.imageUrl} />
              <div className="costs-product-meta">
                <span className="costs-product-title">{row.productTitle}</span>
                <span className="costs-product-sub">{meta}</span>
              </div>
            </div>
          );
        },
      },
      {
        id: "units",
        label: text.column.units,
        kind: "number",
        width: 92,
        minWidth: 78,
        value: (row) => row.dailyTargetUnits,
        render: (row, rowIndex) =>
          this.renderEditableMarginCell({
            row,
            rowIndex,
            allRows: rows,
            projected,
            dirtyInfo,
            presence,
            canEdit,
            column: "units",
            ariaLabel: cell.units(row.productTitle),
            narrow: true,
          }),
      },
      {
        id: "spoil",
        label: text.column.spoil,
        kind: "number",
        width: 88,
        minWidth: 74,
        value: (row) =>
          row.fulfillmentKind === "stocked"
            ? Number(row.effectiveSpoilagePct.toFixed(1))
            : null,
        format: (val) => `${val.toFixed(1)}%`,
        render: (row, rowIndex) => {
          if (row.fulfillmentKind !== "stocked") {
            const cellKey = selectionKeyForProductColumn(
              row.productId,
              "spoil",
            );
            const peers = presence.peersByCell.get(cellKey);
            const isActiveBarTarget =
              state.selectedProductId === row.productId &&
              state.activeFormulaColumn === "spoil";
            return (
              <div
                className={`sheet-cell is-readonly${peers?.length ? " has-peer" : ""}${isActiveBarTarget ? " is-target" : ""}`}
                style={sheetPeerCellStyle(peers)}
                data-sheet-key={cellKey}
                tabIndex={0}
                data-sheet-row={rowIndex}
                data-sheet-col="spoil"
                aria-label={cell.spoilToOrder(row.productTitle)}
                onFocus={() => this.focusCell(cellKey, "0")}
                onBlur={() => this.blurCell(cellKey)}
                onKeyDown={(event) =>
                  handleSheetKeyDown(event, rowIndex, "spoil")
                }
              >
                <SheetCellPeerTag peers={peers} below={rowIndex === 0} />
                <span className="costs-cell-muted">—</span>
              </div>
            );
          }
          return this.renderEditableMarginCell({
            row,
            rowIndex,
            allRows: rows,
            projected,
            dirtyInfo,
            presence,
            canEdit,
            column: "spoil",
            ariaLabel: cell.spoil(row.productTitle),
            suffix: "%",
            narrow: true,
          });
        },
      },
      {
        id: "price",
        label: text.column.price,
        kind: "number",
        width: 96,
        minWidth: 80,
        value: (row) => row.grossPriceMinor,
        format: fmtMoney,
        render: (row, rowIndex) =>
          this.renderEditableMarginCell({
            row,
            rowIndex,
            allRows: rows,
            projected,
            dirtyInfo,
            presence,
            canEdit,
            column: "price",
            ariaLabel: cell.price(row.productTitle),
            prefix: sym,
          }),
      },
      {
        id: "cogs",
        label: text.column.cogs,
        kind: "number",
        width: 98,
        minWidth: 82,
        value: (row) => Math.round(row.effectiveCogsUnitMinor),
        format: fmtMoney,
        render: (row, rowIndex) => {
          const isBomOpenForRow =
            state.bomOpen && state.selectedProductId === row.productId;
          return this.renderEditableMarginCell({
            row,
            rowIndex,
            allRows: rows,
            projected,
            dirtyInfo,
            presence,
            canEdit,
            column: "cogs",
            ariaLabel: cell.cogs(row.productTitle),
            prefix: sym,
            compact: row.bomLines.length > 0,
            leadAdornment:
              row.bomLines.length > 0 ? (
                <button
                  type="button"
                  className={`costs-cogs-expand-btn${
                    isBomOpenForRow ? " is-expanded" : ""
                  }`}
                  aria-expanded={isBomOpenForRow}
                  aria-label={words.inspectBomFor(row.productTitle)}
                  title={words.inspectInputs(row.bomLines.length)}
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    this.setState({
                      ...state,
                      selectedProductId: row.productId,
                      bomOpen: !isBomOpenForRow,
                    });
                  }}
                >
                  <ChevronRight size={12} aria-hidden="true" />
                </button>
              ) : undefined,
            tooltip: words.bomTip(
              formatMoneyMinor(Math.round(row.bomUnitCostMinor), row.currency),
              formatMoneyMinor(
                Math.round(row.ingredientUnitCostMinor),
                row.currency,
              ),
              formatMoneyMinor(
                Math.round(row.packagingUnitCostMinor),
                row.currency,
              ),
            ),
          });
        },
      },
      {
        id: "waste",
        label: text.column.waste,
        kind: "number",
        width: 84,
        minWidth: 70,
        value: (row) => Math.round(row.wasteAndSurplusUnitMinor),
        format: fmtMoney,
        render: (row, rowIndex) =>
          this.renderEditableMarginCell({
            row,
            rowIndex,
            allRows: rows,
            projected,
            dirtyInfo,
            presence,
            canEdit,
            column: "waste",
            ariaLabel: cell.waste(row.productTitle),
            prefix: sym,
            tooltip: words.formulaWaste(
              formatMoneyMinor(
                Math.round(row.formulaWasteUnitMinor),
                row.currency,
              ),
            ),
          }),
      },
      {
        id: "taxFee",
        label: text.column.taxFee,
        kind: "number",
        width: 84,
        minWidth: 72,
        value: (row) => Math.round(row.includedTaxMinor + row.channelFeeMinor),
        format: fmtMoney,
        render: (row, rowIndex) => {
          const cellKey = selectionKeyForProductColumn(row.productId, "taxFee");
          const peers = presence.peersByCell.get(cellKey);
          const isActiveBarTarget =
            state.selectedProductId === row.productId &&
            state.activeFormulaColumn === "taxFee";
          const formattedTaxFee = formatMoneyMinor(
            Math.round(row.includedTaxMinor + row.channelFeeMinor),
            row.currency,
          );
          return (
            <div
              className={`sheet-cell is-readonly${peers?.length ? " has-peer" : ""}${isActiveBarTarget ? " is-target" : ""}`}
              style={sheetPeerCellStyle(peers)}
              data-sheet-key={cellKey}
              tabIndex={0}
              data-sheet-row={rowIndex}
              data-sheet-col="taxFee"
              aria-label={cell.taxFee(row.productTitle, formattedTaxFee)}
              title={words.taxFeeTip(
                formatMoneyMinor(
                  Math.round(row.includedTaxMinor),
                  row.currency,
                ),
                formatMoneyMinor(Math.round(row.channelFeeMinor), row.currency),
              )}
              onFocus={() => this.focusCell(cellKey, formattedTaxFee)}
              onBlur={() => this.blurCell(cellKey)}
              onKeyDown={(event) =>
                handleSheetKeyDown(event, rowIndex, "taxFee")
              }
            >
              <SheetCellPeerTag peers={peers} below={rowIndex === 0} />
              <span className="costs-cell-muted">{formattedTaxFee}</span>
            </div>
          );
        },
      },
      {
        id: "unitNet",
        label: text.column.unitNet,
        kind: "number",
        width: 92,
        minWidth: 78,
        value: (row) => Math.round(row.netContributionUnitMinor),
        format: fmtSignedMoney,
        render: (row, rowIndex) =>
          this.renderEditableMarginCell({
            row,
            rowIndex,
            allRows: rows,
            projected,
            dirtyInfo,
            presence,
            canEdit,
            column: "unitNet",
            ariaLabel: cell.unitNet(row.productTitle),
            prefix: sym,
            tooltip: words.unitNetTip,
          }),
      },
      {
        id: "margin",
        label: text.column.margin,
        kind: "number",
        width: 124,
        minWidth: 106,
        value: (row) => Number(row.netMarginPct.toFixed(1)),
        format: (val) => `${val.toFixed(1)}%`,
        render: (row, rowIndex) => {
          const pct = row.netMarginPct;
          const barColor =
            pct >= 40
              ? "var(--pantry-state-ok-line)"
              : pct >= 32
                ? "var(--pantry-state-warn-line)"
                : "var(--pantry-state-bad-line)";
          const barWidth = `${Math.min(100, Math.max(10, pct * 1.65)).toFixed(0)}%`;
          return this.renderEditableMarginCell({
            row,
            rowIndex,
            allRows: rows,
            projected,
            dirtyInfo,
            presence,
            canEdit,
            column: "margin",
            ariaLabel: cell.margin(row.productTitle),
            suffix: "%",
            narrow: true,
            compact: true,
            leadAdornment: (
              <span className="costs-margin-track" aria-hidden="true">
                <span
                  className="costs-margin-fill"
                  style={{ width: barWidth, backgroundColor: barColor }}
                />
              </span>
            ),
            tooltip: words.marginTip,
          });
        },
      },
      {
        id: "netDay",
        label: text.column.netDay,
        kind: "number",
        width: 106,
        minWidth: 90,
        value: (row) => Math.round(row.dailyNetContributionMinor),
        format: fmtSignedMoney,
        render: (row, rowIndex) =>
          this.renderEditableMarginCell({
            row,
            rowIndex,
            allRows: rows,
            projected,
            dirtyInfo,
            presence,
            canEdit,
            column: "netDay",
            ariaLabel: cell.netDay(row.productTitle),
            prefix: sym,
            toneClass:
              row.dailyNetContributionMinor >= 0
                ? "costs-val-pos"
                : "costs-val-neg",
            tooltip: words.netDayTip,
          }),
      },
    ];

    return (
      <SheetGrid
        key="margins"
        className="costs-crm-sheet"
        label={words.marginsSheet}
        rows={rows}
        columns={columns}
        rowId={(row) => row.variantId}
        rowLabel={(row) => row.productTitle}
        rowSurfaceTarget={(row) => `row:${row.productId}`}
        isRowActive={(row) =>
          state.selectedProductId === row.productId ||
          (rows.every((r) => r.productId !== state.selectedProductId) &&
            rows[0]?.productId === row.productId)
        }
        onRowClick={(row) =>
          this.setState({ ...state, selectedProductId: row.productId })
        }
        actions={actions}
        initialPinned={["product"]}
        initialCalculations={{
          units: "sum",
          price: "average",
          cogs: "average",
          unitNet: "average",
          margin: "average",
          netDay: "sum",
        }}
        emptyTitle={words.noProducts}
        emptyDescription={words.noProductsHint}
      />
    );
  }

  private renderWeeklySheet(sheet: MenuSheet): React.ReactNode {
    const state = this.state;
    if (state.kind !== "ready") return null;
    const { rows, projected, presence, canEdit } = sheet;
    const { currency } = sheet.calculation.summary;
    const { fmtMoney, fmtSignedMoney } = sheetMoney(currency);
    const text = this.text;
    const words = text.page;
    const cell = words.cell;

    const dayColumns: readonly CrmColumn<CalculatedProductMargin>[] =
      words.weekdays.map((day, dayIdx) => ({
        id: `day_${dayIdx}`,
        label: day,
        kind: "number",
        width: 72,
        minWidth: 62,
        value: (row) => row.weekUnits[dayIdx] ?? 0,
        render: (row, rowIndex) => {
          const dayKey = productDayCellKey(row.productId, dayIdx);
          const dayPeers = presence.peersByCell.get(dayKey);
          const dayFormatted = String(row.weekUnits[dayIdx] ?? 0);
          return (
            <div
              className={`sheet-cell is-compact${dayPeers?.length ? " has-peer" : ""}`}
              style={sheetPeerCellStyle(dayPeers)}
              data-sheet-key={dayKey}
              onMouseDown={handleSheetCellMouseDown}
            >
              <SheetCellPeerTag peers={dayPeers} below={rowIndex === 0} />
              <input
                type="number"
                className="costs-cell-input is-day"
                min={0}
                step={1}
                disabled={!canEdit}
                data-sheet-row={rowIndex}
                data-sheet-col={`day_${dayIdx}`}
                aria-label={cell.day(row.productTitle, day)}
                value={cellValue(state.focusedCell, dayKey, dayFormatted)}
                onFocus={(e) =>
                  this.focusCell(dayKey, dayFormatted, e.currentTarget)
                }
                onBlur={() => this.blurCell(dayKey)}
                onChange={(event) =>
                  this.updateWeekDayUnits(
                    projected,
                    row.productId,
                    dayIdx,
                    event.currentTarget.value,
                  )
                }
                onKeyDown={(event) =>
                  handleSheetKeyDown(event, rowIndex, `day_${dayIdx}`)
                }
              />
            </div>
          );
        },
      }));

    const columns: readonly CrmColumn<CalculatedProductMargin>[] = [
      {
        id: "product",
        label: text.column.product,
        kind: "text",
        width: 214,
        minWidth: 184,
        value: (row) => row.productTitle,
        render: (row) => {
          const sub =
            row.fulfillmentKind === "stocked"
              ? words.weeklyRuns(row.batchYield, row.sevenDayBatches)
              : words.toOrder(sectionName(row.productType, text));
          return (
            <div className="costs-product-cell">
              <ProductThumb title={row.productTitle} imageUrl={row.imageUrl} />
              <div className="costs-product-meta">
                <span className="costs-product-title">{row.productTitle}</span>
                <span className="costs-product-sub">{sub}</span>
              </div>
            </div>
          );
        },
      },
      ...dayColumns,
      {
        id: "sevenDayUnits",
        label: words.sevenDayUnits,
        kind: "number",
        width: 84,
        minWidth: 72,
        value: (row) => row.sevenDayUnits,
        render: (row, rowIndex) => (
          <div
            className="sheet-cell is-readonly"
            tabIndex={0}
            data-sheet-row={rowIndex}
            data-sheet-col="sevenDayUnits"
            aria-label={cell.sevenDayUnits(row.productTitle)}
            onKeyDown={(event) =>
              handleSheetKeyDown(event, rowIndex, "sevenDayUnits")
            }
          >
            <span>{row.sevenDayUnits.toLocaleString("en-US")}</span>
          </div>
        ),
      },
      {
        id: "avgDay",
        label: words.avgDay,
        kind: "number",
        width: 74,
        minWidth: 64,
        value: (row) => Number((row.sevenDayUnits / 7).toFixed(1)),
        format: (val) => val.toFixed(1),
        render: (row, rowIndex) => (
          <div
            className="sheet-cell is-readonly"
            tabIndex={0}
            data-sheet-row={rowIndex}
            data-sheet-col="avgDay"
            aria-label={cell.avgDay(row.productTitle)}
            onKeyDown={(event) => handleSheetKeyDown(event, rowIndex, "avgDay")}
          >
            <span className="costs-cell-muted">
              {(row.sevenDayUnits / 7).toFixed(1)}
            </span>
          </div>
        ),
      },
      {
        id: "sevenDayGross",
        label: words.sevenDayRevenue,
        kind: "number",
        width: 98,
        minWidth: 84,
        value: (row) => Math.round(row.sevenDayGrossRevenueMinor),
        format: fmtMoney,
        render: (row, rowIndex) => (
          <div
            className="sheet-cell is-readonly"
            tabIndex={0}
            data-sheet-row={rowIndex}
            data-sheet-col="sevenDayGross"
            aria-label={cell.sevenDayRevenue(row.productTitle)}
            onKeyDown={(event) =>
              handleSheetKeyDown(event, rowIndex, "sevenDayGross")
            }
          >
            <span className="costs-cell-muted">
              {formatMoneyMinor(
                Math.round(row.sevenDayGrossRevenueMinor),
                currency,
              )}
            </span>
          </div>
        ),
      },
      {
        id: "sevenDayContrib",
        label: words.sevenDayContrib,
        kind: "number",
        width: 102,
        minWidth: 88,
        value: (row) => Math.round(row.sevenDayNetContributionMinor),
        format: fmtSignedMoney,
        render: (row, rowIndex) => (
          <div
            className="sheet-cell is-readonly"
            tabIndex={0}
            data-sheet-row={rowIndex}
            data-sheet-col="sevenDayContrib"
            aria-label={cell.sevenDayContrib(row.productTitle)}
            onKeyDown={(event) =>
              handleSheetKeyDown(event, rowIndex, "sevenDayContrib")
            }
          >
            <span
              className={
                row.sevenDayNetContributionMinor >= 0
                  ? "costs-val-pos"
                  : "costs-val-neg"
              }
            >
              {formatSignedMoneyMinor(
                Math.round(row.sevenDayNetContributionMinor),
                currency,
              )}
            </span>
          </div>
        ),
      },
    ];

    return (
      <SheetGrid
        key="weekly"
        className="costs-crm-sheet"
        label={words.weeklySheet}
        rows={rows}
        columns={columns}
        rowId={(row) => row.variantId}
        rowLabel={(row) => row.productTitle}
        rowSurfaceTarget={(row) => `row:${row.productId}`}
        isRowActive={(row) =>
          state.bomOpen &&
          (state.selectedProductId === row.productId ||
            (rows.every((r) => r.productId !== state.selectedProductId) &&
              rows[0]?.productId === row.productId))
        }
        onRowClick={(row) =>
          this.setState({ ...state, selectedProductId: row.productId })
        }
        initialPinned={["product"]}
        initialCalculations={{
          day_0: "sum",
          day_1: "sum",
          day_2: "sum",
          day_3: "sum",
          day_4: "sum",
          day_5: "sum",
          day_6: "sum",
          sevenDayUnits: "sum",
          avgDay: "sum",
          sevenDayGross: "sum",
          sevenDayContrib: "sum",
        }}
        emptyTitle={words.noProducts}
        emptyDescription={words.noProductsHint}
      />
    );
  }

  private handleVarianceDriverSelect(driver: PlanVsActualVarianceDriver): void {
    const state = this.state;
    if (state.kind !== "ready") return;
    if (driver.inventoryItemId !== null) {
      this.inspectSupplyFromBom(driver.inventoryItemId);
      return;
    }
    if (driver.productId !== null) {
      this.setState({
        ...state,
        sectionFilter: "all",
        search: "",
        selectedProductId: driver.productId,
      });
    }
  }
}

function cellValue(
  focused: FocusedCell | null,
  cellKey: string,
  formatted: string,
): string {
  return focused?.cellKey === cellKey ? focused.raw : formatted;
}

function hasNonMetaDraftCells(
  cells: Readonly<Record<string, string>>,
): boolean {
  for (const key of Object.keys(cells)) {
    if (key !== "meta:savedAt") return true;
  }
  return false;
}

function parseNonNegativeInteger(raw: string): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100_000, Math.round(num)));
}

/** The money of a sheet cell, rounded to a whole minor unit. */
function sheetMoney(currency: string): Readonly<{
  fmtMoney: (minor: number) => string;
  fmtSignedMoney: (minor: number) => string;
}> {
  return {
    fmtMoney: (minor) => formatMoneyMinor(Math.round(minor), currency),
    fmtSignedMoney: (minor) => formatSignedMoneyMinor(minor, currency),
  };
}

function formatCurrencySymbol(currency: string): string {
  if (currency === "JPY") return "¥";
  if (currency === "USD") return "$";
  if (currency === "EUR") return "€";
  return currency;
}

function distinctProductTypes(overview: CostsOverview): readonly string[] {
  const seen = new Set<string>();
  for (const product of overview.products) {
    if (product.productType.length > 0) seen.add(product.productType);
  }
  return [...seen];
}
