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

export type SetMember = Readonly<{ id: string; draft: RecipeDraft }>;

type Entry = Readonly<{ id: string; draft: RecipeDraft }>;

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

export function memberLine(
  member: SetMember,
  itemId: string,
): DraftLine | undefined {
  return member.draft.lines.find((line) => line.itemId === itemId);
}

export type SetRow = Readonly<{
  key: string;
  itemId: string;
  unit: CostUnit | null;
}>;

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

export type FlavourCellTone = "own" | "same" | "changed" | "absent" | "blank";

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

export function memberAmount(member: SetMember, row: SetRow): string | null {
  const line = memberLine(member, row.itemId);
  if (line === undefined) return null;
  return row.unit === null || line.unit === row.unit
    ? line.amount
    : lineInUnit(line, row.unit).amount;
}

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
