import type { RecipeRevision } from "@kiji-kinetics/commerce-contracts";
import {
  convertCostQuantity,
  parseInventoryQuantityText,
  parseRecipeWrite,
  type CostUnit,
  type RecipeCollection,
  type RecipeItem,
  type RecipeWrite,
} from "@kiji-kinetics/kitchen-control-api";
import { quantityText } from "./api";

export type DraftLine = Readonly<{
  key: string;
  itemId: string;
  amount: string;
  unit: CostUnit | null;
}>;
export type DraftStep = Readonly<{
  key: string;
  text: string;
  detail: string;
  flavour: string | null;
  minutes: string;
  waiting: boolean;
}>;
type DraftFlavour = Readonly<{
  baseRecipeId: string;
  name: string;
  setName: string;
}>;
type DraftOutput =
  | Readonly<{ kind: "immediate" }>
  | Readonly<{ kind: "stocked"; itemId: string; amount: string }>;
export type RecipeDraft = Readonly<{
  name: string;
  lines: readonly DraftLine[];
  output: DraftOutput;
  method: readonly DraftStep[];
  flavour: DraftFlavour | null;
}>;

export type EntryUnits = Readonly<Record<string, CostUnit>>;

export function entryUnitKey(recipeId: string, itemId: string): string {
  return `${recipeId}:${itemId}`;
}

export function blankLine(): DraftLine {
  return { key: crypto.randomUUID(), itemId: "", amount: "", unit: null };
}
export function blankStep(): DraftStep {
  return {
    key: crypto.randomUUID(),
    text: "",
    detail: "",
    flavour: null,
    minutes: "",
    waiting: false,
  };
}

export function recipeDraft(
  source: RecipeRevision | null,
  units: EntryUnits,
): RecipeDraft {
  if (source === null)
    return {
      name: "",
      lines: [{ ...blankLine(), key: "new" }],
      output: { kind: "immediate" },
      method: [],
      flavour: null,
    };
  return {
    name: source.name,
    lines: source.inputs.map((input) => {
      const base = input.quantity.unit;
      const chosen =
        units[entryUnitKey(source.recipeId, input.inventoryItemId)];
      const unit =
        chosen !== undefined && decimalShift(chosen, base) !== null
          ? chosen
          : base;
      return {
        key: `saved:${input.inventoryItemId}`,
        itemId: input.inventoryItemId,
        amount:
          shiftDecimal(
            quantityText(input.quantity),
            decimalShift(base, unit) ?? 0,
          ) ?? quantityText(input.quantity),
        unit,
      };
    }),
    output:
      source.output.kind === "immediate"
        ? { kind: "immediate" }
        : {
            kind: "stocked",
            itemId: source.output.inventoryItemId,
            amount: quantityText(source.output.yieldQuantity),
          },
    method: (source.method ?? []).map((step, index) => ({
      key: `saved:${index}`,
      text: step.text,
      detail: step.detail ?? "",
      flavour: step.flavour ?? null,
      minutes: step.minutes === undefined ? "" : String(step.minutes),
      waiting: step.waiting === true,
    })),
    flavour:
      source.flavour === undefined
        ? null
        : {
            baseRecipeId: source.flavour.baseRecipeId,
            name: source.flavour.name,
            setName: source.flavour.setName ?? "",
          },
  };
}

function decimalShift(from: CostUnit, to: CostUnit): number | null {
  const factor = convertCostQuantity(1, from, to);
  return factor === null ? null : Math.round(Math.log10(factor));
}

function shiftDecimal(text: string, places: number): string | null {
  if (!/^(?:\d+\.?\d*|\.\d+)$/u.test(text)) return null;
  const [whole = "", fraction = ""] = text.split(".");
  let digits = `${whole}${fraction}`;
  let point = whole.length + places;
  if (point < 1) {
    digits = `${"0".repeat(1 - point)}${digits}`;
    point = 1;
  }
  if (point > digits.length) digits = digits.padEnd(point, "0");
  const before = digits.slice(0, point).replace(/^0+(?=\d)/u, "");
  const after = digits.slice(point).replace(/0+$/u, "");
  return after === "" ? before : `${before}.${after}`;
}

