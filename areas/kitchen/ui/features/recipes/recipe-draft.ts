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

/*
 * The draft of one recipe sheet: what a person typed, as text. The engine
 * keeps each quantity in the base unit of its inventory item. A line of the
 * draft also has an entry unit: the unit that the person types in (kg for an
 * item in gram, L for an item in milliliter). A save converts the text to the
 * base unit with a shift of the decimal point, so that no digit changes.
 */

export type DraftLine = Readonly<{
  key: string;
  itemId: string;
  amount: string;
  /** The entry unit; null until the line has an item. */
  unit: CostUnit | null;
}>;
/** One step of the method. Its text names an ingredient as a mention. */
export type DraftStep = Readonly<{
  key: string;
  text: string;
  /** A time or a temperature; empty for a step with none. */
  detail: string;
  /** The recipe of the one flavour that the step is for; null for all. */
  flavour: string | null;
  /** How long the step takes, as a person types it; empty for no time. */
  minutes: string;
  /** The step needs no hands: a rest, an oven, a chill. */
  waiting: boolean;
}>;
/** The set that a recipe is a flavour of. */
type DraftFlavour = Readonly<{
  /** The recipe that the set is built on. The base names itself. */
  baseRecipeId: string;
  /** The name of the flavour, the header of its column. */
  name: string;
  /** The name of the set; the base holds it, another flavour has "". */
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
  /** Null for a recipe that is in no set of flavours. */
  flavour: DraftFlavour | null;
}>;

/** The entry unit that a person chose, by `entryUnitKey`. */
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

/** The draft of a saved recipe, or of a new one (`source` null). */
export function recipeDraft(
  source: RecipeRevision | null,
  units: EntryUnits,
): RecipeDraft {
  if (source === null)
    return {
      name: "",
      // A fixed key: the draft of a new recipe is the same on each render.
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
        // An ingredient appears once in a recipe, so its item names its line.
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
      // A saved step has no id: its place names it until the next save.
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

/**
 * The places that the decimal point moves when a quantity goes from one unit
 * to another: 3 from kg to g, -3 from g to kg, 0 for the same unit. Null for
 * two units that do not convert.
 */
function decimalShift(from: CostUnit, to: CostUnit): number | null {
  const factor = convertCostQuantity(1, from, to);
  return factor === null ? null : Math.round(Math.log10(factor));
}

/** A decimal text with its point moved; null for text that is no number. */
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

/** The same quantity of a line in another entry unit. */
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

/** The amount of a line in the base unit of its item, as text. */
function baseAmountText(line: DraftLine, item: RecipeItem): string {
  const places =
    line.unit === null ? 0 : (decimalShift(line.unit, item.baseUnit) ?? 0);
  // Text that is no number goes on as it is: the parser names the fault.
  return shiftDecimal(line.amount, places) ?? line.amount;
}

/**
 * The quantity of a line in the base unit of its item; null for a line with
 * no item or no number.
 */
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
  /** The cost of each line in minor units, by line key; null with no price. */
  lines: ReadonlyMap<string, number | null>;
  total: number;
  /** A line has no item, no number or no price: the total is not complete. */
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
  /** The weight of each line in grams, by line key; null with no weight. */
  lines: ReadonlyMap<string, number | null>;
  total: number;
}>;

/**
 * The grams of one millilitre. The page knows no density of an item, and the
 * liquids that a kitchen measures by volume (water, milk, cream) weigh close
 * to this.
 */
const GRAMS_PER_MILLILITRE = 1;

/** The weight in grams of a quantity in the base unit of its item. */
function gramsOf(quantity: number, unit: CostUnit): number | null {
  const millilitres = convertCostQuantity(quantity, unit, "milliliter");
  return millilitres === null
    ? convertCostQuantity(quantity, unit, "gram")
    : millilitres * GRAMS_PER_MILLILITRE;
}

/**
 * The weight of each line. A line by volume weighs as water does, so that a
 * drink of milk and water has a weight. A line by piece has no weight: the
 * page knows no piece weight.
 */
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

/** One ingredient whose share of the cost is far from its share of the weight. */
export type ShareGap = Readonly<{
  key: string;
  /** Whole percents of the batch. */
  weight: number;
  cost: number;
}>;

/** The least difference of the two shares that is worth a sentence, in points. */
const SHARE_GAP_POINTS = 10;

/**
 * The ingredient that costs the most for its weight, and the one that costs
 * the least. Null for each when no line is that far from its weight, and for
 * both when a line has no price.
 */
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

/** The yield of a stocked draft as a number; null when it makes to order. */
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

/** The minutes of a step as a whole number; null for no time. */
export function stepMinutes(step: DraftStep): number | null {
  const minutes = Number(step.minutes);
  return step.minutes.trim() !== "" && Number.isInteger(minutes) && minutes > 0
    ? minutes
    : null;
}

/**
 * The steps of a method that have a time, for the timeline: the steps that
 * each flavour shares, and the steps of one flavour.
 */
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

/** The time of a step, as a save names it. Text that is no time is no time. */
function stepTime(step: DraftStep): Readonly<{
  minutes?: number;
  waiting?: boolean;
}> {
  const minutes = stepMinutes(step);
  if (minutes === null) return {};
  return step.waiting ? { minutes, waiting: true } : { minutes };
}

/**
 * The set of a draft, as a save names it. A draft with no set says so only
 * when the saved recipe is in one: null takes the recipe out of its set.
 */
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

/**
 * The write of a draft. It throws an error with a message for the person
 * when the draft is not a complete recipe.
 */
export function recipeWrite(
  input: Readonly<{
    collection: RecipeCollection;
    recipeId: string;
    /** The revision that the draft started from; null for a new recipe. */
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
    // The sheet always names the method: a step that a person removed must
    // not come back from the revision before. A step with no text is no step.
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
