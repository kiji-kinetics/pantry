import React from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronRight,
  Clock,
  TrendingUp,
} from "lucide-react";
import type {
  ActualsWindowDays,
  BakeryPlanVsActualsCalculation,
  PlanVsActualVarianceDriver,
  ProductPlanVsActualRow,
} from "@kiji-kinetics/kitchen-control-api";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import {
  type CrmColumn,
  type CrmRowAction,
  handleSheetKeyDown,
  Select,
  SheetGrid,
} from "@kiji-kinetics/ui/index";
import {
  SheetCellPeerTag,
  sheetPeerCellStyle,
  type CostsPresenceIndex,
} from "./costs-presence";
import { ProductThumb } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { sectionName } from "./api";
import { COSTS_MESSAGES } from "./costs-messages";

const ACTUALS_WINDOWS = ["7", "30"] as const;

export function CostsActualsKpiStrip(
  props: Readonly<{
    actuals: BakeryPlanVsActualsCalculation;
  }>,
): React.ReactNode {
  const { summary } = props.actuals;
  const { currency, windowDays } = summary;
  const text = useMessages(COSTS_MESSAGES);
  const words = text.actuals;
  const fmtMoney = (minor: number) =>
    formatMoneyMinor(Math.round(minor), currency);
  const fmtSigned = (minor: number) =>
    minor > 0
      ? `+${fmtMoney(minor)}`
      : minor < 0
        ? `−${fmtMoney(Math.abs(minor))}`
        : fmtMoney(0);

  const hasOrders = summary.orderCount > 0;
  const salesPillClass =
    summary.salesDeltaPct === null
      ? "is-neutral"
      : summary.salesDeltaPct >= 0
        ? "is-pos"
        : "is-neg";

  const cogsExcess = summary.cogsDeltaMinor;
  const cogsPillClass =
    Math.abs(cogsExcess) < 50
      ? "is-neutral"
      : cogsExcess > 0
        ? "is-neg"
        : "is-pos";

  const wasteExcess = summary.wasteDeltaMinor;
  const wastePillClass =
    Math.abs(wasteExcess) < 50
      ? "is-neutral"
      : wasteExcess > 0
        ? "is-neg"
        : "is-pos";

  const profitDelta = summary.operatingProfitDeltaMinor;
  const profitPillClass =
    Math.abs(profitDelta) < 50
      ? "is-neutral"
      : profitDelta > 0
        ? "is-pos"
        : "is-neg";

  return (
    <div
      className="costs-kpi-strip costs-actuals-kpi-strip"
      role="region"
      aria-label={words.summary(windowDays)}
    >
      <div className="costs-kpi-cell">
        <span className="costs-kpi-label">{words.netSales(windowDays)}</span>
        <span className="costs-kpi-value">
          {hasOrders ? fmtMoney(summary.actualNetSalesMinor) : "—"}
        </span>
        <span className="costs-kpi-sub">
          <span className={`costs-actuals-pill ${salesPillClass}`}>
            {hasOrders && summary.salesDeltaPct !== null
              ? `${summary.salesDeltaPct >= 0 ? "+" : "−"}${Math.abs(summary.salesDeltaPct).toFixed(1)}%`
              : words.orders(summary.orderCount)}
          </span>
          <span>
            {hasOrders
              ? words.vsPlanOrders(
                  fmtMoney(summary.plannedGrossSalesMinor),
                  summary.posOrderCount,
                  summary.onlineOrderCount,
                )
              : text.plan(fmtMoney(summary.plannedGrossSalesMinor))}
          </span>
        </span>
      </div>

      <div className="costs-kpi-cell">
        <span className="costs-kpi-label">{words.realizedCogs}</span>
        <span className="costs-kpi-value">
          {fmtMoney(summary.actualCogsMinor)}
        </span>
        <span className="costs-kpi-sub">
          <span className={`costs-actuals-pill ${cogsPillClass}`}>
            {Math.abs(cogsExcess) < 50 ? words.onPlan : fmtSigned(-cogsExcess)}
          </span>
          <span>
            {summary.actualCogsPctOfSales !== null
              ? words.pctVs(
                  summary.actualCogsPctOfSales.toFixed(1),
                  summary.plannedCogsPctOfSales.toFixed(1),
                )
              : text.plan(fmtMoney(summary.plannedCogsMinor))}
          </span>
        </span>
      </div>

      <div className="costs-kpi-cell">
        <span className="costs-kpi-label">{words.realizedWaste}</span>
        <span className="costs-kpi-value">
          {fmtMoney(summary.actualWasteMinor)}
        </span>
        <span className="costs-kpi-sub">
          <span className={`costs-actuals-pill ${wastePillClass}`}>
            {Math.abs(wasteExcess) < 50
              ? words.onPlan
              : fmtSigned(-wasteExcess)}
          </span>
          <span>
            {summary.actualWastePctOfSales !== null
              ? words.pctVs(
                  summary.actualWastePctOfSales.toFixed(1),
                  summary.plannedWastePctOfSales.toFixed(1),
                )
              : text.plan(fmtMoney(summary.plannedWasteMinor))}
          </span>
        </span>
      </div>

      <div className="costs-kpi-cell">
        <span className="costs-kpi-label">{words.fixedCosts(windowDays)}</span>
        <span className="costs-kpi-value">
          {fmtMoney(summary.actualFixedCostMinor)}
        </span>
        <span className="costs-kpi-sub">
          <span className="costs-actuals-pill is-neutral">
            {summary.payableCount > 0
              ? words.bills(summary.payableCount)
              : words.onPlan}
          </span>
          <span>
            {summary.payableCount > 0
              ? words.payables(
                  fmtMoney(summary.settledPayablesMinor),
                  fmtMoney(summary.openPayablesMinor),
                )
              : hasOrders && summary.actualNetSalesMinor > 0
                ? words.ofSales(
                    (
                      (summary.actualFixedCostMinor /
                        summary.actualNetSalesMinor) *
                      100
                    ).toFixed(1),
                  )
                : words.dailyTimes(windowDays)}
          </span>
        </span>
      </div>

      <div className="costs-kpi-cell">
        <span className="costs-kpi-label">
          {words.realizedProfit(windowDays)}
        </span>
        <span
          className={`costs-kpi-value ${
            summary.actualOperatingProfitMinor < 0 ? "costs-val-neg" : ""
          }`}
        >
          {fmtSigned(summary.actualOperatingProfitMinor).replace(/^\+/u, "")}
        </span>
        <span className="costs-kpi-sub">
          <span className={`costs-actuals-pill ${profitPillClass}`}>
            {Math.abs(profitDelta) < 50 ? words.onPlan : fmtSigned(profitDelta)}
          </span>
          <span>
            {summary.actualOperatingMarginPct !== null
              ? words.pctVs(
                  summary.actualOperatingMarginPct.toFixed(1),
                  summary.plannedOperatingMarginPct.toFixed(1),
                )
              : words.vsPlan(fmtMoney(summary.plannedOperatingProfitMinor))}
          </span>
        </span>
      </div>
    </div>
  );
}

