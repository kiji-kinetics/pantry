import React from "react";
import type {
  CalculatedSupplyUsage,
  CostUnit,
  SupplyCostItem,
} from "@kiji-kinetics/kitchen-control-api";
import { supplyFieldCellKey } from "@kiji-kinetics/costs-sheet-crdt";
import {
  formatMoneyMinor,
  formatSignedMoneyRounded,
} from "@kiji-kinetics/ui/formatting";
import {
  CrmBar,
  CrmTable,
  CrmTag,
  Select,
  type CrmColumn,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { compatibleUnitsForBase, formatCostQuantity } from "./api";
import { CostsCellBar } from "./costs-cell-bar";
import {
  COSTS_MESSAGES,
  COST_UNIT_NAMES,
  type CostsText,
} from "./costs-messages";
import { renderSupplyLotCostCell } from "./costs-lots-drawer";
import {
  supplyDraftFromItem,
  type ProjectedCostsSheet,
  type SupplyRowDraft,
} from "./costs-sheet-draft";
import {
  handleCellBoxMouseDown,
  handleSheetKeyDown,
} from "./costs-sheet-focus";
import { type DirtyInspection } from "./costs-sheet-grid";
import {
  CellPeerOutline,
  peerCellStyle,
  type PresenceIndex,
} from "./costs-sheet-presence";
import { SupplyBadge } from "./costs-ui";
import { readonlyGridCell } from "./costs-grid-cells";

type SupplyNumberField = Exclude<keyof SupplyRowDraft, "packUnit">;

/** The number cells that the cell bar can show, with their grid column. */
const BAR_FIELDS = {
  packQuantity: "B",
  packPriceMajor: "D",
} as const satisfies Partial<Record<SupplyNumberField, string>>;
type BarField = keyof typeof BAR_FIELDS;

function isBarField(field: SupplyNumberField): field is BarField {
  return Object.hasOwn(BAR_FIELDS, field);
}

type SheetFocusedCell = Readonly<{
  cellKey: string;
  raw: string;
  seed: string;
}>;

export function CostsSuppliesSheet(
  props: Readonly<{
    items: readonly SupplyCostItem[];
    usages: readonly CalculatedSupplyUsage[];
    projected: ProjectedCostsSheet;
    dirtyInfo: DirtyInspection;
    presence: PresenceIndex;
    focusedCell: SheetFocusedCell | null;
    canEdit: boolean;
    currency: string;
    currencySymbol: string;
    digits: number;
    /** The ingredient that a link or a drawer selected, or null. */
    selectedItemId: string | null;
    onFocusCell: (
      cellKey: string,
      seed: string,
      input?: HTMLInputElement,
    ) => void;
    onBlurCell: (cellKey: string) => void;
    onUpdateSupplyField: (
      item: SupplyCostItem,
      currency: string,
      cellKey: string,
      raw: string,
      patch: Partial<SupplyRowDraft>,
    ) => void;
    onInspectSupplyLots: (inventoryItemId: string) => void;
  }>,
): React.ReactNode {
  const {
    items,
    usages,
    projected,
    dirtyInfo,
    presence,
    focusedCell,
    canEdit,
    currency,
    currencySymbol: sym,
    digits,
  } = props;

  const text = useMessages(COSTS_MESSAGES);
  const words = text.supplies;
  const unitNames = useMessages(COST_UNIT_NAMES);
  const fmtMoney = (minor: number) =>
    formatMoneyMinor(Math.round(minor), currency);
  const usageByItemId = new Map(
    usages.map((usage) => [usage.inventoryItemId, usage]),
  );
  const spendOf = (item: SupplyCostItem): number =>
    usageByItemId.get(item.id)?.dailySpendMinor ?? 0;
  // The largest spend first (Plan 109): the rows that move the cost most.
  const rows = [...items].sort((a, b) => spendOf(b) - spendOf(a));
  const totalSpend = rows.reduce((sum, item) => sum + spendOf(item), 0);
  const largestSpend = rows.length > 0 ? spendOf(rows[0]!) : 0;

  const draftFor = (item: SupplyCostItem): SupplyRowDraft =>
    projected.supplyEdits[item.id] ?? supplyDraftFromItem(item, currency);

  // The cell bar follows the last number cell that had the focus. Before a
  // person selects one, it shows the pack price of the selected ingredient,
  // else of the largest spend.
  const [picked, setPicked] = React.useState<Readonly<{
    itemId: string;
    field: BarField;
  }> | null>(null);
  const barItemId = picked?.itemId ?? props.selectedItemId;
  const barIndex = rows.findIndex((item) => item.id === barItemId);
  const pickedIndex = Math.max(0, barIndex);
  const pickedItem = rows[pickedIndex];
  const pickedField: BarField =
    barIndex >= 0 && picked !== null ? picked.field : "packPriceMajor";

  const updateNumber = (
    item: SupplyCostItem,
    field: SupplyNumberField,
    raw: string,
  ): void =>
    props.onUpdateSupplyField(
      item,
      currency,
      supplyFieldCellKey(item.id, field),
      raw,
      { [field]: raw },
    );

  /** One number cell of a supply row, with its peers and an optional prefix. */
  const numberCell = (
    item: SupplyCostItem,
    rowIndex: number,
    field: SupplyNumberField,
    cell: Readonly<{
      column: string;
      label: string;
      min: number;
      step: number | "any";
      prefix?: React.ReactNode;
    }>,
  ): React.ReactNode => {
    const value = draftFor(item)[field];
    const key = supplyFieldCellKey(item.id, field);
    const peers = presence.peersByCell.get(key);
    return (
      <div
        className={`costs-cell-box${peers?.length ? " has-peer" : ""}`}
        style={peerCellStyle(peers)}
        onMouseDown={handleCellBoxMouseDown}
      >
        <CellPeerOutline peers={peers} below={rowIndex === 0} />
        {cell.prefix}
        <input
          type="number"
          className="costs-cell-input"
          min={cell.min}
          step={cell.step}
          disabled={!canEdit}
          data-sheet-row={rowIndex}
          data-sheet-col={cell.column}
          aria-label={words.cell(item.name, cell.label)}
          value={cellValue(focusedCell, key, value)}
          onFocus={(e) => {
            if (isBarField(field)) setPicked({ itemId: item.id, field });
            props.onFocusCell(key, value, e.currentTarget);
          }}
          onBlur={() => props.onBlurCell(key)}
          onChange={(event) =>
            updateNumber(item, field, event.currentTarget.value)
          }
          onKeyDown={(event) =>
            handleSheetKeyDown(event, rowIndex, cell.column)
          }
        />
      </div>
    );
  };
  const priceStep = digits === 0 ? 10 : "any";

  const columns: readonly CrmColumn<SupplyCostItem>[] = [
    {
      id: "supply",
      label: words.supply,
      kind: "text",
      width: 292,
      minWidth: 184,
      value: (item) => item.name,
      render: (item) => {
        return (
          <div className="costs-product-cell">
            <SupplyBadge category={item.category} />
            <div className="costs-product-meta">
              <span className="costs-product-title">{item.name}</span>
              <span className="costs-product-sub">
                {text.category[item.category]}
                {item.merchantCode.length > 0
                  ? ` · ${item.merchantCode}`
                  : ` · ${unitNames[item.baseUnit]}`}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      id: "packQty",
      label: words.packQty,
      kind: "number",
      width: 92,
      minWidth: 78,
      value: (item) => {
        const n = Number(draftFor(item).packQuantity);
        return Number.isFinite(n) ? n : null;
      },
      cellProps: (item) => ({
        cellKey: supplyFieldCellKey(item.id, "packQuantity"),
      }),
      render: (item, rowIndex) =>
        numberCell(item, rowIndex, "packQuantity", {
          column: "pack_qty",
          label: words.packQtyCell,
          min: 0.001,
          step: "any",
          prefix: dirtyInfo.dirtySupplies.has(item.id) && (
            <span className="costs-dirty-dot" aria-hidden="true" />
          ),
        }),
    },
    {
      id: "packUnit",
      label: words.unit,
      kind: "text",
      width: 88,
      minWidth: 76,
      value: (item) => draftFor(item).packUnit,
      cellProps: (item) => ({
        cellKey: supplyFieldCellKey(item.id, "packUnit"),
      }),
      render: (item, rowIndex) => {
        const draft = draftFor(item);
        const key = supplyFieldCellKey(item.id, "packUnit");
        const peers = presence.peersByCell.get(key);
        const allowedUnits = compatibleUnitsForBase(item.baseUnit);
        return (
          <div
            className={`costs-cell-box is-select${peers?.length ? " has-peer" : ""}`}
            style={peerCellStyle(peers)}
            onMouseDown={handleCellBoxMouseDown}
          >
            <CellPeerOutline peers={peers} below={rowIndex === 0} />
            <Select.Root
              items={allowedUnits.map((unitOption) => ({
                value: unitOption,
                label: unitNames[unitOption],
              }))}
              disabled={!canEdit}
              value={draft.packUnit}
              onValueChange={(raw) => {
                if (raw === null) return;
                props.onUpdateSupplyField(item, currency, key, raw, {
                  packUnit: raw as CostUnit,
                });
              }}
            >
              <Select.Trigger
                variant="ghost"
                className="costs-cell-select"
                data-sheet-row={rowIndex}
                data-sheet-col="pack_unit"
                aria-label={words.packUnitCell(item.name)}
                onFocus={() => props.onFocusCell(key, draft.packUnit)}
                onBlur={() => props.onBlurCell(key)}
                onKeyDown={(event) => {
                  handleSheetKeyDown(event, rowIndex, "pack_unit");
                  if (event.defaultPrevented) event.preventBaseUIHandler();
                }}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                {allowedUnits.map((unitOption) => (
                  <Select.Item key={unitOption} value={unitOption}>
                    {unitNames[unitOption]}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
          </div>
        );
      },
    },
    {
      id: "packPrice",
      label: words.packPrice,
      kind: "number",
      width: 98,
      minWidth: 82,
      value: (item) => {
        const n = Number(draftFor(item).packPriceMajor);
        return Number.isFinite(n) ? Math.round(n * 10 ** digits) : null;
      },
      format: fmtMoney,
      cellProps: (item) => ({
        cellKey: supplyFieldCellKey(item.id, "packPriceMajor"),
      }),
      render: (item, rowIndex) =>
        numberCell(item, rowIndex, "packPriceMajor", {
          column: "pack_price",
          label: words.packPriceCell,
          min: 0,
          step: priceStep,
          prefix: <span className="costs-cell-affix">{sym}</span>,
        }),
    },
    {
      id: "usedIn",
      label: words.usedIn,
      kind: "number",
      align: "end",
      width: 96,
      minWidth: 80,
      value: (item) => usageByItemId.get(item.id)?.usedInProductCount ?? 0,
      cellProps: (item) => ({ cellKey: `supply:${item.id}:usedIn` }),
      render: (item, rowIndex) =>
        readonlyGridCell(
          rowIndex,
          "usedIn",
          words.usedInCell(item.name),
          words.products(usageByItemId.get(item.id)?.usedInProductCount ?? 0),
          "end",
        ),
    },
    {
      id: "dailySpend",
      label: words.dailySpend,
      kind: "number",
      align: "start",
      width: 210,
      minWidth: 150,
      value: (item) => Math.round(spendOf(item)),
      format: fmtMoney,
      cellProps: (item) => ({
        cellKey: `supply:${item.id}:dailySpend`,
      }),
      render: (item, rowIndex) =>
        readonlyGridCell(
          rowIndex,
          "dailySpend",
          words.dailySpendCell(item.name),
          <CrmBar
            fraction={largestSpend > 0 ? spendOf(item) / largestSpend : 0}
          >
            {fmtMoney(spendOf(item))}{" "}
            <span className="costs-cell-muted">
              {words.share(
                totalSpend > 0
                  ? ((spendOf(item) / totalSpend) * 100).toFixed(0)
                  : "0",
              )}
            </span>
          </CrmBar>,
        ),
    },
    {
      id: "priceRise",
      label: words.priceRise,
      kind: "number",
      align: "end",
      width: 118,
      minWidth: 96,
      // The engine gives the profit change of a week, as a loss.
      value: (item) =>
        Math.round(
          (usageByItemId.get(item.id)?.tenPctHikeWeeklyImpactMinor ?? 0) / 7,
        ),
      cellProps: (item) => ({ cellKey: `supply:${item.id}:priceRise` }),
      render: (item, rowIndex) => {
        const daily = Math.round(
          (usageByItemId.get(item.id)?.tenPctHikeWeeklyImpactMinor ?? 0) / 7,
        );
        return readonlyGridCell(
          rowIndex,
          "priceRise",
          words.priceRiseCell(item.name),
          <span
            className={daily < 0 ? "costs-cell-negative" : "costs-cell-muted"}
          >
            {words.priceRiseValue(formatSignedMoneyRounded(daily, currency))}
          </span>,
          "end",
        );
      },
    },
    {
      id: "usage7d",
      label: words.usage,
      kind: "number",
      align: "end",
      width: 96,
      minWidth: 80,
      value: (item) => usageByItemId.get(item.id)?.sevenDayBaseUsage ?? 0,
      cellProps: (item) => ({
        cellKey: `supply:${item.id}:usage7d`,
      }),
      render: (item, rowIndex) => {
        const usage = usageByItemId.get(item.id);
        return readonlyGridCell(
          rowIndex,
          "usage7d",
          words.usageCell(item.name),
          <span className="costs-cell-muted">
            {usage !== undefined
              ? formatCostQuantity(usage.sevenDayBaseUsage, item.baseUnit)
              : "0"}
          </span>,
          "end",
        );
      },
    },
    {
      id: "stockCoverage",
      label: words.coverage,
      kind: "number",
      align: "start",
      width: 132,
      minWidth: 108,
      value: (item) => supplyStockCoverageSortValue(usageByItemId.get(item.id)),
      cellProps: (item) => ({
        cellKey: `supply:${item.id}:stockCoverage`,
      }),
      render: (item, rowIndex) =>
        renderSupplyCoverageCell({
          item,
          rowIndex,
          usage: usageByItemId.get(item.id),
          onInspectSupply: props.onInspectSupplyLots,
          onKeyDown: (event) =>
            handleSheetKeyDown(event, rowIndex, "stock_coverage"),
          text,
        }),
    },
    {
      id: "lotCost",
      label: words.lotCost,
      kind: "number",
      width: 118,
      minWidth: 96,
      value: (item) => {
        const usage = usageByItemId.get(item.id);
        return projected.assumptions.lotCostBasis === "weighted_lot"
          ? (usage?.weightedEquivalentPackPriceMinor ??
              usage?.fifoEquivalentPackPriceMinor ??
              null)
          : (usage?.fifoEquivalentPackPriceMinor ??
              usage?.weightedEquivalentPackPriceMinor ??
              null);
      },
      format: fmtMoney,
      cellProps: (item) => ({
        cellKey: `supply:${item.id}:lotCost`,
      }),
      render: (item, rowIndex) =>
        renderSupplyLotCostCell({
          item,
          usage: usageByItemId.get(item.id),
          lotCostBasis: projected.assumptions.lotCostBasis,
          currency,
          rowIndex,
          onKeyDown: (event) => handleSheetKeyDown(event, rowIndex, "lot_cost"),
          onOpenLots: props.onInspectSupplyLots,
        }),
    },
    {
      id: "tier",
      label: words.tier,
      kind: "text",
      width: 96,
      minWidth: 84,
      value: (item) => {
        const usage = usageByItemId.get(item.id);
        if (usage?.effectiveCostPerBaseUnitMinor == null) return text.unpriced;
        if (usage.costSource === "fifo_lot") return words.tiers.fifo;
        if (usage.costSource === "weighted_lot") return words.tiers.weighted;
        if (usage.costSource === "recipe") return words.tiers.recipe;
        return usage.bulkUnlocked ? words.tiers.bulk : words.tiers.standard;
      },
      cellProps: (item) => ({
        cellKey: `supply:${item.id}:tier`,
      }),
      render: (item, rowIndex) => {
        const usage = usageByItemId.get(item.id);
        const tag =
          usage?.effectiveCostPerBaseUnitMinor == null ? (
            <CrmTag tone="warning">{text.unpriced}</CrmTag>
          ) : usage.costSource === "fifo_lot" ? (
            <CrmTag tone="positive">{words.tiers.fifo}</CrmTag>
          ) : usage.costSource === "weighted_lot" ? (
            <CrmTag tone="positive">{words.tiers.weighted}</CrmTag>
          ) : usage.costSource === "recipe" ? (
            <CrmTag>{words.tiers.recipe}</CrmTag>
          ) : usage.bulkUnlocked ? (
            <CrmTag tone="positive">{words.tiers.bulk}</CrmTag>
          ) : (
            <CrmTag>{words.tiers.standard}</CrmTag>
          );
        return (
          <button
            type="button"
            className="costs-cell-box is-readonly is-align-start costs-tier-cell-btn"
            data-sheet-row={rowIndex}
            data-sheet-col="tier"
            aria-label={words.tierCell(item.name)}
            title={words.tierTitle}
            onClick={() => props.onInspectSupplyLots(item.id)}
            onKeyDown={(event) => handleSheetKeyDown(event, rowIndex, "tier")}
          >
            {tag}
          </button>
        );
      },
    },
  ];

  return (
    <>
      {pickedItem === undefined ? null : (
        <SupplyCellBar
          item={pickedItem}
          field={pickedField}
          rowNumber={pickedIndex + 1}
          draft={draftFor(pickedItem)}
          focusedCell={focusedCell}
          canEdit={canEdit}
          onFocusCell={props.onFocusCell}
          onBlurCell={props.onBlurCell}
          onChange={(raw) => updateNumber(pickedItem, pickedField, raw)}
        />
      )}
      <CrmTable
        key="supplies"
        className="costs-crm-sheet"
        label={words.sheet}
        rows={rows}
        columns={columns}
        rowId={(item) => item.id}
        rowLabel={(item) => item.name}
        initialPinned={["supply"]}
        initialCalculations={{
          packPrice: "average",
          dailySpend: "sum",
        }}
        emptyTitle={words.none}
        emptyDescription={words.noneHint}
      />
    </>
  );
}

/** The cell bar of the Ingredients grid: one pack quantity or pack price. */
function SupplyCellBar(
  props: Readonly<{
    item: SupplyCostItem;
    field: BarField;
    rowNumber: number;
    draft: SupplyRowDraft;
    focusedCell: SheetFocusedCell | null;
    canEdit: boolean;
    onFocusCell: (
      cellKey: string,
      seed: string,
      input?: HTMLInputElement,
    ) => void;
    onBlurCell: (cellKey: string) => void;
    onChange: (raw: string) => void;
  }>,
): React.ReactNode {
  const { item, field, draft } = props;
  const text = useMessages(COSTS_MESSAGES);
  const words = text.supplies;
  const key = supplyFieldCellKey(item.id, field);
  const value = draft[field];
  const unit = text.unitShort[draft.packUnit];
  const price = field === "packPriceMajor";
  return (
    <CostsCellBar
      label={words.cellBar}
      address={`${BAR_FIELDS[field]}${props.rowNumber}`}
      row={item.name}
      column={price ? words.packPrice : words.packQty}
      fieldLabel={words.cell(
        item.name,
        price ? words.packPriceCell : words.packQtyCell,
      )}
      value={cellValue(props.focusedCell, key, value)}
      canEdit={props.canEdit}
      note={
        price
          ? words.packPriceNote(`${draft.packQuantity} ${unit}`)
          : words.packQtyNote(unit)
      }
      onFocus={(input) => props.onFocusCell(key, value, input)}
      onBlur={() => props.onBlurCell(key)}
      onChange={props.onChange}
    />
  );
}

function cellValue(
  focused: SheetFocusedCell | null,
  cellKey: string,
  formatted: string,
): string {
  return focused?.cellKey === cellKey ? focused.raw : formatted;
}

function supplyStockCoverageSortValue(
  usage: CalculatedSupplyUsage | undefined,
): number | null {
  if (usage === undefined || usage.onHandBaseQuantity === null) {
    return null;
  }
  if (usage.daysOfSupply !== null) {
    return Math.round(usage.daysOfSupply * 10) / 10;
  }
  return 999;
}

function renderSupplyCoverageCell(
  input: Readonly<{
    item: SupplyCostItem;
    rowIndex: number;
    usage: CalculatedSupplyUsage | undefined;
    onInspectSupply: (itemId: string) => void;
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
    text: CostsText;
  }>,
): React.ReactNode {
  const { item, rowIndex, usage, onInspectSupply, onKeyDown, text } = input;
  const words = text.supplies;
  let badge: React.ReactNode;
  if (usage === undefined || usage.onHandBaseQuantity === null) {
    badge = <span className="costs-cell-muted">{text.uncounted}</span>;
  } else if (usage.daysOfSupply !== null) {
    if (usage.reorderSuggested) {
      badge = (
        <span className="costs-coverage-pill is-reorder">
          {text.coverage.daysLeft(usage.daysOfSupply)}
        </span>
      );
    } else {
      badge = (
        <span className="costs-coverage-pill is-healthy">
          {text.coverage.onHand(usage.daysOfSupply)}
        </span>
      );
    }
  } else {
    badge = (
      <span className="costs-cell-muted">
        {formatCostQuantity(usage.onHandBaseQuantity, item.baseUnit)}
      </span>
    );
  }

  const onHandHint =
    usage?.onHandBaseQuantity != null
      ? words.onHand(
          formatCostQuantity(usage.onHandBaseQuantity, item.baseUnit),
        )
      : words.notCounted;

  return (
    <div className="costs-cell-box is-lot-cell">
      <button
        type="button"
        className="costs-lot-cell-btn"
        data-sheet-row={rowIndex}
        data-sheet-col="stock_coverage"
        title={onHandHint}
        aria-label={words.coverageCell(item.name, onHandHint)}
        onClick={() => onInspectSupply(item.id)}
        onKeyDown={onKeyDown}
      >
        {badge}
      </button>
    </div>
  );
}
