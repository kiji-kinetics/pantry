import {
  parseShopDiscounts,
  type ShopDiscount,
  type ShopDiscountDraft,
} from "@kiji-kinetics/control-api";
import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";

/** The Discounts page's calls to the Platform (Plan 190 phase 3). */

function discountsPath(organisationId: string): string {
  return controlPath(organisationId, "commerce/discounts");
}

export async function readDiscounts(
  organisationId: string,
  signal: AbortSignal,
): Promise<readonly ShopDiscount[]> {
  return parseShopDiscounts(
    await controlRead(discountsPath(organisationId), signal),
  );
}

/** Makes a discount, or turns off the one that `turnOff` names. */
export type DiscountChange =
  Readonly<{ draft: ShopDiscountDraft }> | Readonly<{ turnOff: string }>;

export async function changeDiscounts(
  organisationId: string,
  change: DiscountChange,
  idempotencyKey: string,
): Promise<void> {
  const path = discountsPath(organisationId);
  await controlMutation(
    "draft" in change
      ? path
      : `${path}/${encodeURIComponent(change.turnOff)}/off`,
    "POST",
    "draft" in change ? change.draft : {},
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}
