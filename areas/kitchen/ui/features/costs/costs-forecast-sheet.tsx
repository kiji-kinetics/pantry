import React from "react";
import { CalendarRange, Landmark, Sparkles, TrendingUp } from "lucide-react";
import type {
  Bakery12WeekForecastCalculation,
  CostForecastPlan,
  ForecastDemandCurve,
  ForecastSupplierTerms,
  ForecastWeekColumn,
} from "@kiji-kinetics/kitchen-control-api";
import {
  FORECAST_CAPEX_MINOR_CELL_KEY,
  FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY,
  FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY,
  FORECAST_OPENING_CASH_CELL_KEY,
  forecastReadonlySelectionKey,
  forecastWeekIndexCellKey,
} from "@kiji-kinetics/costs-sheet-crdt";
import {
  type CrmColumn,
  handleSheetCellMouseDown,
  handleSheetKeyDown,
  Select,
  SheetGrid,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  formatMoneyMinor,
  formatMoneyMinorCompact,
  formatSignedMoneyRounded as fmtSignedIfNegative,
} from "@kiji-kinetics/ui/formatting";
import { COSTS_MESSAGES, type CostsText } from "./costs-messages";
import { CostsSimulationOverlay } from "./costs-simulation-overlay";
import { minorToMajorString } from "./costs-sheet-draft";
import {
  SheetCellPeerTag,
  sheetPeerCellStyle,
  type CostsPresenceIndex,
} from "./costs-presence";

type FocusedCell = Readonly<{
  cellKey: string;
  raw: string;
  seed: string;
}>;

const DEMAND_CURVES: readonly ForecastDemandCurve[] = [
  "seasonal_holiday",
  "steady",
  "growth_ramp",
  "winter_dip",
  "custom",
];

const SUPPLIER_TERMS: readonly ForecastSupplierTerms[] = [
  "net_30",
  "net_15",
  "cod",
];

