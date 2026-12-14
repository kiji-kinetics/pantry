import React from "react";
import { ArrowUpRight, Plus, X } from "lucide-react";
import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";
import {
  convertCostQuantity,
  partBatches,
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
  type CrmColumn,
  type CrmSummaryRow,
  handleSheetCellMouseDown,
  handleSheetKeyDown,
  readonlySheetCell,
  Select,
  SheetGrid,
} from "@kiji-kinetics/ui/index";
import { formatCostQuantity, formatCostRate } from "../costs/api";
import {
  blankLine,
  draftCost,
  draftWeights,
  draftYield,
  lineBaseQuantity,
  shareGaps,
  timedSteps,
  type DraftLine,
  type RecipeDraft,
} from "./recipe-draft";
import { unitCostText } from "./api";
import {
  lineQuantityText,
  RecipeMethod,
  stepIngredients,
} from "./recipe-method";
import { RecipeTimeline } from "./recipe-timeline";
import type { RecipesText } from "./recipes-messages";
import {
  IngredientCell,
  recipeCellKey,
  ingredientChoices,
  OutputKindField,
  SheetFooter,
  unitCell,
  type SheetFoot,
} from "./sheet-cells";
// The sheet is a Costs & margins grid: the same cells, borders and focus.
import "../costs/styles.css";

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

type Props = Readonly<{
  text: RecipesText;
  unitNames: Readonly<Record<CostUnit, string>>;
  recipeId: string;
  draft: RecipeDraft;
  items: RecipeCollection["items"];
  rates: ReadonlyMap<string, number | null> | null;
  currency: string;
  /** The recipe that makes each part, by inventory item. */
  made: MadeItems;
  /** The recipes that use the output of this recipe. */
  usedIn: readonly RecipeRevision[];
  /** The page shows the method of each recipe: an account preference. */
  methodShown: boolean;
  change(draft: RecipeDraft): void;
  chooseUnit(line: DraftLine, unit: CostUnit): void;
  /** Shows the sheet of another recipe: a part, or a recipe that uses this one. */
  openRecipe(recipeId: string): void;
  /** Makes this recipe the base of a set, with one new flavour. */
  addFlavour(): void;
  save(): void;
}> &
  SheetFoot;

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
        const maker = makerOf(line.itemId);
        return (
          <IngredientCell
            words={words}
            rowIndex={rowIndex}
            recipeId={props.recipeId}
            number={rowIndex + 1}
            itemId={line.itemId}
            choices={ingredientChoices({
              words,
              items,
              itemId: line.itemId,
              taken: new Set(
                draft.lines
                  .filter((other) => other.key !== line.key)
                  .map((other) => other.itemId),
              ),
              outputs: outputItemId === "" ? [] : [outputItemId],
              made: props.made,
              own: new Set([props.recipeId]),
            })}
            editable={editable}
            maker={maker}
            {...(maker === undefined
              ? {}
              : { partNote: partNote(line, maker) })}
            choose={(next) =>
              setLine(line.key, {
                itemId: next,
                unit: itemOf(next)?.baseUnit ?? null,
              })
            }
            openRecipe={props.openRecipe}
          />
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
        <div className="sheet-cell" onMouseDown={handleSheetCellMouseDown}>
          <input
            type="text"
            inputMode="decimal"
            className="costs-cell-input recipe-sheet-quantity"
            disabled={!editable}
            data-sheet-row={rowIndex}
            data-sheet-col="quantity"
            data-sheet-key={recipeCellKey(
              props.recipeId,
              line.itemId,
              "quantity",
            )}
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
      render: (line, rowIndex) =>
        unitCell({
          rowIndex,
          sheetKey: recipeCellKey(props.recipeId, line.itemId, "unit"),
          label: words.unitOf(lineName(line, rowIndex)),
          unit: line.unit,
          baseUnit: itemOf(line.itemId)?.baseUnit,
          unitNames: props.unitNames,
          editable,
          choose: (unit) => props.chooseUnit(line, unit),
        }),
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
        readonlySheetCell(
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
          "start",
          recipeCellKey(props.recipeId, line.itemId, "share"),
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
        return readonlySheetCell(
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
          recipeCellKey(props.recipeId, line.itemId, "cost"),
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

  const outputChoices = items.map((item) => ({
    value: item.id,
    label: words.item(
      item.name,
      props.unitNames[item.baseUnit],
      item.lifecycle === "active",
    ),
    active: item.lifecycle === "active",
  }));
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
        <OutputKindField
          text={text}
          value={draft.output.kind}
          choose={(kind) =>
            props.change({
              ...draft,
              output:
                kind === "stocked"
                  ? { kind: "stocked", itemId: "", amount: "" }
                  : { kind: "immediate" },
            })
          }
        />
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
        <SheetGrid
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
          <div className="recipe-sheet-adds">
            <button
              type="button"
              className="recipe-sheet-add"
              disabled={!editable}
              onClick={() => setLines([...draft.lines, blankLine()])}
            >
              <Plus size={14} aria-hidden="true" />
              <span>{words.add}</span>
            </button>
            {/* A saved recipe can become the base of a set of flavours. */}
            {props.revision === null ? null : (
              <button
                type="button"
                className="recipe-sheet-add"
                disabled={!editable}
                onClick={props.addFlavour}
              >
                <Plus size={14} aria-hidden="true" />
                <span>{words.addFlavour}</span>
              </button>
            )}
          </div>
        ) : null}
      </div>
      {props.methodShown ? (
        <RecipeTimeline
          words={text.timeline}
          recipeId={props.recipeId}
          name={draft.name.trim() === "" ? words.newRecipe : draft.name}
          steps={timedSteps(draft.method, null)}
          itemIds={draft.lines.map((line) => line.itemId)}
          made={props.made}
          openRecipe={props.openRecipe}
        />
      ) : null}
      {props.methodShown ? (
        <RecipeMethod
          words={words}
          steps={draft.method}
          ingredients={stepIngredients(draft.lines, items)}
          quantityOf={(itemId) =>
            lineQuantityText(
              draft.lines.find((line) => line.itemId === itemId),
              props.unitNames,
            )
          }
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
      <SheetFooter text={text} foot={props} />
    </form>
  );
}
