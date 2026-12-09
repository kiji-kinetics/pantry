import type {
  CostUnit,
  RecipeCollection,
} from "@kiji-kinetics/kitchen-control-api";
import {
  lineBaseQuantity,
  lineInUnit,
  type DraftLine,
  type RecipeDraft,
} from "./recipe-draft";

/*
 * A set of flavours: recipes that the page shows as one recipe, with one
 * column for each flavour. Each flavour is a recipe of its own. The first
 * member of a set is its base: the recipe that the others started from. A
 * quantity of a flavour that is the same as the quantity of the base follows
 * the base when a person changes the base.
 */

/** One flavour of a set: a recipe and its draft. */
export type SetMember = Readonly<{ id: string; draft: RecipeDraft }>;

/** The recipes of the page, in the order of the list. */
type Entry = Readonly<{ id: string; draft: RecipeDraft }>;

/**
 * The members of each set, by the id of its base, with the base first. A
 * recipe that names a recipe that is no base is in no set.
 */
export function flavourSets<Member extends Entry>(
  entries: readonly Member[],
): ReadonlyMap<string, readonly Member[]> {
  const sets = new Map<string, Member[]>();
  for (const entry of entries)
    if (entry.draft.flavour?.baseRecipeId === entry.id)
      sets.set(entry.id, [entry]);
  for (const entry of entries) {
    const base = entry.draft.flavour?.baseRecipeId;
    if (base !== undefined && base !== entry.id) sets.get(base)?.push(entry);
  }
  return sets;
}

/** The line of a member for an item. */
export function memberLine(
  member: SetMember,
  itemId: string,
): DraftLine | undefined {
  return member.draft.lines.find((line) => line.itemId === itemId);
}

/** One row of the grid of a set: an ingredient of one flavour or more. */
export type SetRow = Readonly<{
  key: string;
  /** Empty for a new row that has no ingredient yet. */
  itemId: string;
  /** The unit that a person types the row in; null with no ingredient. */
  unit: CostUnit | null;
}>;

/**
 * The rows of a set: the ingredients of the base, then each ingredient that
 * only a flavour has, then the rows that a person added in this visit. An
 * added row keeps its place and its key when it gets a quantity, so that the
 * cell that a person types in does not move.
 */
export function setRows(
  members: readonly SetMember[],
  added: readonly SetRow[],
): readonly SetRow[] {
  const rows: SetRow[] = [];
  const units = new Map<string, CostUnit | null>();
  const late = new Set(added.map((row) => row.itemId));
  for (const member of members)
    for (const line of member.draft.lines) {
      if (line.itemId === "" || units.has(line.itemId)) continue;
      units.set(line.itemId, line.unit);
      if (!late.has(line.itemId))
        rows.push({
          key: `item:${line.itemId}`,
          itemId: line.itemId,
          unit: line.unit,
        });
    }
  for (const row of added)
    rows.push({ ...row, unit: units.get(row.itemId) ?? row.unit });
  return rows;
}

/** How a cell of a flavour stands against the base. */
export type FlavourCellTone =
  /** The column of the base, or a quantity that only this flavour has. */
  | "own"
  /** The same quantity as the base. */
  | "same"
  /** Another quantity than the base. */
  | "changed"
  /** The base has the ingredient, and this flavour has not. */
  | "absent"
  /** The base and this flavour have no such ingredient. */
  | "blank";

export function flavourCellTone(
  member: SetMember,
  base: SetMember,
  itemId: string,
  items: RecipeCollection["items"],
): FlavourCellTone {
  const line = memberLine(member, itemId);
  const baseLine = memberLine(base, itemId);
  if (member.id === base.id) return line === undefined ? "blank" : "own";
  if (line === undefined) return baseLine === undefined ? "blank" : "absent";
  if (baseLine === undefined) return "changed";
  return lineBaseQuantity(line, items) === lineBaseQuantity(baseLine, items)
    ? "same"
    : "changed";
}

/**
 * The draft of a member with a new quantity for an item. Empty text takes
 * the ingredient out of the flavour.
 */