export function lineInUnit(line: DraftLine, unit: CostUnit): DraftLine {
  const places = line.unit === null ? null : decimalShift(line.unit, unit);
  return {
    ...line,
    unit,
    amount:
      places === null
        ? line.amount
        : (shiftDecimal(line.amount, places) ?? line.amount),
  };
}

function baseAmountText(line: DraftLine, item: RecipeItem): string {
  const places =
    line.unit === null ? 0 : (decimalShift(line.unit, item.baseUnit) ?? 0);
  return shiftDecimal(line.amount, places) ?? line.amount;
}

export function lineBaseQuantity(
  line: DraftLine,
  items: RecipeCollection["items"],
): number | null {
  const item = items.find((candidate) => candidate.id === line.itemId);
  if (item === undefined || line.amount.trim() === "") return null;
  const quantity = Number(baseAmountText(line, item));
  return Number.isFinite(quantity) ? quantity : null;
}

export type DraftCost = Readonly<{
  lines: ReadonlyMap<string, number | null>;
  total: number;
  complete: boolean;
}>;

export function draftCost(
  draft: RecipeDraft,
  items: RecipeCollection["items"],
  rates: ReadonlyMap<string, number | null>,
): DraftCost {
  const lines = new Map<string, number | null>();
  let total = 0;
  let complete = true;
  for (const line of draft.lines) {
    const rate = rates.get(line.itemId) ?? null;
    const quantity = lineBaseQuantity(line, items);
    const cost = rate === null || quantity === null ? null : quantity * rate;
    lines.set(line.key, cost);
    if (cost === null) complete = false;
    else total += cost;
  }
  return { lines, total, complete };
}

export type DraftWeights = Readonly<{
  lines: ReadonlyMap<string, number | null>;
  total: number;
}>;

const GRAMS_PER_MILLILITRE = 1;

function gramsOf(quantity: number, unit: CostUnit): number | null {
  const millilitres = convertCostQuantity(quantity, unit, "milliliter");
  return millilitres === null
    ? convertCostQuantity(quantity, unit, "gram")
    : millilitres * GRAMS_PER_MILLILITRE;
}

export function draftWeights(
  draft: RecipeDraft,
  items: RecipeCollection["items"],
): DraftWeights {
  const lines = new Map<string, number | null>();
  let total = 0;
  for (const line of draft.lines) {
    const item = items.find((candidate) => candidate.id === line.itemId);
    const quantity = lineBaseQuantity(line, items);
    const grams =
      item === undefined || quantity === null
        ? null
        : gramsOf(quantity, item.baseUnit);
    lines.set(line.key, grams);
    total += grams ?? 0;
  }
  return { lines, total };
}

export type ShareGap = Readonly<{
  key: string;
  weight: number;
  cost: number;
}>;

const SHARE_GAP_POINTS = 10;

export function shareGaps(
  cost: DraftCost,
  weights: DraftWeights,
): Readonly<{ costly: ShareGap | null; cheap: ShareGap | null }> {
  let costly: ShareGap | null = null;
  let cheap: ShareGap | null = null;
  if (!cost.complete || cost.total <= 0 || weights.total <= 0)
    return { costly, cheap };
  for (const [key, grams] of weights.lines) {
    const lineCost = cost.lines.get(key) ?? null;
    if (grams === null || lineCost === null) continue;
    const gap: ShareGap = {
      key,
      weight: Math.round((grams / weights.total) * 100),
      cost: Math.round((lineCost / cost.total) * 100),
    };
    const points = gap.cost - gap.weight;
    if (
      points >= SHARE_GAP_POINTS &&
      (costly === null || points > costly.cost - costly.weight)
    )
      costly = gap;
    if (
      points <= -SHARE_GAP_POINTS &&
      (cheap === null || points < cheap.cost - cheap.weight)
    )
      cheap = gap;
  }
  return { costly, cheap };
}

