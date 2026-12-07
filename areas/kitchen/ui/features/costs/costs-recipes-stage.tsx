import React from "react";
import { ArrowRight } from "lucide-react";
import type {
  BakeryCostCalculation,
  CalculatedProductBomLine,
  CalculatedProductMargin,
  CostUnit,
  CostsOverview,
} from "@kiji-kinetics/kitchen-control-api";
import {
  productPriceCellKey,
  productSpoilCellKey,
  recipeInputCellKey,
  type CostsSheetCellChange,
} from "@kiji-kinetics/costs-sheet-crdt";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import {
  CrmBar,
  CrmTable,
  ProductThumb,
  Select,
  crmHeatBackground,
  type CrmColumn,
  type CrmSummaryRow,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { quantityText } from "../recipes/api";
import { COSTS_MESSAGES } from "./costs-messages";
import { COSTS_RECIPES_MESSAGES } from "./costs-recipes-messages";
import { changesForSupplyPatch, currencyDigits } from "./costs-sheet-draft";
import { handleCellBoxMouseDown, handleSheetKeyDown } from "./costs-sheet-grid";
import {
  CellPeerOutline,
  peerCellStyle,
  type PresenceIndex,
} from "./costs-sheet-presence";
import { readonlyGridCell } from "./costs-grid-cells";
import type { WhatIfResult } from "./costs-what-if";
import "./costs-recipes.css";

type RecipesText = (typeof COSTS_RECIPES_MESSAGES)["en"];

/** The props of a panel of one product of the stage. */
type ProductPanelProps = RecipesStageProps &
  Readonly<{ product: CalculatedProductMargin; text: RecipesText }>;

/** Money in whole minor units of one currency. */
function moneyOf(currency: string): (minor: number) => string {
  return (minor) => formatMoneyMinor(Math.round(minor), currency);
}

type FocusedCell = Readonly<{ cellKey: string; raw: string }> | null;

export type RecipesStageProps = Readonly<{
  view: "one" | "all";
  calculation: BakeryCostCalculation;
  /** The overview with the draft pack prices and recipe quantities. */
  overview: CostsOverview;
  /** The saved overview, to tell a draft quantity from a saved one. */
  savedOverview: CostsOverview;
  products: readonly CalculatedProductMargin[];
  selectedProduct: CalculatedProductMargin | null;
  canEdit: boolean;
  focusedCell: FocusedCell;
  presence: PresenceIndex;
  dirtyRecipeKeys: ReadonlySet<string>;
  /** The plan with these draft cells on top, against the plan as it is. */
  whatIf: (
    changes: readonly CostsSheetCellChange[],
    productId: string,
  ) => WhatIfResult;
  onSelectProduct: (productId: string) => void;
  onOpenPriceTest: () => void;
  onFocusCell: (
    cellKey: string,
    seed: string,
    input?: HTMLInputElement,
  ) => void;
  onBlurCell: (cellKey: string) => void;
  onChangeRecipeQuantity: (
    cellKey: string,
    raw: string,
    savedText: string,
    unit: CostUnit,
  ) => void;
  onApplyChanges: (changes: readonly CostsSheetCellChange[]) => void;
}>;

/** The Recipes stage (Plan 109): one recipe, or all recipes as a grid. */
export function CostsRecipesStage(props: RecipesStageProps): React.ReactNode {
  const text = useMessages(COSTS_RECIPES_MESSAGES);
  if (props.products.length === 0)
    return (
      <div className="costs-recipes-empty">
        <strong>{text.none}</strong>
        <span>{text.noneHint}</span>
      </div>
    );
  return (
    <div className="costs-recipes-stage">
      {props.view === "all" ? (
        <AllRecipesGrid {...props} text={text} />
      ) : (
        <>
          <RecipePicker {...props} text={text} />
          {props.selectedProduct !== null ? (
            <OneRecipe {...props} product={props.selectedProduct} text={text} />
          ) : null}
        </>
      )}
    </div>
  );
}

/** The select of the product that the stage shows or follows. */
function ProductSelect(
  props: RecipesStageProps &
    Readonly<{ text: RecipesText; className: string; size?: "sm" }>,
): React.ReactNode {
  const { text } = props;
  const items = props.products.map((row) => ({
    value: row.productId,
    label: row.productTitle,
  }));
  return (
    <Select.Root
      items={items}
      value={props.selectedProduct?.productId ?? null}
      onValueChange={(next) => {
        if (typeof next === "string") props.onSelectProduct(next);
      }}
    >
      <Select.Trigger
        variant="ghost"
        size={props.size}
        className={props.className}
        aria-label={text.chooseRecipe}
      >
        <Select.Value placeholder={text.chooseRecipe} />
      </Select.Trigger>
      <Select.Popup align="start" alignItemWithTrigger={false}>
        {items.map((item) => (
          <Select.Item key={item.value} value={item.value}>
            {item.label}
          </Select.Item>
        ))}
      </Select.Popup>
    </Select.Root>
  );
}

function RecipePicker(
  props: RecipesStageProps & Readonly<{ text: RecipesText }>,
): React.ReactNode {
  const { text } = props;
  const product = props.selectedProduct;
  const currency = props.calculation.summary.currency;
  return (
    <div className="costs-recipe-head">
      {product !== null ? (
        <ProductThumb
          title={product.productTitle}
          imageUrl={product.imageUrl}
          size="row"
        />
      ) : null}
      <div className="costs-recipe-head-text">
        <ProductSelect {...props} className="costs-recipe-picker" />
        {product !== null ? (
          <span className="costs-recipe-facts">
            {product.fulfillmentKind === "prepared"
              ? text.madeToOrder(formatUnits(product.dailyTargetUnits))
              : text.facts(
                  formatUnits(product.batchYield),
                  formatUnits(product.batchesPerDay),
                  formatUnits(product.dailyTargetUnits),
                )}
            {" · "}
            {formatMoneyMinor(product.grossPriceMinor, currency)}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        className="costs-control-btn"
        data-surface-target="tab:pricing"
        onClick={props.onOpenPriceTest}
      >
        <span>{text.testPrice}</span>
        <ArrowRight size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

function OneRecipe(props: ProductPanelProps): React.ReactNode {
  const { product, text } = props;
  return (
    <>
      <PriceSplit product={product} text={text} />
      <div className="costs-recipe-body">
        <div className="costs-recipe-lines">
          {product.recipeId === null && product.bomLines.length === 0 ? (
            <div className="costs-recipes-empty">
              <strong>{text.noRecipe}</strong>
              <span>{text.noRecipeHint}</span>
            </div>
          ) : (
            <RecipeLinesGrid {...props} />
          )}
        </div>
        <Levers {...props} />
      </div>
    </>
  );
}

/** One bar: the price of one piece split into its costs and the margin. */
function PriceSplit(
  props: Readonly<{ product: CalculatedProductMargin; text: RecipesText }>,
): React.ReactNode {
  const { product, text } = props;
  const currency = product.currency;
  const money = moneyOf(currency);
  const bom = product.ingredientUnitCostMinor + product.packagingUnitCostMinor;
  // A typed COGS replaces the recipe cost: split it as the recipe splits.
  const cogsScale = bom > 0 ? product.effectiveCogsUnitMinor / bom : 1;
  const price = Math.max(1, product.grossPriceMinor);
  const marginPct = ((product.netContributionUnitMinor / price) * 100).toFixed(
    1,
  );
  const parts = [
    {
      id: "ingredients",
      label: text.split.ingredients,
      minor: product.ingredientUnitCostMinor * cogsScale,
    },
    {
      id: "packaging",
      label: text.split.packaging,
      minor: product.packagingUnitCostMinor * cogsScale,
    },
    {
      id: "unsold",
      label: text.split.unsold,
      minor: product.wasteAndSurplusUnitMinor,
    },
    {
      id: "fees",
      label: text.split.taxFees,
      minor: product.includedTaxMinor + product.channelFeeMinor,
    },
    {
      id: "margin",
      label:
        product.netContributionUnitMinor >= 0
          ? text.split.margin(marginPct)
          : text.split.loss(marginPct),
      minor: product.netContributionUnitMinor,
    },
  ];
  const drawn = parts.filter((part) => part.minor > 0);
  const total = drawn.reduce((sum, part) => sum + part.minor, 0);
  const summary = parts.map((part) => `${part.label} ${money(part.minor)}`);
  return (
    <section
      className="costs-price-split"
      aria-label={text.whereItGoes(money(price))}
    >
      <h3 className="costs-price-split-title">
        {text.whereItGoes(money(product.grossPriceMinor))}
      </h3>
      <div
        className="costs-price-split-bar"
        role="img"
        aria-label={text.splitLabel(summary.join(", "))}
      >
        {drawn.map((part) => (
          <span
            key={part.id}
            className="costs-price-split-part"
            data-part={part.id}
            style={{ flexGrow: total > 0 ? part.minor / total : 0 }}
          />
        ))}
      </div>
      <ul className="costs-price-split-legend">
        {parts.map((part) => (
          <li
            key={part.id}
            data-part={part.id}
            className={part.minor < 0 ? "is-loss" : undefined}
          >
            <span className="costs-price-split-key" aria-hidden="true" />
            <span>{part.label}</span>
            <strong>{money(part.minor)}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A recipe line that a person can type in: its draft cell and its values. */
type EditableLine = Readonly<{
  cellKey: string;
  /** The quantity as the draft has it, and as the recipe saved it. */
  shown: string;
  savedText: string;
  unit: CostUnit;
}>;

function RecipeLinesGrid(props: ProductPanelProps): React.ReactNode {
  const { product, text } = props;
  const costsText = useMessages(COSTS_MESSAGES);
  const currency = product.currency;
  const money = moneyOf(currency);
  const [pickedItemId, setPickedItemId] = React.useState<string | null>(null);
  const recipe =
    product.recipeId === null
      ? undefined
      : props.overview.recipes.find((r) => r.recipeId === product.recipeId);
  const savedRecipe =
    product.recipeId === null
      ? undefined
      : props.savedOverview.recipes.find(
          (r) => r.recipeId === product.recipeId,
        );
  const lines = [...product.bomLines].sort(
    (a, b) => b.costPerBatchMinor - a.costPerBatchMinor,
  );
  const largest = lines[0]?.costPerBatchMinor ?? 0;
  const batchTotal = lines.reduce(
    (sum, line) => sum + line.costPerBatchMinor,
    0,
  );
  const pieceTotal = lines.reduce(
    (sum, line) => sum + line.costPerUnitMinor,
    0,
  );
  const lineId = (line: CalculatedProductBomLine): string =>
    `${line.source}:${line.inventoryItemId}`;

  const editable = new Map<string, EditableLine>();
  if (recipe !== undefined)
    for (const line of lines) {
      const input = recipe.inputs.find(
        (candidate) => candidate.inventoryItemId === line.inventoryItemId,
      );
      const savedInput = savedRecipe?.inputs.find(
        (candidate) => candidate.inventoryItemId === line.inventoryItemId,
      );
      if (
        line.source !== "recipe" ||
        input === undefined ||
        savedInput === undefined
      )
        continue;
      editable.set(line.inventoryItemId, {
        cellKey: recipeInputCellKey(recipe.recipeId, line.inventoryItemId),
        shown: quantityText(input.quantity),
        savedText: quantityText(savedInput.quantity),
        unit: input.quantity.unit,
      });
    }
  /** The value of a cell: what the person types, or the draft quantity. */
  const cellValue = (cell: EditableLine): string =>
    props.focusedCell?.cellKey === cell.cellKey
      ? props.focusedCell.raw
      : cell.shown;
  const change = (cell: EditableLine, raw: string): void =>
    props.onChangeRecipeQuantity(cell.cellKey, raw, cell.savedText, cell.unit);

  // The cell bar follows the last cell that had the focus.
  const isEditable = (line: CalculatedProductBomLine): boolean =>
    editable.has(line.inventoryItemId);
  const lastPicked = lines.findIndex(
    (line) => line.inventoryItemId === pickedItemId && isEditable(line),
  );
  const pickedIndex =
    lastPicked >= 0 ? lastPicked : lines.findIndex(isEditable);
  const pickedLine = pickedIndex >= 0 ? lines[pickedIndex] : undefined;
  const pickedCell =
    pickedLine === undefined
      ? undefined
      : editable.get(pickedLine.inventoryItemId);

  const quantityCell = (
    line: CalculatedProductBomLine,
    rowIndex: number,
  ): React.ReactNode => {
    const unitShort = costsText.unitShort[line.unit];
    const cell = editable.get(line.inventoryItemId);
    if (cell === undefined)
      return readonlyGridCell(
        rowIndex,
        "in_batch",
        text.inBatchCell(line.name),
        `${formatUnits(line.quantityPerBatch)} ${unitShort}`,
      );
    const peers = props.presence.peersByCell.get(cell.cellKey);
    return (
      <div
        className={`costs-cell-box${peers?.length ? " has-peer" : ""}`}
        style={peerCellStyle(peers)}
        onMouseDown={handleCellBoxMouseDown}
      >
        <CellPeerOutline peers={peers} below={rowIndex === 0} />
        {props.dirtyRecipeKeys.has(cell.cellKey) ? (
          <span className="costs-dirty-dot" aria-hidden="true" />
        ) : null}
        <input
          type="text"
          inputMode="decimal"
          className="costs-cell-input"
          disabled={!props.canEdit}
          data-sheet-row={rowIndex}
          data-sheet-col="in_batch"
          data-cell-key={cell.cellKey}
          aria-label={text.inBatchCell(line.name)}
          value={cellValue(cell)}
          onFocus={(event) => {
            setPickedItemId(line.inventoryItemId);
            props.onFocusCell(cell.cellKey, cell.shown, event.currentTarget);
          }}
          onBlur={() => props.onBlurCell(cell.cellKey)}
          onChange={(event) => change(cell, event.currentTarget.value)}
          onKeyDown={(event) => handleSheetKeyDown(event, rowIndex, "in_batch")}
        />
        <span className="costs-cell-affix">{unitShort}</span>
      </div>
    );
  };

  const columns: readonly CrmColumn<CalculatedProductBomLine>[] = [
    {
      id: "ingredient",
      label: text.column.ingredient,
      kind: "text",
      width: 216,
      minWidth: 180,
      value: (line) => line.name,
      render: (line) => (
        <div className="costs-product-meta">
          <span className="costs-product-title">{line.name}</span>
          <span
            className={`costs-product-sub${line.hasCostTerms ? "" : " costs-chain-warn"}`}
          >
            {line.source === "direct_packaging"
              ? text.packaging
              : text.source[line.costSource]}
          </span>
        </div>
      ),
    },
    {
      id: "inBatch",
      label: text.column.inBatch,
      kind: "number",
      width: 120,
      minWidth: 112,
      value: (line) => line.quantityPerBatch,
      cellProps: (line) => {
        const cell = editable.get(line.inventoryItemId);
        return cell === undefined ? undefined : { cellKey: cell.cellKey };
      },
      render: quantityCell,
    },
    {
      id: "price",
      label: text.column.price,
      kind: "number",
      align: "end",
      width: 120,
      minWidth: 100,
      value: (line) => line.effectiveRatePerBaseUnitMinor,
      render: (line, rowIndex) =>
        readonlyGridCell(
          rowIndex,
          "price",
          text.priceCell(line.name),
          rateText(line, currency, text, costsText.unitShort),
          "end",
        ),
    },
    {
      id: "costBatch",
      label: text.column.costBatch,
      kind: "number",
      align: "start",
      width: 200,
      minWidth: 160,
      value: (line) => Math.round(line.costPerBatchMinor),
      format: money,
      render: (line, rowIndex) =>
        readonlyGridCell(
          rowIndex,
          "cost_batch",
          text.costBatchCell(line.name),
          <CrmBar fraction={largest > 0 ? line.costPerBatchMinor / largest : 0}>
            {money(line.costPerBatchMinor)}{" "}
            <span className="costs-cell-muted">
              {batchTotal > 0
                ? `${Math.round((line.costPerBatchMinor / batchTotal) * 100)}%`
                : ""}
            </span>
          </CrmBar>,
        ),
    },
    {
      id: "perPiece",
      label: text.column.perPiece,
      kind: "number",
      align: "end",
      // Room for the name and its sort mark: a narrower column scrolls the grid.
      width: 104,
      minWidth: 104,
      value: (line) => Math.round(line.costPerUnitMinor),
      format: money,
      render: (line, rowIndex) =>
        readonlyGridCell(
          rowIndex,
          "per_piece",
          text.perPieceCell(line.name),
          money(line.costPerUnitMinor),
          "end",
        ),
    },
  ];
  const total: CrmSummaryRow = {
    id: "batch",
    cell: (columnId) =>
      columnId === "ingredient" ? (
        product.batchYield > 1 ? (
          text.oneBatch(formatUnits(product.batchYield))
        ) : (
          text.onePiece
        )
      ) : columnId === "costBatch" ? (
        <strong>{money(batchTotal)}</strong>
      ) : columnId === "perPiece" ? (
        <strong>{money(pieceTotal)}</strong>
      ) : null,
  };
  return (
    <>
      {pickedLine !== undefined && pickedCell !== undefined ? (
        <div className="costs-fx-bar" role="region" aria-label={text.cellBar}>
          <div className="costs-fx-top">
            <div className="costs-fx-coord">
              <span className="costs-fx-coord-cell">B{pickedIndex + 1}</span>
              <span className="costs-fx-coord-product">{pickedLine.name}</span>
              <span className="costs-fx-coord-sep">·</span>
              <span className="costs-fx-coord-col">{text.column.inBatch}</span>
            </div>
            <label className="costs-fx-input-wrap">
              <span className="costs-fx-badge" aria-hidden="true">
                fx
              </span>
              <input
                type="text"
                inputMode="decimal"
                className="costs-fx-input"
                disabled={!props.canEdit}
                aria-label={text.inBatchCell(pickedLine.name)}
                value={cellValue(pickedCell)}
                onFocus={(event) =>
                  props.onFocusCell(
                    pickedCell.cellKey,
                    pickedCell.shown,
                    event.currentTarget,
                  )
                }
                onBlur={() => props.onBlurCell(pickedCell.cellKey)}
                onChange={(event) =>
                  change(pickedCell, event.currentTarget.value)
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === "Escape")
                    event.currentTarget.blur();
                }}
              />
            </label>
            <div className="costs-fx-actions">
              <span className="costs-fx-preview">
                {text.cellBarHint(
                  costsText.unitShort[pickedCell.unit],
                  formatUnits(product.batchYield),
                )}
              </span>
            </div>
          </div>
        </div>
      ) : null}
      <CrmTable
        key={`recipe-lines:${product.productId}`}
        className="costs-crm-sheet costs-recipe-lines-table"
        label={text.lines}
        rows={lines}
        columns={columns}
        rowId={lineId}
        rowLabel={(line) => line.name}
        initialPinned={["ingredient"]}
        summaryRows={[total]}
        hideCalculations
      />
    </>
  );
}

type Lever = Readonly<{
  id: string;
  label: string;
  note: string;
  changes: readonly CostsSheetCellChange[];
  /** The daily gain of this product. */
  gainMinor: number;
}>;

type LeverCandidate = Omit<Lever, "gainMinor"> &
  Readonly<{
    /** Keeps the lever only when the plan with it passes. */
    holds?: (product: CalculatedProductMargin) => boolean;
    /** The note of a lever that also moves other products. */
    shopNote?: (shopGain: string) => string;
  }>;

/** The pieces of a day as squares: sold filled, unsold as an outline. */
function BakedAndSold(props: ProductPanelProps): React.ReactNode {
  const { product, text } = props;
  const baked = Math.round(product.producedUnits);
  const sold = Math.round(product.dailyTargetUnits);
  const unsold = baked - sold;
  if (product.fulfillmentKind !== "stocked" || unsold < 1) return null;
  const money = moneyOf(product.currency);
  return (
    <div className="costs-baked">
      {baked <= 72 ? (
        <div
          className="costs-baked-dots"
          role="img"
          aria-label={text.bakedLabel(baked, sold, unsold)}
        >
          {Array.from({ length: baked }, (_, index) => (
            <i key={index} data-sold={index < sold} />
          ))}
        </div>
      ) : null}
      <p className="costs-lever-note">
        {text.bakedNote(
          baked,
          sold,
          unsold,
          money(product.wasteAndSurplusUnitMinor),
        )}
      </p>
    </div>
  );
}

/** The levers of one product's margin, ranked by the daily profit they add. */
function Levers(props: ProductPanelProps): React.ReactNode {
  const { product, text } = props;
  const costsText = useMessages(COSTS_MESSAGES);
  const currency = product.currency;
  const money = moneyOf(currency);
  const levers = React.useMemo(
    () => leversOf(props, costsText.unitShort),
    // The levers follow the numbers of this product and the draft.
    [props.calculation, props.overview, product.productId],
  );
  const best = levers[0]?.gainMinor ?? 0;
  return (
    <aside className="costs-levers" aria-label={text.levers}>
      <h3 className="costs-levers-title">{text.levers}</h3>
      <BakedAndSold {...props} />
      {levers.length === 0 ? (
        <p className="costs-levers-none">{text.leverNone}</p>
      ) : (
        <ol className="costs-levers-list">
          {levers.map((lever) => (
            <li key={lever.id} className="costs-lever">
              <div className="costs-lever-top">
                <span className="costs-lever-label">{lever.label}</span>
                <span className="costs-lever-gain">
                  {text.leverGain(money(lever.gainMinor))}
                </span>
              </div>
              <CrmBar
                fraction={best > 0 ? lever.gainMinor / best : 0}
                tone="positive"
              >
                <span className="crm-sr-only">{money(lever.gainMinor)}</span>
              </CrmBar>
              <div className="costs-lever-bottom">
                <span className="costs-lever-note">{lever.note}</span>
                <button
                  type="button"
                  className="costs-control-btn"
                  disabled={!props.canEdit}
                  aria-label={text.tryLeverLabel(lever.label)}
                  onClick={() => props.onApplyChanges(lever.changes)}
                >
                  {text.tryLever}
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="costs-levers-hint">{text.tryHint}</p>
    </aside>
  );
}

function leversOf(
  props: ProductPanelProps,
  unitShort: Readonly<Record<CostUnit, string>>,
): readonly Lever[] {
  const { product, text } = props;
  const currency = product.currency;
  const digits = currencyDigits(currency);
  const money = moneyOf(currency);
  const candidates: LeverCandidate[] = [];

  // One batch fewer: the largest loss of unsold pieces that still needs it.
  const fewer = Math.round(product.batchesPerDay) - 1;
  const fewerPieces = fewer * product.batchYield;
  const rejectFactor = Math.max(
    0.05,
    1 - props.calculation.assumptions.prepRejectPct / 100,
  );
  const fewerSpoil =
    fewerPieces > 0
      ? 1 - product.dailyTargetUnits / (fewerPieces * rejectFactor)
      : -1;
  const bakesFewer =
    product.fulfillmentKind === "stocked" &&
    fewer >= 1 &&
    fewerSpoil >= 0 &&
    fewerSpoil * 100 < product.effectiveSpoilagePct;
  if (bakesFewer) {
    candidates.push({
      id: "batches",
      label: text.leverBatches(fewer, fewer + 1),
      note: text.leverBatchesNote(
        Math.round(fewerPieces - product.dailyTargetUnits),
        Math.round(product.producedUnits - product.dailyTargetUnits),
      ),
      changes: [
        {
          cellKey: productSpoilCellKey(product.productId),
          value: String(Math.floor(fewerSpoil * 10_000)),
        },
      ],
      holds: (next) => Math.round(next.batchesPerDay) === fewer,
    });
  } else if (
    product.fulfillmentKind === "stocked" &&
    product.wasteAndSurplusUnitMinor > 0 &&
    product.effectiveSpoilagePct >= 1
  ) {
    const from = product.effectiveSpoilagePct;
    const to = Math.round((from / 2) * 10) / 10;
    candidates.push({
      id: "spoil",
      label: text.leverSpoil(from.toFixed(1), to.toFixed(1)),
      note: text.leverSpoilNote,
      changes: [
        {
          cellKey: productSpoilCellKey(product.productId),
          value: String(Math.round(to * 100)),
        },
      ],
    });
  }

  const step = digits === 0 ? (product.grossPriceMinor >= 1_000 ? 50 : 20) : 50;
  candidates.push({
    id: "price",
    label: text.leverPrice(
      money(product.grossPriceMinor),
      money(product.grossPriceMinor + step),
    ),
    note: text.leverPriceNote,
    changes: [
      {
        cellKey: productPriceCellKey(product.productId),
        value: String(product.grossPriceMinor + step),
      },
    ],
  });

  const recipe =
    product.recipeId === null
      ? undefined
      : props.overview.recipes.find((r) => r.recipeId === product.recipeId);
  const costliest = [...product.bomLines]
    .filter((line) => line.source === "recipe")
    .sort((a, b) => b.costPerBatchMinor - a.costPerBatchMinor)[0];
  const input = recipe?.inputs.find(
    (candidate) => candidate.inventoryItemId === costliest?.inventoryItemId,
  );
  if (recipe !== undefined && costliest !== undefined && input !== undefined) {
    const now = input.quantity.amount / 10 ** input.quantity.scale;
    const less = Math.round(now * 0.9 * 100) / 100;
    if (less > 0 && less < now) {
      const unit = unitShort[input.quantity.unit];
      candidates.push({
        id: "less",
        label: text.leverLess(
          costliest.name,
          `${formatUnits(now)} ${unit}`,
          `${formatUnits(less)} ${unit}`,
        ),
        note: text.leverLessNote,
        changes: [
          {
            cellKey: recipeInputCellKey(recipe.recipeId, input.inventoryItemId),
            value: String(less),
          },
        ],
      });
    }
  }

  const priced = [...product.bomLines]
    .filter(
      (line) =>
        line.costSource === "standing_pack" || line.costSource === "bulk_tier",
    )
    .sort((a, b) => b.costPerUnitMinor - a.costPerUnitMinor)[0];
  const savedItem = props.savedOverview.items.find(
    (item) => item.id === priced?.inventoryItemId,
  );
  const draftItem = props.overview.items.find(
    (item) => item.id === priced?.inventoryItemId,
  );
  const terms = draftItem?.costTerms ?? null;
  if (priced !== undefined && savedItem !== undefined && terms !== null) {
    const major = (minor: number): string =>
      String(Math.round(minor * 0.9) / 10 ** digits);
    const usedIn =
      props.calculation.supplies.find(
        (usage) => usage.inventoryItemId === priced.inventoryItemId,
      )?.usedInProductCount ?? 1;
    candidates.push({
      id: "cheaper",
      label: text.leverCheaper(priced.name),
      note: text.leverCheaperNote(usedIn),
      shopNote:
        usedIn > 1
          ? (shopGain) => text.leverCheaperShop(shopGain, usedIn)
          : undefined,
      changes: changesForSupplyPatch(savedItem, currency, {
        packPriceMajor: major(terms.packPriceMinor),
        ...(terms.bulkTier !== null
          ? { bulkPackPriceMajor: major(terms.bulkTier.packPriceMinor) }
          : {}),
      }),
    });
  }

  const levers: Lever[] = [];
  for (const candidate of candidates) {
    const result = props.whatIf(candidate.changes, product.productId);
    if (result.productGainMinor < 1) continue;
    if (
      candidate.holds !== undefined &&
      (result.product === null || !candidate.holds(result.product))
    )
      continue;
    levers.push({
      id: candidate.id,
      label: candidate.label,
      note:
        candidate.shopNote !== undefined &&
        result.shopGainMinor > result.productGainMinor + 1
          ? candidate.shopNote(money(result.shopGainMinor))
          : candidate.note,
      changes: candidate.changes,
      gainMinor: result.productGainMinor,
    });
  }
  return levers.sort((a, b) => b.gainMinor - a.gainMinor);
}

/** Ingredients as rows, products as columns: the cost of each in one piece. */
function AllRecipesGrid(
  props: RecipesStageProps & Readonly<{ text: RecipesText }>,
): React.ReactNode {
  const { text, products } = props;
  const currency = props.calculation.summary.currency;
  const money = moneyOf(currency);
  type Row = Readonly<{
    itemId: string;
    name: string;
    rate: string;
    spendMinor: number;
    perPiece: ReadonlyMap<string, number>;
  }>;
  const costText = useMessages(COSTS_MESSAGES);
  const rowsById = new Map<
    string,
    { row: Row; perPiece: Map<string, number> }
  >();
  for (const product of products) {
    for (const line of product.bomLines) {
      let entry = rowsById.get(line.inventoryItemId);
      if (entry === undefined) {
        const perPiece = new Map<string, number>();
        entry = {
          perPiece,
          row: {
            itemId: line.inventoryItemId,
            name: line.name,
            rate: rateText(line, currency, text, costText.unitShort),
            spendMinor:
              props.calculation.supplies.find(
                (usage) => usage.inventoryItemId === line.inventoryItemId,
              )?.dailySpendMinor ?? 0,
            perPiece,
          },
        };
        rowsById.set(line.inventoryItemId, entry);
      }
      entry.perPiece.set(
        product.productId,
        (entry.perPiece.get(product.productId) ?? 0) + line.costPerUnitMinor,
      );
    }
  }
  const rows = [...rowsById.values()]
    .map((entry) => entry.row)
    .sort((a, b) => b.spendMinor - a.spendMinor);
  // A column is one recipe: its darkest cell is its costliest ingredient.
  const largestOf = new Map<string, number>();
  for (const row of rows)
    for (const [productId, value] of row.perPiece)
      largestOf.set(productId, Math.max(largestOf.get(productId) ?? 0, value));
  const selectedId = props.selectedProduct?.productId ?? null;
  const selectedClass = (productId: string): string | undefined =>
    productId === selectedId ? "costs-matrix-selected" : undefined;

  const columns: CrmColumn<Row>[] = [
    {
      id: "ingredient",
      label: text.column.ingredient,
      kind: "text",
      width: 220,
      minWidth: 170,
      value: (row) => row.name,
      render: (row) => (
        <div className="costs-product-meta">
          <span className="costs-product-title">{row.name}</span>
          <span className="costs-product-sub">{row.rate}</span>
        </div>
      ),
    },
    ...products.map((product): CrmColumn<Row> => ({
      id: product.productId,
      label: product.productTitle,
      kind: "number",
      align: "end",
      width: 112,
      minWidth: 92,
      headerClassName: selectedClass(product.productId),
      value: (row) => row.perPiece.get(product.productId) ?? null,
      format: money,
      cellProps: (row) => {
        const value = row.perPiece.get(product.productId) ?? 0;
        const largest = largestOf.get(product.productId) ?? 0;
        return {
          className: selectedClass(product.productId),
          style: {
            background: crmHeatBackground(largest > 0 ? value / largest : 0),
          },
        };
      },
      render: (row) => {
        const value = row.perPiece.get(product.productId);
        return value === undefined ? null : (
          <span className="costs-matrix-cell">{money(value)}</span>
        );
      },
    })),
    {
      id: "spend",
      label: text.spend,
      kind: "number",
      align: "end",
      width: 112,
      minWidth: 92,
      value: (row) => Math.round(row.spendMinor),
      format: money,
      render: (row) => money(row.spendMinor),
    },
  ];

  const byId = new Map(products.map((product) => [product.productId, product]));
  const summaryRow = (
    id: string,
    label: string,
    value: (product: CalculatedProductMargin) => React.ReactNode,
    tone?: (product: CalculatedProductMargin) => string | undefined,
    total?: React.ReactNode,
  ): CrmSummaryRow => ({
    id,
    cell: (columnId) => {
      if (columnId === "ingredient") return label;
      if (columnId === "spend") return total ?? null;
      const product = byId.get(columnId);
      return product === undefined ? null : value(product);
    },
    cellProps: (columnId) => {
      const product = byId.get(columnId);
      const classes = [
        product !== undefined ? selectedClass(product.productId) : undefined,
        product !== undefined && tone !== undefined ? tone(product) : undefined,
      ].filter(Boolean);
      return classes.length > 0 ? { className: classes.join(" ") } : undefined;
    },
  });
  const pct = (product: CalculatedProductMargin): number =>
    product.grossPriceMinor > 0
      ? (product.netContributionUnitMinor / product.grossPriceMinor) * 100
      : 0;
  const summary = props.calculation.summary;
  const summaryRows: readonly CrmSummaryRow[] = [
    summaryRow("cost", text.summary.cost, (p) =>
      money(p.effectiveCogsUnitMinor),
    ),
    summaryRow(
      "unsold",
      text.summary.unsold,
      (p) => money(p.wasteAndSurplusUnitMinor),
      (p) =>
        p.grossPriceMinor > 0 &&
        p.wasteAndSurplusUnitMinor / p.grossPriceMinor >= 0.15
          ? "costs-matrix-warn"
          : undefined,
    ),
    summaryRow("fees", text.summary.taxFees, (p) =>
      money(p.includedTaxMinor + p.channelFeeMinor),
    ),
    summaryRow("price", text.summary.price, (p) => money(p.grossPriceMinor)),
    summaryRow(
      "margin",
      text.summary.margin,
      (p) =>
        text.marginValue(money(p.netContributionUnitMinor), pct(p).toFixed(0)),
      (p) => (pct(p) < 25 ? "costs-matrix-warn" : "costs-matrix-ok"),
    ),
    summaryRow("sold", text.summary.sold, (p) =>
      formatUnits(p.dailyTargetUnits),
    ),
    summaryRow(
      "profit",
      text.summary.profit,
      (p) => money(p.dailyNetContributionMinor),
      undefined,
      money(summary.dailyNetContributionMinor),
    ),
  ];

  return (
    <section className="costs-matrix" aria-label={text.grid}>
      <div className="costs-matrix-head">
        <p className="costs-matrix-hint">{text.gridHint}</p>
        <span className="costs-matrix-follow">
          {text.follow}
          <ProductSelect {...props} className="costs-matrix-picker" size="sm" />
        </span>
      </div>
      <CrmTable
        key="recipes-matrix"
        className="costs-crm-sheet costs-matrix-table"
        label={text.grid}
        rows={rows}
        columns={columns}
        rowId={(row) => row.itemId}
        rowLabel={(row) => row.name}
        initialPinned={["ingredient"]}
        summaryRows={summaryRows}
        hideCalculations
      />
      <p className="costs-matrix-legend">
        <span>
          <i data-mark="heat" aria-hidden="true" />
          {text.legendHeat}
        </span>
        <span>
          <i data-mark="warn" aria-hidden="true" />
          {text.legendWarn}
        </span>
        <span>
          <i data-mark="ok" aria-hidden="true" />
          {text.legendOk}
        </span>
      </p>
    </section>
  );
}

/** The price of a line, in a unit that a chef reads: per kg, per L or each. */
function rateText(
  line: CalculatedProductBomLine,
  currency: string,
  text: RecipesText,
  unitShort: Readonly<Record<CostUnit, string>>,
): string {
  const rate = line.effectiveRatePerBaseUnitMinor;
  if (rate === null) return text.noPrice;
  if (line.baseUnit === "gram")
    return text.perUnit(
      formatMoneyMinor(Math.round(rate * 1000), currency),
      unitShort.kilogram,
    );
  if (line.baseUnit === "milliliter")
    return text.perUnit(
      formatMoneyMinor(Math.round(rate * 1000), currency),
      unitShort.liter,
    );
  if (line.baseUnit === "each")
    return text.each(formatMoneyMinor(Math.round(rate), currency));
  return text.perUnit(
    formatMoneyMinor(Math.round(rate), currency),
    unitShort[line.baseUnit],
  );
}

function formatUnits(value: number): string {
  return (Math.round(value * 100) / 100).toLocaleString("en-US");
}
