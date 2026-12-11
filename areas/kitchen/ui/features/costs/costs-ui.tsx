import React from "react";
import { SlidersHorizontal } from "lucide-react";
import {
  COST_SCENARIO_LIMITS,
  type BakeryCostCalculation,
  type CostValuationBasis,
} from "@kiji-kinetics/kitchen-control-api";
import type { ProjectedCostsSheet } from "./costs-sheet-draft";

type CostAssumptions = ProjectedCostsSheet["assumptions"];
import {
  OVERHEAD_LABOR_CELL_KEY,
  OVERHEAD_RENT_CELL_KEY,
  SCENARIO_BAKE_WASTE_CELL_KEY,
  SCENARIO_CHANNEL_FEE_CELL_KEY,
  SCENARIO_INCLUDED_TAX_CELL_KEY,
  SCENARIO_LOT_COST_BASIS_CELL_KEY,
  SCENARIO_PREP_REJECT_CELL_KEY,
} from "@kiji-kinetics/costs-sheet-crdt";
import {
  formatMoneyMinor,
  formatMoneyMinorCompact,
  formatSignedMoneyRounded as formatSignedMoney,
} from "@kiji-kinetics/ui/formatting";
import { Popover, Select, Switch } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { COSTS_MESSAGES } from "./costs-messages";
import {
  SheetCellPeerTag,
  sheetPeerCellStyle,
  type CostsPresenceIndex,
} from "./costs-presence";

export type FocusedCellLike = Readonly<{
  cellKey: string;
  raw: string;
}> | null;

export function SupplyBadge(
  props: Readonly<{ category: string }>,
): React.ReactNode {
  const clean = props.category.replace(/_/gu, " ").trim();
  const code = clean.slice(0, 2).toUpperCase() || "IT";
  return (
    <span className="costs-supply-badge" aria-hidden="true">
      {code}
    </span>
  );
}

function buildSparklinePath(
  calculation: BakeryCostCalculation,
  dailyFixedMinor: number,
): string {
  const dayNet: number[] = [0, 0, 0, 0, 0, 0, 0];
  for (const row of calculation.products) {
    for (let d = 0; d < 7; d += 1) {
      const units = row.weekUnits[d] ?? row.dailyTargetUnits;
      dayNet[d] = (dayNet[d] ?? 0) + units * row.netContributionUnitMinor;
    }
  }
  const profits = dayNet.map((c) => c - dailyFixedMinor);
  const min = Math.min(...profits);
  const max = Math.max(...profits);
  const span = max - min;
  const xs = [2, 10, 18, 26, 34, 42, 50];
  return profits
    .map((val, idx) => {
      const x = xs[idx] ?? 2;
      const ratio = span > 0 ? (val - min) / span : 0.65;
      const y = (16.5 - ratio * 12.5).toFixed(1);
      return `${idx === 0 ? "M" : "L"}${x} ${y}`;
    })
    .join(" ");
}

function formatCompactMonthly(amountMinor: number, currency: string): string {
  // Japanese counts large amounts in 万, as `Intl` does for `ja-JP`.
  if (portalLanguage() === "ja")
    return formatMoneyMinorCompact(Math.round(amountMinor), currency);
  const abs = Math.abs(amountMinor);
  if (currency === "JPY" && abs >= 1_000_000) {
    const m = (amountMinor / 1_000_000).toFixed(2);
    return `¥${m}M`;
  }
  return formatMoneyMinor(Math.round(amountMinor), currency);
}