function formatMajorGrouped(minor: number, digits: number): string {
  const factor = 10 ** digits;
  const major = minor / factor;
  return major.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function CostsForecastKpiStrip(
  props: Readonly<{
    forecast: Bakery12WeekForecastCalculation;
    organisationId?: string;
  }>,
): React.ReactNode {
  const { summary } = props.forecast;
  const { currency } = summary;
  const words = useMessages(COSTS_MESSAGES).forecast;
  const fmtMoney = (minor: number) =>
    formatMoneyMinor(Math.round(minor), currency);
  const fmtSigned = (minor: number) =>
    minor > 0
      ? `+${fmtMoney(minor)}`
      : minor < 0
        ? `−${fmtMoney(Math.abs(minor))}`
        : fmtMoney(0);

  const profitClass =
    summary.totalOperatingProfitMinor > 0
      ? "is-positive"
      : summary.totalOperatingProfitMinor < 0
        ? "is-negative"
        : "";
  const profitPillClass =
    summary.totalOperatingProfitMinor > 0
      ? "is-pos"
      : summary.totalOperatingProfitMinor < 0
        ? "is-neg"
        : "is-neutral";

  const troughPillClass = summary.hasCashShortfall
    ? "is-neg"
    : summary.lowestCashMinor < summary.openingCashMinor
      ? "is-warn"
      : "is-neutral";

  const endingClass =
    summary.endingCashMinor < 0
      ? "is-negative"
      : summary.netCashBuildMinor > 0
        ? "is-positive"
        : "";
  const buildPillClass =
    summary.netCashBuildMinor > 0
      ? "is-pos"
      : summary.netCashBuildMinor < 0
        ? "is-neg"
        : "is-neutral";

  const endingNote =
    summary.capexMinor > 0
      ? summary.capexPaybackWeeks !== null
        ? words.payback(summary.capexPaybackWeeks)
        : words.paybackOver
      : words.netBuild;

  return (
    <div
      className="costs-kpi-strip costs-forecast-kpi-strip"
      role="region"
      aria-label={words.summary}
    >
      <div className="costs-kpi-cell">
        <span className="costs-kpi-label">{words.opening}</span>
        <span className="costs-kpi-value">
          {fmtMoney(summary.openingCashMinor)}
        </span>
        <span className="costs-kpi-sub">
          {summary.openPayablesIncludedMinor > 0 ? (
            <>
              <span className="costs-actuals-pill is-warn">
                {words.openAp(
                  formatCompactMoney(
                    summary.openPayablesIncludedMinor,
                    currency,
                  ),
                )}
              </span>
              <span>{words.queued}</span>
            </>
          ) : (
            <span>{words.reserve(words.terms[summary.supplierTerms])}</span>
          )}
        </span>
      </div>

      <div className="costs-kpi-cell">
        <span className="costs-kpi-label">{words.sales}</span>
        <span className="costs-kpi-value">
          {fmtMoney(summary.totalGrossSalesMinor)}
        </span>
        <span className="costs-kpi-sub">
          <span className="costs-actuals-pill is-info">
            {words.curveShort[summary.demandCurve]}
          </span>
          <span>
            {words.peak(
              summary.peakDemandWeekCode,
              summary.peakDemandIndexPct,
              summary.totalPlannedUnits.toLocaleString("en-US"),
            )}
          </span>
        </span>
      </div>

      <div className="costs-kpi-cell">
        <span className="costs-kpi-label">{words.profit}</span>
        <span className={`costs-kpi-value ${profitClass}`}>
          {fmtSigned(summary.totalOperatingProfitMinor)}
        </span>
        <span className="costs-kpi-sub">
          <span className={`costs-actuals-pill ${profitPillClass}`}>
            {summary.operatingMarginPct.toFixed(1)}%
          </span>
          <span>
            {summary.extraShiftWeeksCount > 0
              ? words.extraShifts(summary.extraShiftWeeksCount)
              : words.baseShift}
          </span>
        </span>
      </div>

      <div className="costs-kpi-cell">
        <span className="costs-kpi-label">{words.trough}</span>
        <span
          className={`costs-kpi-value${summary.hasCashShortfall ? " is-negative" : ""}`}
        >
          {fmtSignedIfNegative(summary.lowestCashMinor, currency)}
        </span>
        <span className="costs-kpi-sub">
          <span className={`costs-actuals-pill ${troughPillClass}`}>
            {summary.lowestCashWeekCode}
          </span>
          <span>{summary.lowestCashReason}</span>
        </span>
      </div>

      <div className="costs-kpi-cell">
        <span className="costs-kpi-label">{words.ending}</span>
        <span className={`costs-kpi-value ${endingClass}`}>
          {fmtSignedIfNegative(summary.endingCashMinor, currency)}
        </span>
        <span className="costs-kpi-sub">
          <span className={`costs-actuals-pill ${buildPillClass}`}>
            {formatCompactSignedMoney(summary.netCashBuildMinor, currency)}
          </span>
          <span>{endingNote}</span>
        </span>
      </div>
      {props.organisationId !== undefined && (
        <CostsSimulationOverlay organisationId={props.organisationId} />
      )}
    </div>
  );
}

export function CostsForecastControlsBar(
  props: Readonly<{
    plan: CostForecastPlan;
    currency: string;
    currencySymbol: string;
    digits: number;
    canEdit: boolean;
    focusedCell: FocusedCell | null;
    presence: CostsPresenceIndex;
    onFocusCell: (
      cellKey: string,
      raw: string,
      input?: HTMLInputElement,
    ) => void;
    onBlurCell: (cellKey: string) => void;
    onSelectDemandCurve: (
      curve: Exclude<ForecastDemandCurve, "custom">,
    ) => void;
    onSelectSupplierTerms: (terms: ForecastSupplierTerms) => void;
    onChangeOpeningCashRaw: (raw: string) => void;
    onChangeExtraShiftThresholdRaw: (raw: string) => void;
    onChangeExtraShiftWeeklyRaw: (raw: string) => void;
    onChangeCapexRaw: (raw: string) => void;
  }>,
): React.ReactNode {
  const { plan, currencySymbol, digits, canEdit, focusedCell, presence } =
    props;

  const words = useMessages(COSTS_MESSAGES).forecast;
  const curveItems = DEMAND_CURVES.map((value) => ({
    value,
    label: words.curve[value],
  }));
  const termsItems = SUPPLIER_TERMS.map((value) => ({
    value,
    label: words.terms[value],
  }));
  const openingRaw = minorToMajorString(plan.openingCashMinor, digits);
  const openingDisplay = formatMajorGrouped(plan.openingCashMinor, digits);
  const shiftThresholdFormatted = String(plan.extraShiftThresholdPct);
  const shiftCostRaw = minorToMajorString(plan.extraShiftWeeklyMinor, digits);
  const shiftCostDisplay = formatMajorGrouped(
    plan.extraShiftWeeklyMinor,
    digits,
  );
  const capexRaw = minorToMajorString(plan.capexMinor, digits);
  const capexDisplay = formatMajorGrouped(plan.capexMinor, digits);

  const openingPeers = presence.peersByCell.get(FORECAST_OPENING_CASH_CELL_KEY);
  const thresholdPeers = presence.peersByCell.get(
    FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY,
  );
  const shiftCostPeers = presence.peersByCell.get(
    FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY,
  );
  const capexPeers = presence.peersByCell.get(FORECAST_CAPEX_MINOR_CELL_KEY);

  return (
    <div
      className="costs-forecast-controls-bar"
      role="region"
      aria-label={words.controls}
    >
      <div className="costs-forecast-control-group">
        <span className="costs-forecast-control-label">
          <CalendarRange size={13} aria-hidden="true" />
          <span>{words.seasonality}</span>
        </span>
        <Select.Root
          name="forecastDemandCurve"
          items={curveItems}
          disabled={!canEdit}
          value={plan.demandCurve}
          onValueChange={(next) => {
            if (
              next === "seasonal_holiday" ||
              next === "steady" ||
              next === "growth_ramp" ||
              next === "winter_dip"
            ) {
              props.onSelectDemandCurve(next);
            }
          }}
        >
          <Select.Trigger
            size="sm"
            className="costs-forecast-select"
            aria-label={words.curveCell}
          >
            <Select.Value />
          </Select.Trigger>
          <Select.Popup align="start" alignItemWithTrigger={false}>
            {(
              [
                "seasonal_holiday",
                "steady",
                "growth_ramp",
                "winter_dip",
              ] as const
            ).map((curve) => (
              <Select.Item key={curve} value={curve}>
                {words.curve[curve]}
              </Select.Item>
            ))}
            {plan.demandCurve === "custom" && (
              <Select.Item value="custom" disabled>
                {words.curve.custom}
              </Select.Item>
            )}
          </Select.Popup>
        </Select.Root>
      </div>

      <div className="costs-forecast-control-group">
        <span className="costs-forecast-control-label">
          <Landmark size={13} aria-hidden="true" />
          <span>{words.payables}</span>
        </span>
        <Select.Root
          name="forecastSupplierTerms"
          items={termsItems}
          disabled={!canEdit}
          value={plan.supplierTerms}
          onValueChange={(next) => {
            if (next === "net_30" || next === "net_15" || next === "cod") {
              props.onSelectSupplierTerms(next);
            }
          }}
        >
          <Select.Trigger
            size="sm"
            className="costs-forecast-select"
            aria-label={words.termsCell}
          >
            <Select.Value />
          </Select.Trigger>
          <Select.Popup align="start" alignItemWithTrigger={false}>
            {termsItems.map((terms) => (
              <Select.Item key={terms.value} value={terms.value}>
                {terms.label}
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Root>
      </div>

      <label
        className={`costs-forecast-inline-field${openingPeers?.length ? " has-peer" : ""}`}
        style={sheetPeerCellStyle(openingPeers)}
        data-sheet-key={FORECAST_OPENING_CASH_CELL_KEY}
      >
        <SheetCellPeerTag peers={openingPeers} />
        <span className="costs-forecast-field-tag">{words.openingCash}</span>
        <span className="costs-forecast-field-affix">{currencySymbol}</span>
        <input
          type="text"
          inputMode="decimal"
          disabled={!canEdit}
          aria-label={words.opening}
          value={resolveInputValue(
            focusedCell,
            FORECAST_OPENING_CASH_CELL_KEY,
            openingDisplay,
          )}
          onFocus={(e) =>
            props.onFocusCell(
              FORECAST_OPENING_CASH_CELL_KEY,
              openingRaw,
              e.currentTarget,
            )
          }
          onBlur={() => props.onBlurCell(FORECAST_OPENING_CASH_CELL_KEY)}
          onChange={(e) => props.onChangeOpeningCashRaw(e.currentTarget.value)}
        />
      </label>

      <div className="costs-forecast-shift-pair">
        <label
          className={`costs-forecast-inline-field is-narrow${thresholdPeers?.length ? " has-peer" : ""}`}
          style={sheetPeerCellStyle(thresholdPeers)}
          data-sheet-key={FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY}
        >
          <SheetCellPeerTag peers={thresholdPeers} />
          <span className="costs-forecast-field-tag">{words.extraShift}</span>
          <input
            type="number"
            min={101}
            max={400}
            step={5}
            disabled={!canEdit}
            aria-label={words.extraShiftCell}
            value={resolveInputValue(
              focusedCell,
              FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY,
              shiftThresholdFormatted,
            )}
            onFocus={(e) =>
              props.onFocusCell(
                FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY,
                shiftThresholdFormatted,
                e.currentTarget,
              )
            }
            onBlur={() =>
              props.onBlurCell(FORECAST_EXTRA_SHIFT_THRESHOLD_PCT_CELL_KEY)
            }
            onChange={(e) =>
              props.onChangeExtraShiftThresholdRaw(e.currentTarget.value)
            }
          />
          <span className="costs-forecast-field-affix">%</span>
        </label>

        <label
          className={`costs-forecast-inline-field${shiftCostPeers?.length ? " has-peer" : ""}`}
          style={sheetPeerCellStyle(shiftCostPeers)}
          data-sheet-key={FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY}
        >
          <SheetCellPeerTag peers={shiftCostPeers} />
          <span className="costs-forecast-field-tag">{words.shiftCost}</span>
          <span className="costs-forecast-field-affix">{currencySymbol}</span>
          <input
            type="text"
            inputMode="decimal"
            disabled={!canEdit}
            aria-label={words.shiftCostCell}
            value={resolveInputValue(
              focusedCell,
              FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY,
              shiftCostDisplay,
            )}
            onFocus={(e) =>
              props.onFocusCell(
                FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY,
                shiftCostRaw,
                e.currentTarget,
              )
            }
            onBlur={() =>
              props.onBlurCell(FORECAST_EXTRA_SHIFT_WEEKLY_MINOR_CELL_KEY)
            }
            onChange={(e) =>
              props.onChangeExtraShiftWeeklyRaw(e.currentTarget.value)
            }
          />
        </label>
      </div>

      <label
        className={`costs-forecast-inline-field${capexPeers?.length ? " has-peer" : ""}`}
        style={sheetPeerCellStyle(capexPeers)}
        data-sheet-key={FORECAST_CAPEX_MINOR_CELL_KEY}
      >
        <SheetCellPeerTag peers={capexPeers} />
        <span className="costs-forecast-field-tag">
          <Sparkles size={11} aria-hidden="true" />
          <span>{words.capex}</span>
        </span>
        <span className="costs-forecast-field-affix">{currencySymbol}</span>
        <input
          type="text"
          inputMode="decimal"
          disabled={!canEdit}
          aria-label={words.capexCell}
          value={resolveInputValue(
            focusedCell,
            FORECAST_CAPEX_MINOR_CELL_KEY,
            capexDisplay,
          )}
          onFocus={(e) =>
            props.onFocusCell(
              FORECAST_CAPEX_MINOR_CELL_KEY,
              capexRaw,
              e.currentTarget,
            )
          }
          onBlur={() => props.onBlurCell(FORECAST_CAPEX_MINOR_CELL_KEY)}
          onChange={(e) => props.onChangeCapexRaw(e.currentTarget.value)}
        />
      </label>
    </div>
  );
}

export function CostsForecastTrajectoryChart(
  props: Readonly<{
    forecast: Bakery12WeekForecastCalculation;
    currencySymbol: string;
  }>,
): React.ReactNode {
  const { weeks, summary } = props.forecast;
  const words = useMessages(COSTS_MESSAGES).forecast;
  const baselineY = 92;
  const topY = 14;
  const chartSpan = baselineY - topY;

  const maxBarMagnitude = Math.max(
    1,
    ...weeks.map((wk) =>
      Math.max(Math.abs(wk.operatingProfitMinor), wk.lumpOutflowMinor),
    ),
  );

  const cashValues = [
    summary.openingCashMinor,
    ...weeks.map((wk) => wk.endingCashMinor),
  ];
  const minCash = Math.min(...cashValues);
  const maxCash = Math.max(...cashValues, minCash + 1);
  const cashRange = Math.max(1, maxCash - minCash);

  const xForWeek = (idx: number): number => 65 + idx * 80;
  const yForCash = (cashMinor: number): number => {
    const ratio = (cashMinor - minCash) / cashRange;
    return Math.round((baselineY - 12 - ratio * (chartSpan - 16)) * 10) / 10;
  };

  const polylinePoints = weeks
    .map((wk, idx) => `${xForWeek(idx)},${yForCash(wk.endingCashMinor)}`)
    .join(" ");

  let peakWeekIdx = 0;
  for (let i = 1; i < weeks.length; i += 1) {
    if (
      (weeks[i]?.demandIndexPct ?? 0) >
      (weeks[peakWeekIdx]?.demandIndexPct ?? 0)
    ) {
      peakWeekIdx = i;
    }
  }

  return (
    <div
      className="costs-forecast-chart-card"
      role="region"
      aria-label={words.chart}
    >
      <div className="costs-forecast-chart-head">
        <div className="costs-forecast-chart-title">
          <TrendingUp size={14} aria-hidden="true" />
          <strong>{words.chartTitle(props.currencySymbol)}</strong>
          {summary.peakExtraBulkTiersUnlocked > 0 && (
            <span className="costs-actuals-pill is-pos">
              {words.peakTiers(summary.peakExtraBulkTiersUnlocked)}
            </span>
          )}
        </div>
        <div className="costs-forecast-chart-legend">
          <span>
            <i className="costs-legend-swatch is-profit" aria-hidden="true" />
            {words.weeklyProfit}
          </span>
          <span>
            <i className="costs-legend-swatch is-lump" aria-hidden="true" />
            {words.outflows(words.termsShort[summary.supplierTerms])}
          </span>
          <span>
            <i className="costs-legend-swatch is-cash" aria-hidden="true" />
            {words.endingCash}
          </span>
        </div>
      </div>

      <svg
        viewBox="0 0 1010 116"
        width="100%"
        height="116"
        className="costs-forecast-svg"
        aria-label={words.svg}
      >
        <line
          x1="28"
          y1={baselineY}
          x2="988"
          y2={baselineY}
          stroke="var(--costs-border)"
          strokeWidth="1"
        />
        <line
          x1="28"
          y1="54"
          x2="988"
          y2="54"
          stroke="var(--costs-border-soft)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        <line
          x1="28"
          y1="18"
          x2="988"
          y2="18"
          stroke="var(--costs-border-soft)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {weeks.map((wk, idx) => {
          const cx = xForWeek(idx);
          const profitHeight = Math.max(
            4,
            Math.round(
              (Math.abs(wk.operatingProfitMinor) / maxBarMagnitude) * 74,
            ),
          );
          const isNeg = wk.operatingProfitMinor < 0;
          const isPeak = idx === peakWeekIdx && wk.demandIndexPct > 105;
          const lumpHeight =
            wk.lumpOutflowMinor > 0
              ? Math.max(
                  6,
                  Math.round((wk.lumpOutflowMinor / maxBarMagnitude) * 44),
                )
              : 0;
          return (
            <g key={wk.weekCode}>
              <rect
                x={cx - 14}
                y={baselineY - profitHeight}
                width={26}
                height={profitHeight}
                rx={3}
                fill={
                  isNeg
                    ? "var(--pantry-state-bad)"
                    : isPeak
                      ? "var(--pantry-state-ok-line)"
                      : "var(--pantry-state-ok)"
                }
                opacity={isPeak ? 0.96 : 0.84}
              >
                <title>
                  {words.barProfit(
                    wk.shortLabel,
                    formatMoneyMinor(wk.operatingProfitMinor, summary.currency),
                  )}
                </title>
              </rect>
              {lumpHeight > 0 && (
                <rect
                  x={cx + 15}
                  y={baselineY - lumpHeight}
                  width={11}
                  height={lumpHeight}
                  rx={2}
                  fill="#fbbf24"
                >
                  <title>
                    {words.barLump(
                      wk.shortLabel,
                      formatMoneyMinor(wk.lumpOutflowMinor, summary.currency),
                    )}
                  </title>
                </rect>
              )}
            </g>
          );
        })}

        <polyline
          fill="none"
          stroke="var(--pantry-state-busy-line)"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={polylinePoints}
        />

        {weeks.map((wk, idx) => {
          const isTrough = idx === summary.lowestCashWeekIndex;
          const isEnding = idx === weeks.length - 1;
          const isPeak = idx === peakWeekIdx;
          if (!isTrough && !isEnding && !isPeak) return null;
          const fill =
            isTrough && summary.hasCashShortfall
              ? "var(--pantry-state-bad-line)"
              : isTrough
                ? "var(--pantry-state-warn-line)"
                : isEnding
                  ? "var(--pantry-state-ok-line)"
                  : "var(--pantry-state-busy-line)";
          return (
            <circle
              key={`dot-${wk.weekCode}`}
              cx={xForWeek(idx)}
              cy={yForCash(wk.endingCashMinor)}
              r={4.2}
              fill={fill}
              stroke="#ffffff"
              strokeWidth="1.6"
            >
              <title>
                {words.dotCash(
                  wk.shortLabel,
                  formatMoneyMinor(wk.endingCashMinor, summary.currency),
                )}
              </title>
            </circle>
          );
        })}

        <g fontSize="11.5" textAnchor="middle">
          {weeks.map((wk, idx) => {
            const isHighlighted =
              idx === peakWeekIdx || idx === summary.lowestCashWeekIndex;
            const axisText =
              idx === 0 || idx === 3 || idx === 7
                ? wk.shortLabel
                : wk.milestoneTag !== null
                  ? `${wk.weekCode} ${wk.milestoneTag}`
                  : wk.weekCode;
            return (
              <text
                key={`lbl-${wk.weekCode}`}
                x={xForWeek(idx)}
                y={109}
                fill={
                  isHighlighted ? "var(--costs-ink)" : "var(--costs-ink-muted)"
                }
                fontWeight={isHighlighted ? 600 : 400}
              >
                {axisText}
              </text>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

type ForecastRowSpec = Readonly<{
  id:
    | "demand_index"
    | "gross_sales"
    | "cogs"
    | "waste_tax_fees"
    | "gross_contrib"
    | "labor"
    | "rent"
    | "operating_profit"
    | "cash_outflows"
    | "ending_cash";
  emphasis: "bold" | "section" | "muted" | "normal";
}>;

type ForecastSheetRow = ForecastRowSpec & Readonly<{ label: string }>;

const FORECAST_ROWS: readonly ForecastRowSpec[] = [
  {
    id: "demand_index",
    emphasis: "bold",
  },
  {
    id: "gross_sales",
    emphasis: "normal",
  },
  {
    id: "cogs",
    emphasis: "muted",
  },
  {
    id: "waste_tax_fees",
    emphasis: "muted",
  },
  {
    id: "gross_contrib",
    emphasis: "section",
  },
  {
    id: "labor",
    emphasis: "muted",
  },
  {
    id: "rent",
    emphasis: "muted",
  },
  {
    id: "operating_profit",
    emphasis: "section",
  },
  {
    id: "cash_outflows",
    emphasis: "muted",
  },
  {
    id: "ending_cash",
    emphasis: "bold",
  },
];

export function CostsForecastSheet(
  props: Readonly<{
    forecast: Bakery12WeekForecastCalculation;
    canEdit: boolean;
    focusedCell: FocusedCell | null;
    presence: CostsPresenceIndex;
    onFocusCell: (
      cellKey: string,
      raw: string,
      input?: HTMLInputElement,
    ) => void;
    onBlurCell: (cellKey: string) => void;
    onChangeWeekDemandPct: (weekIndex: number, raw: string) => void;
  }>,
): React.ReactNode {
  const { forecast, canEdit, focusedCell, presence } = props;
  const { weeks, summary } = forecast;
  const { currency } = summary;
  const text = useMessages(COSTS_MESSAGES);
  const words = text.forecast;
  const rows: readonly ForecastSheetRow[] = FORECAST_ROWS.map((row) => ({
    ...row,
    label: words.row[row.id],
  }));

  const weekColumns: readonly CrmColumn<ForecastSheetRow>[] = weeks.map(
    (wk, wIdx) => ({
      id: `w_${wIdx}`,
      label: wk.shortLabel,
      kind: "number",
      width: 106,
      minWidth: 96,
      value: (row) => numericCellForWeek(row.id, wk),
      cellProps: (row) => ({
        cellKey:
          row.id === "demand_index"
            ? forecastWeekIndexCellKey(wIdx)
            : forecastReadonlySelectionKey(row.id, wk.weekCode),
      }),
      render: (row, rowIndex) => {
        if (row.id === "demand_index") {
          const cellKey = forecastWeekIndexCellKey(wIdx);
          const peers = presence.peersByCell.get(cellKey);
          const formatted = String(wk.demandIndexPct);
          return (
            <div
              className={`sheet-cell is-compact${peers?.length ? " has-peer" : ""}`}
              style={sheetPeerCellStyle(peers)}
              data-sheet-key={cellKey}
              onMouseDown={handleSheetCellMouseDown}
            >
              <SheetCellPeerTag peers={peers} below={rowIndex === 0} />
              <input
                type="number"
                className="costs-cell-input is-day"
                min={10}
                max={500}
                step={1}
                disabled={!canEdit}
                data-sheet-row={rowIndex}
                data-sheet-col={`w_${wIdx}`}
                aria-label={words.demandCell(wk.shortLabel)}
                value={resolveInputValue(focusedCell, cellKey, formatted)}
                onFocus={(e) =>
                  props.onFocusCell(cellKey, formatted, e.currentTarget)
                }
                onBlur={() => props.onBlurCell(cellKey)}
                onChange={(e) =>
                  props.onChangeWeekDemandPct(wIdx, e.currentTarget.value)
                }
                onKeyDown={(e) => handleSheetKeyDown(e, rowIndex, `w_${wIdx}`)}
              />
              <span className="costs-cell-suffix">%</span>
            </div>
          );
        }

        const selKey = forecastReadonlySelectionKey(row.id, wk.weekCode);
        const peers = presence.peersByCell.get(selKey);
        const rendered = renderForecastWeekValue(
          row.id,
          wk,
          wIdx === summary.lowestCashWeekIndex,
          currency,
          words,
        );

        return (
          <div
            className={`sheet-cell is-readonly${row.emphasis === "section" ? " is-forecast-section" : ""}${peers?.length ? " has-peer" : ""}`}
            style={sheetPeerCellStyle(peers)}
            data-sheet-key={selKey}
            tabIndex={0}
            data-sheet-row={rowIndex}
            data-sheet-col={`w_${wIdx}`}
            title={rendered.tooltip}
            aria-label={`${row.label} ${wk.shortLabel}`}
            onFocus={() => props.onFocusCell(selKey, rendered.plainText)}
            onBlur={() => props.onBlurCell(selKey)}
            onKeyDown={(e) => handleSheetKeyDown(e, rowIndex, `w_${wIdx}`)}
          >
            <SheetCellPeerTag peers={peers} below={rowIndex === 0} />
            {rendered.node}
          </div>
        );
      },
    }),
  );

  const columns: readonly CrmColumn<ForecastSheetRow>[] = [
    {
      id: "line",
      label: words.line,
      kind: "text",
      width: 248,
      minWidth: 214,
      value: (row) => row.label,
      render: (row) => (
        <span className={`costs-forecast-row-label is-${row.emphasis}`}>
          {row.label}
        </span>
      ),
    },
    ...weekColumns,
    {
      id: "total",
      label: words.total,
      kind: "number",
      width: 112,
      minWidth: 98,
      value: (row) => numericTotalForRow(row.id, forecast),
      cellProps: (row) => ({
        cellKey: forecastReadonlySelectionKey(row.id, "total"),
      }),
      render: (row, rowIndex) => {
        const selKey = forecastReadonlySelectionKey(row.id, "total");
        const peers = presence.peersByCell.get(selKey);
        const rendered = renderForecastTotalValue(row.id, forecast, words);
        return (
          <div
            className={`sheet-cell is-readonly is-forecast-total${row.emphasis === "section" ? " is-forecast-section" : ""}${peers?.length ? " has-peer" : ""}`}
            style={sheetPeerCellStyle(peers)}
            data-sheet-key={selKey}
            tabIndex={0}
            data-sheet-row={rowIndex}
            data-sheet-col="total"
            title={rendered.tooltip}
            aria-label={words.totalCell(row.label)}
            onFocus={() => props.onFocusCell(selKey, rendered.plainText)}
            onBlur={() => props.onBlurCell(selKey)}
            onKeyDown={(e) => handleSheetKeyDown(e, rowIndex, "total")}
          >
            <SheetCellPeerTag peers={peers} below={rowIndex === 0} />
            {rendered.node}
          </div>
        );
      },
    },
  ];

  return (
    <SheetGrid
      key="forecast"
      className="costs-crm-sheet costs-forecast-crm-sheet"
      label={words.sheet}
      rows={rows}
      columns={columns}
      rowId={(row) => row.id}
      rowLabel={(row) => row.label}
      rowSurfaceTarget={(row) => `forecast:${row.id}`}
      initialPinned={["line"]}
      emptyTitle={words.noRows}
      emptyDescription={words.noRowsHint}
    />
  );
}

function numericCellForWeek(
  rowId: ForecastSheetRow["id"],
  wk: ForecastWeekColumn,
): number {
  switch (rowId) {
    case "demand_index":
      return wk.demandIndexPct;
    case "gross_sales":
      return wk.grossSalesMinor;
    case "cogs":
      return wk.cogsMinor;
    case "waste_tax_fees":
      return wk.wasteTaxFeeMinor;
    case "gross_contrib":
      return wk.grossContributionMinor;
    case "labor":
      return wk.laborMinor;
    case "rent":
      return wk.accrualRentMinor;
    case "operating_profit":
      return wk.operatingProfitMinor;
    case "cash_outflows":
      return (
        wk.supplierCashOutMinor + wk.rentCashOutMinor + wk.capexCashOutMinor
      );
    case "ending_cash":
      return wk.endingCashMinor;
  }
}

function numericTotalForRow(
  rowId: ForecastSheetRow["id"],
  forecast: Bakery12WeekForecastCalculation,
): number {
  const s = forecast.summary;
  switch (rowId) {
    case "demand_index":
      return s.averageDemandIndexPct;
    case "gross_sales":
      return s.totalGrossSalesMinor;
    case "cogs":
      return s.totalCogsMinor;
    case "waste_tax_fees":
      return s.totalWasteTaxFeeMinor;
    case "gross_contrib":
      return s.totalGrossContributionMinor;
    case "labor":
      return s.totalLaborMinor;
    case "rent":
      return s.totalAccrualRentMinor;
    case "operating_profit":
      return s.totalOperatingProfitMinor;
    case "cash_outflows":
      return forecast.weeks.reduce(
        (sum, wk) =>
          sum +
          wk.supplierCashOutMinor +
          wk.rentCashOutMinor +
          wk.capexCashOutMinor,
        0,
      );
    case "ending_cash":
      return s.endingCashMinor;
  }
}

function renderForecastWeekValue(
  rowId: ForecastSheetRow["id"],
  wk: ForecastWeekColumn,
  isLowestTrough: boolean,
  currency: string,
  words: CostsText["forecast"],
): Readonly<{
  node: React.ReactNode;
  plainText: string;
  tooltip: string;
}> {
  const exact = (minor: number) =>
    formatMoneyMinor(Math.round(minor), currency);
  const compact = (minor: number) => formatCompactMoney(minor, currency);

  switch (rowId) {
    case "demand_index": {
      const txt = `${wk.demandIndexPct}%`;
      return { node: <span>{txt}</span>, plainText: txt, tooltip: txt };
    }
    case "gross_sales": {
      const txt = compact(wk.grossSalesMinor);
      return {
        node: <span>{txt}</span>,
        plainText: txt,
        tooltip: words.unitsTip(
          exact(wk.grossSalesMinor),
          wk.plannedUnits.toLocaleString("en-US"),
        ),
      };
    }
    case "cogs": {
      const txt = compact(wk.cogsMinor);
      const hasBulkGain = wk.extraBulkTiersUnlocked > 0;
      return {
        node: hasBulkGain ? (
          <span className="costs-forecast-tagged-val is-pos">
            <span>{txt}</span>
            <span className="costs-forecast-mini-tag is-pos">{words.bulk}</span>
          </span>
        ) : (
          <span className="costs-cell-muted">{txt}</span>
        ),
        plainText: hasBulkGain ? words.withBulk(txt) : txt,
        tooltip: hasBulkGain
          ? words.bulkTip(
              exact(wk.cogsMinor),
              wk.extraBulkTiersUnlocked,
              exact(wk.weeklyTierSavingsMinor),
            )
          : exact(wk.cogsMinor),
      };
    }
    case "waste_tax_fees": {
      const txt = compact(wk.wasteTaxFeeMinor);
      return {
        node: <span className="costs-cell-muted">{txt}</span>,
        plainText: txt,
        tooltip: words.wasteTip(
          exact(wk.wasteMinor),
          exact(wk.includedTaxMinor),
          exact(wk.channelFeeMinor),
        ),
      };
    }
    case "gross_contrib": {
      const txt = compact(wk.grossContributionMinor);
      return {
        node: <strong>{txt}</strong>,
        plainText: txt,
        tooltip: exact(wk.grossContributionMinor),
      };
    }
    case "labor": {
      const txt = compact(wk.laborMinor);
      return {
        node: wk.extraShiftActive ? (
          <span className="costs-forecast-tagged-val is-warn">
            <span>{txt}</span>
            <span className="costs-forecast-mini-tag is-warn">
              {words.shift}
            </span>
          </span>
        ) : (
          <span className="costs-cell-muted">{txt}</span>
        ),
        plainText: wk.extraShiftActive ? words.withShift(txt) : txt,
        tooltip: wk.extraShiftActive
          ? words.shiftTip(exact(wk.laborMinor))
          : exact(wk.laborMinor),
      };
    }
    case "rent": {
      const txt = compact(wk.accrualRentMinor);
      return {
        node: <span className="costs-cell-muted">{txt}</span>,
        plainText: txt,
        tooltip: words.accrual(exact(wk.accrualRentMinor)),
      };
    }
    case "operating_profit": {
      const txt = formatCompactSignedMoney(wk.operatingProfitMinor, currency);
      const cls =
        wk.operatingProfitMinor >= 0 ? "costs-val-pos" : "costs-val-neg";
      return {
        node: <strong className={cls}>{txt}</strong>,
        plainText: txt,
        tooltip: `${exact(wk.operatingProfitMinor)} (${wk.operatingMarginPct.toFixed(1)}%)`,
      };
    }
    case "cash_outflows": {
      const totalOut =
        wk.supplierCashOutMinor + wk.rentCashOutMinor + wk.capexCashOutMinor;
      const txt = totalOut === 0 ? "—" : compact(totalOut);
      const tag =
        wk.capexCashOutMinor > 0
          ? words.capexTag
          : wk.rentCashOutMinor > 0
            ? words.rentTag
            : null;
      return {
        node:
          tag !== null ? (
            <span className="costs-forecast-tagged-val is-warn">
              <span>{txt}</span>
              <span className="costs-forecast-mini-tag is-warn">{tag}</span>
            </span>
          ) : (
            <span className="costs-cell-muted">{txt}</span>
          ),
        plainText: txt,
        tooltip: words.outflowTip(
          exact(wk.supplierCashOutMinor),
          exact(wk.rentCashOutMinor),
          wk.capexCashOutMinor > 0 ? exact(wk.capexCashOutMinor) : null,
        ),
      };
    }
    case "ending_cash": {
      const txt = formatCompactSignedIfNegative(wk.endingCashMinor, currency);
      const cls =
        wk.endingCashMinor < 0
          ? "costs-val-neg"
          : isLowestTrough
            ? "costs-val-warn"
            : "";
      return {
        node: <strong className={cls}>{txt}</strong>,
        plainText: txt,
        tooltip: words.endingTip(
          exact(wk.endingCashMinor),
          formatCompactSignedMoney(wk.netCashFlowMinor, currency),
        ),
      };
    }
  }
}

function renderForecastTotalValue(
  rowId: ForecastSheetRow["id"],
  forecast: Bakery12WeekForecastCalculation,
  words: CostsText["forecast"],
): Readonly<{
  node: React.ReactNode;
  plainText: string;
  tooltip: string;
}> {
  const s = forecast.summary;
  const { currency } = s;
  const exact = (minor: number) =>
    formatMoneyMinor(Math.round(minor), currency);
  const compact = (minor: number) => formatCompactMoney(minor, currency);

  switch (rowId) {
    case "demand_index": {
      const txt = words.average(Math.round(s.averageDemandIndexPct));
      return {
        node: <span className="costs-cell-muted">{txt}</span>,
        plainText: txt,
        tooltip: words.averageTip(s.averageDemandIndexPct.toFixed(1)),
      };
    }
    case "gross_sales": {
      const txt = compact(s.totalGrossSalesMinor);
      return {
        node: <strong>{txt}</strong>,
        plainText: txt,
        tooltip: exact(s.totalGrossSalesMinor),
      };
    }
    case "cogs": {
      const txt = compact(s.totalCogsMinor);
      return {
        node: <span>{txt}</span>,
        plainText: txt,
        tooltip:
          s.totalBulkTierSavingsMinor > 0
            ? words.bulkSavings(
                exact(s.totalCogsMinor),
                exact(s.totalBulkTierSavingsMinor),
              )
            : exact(s.totalCogsMinor),
      };
    }
    case "waste_tax_fees": {
      const txt = compact(s.totalWasteTaxFeeMinor);
      return {
        node: <span>{txt}</span>,
        plainText: txt,
        tooltip: exact(s.totalWasteTaxFeeMinor),
      };
    }
    case "gross_contrib": {
      const txt = compact(s.totalGrossContributionMinor);
      return {
        node: <strong>{txt}</strong>,
        plainText: txt,
        tooltip: exact(s.totalGrossContributionMinor),
      };
    }
    case "labor": {
      const txt = compact(s.totalLaborMinor);
      return {
        node: <span>{txt}</span>,
        plainText: txt,
        tooltip: exact(s.totalLaborMinor),
      };
    }
    case "rent": {
      const txt = compact(s.totalAccrualRentMinor);
      return {
        node: <span>{txt}</span>,
        plainText: txt,
        tooltip: exact(s.totalAccrualRentMinor),
      };
    }
    case "operating_profit": {
      const txt = formatCompactSignedMoney(
        s.totalOperatingProfitMinor,
        currency,
      );
      const cls =
        s.totalOperatingProfitMinor >= 0 ? "costs-val-pos" : "costs-val-neg";
      return {
        node: <strong className={cls}>{txt}</strong>,
        plainText: txt,
        tooltip: `${exact(s.totalOperatingProfitMinor)} (${s.operatingMarginPct.toFixed(1)}%)`,
      };
    }
    case "cash_outflows": {
      const totalOut = numericTotalForRow("cash_outflows", forecast);
      const txt = compact(totalOut);
      return {
        node: <span>{txt}</span>,
        plainText: txt,
        tooltip: `${exact(totalOut)}${s.endingPayablesBalanceMinor > 0 ? words.unsettled(exact(s.endingPayablesBalanceMinor)) : ""}`,
      };
    }
    case "ending_cash": {
      const txt = formatCompactSignedIfNegative(s.endingCashMinor, currency);
      const cls = s.endingCashMinor < 0 ? "costs-val-neg" : "costs-val-pos";
      return {
        node: <strong className={cls}>{txt}</strong>,
        plainText: txt,
        tooltip: words.endingTotalTip(
          exact(s.endingCashMinor),
          formatCompactSignedMoney(s.netCashBuildMinor, currency),
        ),
      };
    }
  }
}

function resolveInputValue(
  focused: FocusedCell | null,
  cellKey: string,
  formatted: string,
): string {
  return focused?.cellKey === cellKey ? focused.raw : formatted;
}

function formatCompactMoney(amountMinor: number, currency: string): string {
  const abs = Math.abs(Math.round(amountMinor));
  // Japanese counts large amounts in 万, as `Intl` does for `ja-JP`.
  if (portalLanguage() === "ja") return formatMoneyMinorCompact(abs, currency);
  const upper = currency.toUpperCase();
  if (upper === "JPY") {
    if (abs >= 1_000_000) {
      return `¥${(abs / 1_000_000).toFixed(2)}M`;
    }
    if (abs >= 10_000) {
      return `¥${Math.round(abs / 1_000).toLocaleString("en-US")}k`;
    }
    return formatMoneyMinor(abs, currency);
  }
  const major = abs / 100;
  const sym = upper === "USD" ? "$" : upper === "EUR" ? "€" : `${upper} `;
  if (major >= 1_000_000) {
    return `${sym}${(major / 1_000_000).toFixed(2)}M`;
  }
  if (major >= 10_000) {
    return `${sym}${(major / 1_000).toFixed(1)}k`;
  }
  return formatMoneyMinor(abs, currency);
}

function formatCompactSignedMoney(
  amountMinor: number,
  currency: string,
): string {
  const rounded = Math.round(amountMinor);
  if (rounded > 0) return `+${formatCompactMoney(rounded, currency)}`;
  if (rounded < 0) return `−${formatCompactMoney(Math.abs(rounded), currency)}`;
  return formatCompactMoney(0, currency);
}

function formatCompactSignedIfNegative(
  amountMinor: number,
  currency: string,
): string {
  const rounded = Math.round(amountMinor);
  if (rounded < 0) return `−${formatCompactMoney(Math.abs(rounded), currency)}`;
  return formatCompactMoney(rounded, currency);
}
