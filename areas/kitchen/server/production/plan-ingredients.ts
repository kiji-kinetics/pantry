import {
  parseProductionRequestFields,
  type CommerceStockSnapshot,
} from "@kiji-kinetics/commerce-client";
import type { Quantity } from "@kiji-kinetics/commerce-contracts";
import type { OperationFact, Words } from "@kiji-kinetics/operations/operation";
import { amountWithUnit, exactAmount, exactText } from "../quantity-text";
import { atLocation, requestPage, type RequestPlane } from "./request-pages";

const ACCEPTED_COUNTED = 100;
const CARD_INGREDIENTS = 6;

type Work = Readonly<{
  recipeId: string;
  unit: Quantity["unit"];
  amount: bigint;
}>;

type PlannedWork = Readonly<{ recipeId: string; quantity: Quantity }>;

export type PlanStock = RequestPlane &
  Readonly<{ snapshot: CommerceStockSnapshot }>;

type ShortIngredient = Readonly<{
  inventoryItemId: string;
  item: string;
  unit: Quantity["unit"];
  needed: string;
  inStock: string | null;
  missing: string;
}>;

type PlanIngredients = Readonly<{
  checked: number;
  countedAll: boolean;
  short: readonly ShortIngredient[];
}>;

const LABELS = {
  short: { en: "Not enough stock", ja: "在庫不足" },
  moreShort: { en: "More ingredients short", ja: "ほかの不足材料" },
  notCounted: { en: "Not counted", ja: "計算外" },
} as const satisfies Readonly<Record<string, Words>>;

export function usableStock(
  { commerce, usable }: Pick<CommerceStockSnapshot, "commerce" | "usable">,
  inventoryItemId: string,
  locationId: string,
): Quantity | null {
  const position = commerce.resources.inventoryPositions.find(
    (each) =>
      String(each.inventoryItemId) === inventoryItemId &&
      String(each.locationId) === locationId,
  );
  return (
    usable.find(({ positionId }) => positionId === position?.id)?.quantity ??
    null
  );
}

export async function planIngredients(
  stock: PlanStock,
  locationId: string,
  planned: readonly PlannedWork[],
): Promise<PlanIngredients | null> {
  const accepted = await requestPage(
    stock,
    atLocation(locationId, ["accepted", "scheduled"]),
    ACCEPTED_COUNTED,
  );
  if (accepted === null) return null;
  const { snapshot } = stock;
  const made = madeByRequest(snapshot);
  const work = [
    ...planned.map(({ recipeId, quantity }) => ({
      recipeId,
      unit: quantity.unit,
      amount: exactAmount(quantity),
    })),
    ...accepted.listEntries.map(({ entryId, attributeValues }) => {
      const { recipeId, quantity } =
        parseProductionRequestFields(attributeValues);
      return {
        recipeId,
        unit: quantity.unit,
        amount: exactAmount(quantity) - (made.get(String(entryId)) ?? 0n),
      };
    }),
  ].filter(({ amount }) => amount > 0n);
  const { needed, unknown } = neededFor(snapshot, work);
  const short = snapshot.commerce.resources.inventoryItems.flatMap(
    ({ id, name, baseUnit }): ShortIngredient[] => {
      const inventoryItemId = String(id);
      const needs = needed.get(inventoryItemId) ?? 0n;
      const held = usableStock(snapshot, inventoryItemId, locationId);
      const inStock = held === null ? null : exactAmount(held);
      const missing = needs - (inStock ?? 0n);
      return missing <= 0n
        ? []
        : [
            {
              inventoryItemId,
              item: name,
              unit: baseUnit,
              needed: exactText(needs),
              inStock: inStock === null ? null : exactText(inStock),
              missing: exactText(missing),
            },
          ];
    },
  );
  return {
    checked: needed.size,
    countedAll: unknown === 0 && accepted.nextCursor === null,
    short,
  };
}

function madeByRequest({
  foodService,
}: CommerceStockSnapshot): ReadonlyMap<string, bigint> {
  const made = new Map<string, bigint>();
  for (const { demand, actualYield } of foodService.resources.productionBatches)
    if (demand.kind === "request") {
      const requestId = String(demand.requestId);
      made.set(
        requestId,
        (made.get(requestId) ?? 0n) + exactAmount(actualYield),
      );
    }
  return made;
}

function neededFor(
  { foodService }: CommerceStockSnapshot,
  work: readonly Work[],
): Readonly<{ needed: ReadonlyMap<string, bigint>; unknown: number }> {
  const recipes = new Map(
    foodService.resources.recipeRevisions.map((recipe) => [
      String(recipe.recipeId),
      recipe,
    ]),
  );
  const needed = new Map<string, bigint>();
  let unknown = 0;
  for (const { recipeId, unit, amount } of work) {
    const recipe = recipes.get(recipeId);
    const yields =
      recipe?.output.kind === "stocked" &&
      recipe.output.yieldQuantity.unit === unit
        ? exactAmount(recipe.output.yieldQuantity)
        : 0n;
    if (recipe === undefined || yields === 0n) {
      unknown += 1;
      continue;
    }
    const batches = (amount + yields - 1n) / yields;
    for (const input of recipe.inputs) {
      const inventoryItemId = String(input.inventoryItemId);
      needed.set(
        inventoryItemId,
        (needed.get(inventoryItemId) ?? 0n) +
          batches * exactAmount(input.quantity),
      );
    }
  }
  return { needed, unknown };
}

export function shortFacts({
  short,
  countedAll,
}: PlanIngredients): readonly OperationFact[] {
  const hidden = short.length - CARD_INGREDIENTS;
  return [
    ...short.slice(0, CARD_INGREDIENTS).map((line) => ({
      label: LABELS.short,
      before: null,
      after: shortWords(line),
    })),
    ...(hidden > 0
      ? [{ label: LABELS.moreShort, before: null, after: String(hidden) }]
      : []),
    ...(countedAll
      ? []
      : [
          {
            label: LABELS.notCounted,
            before: null,
            after: {
              en: "The ingredients of some requests",
              ja: "一部の依頼の材料",
            },
          },
        ]),
  ];
}

function shortWords({
  item,
  unit,
  needed,
  inStock,
  missing,
}: ShortIngredient): Words {
  const amount = (text: string) => amountWithUnit(Number(text), unit);
  return {
    en: `${item} · all requests need ${amount(needed)} · ${inStock === null ? "no stock record" : `${amount(inStock)} in stock`} · ${amount(missing)} short`,
    ja: `${item} · 全依頼で必要 ${amount(needed)} · ${inStock === null ? "在庫の記録なし" : `在庫 ${amount(inStock)}`} · 不足 ${amount(missing)}`,
  };
}