export function CostsKpiStrip(
  props: Readonly<{
    calculation: BakeryCostCalculation;
    productCount: number;
    currency: string;
    currencySymbol: string;
    dailyLaborMinor: number;
    dailyRentMinor: number;
    laborFormatted: string;
    rentFormatted: string;
    laborDirty: boolean;
    rentDirty: boolean;
    canEdit: boolean;
    focusedCell: FocusedCellLike;
    presence: CostsPresenceIndex;
    onFocusCell: (
      cellKey: string,
      raw: string,
      input: HTMLInputElement,
    ) => void;
    onBlurCell: (cellKey: string) => void;
    onChangeLaborRaw: (raw: string) => void;
    onChangeRentRaw: (raw: string) => void;
  }>,
): React.ReactNode {
  const { calculation, currency, currencySymbol } = props;
  const text = useMessages(COSTS_MESSAGES).kpi;
  const gross = calculation.summary.dailyGrossRevenueMinor;
  const cogsAndFees =
    calculation.summary.dailyIngredientSpendMinor +
    calculation.summary.dailyPackagingSpendMinor +
    calculation.summary.dailyWasteSpendMinor +
    calculation.summary.dailyIncludedTaxMinor +
    calculation.summary.dailyChannelFeeMinor;
  const cogsPct = gross > 0 ? (cogsAndFees / gross) * 100 : 0;
  const fixedMinor = props.dailyLaborMinor + props.dailyRentMinor;
  const netMinor = calculation.summary.dailyOperatingProfitMinor;
  const opMarginPct = calculation.summary.operatingMarginPct;
  const isPositive = netMinor >= 0;

  const laborPeers = props.presence.peersByCell.get(OVERHEAD_LABOR_CELL_KEY);
  const rentPeers = props.presence.peersByCell.get(OVERHEAD_RENT_CELL_KEY);
  const laborDisplay = Number(props.laborFormatted).toLocaleString("en-US");
  const rentDisplay = Number(props.rentFormatted).toLocaleString("en-US");

  const laborVal =
    props.focusedCell?.cellKey === OVERHEAD_LABOR_CELL_KEY
      ? props.focusedCell.raw
      : laborDisplay;
  const rentVal =
    props.focusedCell?.cellKey === OVERHEAD_RENT_CELL_KEY
      ? props.focusedCell.raw
      : rentDisplay;

  const sparkPath = buildSparklinePath(calculation, fixedMinor);

  return (
    <section className="costs-kpi-strip" aria-label={text.label}>
      <div className="costs-kpi-cell">
        <div className="costs-kpi-top">
          <span className="costs-kpi-label">{text.revenue}</span>
        </div>
        <div className="costs-kpi-value-row">
          <span className="costs-kpi-value">
            {formatMoneyMinor(Math.round(gross), currency)}
          </span>
        </div>
        <div className="costs-kpi-sub">
          {text.unitsSkus(
            Math.round(calculation.summary.dailyUnitsSold).toLocaleString(
              "en-US",
            ),
            props.productCount,
          )}
        </div>
      </div>

      <div className="costs-kpi-cell">
        <div className="costs-kpi-top">
          <span className="costs-kpi-label">{text.cogsFees}</span>
          <span className="costs-kpi-pill">{cogsPct.toFixed(1)}%</span>
        </div>
        <div className="costs-kpi-value-row">
          <span className="costs-kpi-value">
            {formatMoneyMinor(Math.round(cogsAndFees), currency)}
          </span>
        </div>
        <div className="costs-kpi-sub">
          {calculation.summary.unlockedBulkTierCount > 0
            ? text.bulkTiers(
                calculation.summary.unlockedBulkTierCount,
                formatMoneyMinor(
                  Math.round(calculation.summary.dailyTierSavingsMinor),
                  currency,
                ),
              )
            : text.tax(
                formatMoneyMinor(
                  Math.round(calculation.summary.dailyIncludedTaxMinor),
                  currency,
                ),
              )}
        </div>
      </div>

      <div className="costs-kpi-cell">
        <div className="costs-kpi-top">
          <span className="costs-kpi-label">{text.contribution}</span>
          <span className="costs-kpi-pill">
            {calculation.summary.netMarginPct.toFixed(1)}%
          </span>
        </div>
        <div className="costs-kpi-value-row">
          <span className="costs-kpi-value">
            {formatMoneyMinor(
              Math.round(calculation.summary.dailyNetContributionMinor),
              currency,
            )}
          </span>
        </div>
        <div className="costs-kpi-sub">
          {text.perMonth(
            formatCompactMonthly(
              calculation.summary.monthlyNetContributionMinor,
              currency,
            ),
            calculation.assumptions.operatingDaysPerMonth,
          )}
        </div>
      </div>

      <div className="costs-kpi-cell">
        <div className="costs-kpi-top">
          <span className="costs-kpi-label">{text.fixed}</span>
          <span className="costs-kpi-pill">{text.daily}</span>
        </div>
        <div className="costs-kpi-value-row">
          <span className="costs-kpi-value">
            {formatMoneyMinor(Math.round(fixedMinor), currency)}
          </span>
        </div>
        <div className="costs-overhead-chips">
          <label
            data-cell-key={OVERHEAD_LABOR_CELL_KEY}
            className={`costs-overhead-chip${props.laborDirty ? " is-dirty" : ""}${laborPeers?.length ? " has-peer-focus" : ""}`}
            style={sheetPeerCellStyle(laborPeers)}
            data-sheet-key={OVERHEAD_LABOR_CELL_KEY}
            title={text.laborTitle}
          >
            <SheetCellPeerTag peers={laborPeers} />
            <span className="costs-overhead-tag">
              {text.labor(currencySymbol)}
            </span>
            <input
              type="text"
              inputMode="decimal"
              disabled={!props.canEdit}
              aria-label={text.laborCost}
              value={laborVal}
              onFocus={(event) =>
                props.onFocusCell(
                  OVERHEAD_LABOR_CELL_KEY,
                  props.laborFormatted,
                  event.currentTarget,
                )
              }
              onBlur={() => props.onBlurCell(OVERHEAD_LABOR_CELL_KEY)}
              onChange={(event) =>
                props.onChangeLaborRaw(event.currentTarget.value)
              }
            />
          </label>

          <label
            data-cell-key={OVERHEAD_RENT_CELL_KEY}
            className={`costs-overhead-chip${props.rentDirty ? " is-dirty" : ""}${rentPeers?.length ? " has-peer-focus" : ""}`}
            style={sheetPeerCellStyle(rentPeers)}
            data-sheet-key={OVERHEAD_RENT_CELL_KEY}
            title={text.rentTitle}
          >
            <SheetCellPeerTag peers={rentPeers} />
            <span className="costs-overhead-tag">
              {text.rent(currencySymbol)}
            </span>
            <input
              type="text"
              inputMode="decimal"
              disabled={!props.canEdit}
              aria-label={text.rentCost}
              value={rentVal}
              onFocus={(event) =>
                props.onFocusCell(
                  OVERHEAD_RENT_CELL_KEY,
                  props.rentFormatted,
                  event.currentTarget,
                )
              }
              onBlur={() => props.onBlurCell(OVERHEAD_RENT_CELL_KEY)}
              onChange={(event) =>
                props.onChangeRentRaw(event.currentTarget.value)
              }
            />
          </label>
        </div>
      </div>

      <div className="costs-kpi-cell">
        <div className="costs-kpi-top">
          <span className="costs-kpi-label">{text.profit}</span>
          <span
            className={`costs-kpi-pill ${isPositive ? "is-positive" : "is-negative"}`}
          >
            {isPositive ? "+" : ""}
            {opMarginPct.toFixed(1)}%
          </span>
        </div>
        <div className="costs-kpi-value-row">
          <span className="costs-kpi-value">
            {formatSignedMoney(netMinor, currency)}
          </span>
          <svg
            width="52"
            height="20"
            viewBox="0 0 52 20"
            fill="none"
            aria-hidden="true"
            className="costs-kpi-spark"
          >
            <path
              d={sparkPath}
              stroke={
                isPositive
                  ? "var(--pantry-state-ok-line)"
                  : "var(--pantry-state-bad-line)"
              }
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div className="costs-kpi-sub">
          {text.breakEven(calculation.summary.breakEvenUnitsPerDay)}
        </div>
      </div>
    </section>
  );
}

