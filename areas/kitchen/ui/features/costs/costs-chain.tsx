import React from "react";
import { ChevronRight } from "lucide-react";
import type { BakeryCostCalculation } from "@kiji-kinetics/kitchen-control-api";
import type { CostsSheetTab } from "@kiji-kinetics/costs-sheet-crdt";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import { COSTS_CHAIN_MESSAGES } from "./costs-chain-messages";
import {
  CostsTabPresenceDots,
  type PresenceIndex,
} from "./costs-sheet-presence";
import "./costs-chain.css";

/**
 * The four stages of Costs & margins (Plan 109). Each stage owns one or more
 * sheets of the workbook; a step of the chain opens a stage at its first sheet.
 */
export type CostsStage = "ingredients" | "recipes" | "prices" | "profit";

const STAGE_TABS: Readonly<Record<CostsStage, readonly CostsSheetTab[]>> = {
  ingredients: ["supplies"],
  recipes: ["recipes"],
  prices: ["margins", "weekly", "pricing"],
  profit: ["actuals", "forecast"],
};

const STAGES: readonly CostsStage[] = [
  "ingredients",
  "recipes",
  "prices",
  "profit",
];

export function stageOfTab(tab: CostsSheetTab): CostsStage {
  for (const stage of STAGES) if (STAGE_TABS[stage].includes(tab)) return stage;
  return "prices";
}

/** The sheets of a stage, in the order of its view switch. */
export function stageTabs(stage: CostsStage): readonly CostsSheetTab[] {
  return STAGE_TABS[stage];
}

type ChainNumbers = Readonly<{
  supplySpendMinor: number;
  averageCostMinor: number;
  averageUnsoldMinor: number;
  averagePriceMinor: number;
  unitsPerDay: number;
}>;

function chainNumbers(calculation: BakeryCostCalculation): ChainNumbers {
  let units = 0;
  let cost = 0;
  let unsold = 0;
  for (const product of calculation.products) {
    units += product.dailyTargetUnits;
    cost += product.effectiveCogsUnitMinor * product.dailyTargetUnits;
    unsold += product.wasteAndSurplusUnitMinor * product.dailyTargetUnits;
  }
  const summary = calculation.summary;
  return {
    supplySpendMinor:
      summary.dailyIngredientSpendMinor + summary.dailyPackagingSpendMinor,
    averageCostMinor: units > 0 ? cost / units : 0,
    averageUnsoldMinor: units > 0 ? unsold / units : 0,
    averagePriceMinor:
      summary.dailyUnitsSold > 0
        ? summary.dailyGrossRevenueMinor / summary.dailyUnitsSold
        : 0,
    unitsPerDay: summary.dailyUnitsSold,
  };
}

export function CostsChainStrip(
  props: Readonly<{
    tab: CostsSheetTab;
    calculation: BakeryCostCalculation;
    supplyCount: number;
    /** The suppliers that the pack prices name. */
    supplierCount: number;
    recipeCount: number;
    presence: PresenceIndex;
    /** Shows on the Profit step when a cash week falls below zero. */
    profitAlert: string | null;
    onSelectTab: (tab: CostsSheetTab) => void;
  }>,
): React.ReactNode {
  const text = useMessages(COSTS_CHAIN_MESSAGES);
  const { calculation } = props;
  const summary = calculation.summary;
  const currency = summary.currency;
  const money = (minor: number): string =>
    formatMoneyMinor(Math.round(minor), currency);
  const numbers = chainNumbers(calculation);
  const active = stageOfTab(props.tab);
  const missing = summary.missingSupplyCostCount;

  // Each stage shows one number. Its other facts are its hover text; a
  // warning (a supply with no price, a cash shortfall) also shows in the row.
  const cards: Readonly<
    Record<
      CostsStage,
      Readonly<{ value: string; note: string; warning: string | null }>
    >
  > = {
    ingredients: {
      value: text.perDay(money(numbers.supplySpendMinor)),
      note:
        props.supplierCount > 0
          ? `${text.items(props.supplyCount)} · ${text.suppliers(props.supplierCount)}`
          : text.items(props.supplyCount),
      warning: missing > 0 ? text.withoutPrice(missing) : null,
    },
    recipes: {
      value: text.perPiece(money(numbers.averageCostMinor)),
      note: `${text.recipes(props.recipeCount)} · ${text.unsoldPerPiece(money(numbers.averageUnsoldMinor))}`,
      warning: null,
    },
    prices: {
      value: text.perPiece(money(numbers.averagePriceMinor)),
      note: text.soldPerDay(
        Math.round(numbers.unitsPerDay).toLocaleString("en-US"),
      ),
      warning: null,
    },
    profit: {
      value: text.perDay(money(summary.dailyOperatingProfitMinor)),
      note: `${text.margin(summary.operatingMarginPct.toFixed(1))} · ${text.overhead(money(summary.dailyFixedCostMinor))}`,
      warning: props.profitAlert,
    },
  };

  return (
    <nav className="costs-chain" aria-label={text.label}>
      <div className="costs-chain-track" role="tablist" aria-label={text.label}>
        {STAGES.map((stage, index) => {
          const card = cards[stage];
          const peers = STAGE_TABS[stage].flatMap(
            (tab) => props.presence.peersByTab[tab],
          );
          const uniquePeers = peers.filter(
            (peer, at) => peers.findIndex((p) => p.id === peer.id) === at,
          );
          const selected = stage === active;
          return (
            <React.Fragment key={stage}>
              {index > 0 ? (
                <ChevronRight
                  size={16}
                  className="costs-chain-arrow"
                  aria-hidden="true"
                />
              ) : null}
              <button
                type="button"
                role="tab"
                aria-selected={selected}
                className="costs-chain-card"
                title={card.note}
                data-surface-target={`tab:${STAGE_TABS[stage][0]}`}
                onClick={() => {
                  if (!selected) props.onSelectTab(STAGE_TABS[stage][0]!);
                }}
              >
                <span className="costs-chain-step">
                  {text.stages[stage]}
                  <CostsTabPresenceDots peers={uniquePeers} />
                </span>
                <span className="costs-chain-value">{card.value}</span>
                {card.warning === null ? null : (
                  <span className="costs-chain-warn">{card.warning}</span>
                )}
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </nav>
  );
}

/** The view switch of a stage with more than one view. */
export function CostsStageViews<View extends string>(
  props: Readonly<{
    views: readonly View[];
    value: View;
    labels: Readonly<Record<View, string>>;
    onChange: (view: View) => void;
  }>,
): React.ReactNode {
  const text = useMessages(COSTS_CHAIN_MESSAGES);
  if (props.views.length < 2) return null;
  return (
    <div className="costs-stage-views">
      <div
        className="costs-view-segmented"
        role="group"
        aria-label={text.views}
      >
        {props.views.map((view) => (
          <button
            key={view}
            type="button"
            className="costs-view-seg-btn"
            aria-pressed={props.value === view}
            data-surface-target={`tab:${view}`}
            onClick={() => props.onChange(view)}
          >
            {props.labels[view]}
          </button>
        ))}
      </div>
    </div>
  );
}
