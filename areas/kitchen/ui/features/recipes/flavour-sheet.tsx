import React from "react";
import { Plus, X } from "lucide-react";
import { RECIPE_FLAVOUR_LIMITS } from "@kiji-kinetics/commerce-contracts";
import type {
  CostUnit,
  MadeItems,
  RecipeCollection,
  RecipeItem,
} from "@kiji-kinetics/kitchen-control-api";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import {
  type CrmColumn,
  type CrmSummaryRow,
  handleSheetCellMouseDown,
  handleSheetKeyDown,
  readonlySheetCell,
  Select,
  SheetGrid,
} from "@kiji-kinetics/ui/index";
import { unitCostText } from "./api";
import {
  draftCost,
  draftYield,
  timedSteps,
  type RecipeDraft,
} from "./recipe-draft";
import { RecipeTimeline } from "./recipe-timeline";
import {
  amountRange,
  flavourCellTone,
  memberAmount,
  removeSetRow,
  replaceSetItem,
  setRows,
  typeSetAmount,
  type SetMember,
  type SetRow,
} from "./recipe-flavours";
import { RecipeMethod, stepIngredients } from "./recipe-method";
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

type Props = Readonly<{
  text: RecipesText;
  unitNames: Readonly<Record<CostUnit, string>>;
  /** The flavours of the set, with the base first. */
  members: readonly SetMember[];
  items: RecipeCollection["items"];
  rates: ReadonlyMap<string, number | null> | null;
  currency: string;
  made: MadeItems;
  methodShown: boolean;
  /** Replaces the drafts of some flavours, by recipe. */
  change(drafts: ReadonlyMap<string, RecipeDraft>): void;
  /** The unit that a person types a row in, for each flavour. */
  chooseUnit(row: SetRow, unit: CostUnit): void;
  addFlavour(): void;
  /** Takes a flavour out of the set: it becomes a recipe of its own. */
  removeFlavour(recipeId: string): void;
  openRecipe(recipeId: string): void;
  save(): void;
}> &
  SheetFoot;

/** A row of the grid: the names, the stock items, then the ingredients. */
type GridRow =
  | Readonly<{ kind: "name" }>
  | Readonly<{ kind: "output" }>
  | Readonly<{ kind: "line"; row: SetRow; number: number }>;

function columnOf(member: SetMember): string {
  return `flavour:${member.id}`;
}

/**
 * A set of flavours as one sheet, in its row of the Recipes page: one grid
 * row for each ingredient and one column for each flavour. The first column
 * is the base. A quantity that is the same as the base is quiet; a quantity
 * that a flavour changes is filled.
 */