const LOT_VALUATIONS: readonly CostValuationBasis[] = [
  "standing",
  "fifo_lot",
  "weighted_lot",
];

export function CostsAssumptionsPopover(
  props: Readonly<{
    open: boolean;
    canEdit: boolean;
    assumptions: CostAssumptions;
    focusedCell: FocusedCellLike;
    presence: CostsPresenceIndex;
    actualShelfText: string;
    actualRejectText: string;
    onOpenChange: (open: boolean) => void;
    onFocusCell: (cellKey: string, raw: string) => void;
    onBlurCell: (cellKey: string) => void;
    onUpdateRaw: (cellKey: string, raw: string) => void;
    onCommitAssumptions: (next: CostAssumptions) => void;
  }>,
): React.ReactNode {
  const { assumptions, focusedCell, presence, canEdit } = props;
  const text = useMessages(COSTS_MESSAGES).assumptions;
  const valuationItems = LOT_VALUATIONS.map((value) => ({
    value,
    label: text.basis[value],
  }));
  const bakeWasteFormatted = String(assumptions.bakeShelfWastePct);
  const prepRejectFormatted = String(assumptions.prepRejectPct);
  const feeFormatted = (assumptions.channelFeeBps / 100).toFixed(1);
  const taxFormatted = (assumptions.includedTaxBps / 100).toFixed(1);
  const triggerTaxFormatted = (assumptions.includedTaxBps / 100).toFixed(0);

  const bakeWastePeers = presence.peersByCell.get(SCENARIO_BAKE_WASTE_CELL_KEY);
  const prepRejectPeers = presence.peersByCell.get(
    SCENARIO_PREP_REJECT_CELL_KEY,
  );
  const channelFeePeers = presence.peersByCell.get(
    SCENARIO_CHANNEL_FEE_CELL_KEY,
  );
  const includedTaxPeers = presence.peersByCell.get(
    SCENARIO_INCLUDED_TAX_CELL_KEY,
  );

  const val = (key: string, formatted: string) =>
    focusedCell?.cellKey === key ? focusedCell.raw : formatted;

  const clamp = (n: number, min: number, max: number) =>
    Math.min(max, Math.max(min, n));

  return (
    <Popover.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Popover.Trigger
        data-assumptions-trigger="true"
        className="costs-control-btn"
      >
        <SlidersHorizontal size={14} aria-hidden="true" />
        <span>{text.button}</span>
        <span className="costs-control-muted">
          {bakeWasteFormatted}% · {triggerTaxFormatted}%
        </span>
      </Popover.Trigger>

      <Popover.Popup
        align="end"
        sideOffset={8}
        className="costs-assumptions-popover"
        aria-label={text.title}
      >
        <div className="costs-pop-header">
          <Popover.Title className="costs-pop-title">
            {text.title}
          </Popover.Title>
          <Popover.Description className="costs-pop-desc">
            {text.actuals(props.actualShelfText, props.actualRejectText)}
          </Popover.Description>
        </div>

        <div className="costs-pop-grid">
          <label
            data-cell-key={SCENARIO_BAKE_WASTE_CELL_KEY}
            className={`costs-pop-field${bakeWastePeers?.length ? " has-peer-focus" : ""}`}
            style={sheetPeerCellStyle(bakeWastePeers)}
            data-sheet-key={SCENARIO_BAKE_WASTE_CELL_KEY}
          >
            <SheetCellPeerTag peers={bakeWastePeers} />
            <span className="costs-pop-field-label">{text.spoilage}</span>
            <span className="costs-pop-input-wrap">
              <input
                type="number"
                min={0}
                max={COST_SCENARIO_LIMITS.bakeShelfWastePct}
                step={0.5}
                disabled={!canEdit}
                aria-label={text.spoilageCell}
                value={val(SCENARIO_BAKE_WASTE_CELL_KEY, bakeWasteFormatted)}
                onFocus={() =>
                  props.onFocusCell(
                    SCENARIO_BAKE_WASTE_CELL_KEY,
                    bakeWasteFormatted,
                  )
                }
                onBlur={() => props.onBlurCell(SCENARIO_BAKE_WASTE_CELL_KEY)}
                onChange={(event) => {
                  const raw = event.currentTarget.value;
                  props.onUpdateRaw(SCENARIO_BAKE_WASTE_CELL_KEY, raw);
                  if (raw.trim().length === 0) return;
                  const num = Number(raw);
                  if (!Number.isFinite(num)) return;
                  props.onCommitAssumptions({
                    ...assumptions,
                    bakeShelfWastePct: clamp(
                      num,
                      0,
                      COST_SCENARIO_LIMITS.bakeShelfWastePct,
                    ),
                  });
                }}
              />
              <span className="costs-pop-suffix">%</span>
            </span>
          </label>

          <label
            data-cell-key={SCENARIO_PREP_REJECT_CELL_KEY}
            className={`costs-pop-field${prepRejectPeers?.length ? " has-peer-focus" : ""}`}
            style={sheetPeerCellStyle(prepRejectPeers)}
            data-sheet-key={SCENARIO_PREP_REJECT_CELL_KEY}
          >
            <SheetCellPeerTag peers={prepRejectPeers} />
            <span className="costs-pop-field-label">{text.reject}</span>
            <span className="costs-pop-input-wrap">
              <input
                type="number"
                min={0}
                max={COST_SCENARIO_LIMITS.prepRejectPct}
                step={0.5}
                disabled={!canEdit}
                aria-label={text.rejectCell}
                value={val(SCENARIO_PREP_REJECT_CELL_KEY, prepRejectFormatted)}
                onFocus={() =>
                  props.onFocusCell(
                    SCENARIO_PREP_REJECT_CELL_KEY,
                    prepRejectFormatted,
                  )
                }
                onBlur={() => props.onBlurCell(SCENARIO_PREP_REJECT_CELL_KEY)}
                onChange={(event) => {
                  const raw = event.currentTarget.value;
                  props.onUpdateRaw(SCENARIO_PREP_REJECT_CELL_KEY, raw);
                  if (raw.trim().length === 0) return;
                  const num = Number(raw);
                  if (!Number.isFinite(num)) return;
                  props.onCommitAssumptions({
                    ...assumptions,
                    prepRejectPct: clamp(
                      num,
                      0,
                      COST_SCENARIO_LIMITS.prepRejectPct,
                    ),
                  });
                }}
              />
              <span className="costs-pop-suffix">%</span>
            </span>
          </label>

          <label
            data-cell-key={SCENARIO_CHANNEL_FEE_CELL_KEY}
            className={`costs-pop-field${channelFeePeers?.length ? " has-peer-focus" : ""}`}
            style={sheetPeerCellStyle(channelFeePeers)}
            data-sheet-key={SCENARIO_CHANNEL_FEE_CELL_KEY}
          >
            <SheetCellPeerTag peers={channelFeePeers} />
            <span className="costs-pop-field-label">{text.fee}</span>
            <span className="costs-pop-input-wrap">
              <input
                type="number"
                min={0}
                max={COST_SCENARIO_LIMITS.channelFeeBps / 100}
                step={0.1}
                disabled={!canEdit}
                aria-label={text.feeCell}
                value={val(SCENARIO_CHANNEL_FEE_CELL_KEY, feeFormatted)}
                onFocus={() =>
                  props.onFocusCell(SCENARIO_CHANNEL_FEE_CELL_KEY, feeFormatted)
                }
                onBlur={() => props.onBlurCell(SCENARIO_CHANNEL_FEE_CELL_KEY)}
                onChange={(event) => {
                  const raw = event.currentTarget.value;
                  props.onUpdateRaw(SCENARIO_CHANNEL_FEE_CELL_KEY, raw);
                  if (raw.trim().length === 0) return;
                  const num = Number(raw);
                  if (!Number.isFinite(num)) return;
                  props.onCommitAssumptions({
                    ...assumptions,
                    channelFeeBps: Math.round(
                      clamp(num * 100, 0, COST_SCENARIO_LIMITS.channelFeeBps),
                    ),
                  });
                }}
              />
              <span className="costs-pop-suffix">%</span>
            </span>
          </label>

          <label
            data-cell-key={SCENARIO_INCLUDED_TAX_CELL_KEY}
            className={`costs-pop-field${includedTaxPeers?.length ? " has-peer-focus" : ""}`}
            style={sheetPeerCellStyle(includedTaxPeers)}
            data-sheet-key={SCENARIO_INCLUDED_TAX_CELL_KEY}
          >
            <SheetCellPeerTag peers={includedTaxPeers} />
            <span className="costs-pop-field-label">{text.tax}</span>
            <span className="costs-pop-input-wrap">
              <input
                type="number"
                min={0}
                max={COST_SCENARIO_LIMITS.includedTaxBps / 100}
                step={0.5}
                disabled={!canEdit}
                aria-label={text.taxCell}
                value={val(SCENARIO_INCLUDED_TAX_CELL_KEY, taxFormatted)}
                onFocus={() =>
                  props.onFocusCell(
                    SCENARIO_INCLUDED_TAX_CELL_KEY,
                    taxFormatted,
                  )
                }
                onBlur={() => props.onBlurCell(SCENARIO_INCLUDED_TAX_CELL_KEY)}
                onChange={(event) => {
                  const raw = event.currentTarget.value;
                  props.onUpdateRaw(SCENARIO_INCLUDED_TAX_CELL_KEY, raw);
                  if (raw.trim().length === 0) return;
                  const num = Number(raw);
                  if (!Number.isFinite(num)) return;
                  props.onCommitAssumptions({
                    ...assumptions,
                    includedTaxBps: Math.round(
                      clamp(num * 100, 0, COST_SCENARIO_LIMITS.includedTaxBps),
                    ),
                  });
                }}
              />
              <span className="costs-pop-suffix">%</span>
            </span>
          </label>
        </div>

        <div
          data-cell-key={SCENARIO_LOT_COST_BASIS_CELL_KEY}
          className="costs-pop-toggle-row"
        >
          <span>{text.valuation}</span>
          <Select.Root
            items={valuationItems}
            value={assumptions.lotCostBasis}
            disabled={!canEdit}
            onValueChange={(nextValue) => {
              if (
                nextValue === "standing" ||
                nextValue === "fifo_lot" ||
                nextValue === "weighted_lot"
              ) {
                props.onCommitAssumptions({
                  ...assumptions,
                  lotCostBasis: nextValue,
                });
              }
            }}
          >
            <Select.Trigger size="sm" aria-label={text.valuationCell}>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>
              {valuationItems.map((item) => (
                <Select.Item key={item.value} value={item.value}>
                  {item.label}
                </Select.Item>
              ))}
            </Select.Popup>
          </Select.Root>
        </div>

        <label className="costs-pop-toggle-row">
          <span>{text.bulk}</span>
          <Switch
            disabled={!canEdit}
            aria-label={text.bulk}
            checked={assumptions.applyBulkTiers}
            onCheckedChange={(checked) =>
              props.onCommitAssumptions({
                ...assumptions,
                applyBulkTiers: checked,
              })
            }
          />
        </label>
      </Popover.Popup>
    </Popover.Root>
  );
}