function withAmount(
  draft: RecipeDraft,
  row: SetRow,
  amount: string,
): RecipeDraft {
  const has = draft.lines.some((line) => line.itemId === row.itemId);
  if (amount.trim() === "")
    return has
      ? {
          ...draft,
          lines: draft.lines.filter((line) => line.itemId !== row.itemId),
        }
      : draft;
  return {
    ...draft,
    lines: has
      ? draft.lines.map((line) =>
          line.itemId === row.itemId
            ? { ...line, amount, unit: row.unit }
            : line,
        )
      : [
          ...draft.lines,
          {
            key: `flavour:${row.itemId}`,
            itemId: row.itemId,
            amount,
            unit: row.unit,
          },
        ],
  };
}

/**
 * The drafts that change when a person types a quantity in the cell of one
 * member, by recipe. A change of the base also changes each flavour that had
 * the quantity of the base.
 */
export function typeSetAmount(
  members: readonly SetMember[],
  memberId: string,
  row: SetRow,
  amount: string,
  items: RecipeCollection["items"],
): ReadonlyMap<string, RecipeDraft> {
  const changed = new Map<string, RecipeDraft>();
  const base = members[0];
  if (base === undefined || row.itemId === "") return changed;
  for (const member of members) {
    const follows =
      member.id !== memberId &&
      memberId === base.id &&
      flavourCellTone(member, base, row.itemId, items) === "same";
    if (member.id !== memberId && !follows) continue;
    const next = withAmount(member.draft, row, amount);
    if (next !== member.draft) changed.set(member.id, next);
  }
  return changed;
}

/** The drafts of the members without an ingredient, by recipe. */
export function removeSetRow(
  members: readonly SetMember[],
  itemId: string,
): ReadonlyMap<string, RecipeDraft> {
  const changed = new Map<string, RecipeDraft>();
  for (const member of members)
    if (memberLine(member, itemId) !== undefined)
      changed.set(member.id, {
        ...member.draft,
        lines: member.draft.lines.filter((line) => line.itemId !== itemId),
      });
  return changed;
}

/** The drafts of the members with another ingredient in a row, by recipe. */
export function replaceSetItem(
  members: readonly SetMember[],
  from: string,
  to: Readonly<{ itemId: string; unit: CostUnit }>,
): ReadonlyMap<string, RecipeDraft> {
  const changed = new Map<string, RecipeDraft>();
  for (const member of members)
    if (memberLine(member, from) !== undefined)
      changed.set(member.id, {
        ...member.draft,
        lines: member.draft.lines.map((line) =>
          line.itemId === from
            ? { ...line, itemId: to.itemId, unit: to.unit }
            : line,
        ),
      });
  return changed;
}

/**
 * The draft of a new flavour of a set: the ingredients and the output of the
 * base, with no name and no output item yet.
 */
export function newFlavourDraft(base: SetMember): RecipeDraft {
  return {
    name: "",
    lines: base.draft.lines
      .filter((line) => line.itemId !== "")
      .map((line) => ({ ...line, key: `flavour:${line.itemId}` })),
    output:
      base.draft.output.kind === "stocked"
        ? { kind: "stocked", itemId: "", amount: base.draft.output.amount }
        : { kind: "immediate" },
    method: [],
    flavour: { baseRecipeId: base.id, name: "", setName: "" },
  };
}

/**
 * The amount of a member for a row, in the unit of the row. A member can
 * keep its line in another entry unit than the row shows.
 */
export function memberAmount(member: SetMember, row: SetRow): string | null {
  const line = memberLine(member, row.itemId);
  if (line === undefined) return null;
  return row.unit === null || line.unit === row.unit
    ? line.amount
    : lineInUnit(line, row.unit).amount;
}

/**
 * The quantity of an ingredient in a step for all flavours: the amounts of
 * the flavours that have it, from the least to the most. Null when no
 * flavour has a number for it.
 */
export function amountRange(
  members: readonly SetMember[],
  row: SetRow,
): Readonly<{ least: string; most: string }> | null {
  let least: string | null = null;
  let most: string | null = null;
  for (const member of members) {
    const text = memberAmount(member, row)?.trim() ?? "";
    const amount = Number(text);
    if (text === "" || !Number.isFinite(amount)) continue;
    if (least === null || amount < Number(least)) least = text;
    if (most === null || amount > Number(most)) most = text;
  }
  return least === null || most === null ? null : { least, most };
}
