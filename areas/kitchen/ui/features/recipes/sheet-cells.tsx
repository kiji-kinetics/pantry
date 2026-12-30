import React from "react";
import { Link } from "react-router";
import { ArrowUpRight } from "lucide-react";
import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";
import {
  partContains,
  type CostUnit,
  type MadeItems,
  type RecipeCollection,
} from "@kiji-kinetics/kitchen-control-api";
import {
  Button,
  handleSheetCellMouseDown,
  handleSheetKeyDown,
  readonlySheetCell,
  Select,
} from "@kiji-kinetics/ui/index";
import { compatibleUnitsForBase } from "../costs/api";
import type { RecipesText } from "./recipes-messages";

export type SheetStatus = "idle" | "saving" | "uncertain" | "failed";

type Words = RecipesText["sheet"];

export type IngredientChoice = Readonly<{
  value: string;
  label: string;
  active: boolean;
  part: boolean;
}>;

export function ingredientChoices(
  input: Readonly<{
    words: Words;
    items: RecipeCollection["items"];
    itemId: string;
    taken: ReadonlySet<string>;
    outputs: readonly string[];
    made: MadeItems;
    own: ReadonlySet<string>;
  }>,
): readonly IngredientChoice[] {
  const { items, made, words } = input;
  return items
    .filter(
      (item) =>
        item.id === input.itemId ||
        (item.lifecycle === "active" &&
          !input.taken.has(item.id) &&
          !input.outputs.some((output) => partContains(made, item.id, output))),
    )
    .map((item) => {
      const maker = made.get(item.id);
      return {
        value: item.id,
        label: words.ingredientItem(item.name, item.lifecycle === "active"),
        active: item.lifecycle === "active",
        part: maker !== undefined && !input.own.has(maker.recipeId),
      };
    });
}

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

export function recipeCellKey(
  recipeId: string,
  itemId: string,
  column: string,
): string | undefined {
  return itemId === "" ? undefined : `${recipeId}:${itemId}:${column}`;
}

export function IngredientCell(
  props: Readonly<{
    words: Words;
    rowIndex: number;
    recipeId: string;
    number: number;
    itemId: string;
    choices: readonly IngredientChoice[];
    editable: boolean;
    maker: RecipeRevision | undefined;
    partNote?: string;
    choose(itemId: string): void;
    openRecipe(recipeId: string): void;
  }>,
): React.ReactNode {
  const { words, choices, maker, rowIndex } = props;
  const parts = choices.filter((choice) => choice.part);
  const others = choices.filter((choice) => !choice.part);
  return (
    <div
      className={`sheet-cell is-select${maker === undefined ? "" : " recipe-sheet-part"}`}
      onMouseDown={handleSheetCellMouseDown}
    >
      <Select.Root
        items={[{ value: "", label: words.chooseIngredient }, ...choices]}
        disabled={!props.editable}
        value={props.itemId}
        onValueChange={(next) => {
          if (typeof next === "string" && next !== "") props.choose(next);
        }}
      >
        <Select.Trigger
          variant="ghost"
          className="sheet-cell-select"
          data-sheet-row={rowIndex}
          data-sheet-col="ingredient"
          data-sheet-key={recipeCellKey(
            props.recipeId,
            props.itemId,
            "ingredient",
          )}
          aria-label={words.ingredientNumber(props.number)}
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
                    <Select.GroupLabel>{words.otherItems}</Select.GroupLabel>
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
          {props.partNote === undefined ? null : (
            <span className="recipe-sheet-part-note">{props.partNote}</span>
          )}
        </>
      )}
    </div>
  );
}

export function unitCell(
  props: Readonly<{
    rowIndex: number;
    sheetKey: string | undefined;
    label: string;
    unit: CostUnit | null;
    baseUnit: CostUnit | undefined;
    unitNames: Readonly<Record<CostUnit, string>>;
    editable: boolean;
    choose(unit: CostUnit): void;
  }>,
): React.ReactNode {
  const { rowIndex, unit, unitNames } = props;
  const units =
    props.baseUnit === undefined ? [] : compatibleUnitsForBase(props.baseUnit);
  if (unit === null || units.length < 2)
    return readonlySheetCell(
      rowIndex,
      "unit",
      props.label,
      unit === null ? "" : unitNames[unit],
      "start",
      props.sheetKey,
    );
  return (
    <div
      className="sheet-cell is-select"
      onMouseDown={handleSheetCellMouseDown}
    >
      <Select.Root
        items={units.map((choice) => ({
          value: choice,
          label: unitNames[choice],
        }))}
        disabled={!props.editable}
        value={unit}
        onValueChange={(next) => {
          const chosen = units.find((candidate) => candidate === next);
          if (chosen !== undefined) props.choose(chosen);
        }}
      >
        <Select.Trigger
          variant="ghost"
          className="sheet-cell-select"
          data-sheet-row={rowIndex}
          data-sheet-col="unit"
          data-sheet-key={props.sheetKey}
          aria-label={props.label}
          onKeyDown={(event) => {
            handleSheetKeyDown(event, rowIndex, "unit");
            if (event.defaultPrevented) event.preventBaseUIHandler();
          }}
        >
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>
          {units.map((choice) => (
            <Select.Item key={choice} value={choice}>
              {unitNames[choice]}
            </Select.Item>
          ))}
        </Select.Popup>
      </Select.Root>
    </div>
  );
}

export type SheetFoot = Readonly<{
  revision: number | null;
  dirty: boolean;
  status: SheetStatus;
  message: string;
  canEdit: boolean;
  costsLink?: string;
  openCard(): void;
  discard(): void;
}>;

export function OutputKindField(
  props: Readonly<{
    text: RecipesText;
    value: "immediate" | "stocked";
    choose(kind: "immediate" | "stocked"): void;
  }>,
): React.ReactNode {
  const kinds = [
    { value: "immediate", label: props.text.madeToOrder },
    { value: "stocked", label: props.text.sheet.addStock },
  ];
  return (
    <label>
      {props.text.sheet.output}
      <Select.Root
        items={kinds}
        value={props.value}
        onValueChange={(next) => {
          if (
            next !== props.value &&
            (next === "stocked" || next === "immediate")
          )
            props.choose(next);
        }}
      >
        <Select.Trigger>
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>
          {kinds.map((kind) => (
            <Select.Item key={kind.value} value={kind.value}>
              {kind.label}
            </Select.Item>
          ))}
        </Select.Popup>
      </Select.Root>
    </label>
  );
}

export function SheetFooter(
  input: Readonly<{ text: RecipesText; foot: SheetFoot }>,
): React.ReactNode {
  const { text, foot: props } = input;
  const { revision } = props;
  const words = text.sheet;
  const locked = props.status === "saving" || props.status === "uncertain";
  const showActions = props.canEdit && (props.dirty || revision === null);
  return (
    <footer className="recipe-sheet-footer">
      <span className="recipe-sheet-revision">
        {revision === null
          ? words.notSavedYet
          : props.dirty
            ? words.revisionNext(revision)
            : words.revision(revision)}
      </span>
      {props.costsLink !== undefined && revision !== null ? (
        <Link to={props.costsLink}>{text.openCosts}</Link>
      ) : null}
      {revision === null ? null : (
        <Button variant="link" onClick={props.openCard}>
          {text.openCard}
        </Button>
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
                : revision === null
                  ? text.create
                  : words.save}
          </button>
        </span>
      ) : null}
    </footer>
  );
}