export function draftYield(draft: RecipeDraft): number | null {
  if (draft.output.kind !== "stocked") return null;
  const amount = Number(draft.output.amount);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function activeItem(
  items: RecipeCollection["items"],
  id: string,
  chooseActive: string,
): RecipeItem {
  const item = items.find((candidate) => candidate.id === id);
  if (item === undefined || item.lifecycle !== "active")
    throw new Error(chooseActive);
  return item;
}

export function stepMinutes(step: DraftStep): number | null {
  const minutes = Number(step.minutes);
  return step.minutes.trim() !== "" && Number.isInteger(minutes) && minutes > 0
    ? minutes
    : null;
}

export function timedSteps(
  method: readonly DraftStep[],
  flavour: string | null,
): readonly Readonly<{ minutes: number; waiting: boolean }>[] {
  return method.flatMap((step) => {
    const minutes = stepMinutes(step);
    return minutes === null ||
      (step.flavour !== null && step.flavour !== flavour)
      ? []
      : [{ minutes, waiting: step.waiting }];
  });
}

function stepTime(step: DraftStep): Readonly<{
  minutes?: number;
  waiting?: boolean;
}> {
  const minutes = stepMinutes(step);
  if (minutes === null) return {};
  return step.waiting ? { minutes, waiting: true } : { minutes };
}

function flavourWrite(
  input: Readonly<{
    collection: RecipeCollection;
    recipeId: string;
    draft: RecipeDraft;
  }>,
): Pick<RecipeWrite["recipe"], "flavour"> {
  const { flavour } = input.draft;
  if (flavour === null)
    return input.collection.recipes.find(
      (recipe) => recipe.recipeId === input.recipeId,
    )?.flavour === undefined
      ? {}
      : { flavour: null };
  const base = flavour.baseRecipeId === input.recipeId;
  return {
    flavour: {
      baseRecipeId: flavour.baseRecipeId,
      name: flavour.name.trim(),
      ...(base ? { setName: flavour.setName.trim() } : {}),
    },
  };
}

export function recipeWrite(
  input: Readonly<{
    collection: RecipeCollection;
    recipeId: string;
    baseRevision: number | null;
    draft: RecipeDraft;
    chooseActive: string;
  }>,
): RecipeWrite {
  const { collection, draft, chooseActive } = input;
  let output: RecipeRevision["output"] = { kind: "immediate" };
  if (draft.output.kind === "stocked") {
    const item = activeItem(
      collection.items,
      draft.output.itemId,
      chooseActive,
    );
    output = {
      kind: "stocked",
      inventoryItemId: item.id,
      yieldQuantity: parseInventoryQuantityText(
        draft.output.amount,
        item.baseUnit,
      ),
    };
  }
  const recipe = {
    recipeId: input.recipeId,
    name: draft.name.trim(),
    inputs: draft.lines.map((line) => {
      const item = activeItem(collection.items, line.itemId, chooseActive);
      return {
        inventoryItemId: item.id,
        quantity: parseInventoryQuantityText(
          baseAmountText(line, item),
          item.baseUnit,
        ),
      };
    }),
    output,
    method: draft.method
      .filter((step) => step.text.trim() !== "")
      .map((step) => ({
        text: step.text.trim(),
        ...(step.detail.trim() === "" ? {} : { detail: step.detail.trim() }),
        ...(step.flavour === null ? {} : { flavour: step.flavour }),
        ...stepTime(step),
      })),
    ...flavourWrite(input),
  };
  const shared = {
    merchantRevision: collection.merchantRevision,
    requestedAt: new Date().toISOString(),
    recipe,
  };
  return parseRecipeWrite(
    input.baseRevision === null
      ? { kind: "create", ...shared }
      : {
          kind: "edit",
          expectedRecipeRevision: input.baseRevision,
          ...shared,
        },
  );
}
