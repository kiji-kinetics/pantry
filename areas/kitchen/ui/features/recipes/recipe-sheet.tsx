import React from "react";
import { Link } from "react-router";
import { ArrowUpRight, Plus, X } from "lucide-react";
import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";
import {
  convertCostQuantity,
  partBatches,
  partContains,
  scaledQuantityAmount,
  type CostUnit,
  type MadeItems,
  type RecipeCollection,
  type RecipeItem,
} from "@kiji-kinetics/kitchen-control-api";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import {
  CrmBar,
  CrmTable,
  Select,
  type CrmColumn,
  type CrmSummaryRow,
} from "@kiji-kinetics/ui/index";
import {
  compatibleUnitsForBase,
  formatCostQuantity,
  formatCostRate,
} from "../costs/api";
import { readonlyGridCell } from "../costs/costs-grid-cells";
import {
  handleCellBoxMouseDown,
  handleSheetKeyDown,
} from "../costs/costs-sheet-focus";
import {
  blankLine,
  draftCost,
  draftWeights,
  draftYield,
  lineBaseQuantity,
  shareGaps,
  type DraftLine,
  type RecipeDraft,
} from "./recipe-draft";
import { unitCostText } from "./api";
import { RecipeMethod } from "./recipe-method";
import type { RecipesText } from "./recipes-messages";
// The sheet is a Costs & margins grid: the same cells, borders and focus.
import "../costs/styles.css";

export type SheetStatus = "idle" | "saving" | "uncertain" | "failed";

/** One thin bar of a share, with its percent; a dash for a line with none. */
function shareBar(
  share: number | null,
  tone: "accent" | "second",
  label: (percent: number) => string,
  largest: number,
): React.ReactNode {
  if (share === null)
    return (
      <CrmBar fraction={0} tone={tone}>
        <span className="costs-cell-muted">–</span>
      </CrmBar>
    );
  const percent = Math.round(share * 100);
  return (
    <CrmBar fraction={largest > 0 ? share / largest : 0} tone={tone}>
      <span className="costs-cell-muted" title={label(percent)}>
        {percent}%
      </span>
    </CrmBar>
  );
}

type IngredientChoice = Readonly<{
  value: string;
  label: string;
  active: boolean;
  /** Another recipe makes this item. */
  part: boolean;
}>;
function ingredientOption(choice: IngredientChoice): React.ReactNode {
  return (
    <Select.Item
      key={choice.value}
      value={choice.value}
      disabled={!choice.active}
    >
      {choice.label}
    </Select.Item>
  );
}

type Props = Readonly<{
  text: RecipesText;
  unitNames: Readonly<Record<CostUnit, string>>;
  recipeId: string;
  /** The saved revision; null for a recipe that is not saved yet. */
  revision: number | null;
  draft: RecipeDraft;
  dirty: boolean;
  status: SheetStatus;
  message: string;
  items: RecipeCollection["items"];
  rates: ReadonlyMap<string, number | null> | null;
  currency: string;
  /** The recipe that makes each part, by inventory item. */
  made: MadeItems;
  /** The recipes that use the output of this recipe. */
  usedIn: readonly RecipeRevision[];
  canEdit: boolean;
  /** The sheet hides the method until a person asks for it. */
  methodShown: boolean;
  showMethod(shown: boolean): void;
  /** The Costs & margins page on this recipe. */
  costsLink?: string;
  change(draft: RecipeDraft): void;
  chooseUnit(line: DraftLine, unit: CostUnit): void;
  /** Shows the sheet of another recipe: a part, or a recipe that uses this one. */
  openRecipe(recipeId: string): void;
  save(): void;
  discard(): void;
}>;

/**
 * One recipe as a sheet, in its row of the Recipes page: the name and the
 * output, one grid row for each ingredient with its quantity, its unit and
 * its cost, and the save of a new revision. An ingredient that another
 * recipe makes is a part: its row links to that recipe.
 */
