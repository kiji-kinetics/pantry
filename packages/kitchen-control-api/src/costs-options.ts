// The options of a product in Costs & margins (Plan 108 phase 3). An option
// changes the price of an item and its stock: oat milk for +¥100 uses 210 ml
// less whole milk and 210 ml more oat milk. For each option, this module
// gives the price change without the included tax and the channel fee, the
// cost change of its stock lines at each item's effective cost per base unit,
// and the change of the product's contribution.
import { Type, type Static } from "typebox";
import {
  NonNegativeInteger,
  PositiveInteger,
} from "@kiji-kinetics/contract-schema";
import type { BakeryCostCalculation, CostUnit } from "./costs.ts";
import {
  channelFeeOfGrossMinor,
  includedTaxOfGrossMinor,
} from "./costs-price.ts";

const text = Type.String({ minLength: 1 });

const costOptionAdjustmentSchema = Type.Object({
  kind: Type.Union([Type.Literal("add"), Type.Literal("reduce")]),
  inventoryItemId: text,
  /** The quantity in the item's base unit, for example 210 (ml). */
  quantity: Type.Number({ exclusiveMinimum: 0 }),
  unit: Type.Union([
    Type.Literal("each"),
    Type.Literal("gram"),
    Type.Literal("kilogram"),
    Type.Literal("milliliter"),
    Type.Literal("liter"),
  ]),
});

/** The groups of one product, at the revisions that its live menu entries pin. */
export const costProductOptionsSchema = Type.Object({
  productId: text,
  groups: Type.Array(
    Type.Object({
      groupId: text,
      revision: PositiveInteger,
      name: Type.String(),
      options: Type.Array(
        Type.Object({
          optionId: text,
          name: Type.String(),
          priceDeltaMinor: NonNegativeInteger,
          adjustments: Type.Array(costOptionAdjustmentSchema),
        }),
      ),
    }),
  ),
});

export type CostProductOptions = Static<typeof costProductOptionsSchema>;

/** One stock line of an option; `costMinor` is null without cost terms. */
type CalculatedOptionLine = Readonly<{
  kind: "add" | "reduce";
  inventoryItemId: string;
  name: string;
  quantity: number;
  unit: CostUnit;
  costMinor: number | null;
}>;

export type CalculatedProductOption = Readonly<{
  groupId: string;
  groupName: string;
  optionId: string;
  name: string;
  priceDeltaMinor: number;
  /** The price change without the included tax and the channel fee. */
  netPriceDeltaMinor: number;
  /** The add lines minus the reduce lines, at their known costs. */
  costDeltaMinor: number;
  contributionDeltaMinor: number;
  lines: readonly CalculatedOptionLine[];
  missingCostItemIds: readonly string[];
}>;

/**
 * The options of one product, with the same assumptions and supply costs as
 * the product's margin in `calculation`. None when the product has none.
 */
export function calculateProductOptions(
  options: readonly CostProductOptions[] | undefined,
  productId: string,
  calculation: Pick<BakeryCostCalculation, "assumptions" | "supplies">,
): readonly CalculatedProductOption[] {
  const product = options?.find(
    (candidate) => candidate.productId === productId,
  );
  if (product === undefined) return [];
  const supplies = new Map(
    calculation.supplies.map(
      (supply) => [supply.inventoryItemId, supply] as const,
    ),
  );
  const { includedTaxBps, channelFeeBps } = calculation.assumptions;
  return product.groups.flatMap((group) =>
    group.options.map((option) => {
      const lines = option.adjustments.map(
        (adjustment): CalculatedOptionLine => {
          const supply = supplies.get(adjustment.inventoryItemId);
          const rate =
            supply !== undefined && supply.baseUnit === adjustment.unit
              ? supply.effectiveCostPerBaseUnitMinor
              : null;
          return {
            kind: adjustment.kind,
            inventoryItemId: adjustment.inventoryItemId,
            name: supply?.name ?? adjustment.inventoryItemId,
            quantity: adjustment.quantity,
            unit: adjustment.unit,
            costMinor: rate === null ? null : adjustment.quantity * rate,
          };
        },
      );
      const costDeltaMinor = lines.reduce(
        (total, line) =>
          line.costMinor === null
            ? total
            : total + (line.kind === "add" ? line.costMinor : -line.costMinor),
        0,
      );
      const netPriceDeltaMinor =
        option.priceDeltaMinor -
        includedTaxOfGrossMinor(option.priceDeltaMinor, includedTaxBps) -
        channelFeeOfGrossMinor(option.priceDeltaMinor, channelFeeBps);
      return {
        groupId: group.groupId,
        groupName: group.name,
        optionId: option.optionId,
        name: option.name,
        priceDeltaMinor: option.priceDeltaMinor,
        netPriceDeltaMinor,
        costDeltaMinor,
        contributionDeltaMinor: netPriceDeltaMinor - costDeltaMinor,
        lines,
        missingCostItemIds: [
          ...new Set(
            lines
              .filter((line) => line.costMinor === null)
              .map((line) => line.inventoryItemId),
          ),
        ],
      };
    }),
  );
}
