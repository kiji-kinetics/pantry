import {
  parseShopDiscounts,
  type ShopDiscount,
  type ShopDiscountDraft,
} from "@kiji-kinetics/control-api";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import {
  liveCheckoutName,
  liveCheckouts,
  readCheckoutProfiles,
} from "../checkout-profiles/api";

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

export async function readShopsWithoutCodeField(
  organisationId: string,
  signal: AbortSignal,
): Promise<readonly string[]> {
  const collection = await readCheckoutProfiles(organisationId, (path) =>
    controlRead(path, signal),
  );
  return liveCheckouts(collection)
    .filter(
      ({ profile }) =>
        profile.profile.configuration.presentationPolicy.design
          ?.discountCode !== true,
    )
    .map(liveCheckoutName);
}

export type DiscountChange =
  Readonly<{ draft: ShopDiscountDraft }> | Readonly<{ turnOff: string }>;

export async function changeDiscounts(
  organisationId: string,
  change: DiscountChange,
  idempotencyKey: string,
): Promise<void> {
  await ("draft" in change
    ? requestOperation(
        organisationId,
        "discount.create",
        change.draft,
        idempotencyKey,
      )
    : requestOperation(
        organisationId,
        "discount.turn_off",
        { discountId: change.turnOff },
        idempotencyKey,
      ));
}