export function CostsMarginBridgeBar(
  props: Readonly<{
    actuals: BakeryPlanVsActualsCalculation;
    windowDays: ActualsWindowDays;
    onChangeWindowDays: (windowDays: ActualsWindowDays) => void;
    onSelectDriver: (driver: PlanVsActualVarianceDriver) => void;
  }>,
): React.ReactNode {
  const { actuals, windowDays } = props;
  const { summary, drivers } = actuals;
  const words = useMessages(COSTS_MESSAGES).actuals;
  const windowItems = ACTUALS_WINDOWS.map((value) => ({
    value,
    label: words.window[value],
  }));
  const fmtSigned = (minor: number) => {
    const rounded = Math.round(minor);
    if (rounded < 0) {
      return `−${formatMoneyMinor(Math.abs(rounded), summary.currency)}`;
    }
    if (rounded > 0) {
      return `+${formatMoneyMinor(rounded, summary.currency)}`;
    }
    return formatMoneyMinor(0, summary.currency);
  };

  const hasLeaks = drivers.some((d) => d.profitImpactMinor < 0);
  const topChips = drivers.slice(0, 4);

  return (
    <div
      className={`costs-margin-bridge-bar${hasLeaks ? " has-leaks" : ""}`}
      role="region"
      aria-label={words.bridge}
    >
      <div className="costs-margin-bridge-main">
        <span className="costs-margin-bridge-title">
          {hasLeaks ? (
            <AlertTriangle size={14} aria-hidden="true" />
          ) : (
            <TrendingUp size={14} aria-hidden="true" />
          )}
          <strong>{words.bridgeTitle(windowDays)}</strong>
        </span>

        {topChips.length > 0 ? (
          <div className="costs-margin-bridge-chips">
            {topChips.map((driver, idx) => {
              const isNegative = driver.profitImpactMinor < 0;
              return (
                <button
                  key={driver.id}
                  type="button"
                  className={`costs-leak-chip ${isNegative ? "is-neg" : "is-pos"}`}
                  title={words.inspectDriver(driver.detail)}
                  onClick={() => props.onSelectDriver(driver)}
                >
                  <span>
                    {idx + 1}. {driver.label}
                  </span>
                  <strong>{fmtSigned(driver.profitImpactMinor)}</strong>
                  <ArrowUpRight size={11} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        ) : (
          <span className="costs-margin-bridge-empty">
            {summary.orderCount === 0 ? words.noLeaks : words.onTrack}
          </span>
        )}
      </div>

      <div className="costs-margin-bridge-controls">
        {summary.comparisonMode === "costs_and_waste_only" && (
          <span
            className="costs-margin-bridge-mode-note"
            title={words.modeTitle}
          >
            {words.modeNote}
          </span>
        )}
        <Select.Root
          name="actualsWindow"
          items={windowItems}
          value={String(windowDays)}
          onValueChange={(next) => {
            if (next === "7") props.onChangeWindowDays(7);
            else if (next === "30") props.onChangeWindowDays(30);
          }}
        >
          <Select.Trigger
            size="sm"
            className="costs-scenario-select"
            aria-label={words.windowCell}
          >
            <Clock
              size={13.5}
              className="costs-scenario-icon"
              aria-hidden="true"
            />
            <Select.Value />
          </Select.Trigger>
          <Select.Popup align="end" alignItemWithTrigger={false}>
            {windowItems.map((opt) => (
              <Select.Item key={opt.value} value={opt.value}>
                {opt.label}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
      </div>
    </div>
  );
}

export function CostsActualsSheet(
  props: Readonly<{
    actuals: BakeryPlanVsActualsCalculation;
    rows: readonly ProductPlanVsActualRow[];
    selectedProductId: string | null;
    bomOpen: boolean;
    presence: CostsPresenceIndex;
    onSelectProduct: (productId: string) => void;
    onOpenBomDrawer: (productId: string, open: boolean) => void;
    onEditOnMarginsTab: (productId: string) => void;
    onFocusCell: (cellKey: string, seed: string) => void;
    onBlurCell: (cellKey: string) => void;
  }>,
): React.ReactNode {
  const { actuals, rows, presence } = props;
  const { summary, windowDays } = actuals;
  const { currency } = summary;
  const text = useMessages(COSTS_MESSAGES);
  const words = text.actuals;
  const cell = words.cell;
  const hasOrders = summary.comparisonMode === "orders_and_costs";
  const fmtMoney = (minor: number) =>
    formatMoneyMinor(Math.round(minor), currency);

  const renderNavigableCell = (opts: {
    row: ProductPlanVsActualRow;
    rowIndex: number;
    col: string;
    ariaLabel: string;
    seed: string;
    alignStart?: boolean;
    children: React.ReactNode;
  }): React.ReactNode => {
    const cellKey = `actuals:${opts.row.productId}:${opts.col}`;
    const peers = presence.peersByCell.get(cellKey);
    return (
      <div
        className={`sheet-cell is-readonly${opts.alignStart ? " is-align-start" : ""}${peers?.length ? " has-peer" : ""}`}
        style={sheetPeerCellStyle(peers)}
        data-sheet-key={cellKey}
        tabIndex={0}
        data-sheet-row={opts.rowIndex}
        data-sheet-col={opts.col}
        aria-label={opts.ariaLabel}
        onFocus={() => {
          props.onSelectProduct(opts.row.productId);
          props.onFocusCell(cellKey, opts.seed);
        }}
        onBlur={() => props.onBlurCell(cellKey)}
        onKeyDown={(event) =>
          handleSheetKeyDown(event, opts.rowIndex, opts.col)
        }
      >
        <SheetCellPeerTag peers={peers} below={opts.rowIndex === 0} />
        {opts.children}
      </div>
    );
  };

  const columns: readonly CrmColumn<ProductPlanVsActualRow>[] = [
    {
      id: "product",
      label: words.column.product(windowDays),
      kind: "text",
      width: 248,
      minWidth: 196,
      value: (row) => row.productTitle,
      render: (row) => (
        <div className="costs-product-cell">
          <ActualsStatusOrb row={row} />
          <div className="costs-product-meta">
            <span className="costs-product-title">{row.productTitle}</span>
            <span className="costs-product-sub">
              {sectionName(row.productType, text)} · {row.primaryNote}
            </span>
          </div>
        </div>
      ),
    },
    {
      id: "plannedUnits",
      label: words.column.plannedUnits,
      kind: "number",
      width: 82,
      minWidth: 68,
      value: (row) => row.plannedUnits,
      cellProps: (row) => ({
        cellKey: `actuals:${row.productId}:plan_u`,
      }),
      render: (row, rowIndex) =>
        renderNavigableCell({
          row,
          rowIndex,
          col: "plan_u",
          ariaLabel: cell.plannedUnits(row.productTitle, windowDays),
          seed: String(row.plannedUnits),
          children: <span>{row.plannedUnits}</span>,
        }),
    },
    {
      id: "actualUnits",
      label: words.column.actualUnits,
      kind: "number",
      width: 86,
      minWidth: 72,
      value: (row) => (hasOrders ? row.actualUnitsSold : null),
      cellProps: (row) => ({
        cellKey: `actuals:${row.productId}:actual_u`,
      }),
      render: (row, rowIndex) =>
        renderNavigableCell({
          row,
          rowIndex,
          col: "actual_u",
          ariaLabel: cell.actualUnits(row.productTitle, windowDays),
          seed: hasOrders ? String(row.actualUnitsSold) : "0",
          children: hasOrders ? (
            <span
              title={words.posOnline(row.posUnitsSold, row.onlineUnitsSold)}
            >
              {row.actualUnitsSold}
            </span>
          ) : (
            <span className="costs-cell-muted">—</span>
          ),
        }),
    },
    {
      id: "volumeDelta",
      label: words.column.volumeDelta,
      kind: "number",
      width: 92,
      minWidth: 78,
      value: (row) => (hasOrders ? row.volumeDeltaUnits : null),
      cellProps: (row) => ({
        cellKey: `actuals:${row.productId}:vol_delta`,
      }),
      render: (row, rowIndex) => {
        const delta = row.volumeDeltaUnits;
        const tone =
          !hasOrders || delta === 0
            ? "costs-cell-muted"
            : delta > 0
              ? "costs-val-pos"
              : "costs-val-neg";
        const value = !hasOrders
          ? "—"
          : delta > 0
            ? words.units(`+${delta}`)
            : delta < 0
              ? words.units(`−${Math.abs(delta)}`)
              : words.units("0");
        return renderNavigableCell({
          row,
          rowIndex,
          col: "vol_delta",
          ariaLabel: cell.volume(row.productTitle),
          seed: value,
          children: <span className={tone}>{value}</span>,
        });
      },
    },
    {
      id: "theoCogs",
      label: words.column.theoCogs,
      kind: "number",
      width: 96,
      minWidth: 82,
      value: (row) => Math.round(row.theoreticalUnitCogsMinor),
      format: fmtMoney,
      cellProps: (row) => ({
        cellKey: `actuals:${row.productId}:theo_cogs`,
      }),
      render: (row, rowIndex) =>
        renderNavigableCell({
          row,
          rowIndex,
          col: "theo_cogs",
          ariaLabel: cell.theoCogs(row.productTitle),
          seed: fmtMoney(row.theoreticalUnitCogsMinor),
          children: (
            <span className="costs-cell-muted">
              {fmtMoney(row.theoreticalUnitCogsMinor)}
            </span>
          ),
        }),
    },
    {
      id: "actualCogs",
      label: words.column.actualCogs,
      kind: "number",
      width: 112,
      minWidth: 96,
      value: (row) => Math.round(row.actualUnitCogsMinor),
      format: fmtMoney,
      cellProps: (row) => ({
        cellKey: `actuals:${row.productId}:actual_cogs`,
      }),
      render: (row, rowIndex) => {
        const isBomOpenForRow =
          props.bomOpen && props.selectedProductId === row.productId;
        const hasBom = row.bomLines.length > 0;
        const cogsTone =
          row.unitCogsDeltaMinor >= 2
            ? "costs-val-warn"
            : row.unitCogsDeltaMinor <= -2
              ? "costs-val-pos"
              : "";
        return renderNavigableCell({
          row,
          rowIndex,
          col: "actual_cogs",
          ariaLabel: cell.actualCogs(row.productTitle),
          seed: fmtMoney(row.actualUnitCogsMinor),
          children: (
            <span className="costs-actuals-cogs-cell">
              {hasBom && (
                <button
                  type="button"
                  className={`costs-bom-expand-btn${isBomOpenForRow ? " is-expanded" : ""}`}
                  aria-expanded={isBomOpenForRow}
                  aria-label={words.inspectRealizedBom(row.productTitle)}
                  title={words.inspectRealizedInputs(row.bomLines.length)}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onOpenBomDrawer(row.productId, !isBomOpenForRow);
                  }}
                >
                  <ChevronRight size={13} aria-hidden="true" />
                </button>
              )}
              <span className={cogsTone}>
                {fmtMoney(row.actualUnitCogsMinor)}
              </span>
            </span>
          ),
        });
      },
    },
    {
      id: "wasteBridge",
      label: words.column.waste,
      kind: "number",
      width: 136,
      minWidth: 116,
      value: (row) => row.actualWastePct ?? row.plannedWastePct,
      cellProps: (row) => ({
        cellKey: `actuals:${row.productId}:waste`,
      }),
      render: (row, rowIndex) => {
        const planText = `${row.plannedWastePct.toFixed(1)}%`;
        if (row.actualWastePct === null) {
          return renderNavigableCell({
            row,
            rowIndex,
            col: "waste",
            ariaLabel: cell.waste(row.productTitle),
            seed: `${planText} -> -`,
            children: <span className="costs-cell-muted">{planText} → —</span>,
          });
        }
        const actText = `${row.actualWastePct.toFixed(1)}%`;
        const excess = row.actualWastePct - row.plannedWastePct;
        const tone =
          excess > 2.5
            ? "costs-val-neg"
            : excess < -1.5
              ? "costs-val-pos"
              : "costs-cell-muted";
        return renderNavigableCell({
          row,
          rowIndex,
          col: "waste",
          ariaLabel: cell.wasteVs(row.productTitle),
          seed: `${planText} -> ${actText}`,
          children: (
            <span
              className={tone}
              title={words.wasteTip(
                fmtMoney(row.plannedWasteMinor),
                fmtMoney(row.actualWasteMinor),
              )}
            >
              {planText} → {actText}
            </span>
          ),
        });
      },
    },
    {
      id: "actualMargin",
      label: words.column.margin,
      kind: "number",
      width: 138,
      minWidth: 118,
      value: (row) => row.actualMarginPct ?? row.plannedMarginPct,
      format: (v) => `${v.toFixed(1)}%`,
      cellProps: (row) => ({
        cellKey: `actuals:${row.productId}:margin`,
      }),
      render: (row, rowIndex) =>
        renderNavigableCell({
          row,
          rowIndex,
          col: "margin",
          ariaLabel: cell.margin(row.productTitle),
          seed:
            row.actualMarginPct !== null
              ? `${row.actualMarginPct.toFixed(1)}%`
              : `${row.plannedMarginPct.toFixed(1)}%`,
          children:
            row.actualMarginPct !== null ? (
              <span>
                <strong>{row.actualMarginPct.toFixed(1)}%</strong>{" "}
                <span className="costs-cell-muted">
                  {words.planShort(Math.round(row.plannedMarginPct))}
                </span>
              </span>
            ) : (
              <span className="costs-cell-muted">
                {text.plan(`${row.plannedMarginPct.toFixed(1)}%`)}
              </span>
            ),
        }),
    },
    {
      id: "profitDelta",
      label: words.column.profitDelta(windowDays),
      kind: "number",
      width: 118,
      minWidth: 98,
      value: (row) => Math.round(row.profitDeltaMinor),
      format: (minor) =>
        minor > 0
          ? `+${fmtMoney(minor)}`
          : minor < 0
            ? `−${fmtMoney(Math.abs(minor))}`
            : fmtMoney(0),
      cellProps: (row) => ({
        cellKey: `actuals:${row.productId}:profit_delta`,
      }),
      render: (row, rowIndex) => {
        const rounded = Math.round(row.profitDeltaMinor);
        const tone =
          Math.abs(rounded) < 10
            ? "costs-cell-muted"
            : rounded > 0
              ? "costs-val-pos"
              : "costs-val-neg";
        const value =
          rounded > 0
            ? `+${fmtMoney(rounded)}`
            : rounded < 0
              ? `−${fmtMoney(Math.abs(rounded))}`
              : fmtMoney(0);
        return renderNavigableCell({
          row,
          rowIndex,
          col: "profit_delta",
          ariaLabel: cell.profit(row.productTitle, windowDays),
          seed: value,
          children: <span className={tone}>{value}</span>,
        });
      },
    },
  ];

  const actions: readonly CrmRowAction<ProductPlanVsActualRow>[] = [
    {
      id: "bom_drawer",
      label: text.inspectBom,
      onSelect: (row) => props.onOpenBomDrawer(row.productId, true),
    },
    {
      id: "edit_margins",
      label: words.reprice,
      onSelect: (row) => props.onEditOnMarginsTab(row.productId),
    },
  ];

  return (
    <SheetGrid
      key={`actuals-${windowDays}`}
      className="costs-crm-sheet"
      label={words.sheet(windowDays)}
      rows={rows}
      columns={columns}
      rowId={(row) => row.productId}
      rowLabel={(row) => row.productTitle}
      rowSurfaceTarget={(row) => `row:${row.productId}`}
      isRowActive={(row) =>
        props.selectedProductId === row.productId ||
        (rows.every((r) => r.productId !== props.selectedProductId) &&
          rows[0]?.productId === row.productId)
      }
      onRowClick={(row) => props.onSelectProduct(row.productId)}
      actions={actions}
      initialPinned={["product"]}
      initialCalculations={{
        plannedUnits: "sum",
        ...(hasOrders ? { actualUnits: "sum" as const } : {}),
        theoCogs: "average",
        actualCogs: "average",
        actualMargin: "average",
        profitDelta: "sum",
      }}
      emptyTitle={words.noItems}
      emptyDescription={text.noMatchHint}
    />
  );
}

function ActualsStatusOrb(
  props: Readonly<{ row: ProductPlanVsActualRow }>,
): React.ReactNode {
  const { row } = props;
  if (row.statusTone === "leak") {
    return (
      <span
        className="costs-actuals-status-orb is-leak"
        aria-hidden="true"
        title={row.primaryNote}
      >
        !
      </span>
    );
  }
  if (row.statusTone === "watch") {
    return (
      <span
        className="costs-actuals-status-orb is-watch"
        aria-hidden="true"
        title={row.primaryNote}
      >
        !
      </span>
    );
  }
  if (row.statusTone === "surplus") {
    return (
      <span
        className="costs-actuals-status-orb is-surplus"
        aria-hidden="true"
        title={row.primaryNote}
      >
        ↑
      </span>
    );
  }
  return <ProductThumb title={row.productTitle} imageUrl={row.imageUrl} />;
}