export function RecipeSheet(props: Props): React.ReactNode {
  const { text, draft, items, rates, currency } = props;
  const words = text.sheet;
  const locked = props.status === "saving" || props.status === "uncertain";
  const editable = props.canEdit && !locked;
  const itemOf = (id: string): RecipeItem | undefined =>
    items.find((item) => item.id === id);
  const money = (minor: number): string =>
    formatMoneyMinor(Math.round(minor), currency);
  const cost = rates === null ? null : draftCost(draft, items, rates);
  const weights = draftWeights(draft, items);
  /** The share of a line in the cost of one batch, 0 to 1; null with no cost. */
  const costShare = (line: DraftLine): number | null => {
    const value = cost?.lines.get(line.key) ?? null;
    return cost === null || value === null || cost.total <= 0
      ? null
      : value / cost.total;
  };
  /** The share of a line in the weight of one batch; null with no weight. */
  const weightShare = (line: DraftLine): number | null => {
    const grams = weights.lines.get(line.key) ?? null;
    return grams === null || weights.total <= 0 ? null : grams / weights.total;
  };
  // The two bars of a row use one scale: the largest share fills the track.
  const largestShare = Math.max(
    0,
    ...draft.lines.flatMap((line) => [
      costShare(line) ?? 0,
      weightShare(line) ?? 0,
    ]),
  );
  const gaps =
    cost === null ? { costly: null, cheap: null } : shareGaps(cost, weights);
  const batchYield = draftYield(draft);

  const setLines = (lines: readonly DraftLine[]): void =>
    props.change({ ...draft, lines });
  const setLine = (key: string, patch: Partial<DraftLine>): void =>
    setLines(
      draft.lines.map((line) =>
        line.key === key ? { ...line, ...patch } : line,
      ),
    );
  const lineName = (line: DraftLine, index: number): string =>
    itemOf(line.itemId)?.name ?? words.ingredientNumber(index + 1);
  /** The other recipe that makes an item; undefined for a bought item. */
  const makerOf = (itemId: string): RecipeRevision | undefined => {
    const maker = props.made.get(itemId);
    return maker?.recipeId === props.recipeId ? undefined : maker;
  };
  const outputItemId =
    draft.output.kind === "stocked" ? draft.output.itemId : "";
  const outputItem = outputItemId === "" ? undefined : itemOf(outputItemId);

  /**
   * The items that a line can take: active, in no other line, and not made
   * with the output of this recipe.
   */
  const ingredientChoices = (line: DraftLine): readonly IngredientChoice[] => {
    const taken = new Set(
      draft.lines
        .filter((other) => other.key !== line.key)
        .map((other) => other.itemId),
    );
    return items
      .filter(
        (item) =>
          item.id === line.itemId ||
          (item.lifecycle === "active" &&
            !taken.has(item.id) &&
            (outputItemId === "" ||
              !partContains(props.made, item.id, outputItemId))),
      )
      .map((item) => ({
        value: item.id,
        label: words.ingredientItem(item.name, item.lifecycle === "active"),
        active: item.lifecycle === "active",
        part: makerOf(item.id) !== undefined,
      }));
  };
  /** How much of its recipe a part line needs, and the cost of the part. */
  const partNote = (line: DraftLine, maker: RecipeRevision): string => {
    const quantity = lineBaseQuantity(line, items);
    const batches =
      quantity === null
        ? null
        : partBatches(maker, quantity, (amount, itemId) => {
            const item = itemOf(itemId);
            return item === undefined
              ? null
              : convertCostQuantity(
                  scaledQuantityAmount(amount),
                  amount.unit,
                  item.baseUnit,
                );
          });
    const rate = rates?.get(line.itemId) ?? null;
    const item = itemOf(line.itemId);
    return [
      batches === null
        ? null
        : words.partBatches(
            batches.toLocaleString(portalLocale(), {
              maximumFractionDigits: 2,
            }),
            batches === 1,
          ),
      rate === null || item === undefined
        ? null
        : formatCostRate(rate, item.baseUnit, currency),
    ]
      .filter((fact) => fact !== null)
      .join(" · ");
  };

  const columns: CrmColumn<DraftLine>[] = [
    {
      id: "ingredient",
      label: text.ingredient,
      kind: "text",
      width: 222,
      minWidth: 200,
      value: (line) => itemOf(line.itemId)?.name ?? null,
      render: (line, rowIndex) => {
        const choices = ingredientChoices(line);
        const parts = choices.filter((choice) => choice.part);
        const others = choices.filter((choice) => !choice.part);
        const maker = makerOf(line.itemId);
        return (
          <div
            className={`costs-cell-box is-select${maker === undefined ? "" : " recipe-sheet-part"}`}
            onMouseDown={handleCellBoxMouseDown}
          >
            <Select.Root
              items={[{ value: "", label: words.chooseIngredient }, ...choices]}
              disabled={!editable}
              value={line.itemId}
              onValueChange={(next) => {
                if (typeof next !== "string" || next === "") return;
                setLine(line.key, {
                  itemId: next,
                  unit: itemOf(next)?.baseUnit ?? null,
                });
              }}
            >
              <Select.Trigger
                variant="ghost"
                className="costs-cell-select"
                data-sheet-row={rowIndex}
                data-sheet-col="ingredient"
                aria-label={words.ingredientNumber(rowIndex + 1)}
                onKeyDown={(event) => {
                  handleSheetKeyDown(event, rowIndex, "ingredient");
                  if (event.defaultPrevented) event.preventBaseUIHandler();
                }}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Popup align="start" alignItemWithTrigger={false}>
                {parts.length === 0 ? (
                  choices.map(ingredientOption)
                ) : (
                  <>
                    <Select.Group>
                      <Select.GroupLabel>{words.madeHere}</Select.GroupLabel>
                      {parts.map(ingredientOption)}
                    </Select.Group>
                    {others.length === 0 ? null : (
                      <>
                        <Select.Separator />
                        <Select.Group>
                          <Select.GroupLabel>
                            {words.otherItems}
                          </Select.GroupLabel>
                          {others.map(ingredientOption)}
                        </Select.Group>
                      </>
                    )}
                  </>
                )}
              </Select.Popup>
            </Select.Root>
            {maker === undefined ? null : (
              <>
                <button
                  type="button"
                  className="recipe-sheet-link"
                  aria-label={words.openRecipe(maker.name)}
                  onClick={() => props.openRecipe(maker.recipeId)}
                >
                  {words.part}
                  <ArrowUpRight size={12} aria-hidden="true" />
                </button>
                <span className="recipe-sheet-part-note">
                  {partNote(line, maker)}
                </span>
              </>
            )}
          </div>
        );
      },
    },
    {
      id: "quantity",
      label: words.quantity,
      kind: "number",
      width: 104,
      minWidth: 88,
      value: (line) => {
        const amount = Number(line.amount);
        return line.amount !== "" && Number.isFinite(amount) ? amount : null;
      },
      render: (line, rowIndex) => (
        <div className="costs-cell-box" onMouseDown={handleCellBoxMouseDown}>
          <input
            type="text"
            inputMode="decimal"
            className="costs-cell-input recipe-sheet-quantity"
            disabled={!editable}
            data-sheet-row={rowIndex}
            data-sheet-col="quantity"
            aria-label={words.quantityOf(lineName(line, rowIndex))}
            value={line.amount}
            onChange={(event) =>
              setLine(line.key, { amount: event.currentTarget.value })
            }
            onKeyDown={(event) =>
              handleSheetKeyDown(event, rowIndex, "quantity")
            }
          />
        </div>
      ),
    },
    {
      id: "unit",
      label: words.unit,
      kind: "text",
      width: 88,
      minWidth: 80,
      value: (line) => (line.unit === null ? null : props.unitNames[line.unit]),
      render: (line, rowIndex) => {
        const item = itemOf(line.itemId);
        const units =
          item === undefined ? [] : compatibleUnitsForBase(item.baseUnit);
        const label = words.unitOf(lineName(line, rowIndex));
        if (line.unit === null || units.length < 2)
          return readonlyGridCell(
            rowIndex,
            "unit",
            label,
            line.unit === null ? "" : props.unitNames[line.unit],
          );
        return (
          <div
            className="costs-cell-box is-select"
            onMouseDown={handleCellBoxMouseDown}
          >
            <Select.Root
              items={units.map((unit) => ({
                value: unit,
                label: props.unitNames[unit],
              }))}
              disabled={!editable}
              value={line.unit}
              onValueChange={(next) => {
                const unit = units.find((candidate) => candidate === next);
                if (unit !== undefined) props.chooseUnit(line, unit);
              }}
            >
              <Select.Trigger
                variant="ghost"
                className="costs-cell-select"
                data-sheet-row={rowIndex}
                data-sheet-col="unit"
                aria-label={label}
                onKeyDown={(event) => {
                  handleSheetKeyDown(event, rowIndex, "unit");
                  if (event.defaultPrevented) event.preventBaseUIHandler();
                }}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                {units.map((unit) => (
                  <Select.Item key={unit} value={unit}>
                    {props.unitNames[unit]}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
          </div>
        );
      },
    },
  ];
  // Two thin bars for each ingredient: its share of the weight over its
  // share of the cost. A recipe with no weight shows the cost alone.
  const showWeight = weights.total > 0;
  if (cost !== null || showWeight)
    columns.push({
      id: "share",
      label: words.share,
      kind: "display",
      width: 250,
      minWidth: 200,
      ...(cost !== null && showWeight
        ? {
            headerNote: (
              <>
                <span className="recipe-share-key" data-tone="second">
                  {words.weight}
                </span>
                <span className="recipe-share-key">{words.cost}</span>
              </>
            ),
          }
        : {}),
      render: (line, rowIndex) =>
        readonlyGridCell(
          rowIndex,
          "share",
          words.shareOf(lineName(line, rowIndex)),
          line.itemId === "" ? null : (
            <span className="recipe-share">
              {showWeight
                ? shareBar(
                    weightShare(line),
                    "second",
                    words.weightShare,
                    largestShare,
                  )
                : null}
              {cost === null
                ? null
                : shareBar(
                    costShare(line),
                    "accent",
                    words.costShare,
                    largestShare,
                  )}
            </span>
          ),
        ),
    });
  if (cost !== null)
    columns.push({
      id: "cost",
      label: words.cost,
      kind: "number",
      width: 150,
      minWidth: 96,
      value: (line) => {
        const value = cost.lines.get(line.key) ?? null;
        return value === null ? null : Math.round(value);
      },
      format: money,
      render: (line, rowIndex) => {
        const value = cost.lines.get(line.key) ?? null;
        return readonlyGridCell(
          rowIndex,
          "cost",
          words.costOf(lineName(line, rowIndex)),
          value === null ? (
            <span className="costs-cell-muted">
              {line.itemId !== "" && rates?.get(line.itemId) == null
                ? text.noPrice
                : ""}
            </span>
          ) : (
            money(value)
          ),
          "end",
        );
      },
    });
  if (props.canEdit)
    columns.push({
      id: "remove",
      label: "",
      kind: "display",
      width: 48,
      minWidth: 48,
      render: (line, rowIndex) => (
        <button
          type="button"
          className="recipe-sheet-remove"
          disabled={!editable}
          aria-label={words.remove(lineName(line, rowIndex))}
          onClick={() =>
            setLines(draft.lines.filter((other) => other.key !== line.key))
          }
        >
          <X size={15} aria-hidden="true" />
        </button>
      ),
    });

  const gapName = (key: string): string => {
    const index = draft.lines.findIndex((line) => line.key === key);
    const line = draft.lines[index];
    return line === undefined ? "" : lineName(line, index);
  };
  const total: CrmSummaryRow | null =
    cost === null
      ? null
      : {
          id: "total",
          cell: (columnId) =>
            columnId === "ingredient" ? (
              draft.output.kind === "stocked" ? (
                words.oneBatch
              ) : (
                words.oneServing
              )
            ) : columnId === "share" && weights.total > 0 ? (
              <span className="costs-cell-muted">
                {words.batchWeight(formatCostQuantity(weights.total, "gram"))}
              </span>
            ) : columnId === "cost" ? (
              <>
                <strong>{money(cost.total)}</strong>
                {batchYield === null ? null : (
                  <span className="costs-cell-muted">
                    {" · "}
                    {unitCostText(
                      text,
                      cost.total / batchYield,
                      outputItem?.baseUnit,
                      currency,
                    )}
                  </span>
                )}
              </>
            ) : null,
        };

  const outputKinds = [
    { value: "immediate", label: text.madeToOrder },
    { value: "stocked", label: words.addStock },
  ];
  const outputChoices = items.map((item) => ({
    value: item.id,
    label: words.item(
      item.name,
      props.unitNames[item.baseUnit],
      item.lifecycle === "active",
    ),
    active: item.lifecycle === "active",
  }));
  const showActions = props.canEdit && (props.dirty || props.revision === null);
  return (
    <form
      className="recipe-sheet"
      onSubmit={(event) => {
        event.preventDefault();
        props.save();
      }}
    >
      <fieldset className="recipe-sheet-head" disabled={!editable}>
        <label className="recipe-sheet-name">
          {words.name}
          <input
            required
            maxLength={200}
            autoFocus={props.revision === null}
            value={draft.name}
            onChange={(event) =>
              props.change({ ...draft, name: event.currentTarget.value })
            }
          />
        </label>
        <label>
          {words.output}
          <Select.Root
            items={outputKinds}
            value={draft.output.kind}
            onValueChange={(next) => {
              if (next === draft.output.kind) return;
              if (next === "stocked")
                props.change({
                  ...draft,
                  output: { kind: "stocked", itemId: "", amount: "" },
                });
              else if (next === "immediate")
                props.change({ ...draft, output: { kind: "immediate" } });
            }}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>
              {outputKinds.map((kind) => (
                <Select.Item key={kind.value} value={kind.value}>
                  {kind.label}
                </Select.Item>
              ))}
            </Select.Popup>
          </Select.Root>
        </label>
        {draft.output.kind === "stocked" ? (
          <>
            <label>
              {words.outputItem}
              <Select.Root
                required
                items={[
                  { value: "", label: words.chooseItem },
                  ...outputChoices,
                ]}
                value={draft.output.itemId}
                onValueChange={(next) => {
                  if (
                    typeof next === "string" &&
                    draft.output.kind === "stocked"
                  )
                    props.change({
                      ...draft,
                      output: { ...draft.output, itemId: next },
                    });
                }}
              >
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Popup>
                  <Select.Item value="">{words.chooseItem}</Select.Item>
                  {outputChoices.map((choice) => (
                    <Select.Item
                      key={choice.value}
                      value={choice.value}
                      disabled={!choice.active}
                    >
                      {choice.label}
                    </Select.Item>
                  ))}
                </Select.Popup>
              </Select.Root>
            </label>
            <label className="recipe-sheet-yield">
              {words.batchYield(
                outputItem === undefined
                  ? null
                  : props.unitNames[outputItem.baseUnit],
              )}
              <input
                required
                inputMode="decimal"
                value={draft.output.amount}
                onChange={(event) => {
                  if (draft.output.kind === "stocked")
                    props.change({
                      ...draft,
                      output: {
                        ...draft.output,
                        amount: event.currentTarget.value,
                      },
                    });
                }}
              />
            </label>
          </>
        ) : null}
      </fieldset>
      <div className="costs-sheet-page recipe-sheet-grid">
        <CrmTable
          key={`recipe-sheet:${props.recipeId}`}
          className="costs-crm-sheet recipe-sheet-table"
          label={words.linesOf(
            draft.name.trim() === "" ? words.newRecipe : draft.name,
          )}
          rows={draft.lines}
          columns={columns}
          rowId={(line) => line.key}
          rowLabel={(line) => lineName(line, draft.lines.indexOf(line))}
          summaryRows={total === null ? [] : [total]}
          hideCalculations
        />
        {gaps.costly === null && gaps.cheap === null ? null : (
          <p className="recipe-sheet-insight">
            {gaps.costly === null ? null : (
              <span>
                <strong>{gapName(gaps.costly.key)}</strong>
                {words.costsMuch(gaps.costly.weight, gaps.costly.cost)}
              </span>
            )}{" "}
            {gaps.cheap === null ? null : (
              <span>
                <strong>{gapName(gaps.cheap.key)}</strong>
                {words.costsLittle(gaps.cheap.weight, gaps.cheap.cost)}
              </span>
            )}
          </p>
        )}
        {props.canEdit ? (
          <button
            type="button"
            className="recipe-sheet-add"
            disabled={!editable}
            onClick={() => setLines([...draft.lines, blankLine()])}
          >
            <Plus size={14} aria-hidden="true" />
            <span>{words.add}</span>
          </button>
        ) : null}
      </div>
      {props.methodShown ? (
        <RecipeMethod
          words={words}
          unitNames={props.unitNames}
          steps={draft.method}
          lines={draft.lines}
          items={items}
          editable={editable}
          change={(method) => props.change({ ...draft, method })}
        />
      ) : null}
      {props.usedIn.length === 0 ? null : (
        <p className="recipe-sheet-used">
          <strong>{words.usedIn}</strong>
          {props.usedIn.map((recipe) => (
            <button
              key={recipe.recipeId}
              type="button"
              className="recipe-sheet-link"
              aria-label={words.openRecipe(recipe.name)}
              onClick={() => props.openRecipe(recipe.recipeId)}
            >
              {recipe.name}
              <ArrowUpRight size={12} aria-hidden="true" />
            </button>
          ))}
          <span>{words.usedInNote(props.usedIn.length)}</span>
        </p>
      )}
      <footer className="recipe-sheet-footer">
        <span className="recipe-sheet-revision">
          {props.revision === null
            ? words.notSavedYet
            : props.dirty
              ? words.revisionNext(props.revision)
              : words.revision(props.revision)}
        </span>
        {props.costsLink !== undefined && props.revision !== null ? (
          <Link to={props.costsLink}>{text.openCosts}</Link>
        ) : null}
        {draft.method.length === 0 && !props.canEdit ? null : (
          <button
            type="button"
            className="recipe-sheet-toggle"
            aria-expanded={props.methodShown}
            onClick={() => props.showMethod(!props.methodShown)}
          >
            {props.methodShown
              ? words.hideMethod
              : draft.method.length === 0
                ? words.showMethod
                : `${words.showMethod} · ${text.steps(draft.method.length)}`}
          </button>
        )}
        {props.message === "" ? null : (
          <p className="recipe-sheet-message" role="alert">
            {props.message}
          </p>
        )}
        {showActions ? (
          <span className="recipe-sheet-actions">
            <button type="button" disabled={locked} onClick={props.discard}>
              {words.discard}
            </button>
            <button
              className="primary-button"
              type="submit"
              disabled={props.status === "saving"}
            >
              {props.status === "saving"
                ? words.saving
                : props.status === "uncertain"
                  ? words.retry
                  : props.revision === null
                    ? text.create
                    : words.save}
            </button>
          </span>
        ) : null}
      </footer>
    </form>
  );
}
