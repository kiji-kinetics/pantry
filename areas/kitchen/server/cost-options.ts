// Plan 108 phase 3: the options of each product for Costs & margins, from the
// stock snapshot that the overview reads already. A product has the groups
// that the active entries of the published menus pin, at the pinned
// revisions, with each option's price change and stock adjustments. A draft
// or archived menu sells nothing, so its groups do not count.
import type { CommerceStockSnapshot } from "@kiji-kinetics/commerce-client";
import {
  calculateProductOptions,
  scaledQuantityAmount,
  type BakeryCostCalculation,
  type CostProductOptions,
} from "@kiji-kinetics/kitchen-control-api";
import type { CostsToolOption } from "@kiji-kinetics/area-kitchen-contract/server/costs-tools";

type Group = CostProductOptions["groups"][number];

/** The options of each product that a live menu entry sells; none without groups. */
export function costProductOptions(
  snapshot: CommerceStockSnapshot,
): CostProductOptions[] {
  const { menus, modifierGroupRevisions } = snapshot.foodService.resources;
  const { offers, variants } = snapshot.commerce.resources;
  const byProduct = new Map<string, Group[]>();
  for (const menu of latestMenus(menus)) {
    if (menu.lifecycle.state !== "published") continue;
    for (const entry of menu.entries) {
      if (
        entry.lifecycle !== "active" ||
        entry.modifierGroupRevisions.length === 0
      )
        continue;
      const offer = offers.find((candidate) => candidate.id === entry.offerId);
      const productId = variants.find(
        (candidate) => candidate.id === offer?.variantId,
      )?.productId;
      if (productId === undefined) continue;
      const groups = byProduct.get(productId) ?? [];
      for (const reference of entry.modifierGroupRevisions) {
        const revision = modifierGroupRevisions.find(
          (candidate) =>
            candidate.modifierGroupId === reference.modifierGroupId &&
            candidate.revision === reference.revision,
        );
        if (
          revision === undefined ||
          groups.some(
            (group) =>
              group.groupId === revision.modifierGroupId &&
              group.revision === revision.revision,
          )
        )
          continue;
        groups.push({
          groupId: revision.modifierGroupId,
          revision: revision.revision,
          name: revision.name,
          options: revision.options.map((option) => ({
            optionId: option.modifierOptionId,
            name: option.name,
            priceDeltaMinor: option.priceDelta.amountMinor,
            adjustments: option.requirementAdjustments.map((adjustment) => ({
              kind: adjustment.kind,
              inventoryItemId: adjustment.inventoryItemId,
              quantity: scaledQuantityAmount(adjustment.quantity),
              unit: adjustment.quantity.unit,
            })),
          })),
        });
      }
      byProduct.set(productId, groups);
    }
  }
  return [...byProduct.entries()].flatMap(([productId, groups]) =>
    groups.length === 0 ? [] : [{ productId, groups }],
  );
}

/** The newest revision of each menu. */
function latestMenus<
  Menu extends Readonly<{
    menuId: string;
    revision: number;
    lifecycle: Readonly<{ state: string }>;
  }>,
>(menus: readonly Menu[]): readonly Menu[] {
  const latest = new Map<string, Menu>();
  for (const menu of menus) {
    const known = latest.get(menu.menuId);
    if (known === undefined || menu.revision > known.revision)
      latest.set(menu.menuId, menu);
  }
  return [...latest.values()];
}

/**
 * The options of one product for costs_read, as the product drawer shows
 * them, with the same calculation; nothing when the product has none.
 */
export function costReadOptions(
  options: readonly CostProductOptions[] | undefined,
  productId: string,
  calculation: Pick<BakeryCostCalculation, "assumptions" | "supplies">,
): Readonly<{ options?: readonly CostsToolOption[] }> {
  const calculated = calculateProductOptions(options, productId, calculation);
  if (calculated.length === 0) return {};
  const round2 = (value: number): number => Math.round(value * 100) / 100;
  return {
    options: calculated.map((option) => ({
      groupId: option.groupId,
      group: option.groupName,
      optionId: option.optionId,
      name: option.name,
      priceDeltaMinor: option.priceDeltaMinor,
      netPriceDeltaMinor: round2(option.netPriceDeltaMinor),
      costDeltaMinor: round2(option.costDeltaMinor),
      contributionDeltaMinor: round2(option.contributionDeltaMinor),
      lines: option.lines.map((line) => ({
        kind: line.kind,
        itemId: line.inventoryItemId,
        name: line.name,
        qty: line.quantity,
        unit: line.unit,
        costMinor: line.costMinor === null ? null : round2(line.costMinor),
      })),
      ...(option.missingCostItemIds.length > 0
        ? { missingCosts: option.missingCostItemIds }
        : {}),
    })),
  };
}