export function FlavourSheet(props: Props): React.ReactNode {
  const { text, members, items, rates, currency } = props;
  const words = text.sheet;
  const base = members[0];
  // A row that a person added and that no flavour has a quantity for yet.
  const [added, setAdded] = React.useState<readonly SetRow[]>([]);
  if (base === undefined) return null;
  const locked = props.status === "saving" || props.status === "uncertain";
  const editable = props.canEdit && !locked;
  const stocked = base.draft.output.kind === "stocked";
  const itemOf = (id: string): RecipeItem | undefined =>
    items.find((item) => item.id === id);
  const money = (minor: number): string =>
    formatMoneyMinor(Math.round(minor), currency);
  const rows = setRows(members, added);
  const own = new Set(members.map((member) => member.id));
  const outputs = members.flatMap((member) =>
    member.draft.output.kind === "stocked" && member.draft.output.itemId !== ""
      ? [member.draft.output.itemId]
      : [],
  );
  const rowName = (row: SetRow, number: number): string =>
    itemOf(row.itemId)?.name ?? words.ingredientNumber(number);
  const flavourName = (member: SetMember): string =>
    member.draft.flavour?.name.trim() || words.newFlavour;
  const one = (id: string, draft: RecipeDraft): void =>
    props.change(new Map([[id, draft]]));
  /** The same change of each flavour. */
  const all = (change: (draft: RecipeDraft) => RecipeDraft): void =>
    props.change(
      new Map(members.map((member) => [member.id, change(member.draft)])),
    );

  const setName = base.draft.flavour?.setName ?? "";
  /** The name that the recipe of a flavour gets from its set. */
  const recipeName = (set: string, flavour: string): string =>
    text.flavourRecipeName(set.trim(), flavour.trim());
  /**
   * The draft of a member with another name of its flavour or of its set. A
   * recipe name that came from those names follows them; a name that a
   * person gave stays.
   */
  const renamed = (
    member: SetMember,
    next: Readonly<{ set: string; flavour: string }>,
  ): RecipeDraft => {
    const { draft } = member;
    if (draft.flavour === null) return draft;
    const follows =
      draft.name === "" ||
      draft.name === recipeName(setName, draft.flavour.name);
    return {
      ...draft,
      name: follows ? recipeName(next.set, next.flavour) : draft.name,
      flavour: {
        ...draft.flavour,
        name: next.flavour,
        setName: member.id === base.id ? next.set : "",
      },
    };
  };
  const rename = (member: SetMember, flavour: string): void =>
    one(member.id, renamed(member, { set: setName, flavour }));
  const renameSet = (set: string): void =>
    props.change(
      new Map(
        members.map((member) => [
          member.id,
          renamed(member, { set, flavour: member.draft.flavour?.name ?? "" }),
        ]),
      ),
    );

  const gridRows: GridRow[] = [
    { kind: "name" },
    ...(stocked ? [{ kind: "output" } as const] : []),
    ...rows.map((row, index) => ({
      kind: "line" as const,
      row,
      number: index + 1,
    })),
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

  const columns: CrmColumn<GridRow>[] = [
    {
      id: "ingredient",
      label: text.ingredient,
      kind: "text",
      width: 232,
      minWidth: 200,
      value: (entry) =>
        entry.kind === "line" ? (itemOf(entry.row.itemId)?.name ?? null) : null,
      render: (entry, rowIndex) => {
        if (entry.kind !== "line")
          return readonlySheetCell(
            rowIndex,
            "ingredient",
            entry.kind === "name" ? words.flavourName : words.outputItem,
            <strong className="recipe-flavour-label">
              {entry.kind === "name" ? words.flavourName : words.outputItem}
            </strong>,
          );
        const { row } = entry;
        const maker = props.made.get(row.itemId);
        return (
          <IngredientCell
            words={words}
            rowIndex={rowIndex}
            recipeId={base.id}
            number={entry.number}
            itemId={row.itemId}
            choices={ingredientChoices({
              words,
              items,
              itemId: row.itemId,
              taken: new Set(
                rows
                  .filter((other) => other.key !== row.key)
                  .map((other) => other.itemId),
              ),
              outputs,
              made: props.made,
              own,
            })}
            editable={editable}
            maker={
              maker !== undefined && !own.has(maker.recipeId)
                ? maker
                : undefined
            }
            choose={(next) => {
              const unit = itemOf(next)?.baseUnit;
              if (unit === undefined) return;
              setAdded(
                added.map((other) =>
                  other.key === row.key
                    ? { ...other, itemId: next, unit }
                    : other,
                ),
              );
              if (row.itemId !== "")
                props.change(
                  replaceSetItem(members, row.itemId, { itemId: next, unit }),
                );
            }}
            openRecipe={props.openRecipe}
          />
        );
      },
    },
    {
      id: "unit",
      label: words.unit,
      kind: "text",
      width: 84,
      minWidth: 76,
      value: (entry) =>
        entry.kind === "line" && entry.row.unit !== null
          ? props.unitNames[entry.row.unit]
          : null,
      render: (entry, rowIndex) =>
        entry.kind === "line"
          ? unitCell({
              rowIndex,
              sheetKey: recipeCellKey(base.id, entry.row.itemId, "unit"),
              label: words.unitOf(rowName(entry.row, entry.number)),
              unit: entry.row.unit,
              baseUnit: itemOf(entry.row.itemId)?.baseUnit,
              unitNames: props.unitNames,
              editable,
              choose: (unit) => {
                setAdded(
                  added.map((other) =>
                    other.key === entry.row.key ? { ...other, unit } : other,
                  ),
                );
                props.chooseUnit(entry.row, unit);
              },
            })
          : readonlySheetCell(rowIndex, "unit", words.unit, ""),
    },
    ...members.map((member): CrmColumn<GridRow> => {
      const column = columnOf(member);
      const name = flavourName(member);
      const isBase = member.id === base.id;
      return {
        id: column,
        label: name,
        kind: "display",
        width: 132,
        minWidth: 112,
        align: "end",
        ...(isBase
          ? {
              headerNote: (
                <span className="recipe-flavour-base">{words.baseFlavour}</span>
              ),
            }
          : {}),
        cellProps: (entry) =>
          entry.kind === "line"
            ? {
                className: `recipe-flavour-cell is-${flavourCellTone(member, base, entry.row.itemId, items)}`,
              }
            : undefined,
        render: (entry, rowIndex) => {
          if (entry.kind === "name")
            return (
              <div
                className="sheet-cell recipe-flavour-name"
                onMouseDown={handleSheetCellMouseDown}
              >
                <input
                  type="text"
                  className="costs-cell-input"
                  disabled={!editable}
                  maxLength={RECIPE_FLAVOUR_LIMITS.name}
                  data-sheet-row={rowIndex}
                  data-sheet-col={column}
                  data-sheet-key={`${member.id}:name`}
                  aria-label={words.flavourNameOf(name)}
                  placeholder={words.newFlavour}
                  value={member.draft.flavour?.name ?? ""}
                  onChange={(event) =>
                    rename(member, event.currentTarget.value)
                  }
                  onKeyDown={(event) =>
                    handleSheetKeyDown(event, rowIndex, column)
                  }
                />
                {isBase || !props.canEdit ? null : (
                  <button
                    type="button"
                    className="recipe-sheet-remove"
                    disabled={!editable}
                    aria-label={words.removeFlavour(name)}
                    title={words.removeFlavour(name)}
                    onClick={() => props.removeFlavour(member.id)}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          if (entry.kind === "output") {
            const { output } = member.draft;
            return (
              <div
                className="sheet-cell is-select"
                onMouseDown={handleSheetCellMouseDown}
              >
                <Select.Root
                  items={[
                    { value: "", label: words.chooseItem },
                    ...outputChoices,
                  ]}
                  disabled={!editable}
                  value={output.kind === "stocked" ? output.itemId : ""}
                  onValueChange={(next) => {
                    if (typeof next === "string" && output.kind === "stocked")
                      one(member.id, {
                        ...member.draft,
                        output: { ...output, itemId: next },
                      });
                  }}
                >
                  <Select.Trigger
                    variant="ghost"
                    className="sheet-cell-select"
                    data-sheet-row={rowIndex}
                    data-sheet-col={column}
                    data-sheet-key={`${member.id}:output`}
                    aria-label={words.outputItemOf(name)}
                    onKeyDown={(event) => {
                      handleSheetKeyDown(event, rowIndex, column);
                      if (event.defaultPrevented) event.preventBaseUIHandler();
                    }}
                  >
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Popup alignItemWithTrigger={false}>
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
              </div>
            );
          }
          const { row } = entry;
          const tone = flavourCellTone(member, base, row.itemId, items);
          return (
            <div className="sheet-cell" onMouseDown={handleSheetCellMouseDown}>
              <input
                type="text"
                inputMode="decimal"
                className="costs-cell-input recipe-sheet-quantity"
                disabled={!editable || row.itemId === ""}
                data-sheet-row={rowIndex}
                data-sheet-col={column}
                data-sheet-key={recipeCellKey(
                  member.id,
                  row.itemId,
                  "quantity",
                )}
                aria-label={words.quantityIn(rowName(row, entry.number), name)}
                title={
                  tone === "same"
                    ? words.sameAsBase
                    : tone === "absent"
                      ? words.notInFlavour
                      : undefined
                }
                placeholder={tone === "absent" ? "–" : ""}
                value={memberAmount(member, row) ?? ""}
                onChange={(event) =>
                  props.change(
                    typeSetAmount(
                      members,
                      member.id,
                      row,
                      event.currentTarget.value,
                      items,
                    ),
                  )
                }
                onKeyDown={(event) =>
                  handleSheetKeyDown(event, rowIndex, column)
                }
              />
            </div>
          );
        },
      };
    }),
  ];
  if (props.canEdit)
    columns.push({
      id: "remove",
      label: "",
      kind: "display",
      width: 48,
      minWidth: 48,
      render: (entry) =>
        entry.kind !== "line" ? null : (
          <button
            type="button"
            className="recipe-sheet-remove"
            disabled={!editable}
            aria-label={words.remove(rowName(entry.row, entry.number))}
            onClick={() => {
              setAdded(added.filter((other) => other.key !== entry.row.key));
              if (entry.row.itemId !== "")
                props.change(removeSetRow(members, entry.row.itemId));
            }}
          >
            <X size={15} aria-hidden="true" />
          </button>
        ),
    });

  const costs = new Map(
    members.map((member) => [
      columnOf(member),
      {
        member,
        cost: rates === null ? null : draftCost(member.draft, items, rates),
      },
    ]),
  );
  const batchYield = draftYield(base.draft);
  const baseOutput = base.draft.output;
  const outputUnit =
    baseOutput.kind === "stocked"
      ? itemOf(baseOutput.itemId)?.baseUnit
      : undefined;
  const summary: CrmSummaryRow[] =
    rates === null
      ? []
      : [
          {
            id: "batch",
            cell: (columnId) => {
              if (columnId === "ingredient")
                return stocked ? words.oneBatch : words.oneServing;
              const entry = costs.get(columnId);
              return entry === undefined || entry.cost === null ? null : (
                <strong
                  className={entry.cost.complete ? "" : "costs-cell-muted"}
                >
                  {money(entry.cost.total)}
                </strong>
              );
            },
          },
          ...(stocked
            ? [
                {
                  id: "each",
                  cell: (columnId: string) => {
                    if (columnId === "ingredient")
                      return batchYield === null
                        ? words.eachOf
                        : words.eachOfBatch(
                            baseOutput.kind === "stocked"
                              ? baseOutput.amount
                              : "",
                          );
                    const entry = costs.get(columnId);
                    const made = entry && draftYield(entry.member.draft);
                    return entry === undefined ||
                      entry.cost === null ||
                      made == null ? null : (
                      <span
                        className={
                          entry.cost.complete ? "" : "costs-cell-muted"
                        }
                      >
                        {unitCostText(
                          text,
                          entry.cost.total / made,
                          outputUnit,
                          currency,
                        )}
                      </span>
                    );
                  },
                } satisfies CrmSummaryRow,
              ]
            : []),
        ];

  /** The quantity of an ingredient in a step: of one flavour, or of all. */
  const quantityOf = (
    itemId: string,
    flavour: string | null,
  ): string | null => {
    const row = rows.find((candidate) => candidate.itemId === itemId);
    if (row === undefined || row.unit === null) return null;
    const unit = props.unitNames[row.unit];
    if (flavour !== null) {
      const member = members.find((candidate) => candidate.id === flavour);
      const amount =
        member === undefined ? null : (memberAmount(member, row)?.trim() ?? "");
      return amount === null || amount === "" ? null : `${amount} ${unit}`;
    }
    const range = amountRange(members, row);
    if (range === null) return null;
    return range.least === range.most
      ? `${range.least} ${unit}`
      : `${range.least}–${range.most} ${unit}`;
  };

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
            maxLength={RECIPE_FLAVOUR_LIMITS.setName}
            value={setName}
            onChange={(event) => renameSet(event.currentTarget.value)}
          />
        </label>
        <OutputKindField
          text={text}
          value={baseOutput.kind}
          choose={(kind) =>
            all((draft) => ({
              ...draft,
              output:
                kind === "stocked"
                  ? { kind: "stocked", itemId: "", amount: "" }
                  : { kind: "immediate" },
            }))
          }
        />
        {baseOutput.kind === "stocked" ? (
          <label className="recipe-sheet-yield">
            {words.batchYield(
              outputUnit === undefined ? null : props.unitNames[outputUnit],
            )}
            <input
              required
              inputMode="decimal"
              value={baseOutput.amount}
              onChange={(event) => {
                const amount = event.currentTarget.value;
                all((draft) =>
                  draft.output.kind === "stocked"
                    ? { ...draft, output: { ...draft.output, amount } }
                    : draft,
                );
              }}
            />
          </label>
        ) : null}
      </fieldset>
      <div className="costs-sheet-page recipe-sheet-grid">
        <SheetGrid
          key={`flavour-sheet:${base.id}`}
          className="costs-crm-sheet recipe-sheet-table recipe-flavour-table"
          label={words.linesOf(
            setName.trim() === "" ? words.newRecipe : setName,
          )}
          rows={gridRows}
          columns={columns}
          rowId={(entry) =>
            entry.kind === "line" ? entry.row.key : entry.kind
          }
          rowLabel={(entry) =>
            entry.kind === "line"
              ? rowName(entry.row, entry.number)
              : entry.kind === "name"
                ? words.flavourName
                : words.outputItem
          }
          summaryRows={summary}
          hideCalculations
        />
        <p className="recipe-flavour-key">
          <span data-tone="same">{words.keySame}</span>
          <span data-tone="changed">{words.keyChanged}</span>
          <span>{words.keyAbsent}</span>
        </p>
        {props.canEdit ? (
          <div className="recipe-sheet-adds">
            <button
              type="button"
              className="recipe-sheet-add"
              disabled={!editable}
              onClick={() =>
                setAdded([
                  ...added,
                  {
                    key: `added:${crypto.randomUUID()}`,
                    itemId: "",
                    unit: null,
                  },
                ])
              }
            >
              <Plus size={14} aria-hidden="true" />
              <span>{words.add}</span>
            </button>
            <button
              type="button"
              className="recipe-sheet-add"
              disabled={!editable}
              onClick={props.addFlavour}
            >
              <Plus size={14} aria-hidden="true" />
              <span>{words.addFlavour}</span>
            </button>
          </div>
        ) : null}
      </div>
      {props.methodShown ? (
        <RecipeTimeline
          words={text.timeline}
          recipeId={base.id}
          name={setName.trim() === "" ? words.newRecipe : setName}
          // The steps that each flavour shares, and the steps of the base.
          steps={timedSteps(base.draft.method, base.id)}
          itemIds={rows.map((row) => row.itemId)}
          made={props.made}
          openRecipe={props.openRecipe}
        />
      ) : null}
      {props.methodShown ? (
        <RecipeMethod
          words={words}
          steps={base.draft.method}
          ingredients={stepIngredients(rows, items)}
          quantityOf={quantityOf}
          flavours={members.map((member) => ({
            id: member.id,
            name: flavourName(member),
          }))}
          editable={editable}
          change={(method) => one(base.id, { ...base.draft, method })}
        />
      ) : null}
      <SheetFooter
        text={text}
        foot={{
          ...props,
          discard: () => {
            setAdded([]);
            props.discard();
          },
        }}
      />
    </form>
  );
}
