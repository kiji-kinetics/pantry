import {
  madeItems,
  parseBakeBoard,
  parseBakePlan,
  parseBakeRunRead,
  parseRecipeCollection,
  parseSellOutBoard,
  parseShopDayView,
  type SellOutBoard,
  type ShopDayCloseInput,
  type ShopDayView,
  parseHandBakeAnswer,
  type BakeAuthorityInput,
  type BakeBoard,
  type BakePlan,
  type BakePlanAcceptInput,
  type BakePlanDismissInput,
  type BakePlanPriceAction,
  type BakePlanPriceStepInput,
  type BakeHandRecordView,
  type BakeRunActionInput,
  type BakeRunRead,
  type BakeDecisionInput,
  type BakeLevelChange,
  type HandBakeInput,
} from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";
import { serverTextIn, type Language } from "@kiji-kinetics/std/language";
import { BAKE_TEXTS } from "@kiji-kinetics/control-api/texts/bakes";
import { ORDER_TEXTS } from "@kiji-kinetics/control-api/texts/orders";
import { parseCommerceActionRecordResponse } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";

import {
  ControlApiError,
  controlMutation,
  controlRead,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { BAKES_MESSAGES } from "./bakes-messages";

/**
 * The Bakes page's calls to the Platform (Plan 24 S1). The read is for
 * `useLatestRead`, and each write for `useMutation`; a refused write fails
 * with the Platform's reason.
 */

export async function readBakes(
  organisationId: string,
  signal: AbortSignal,
): Promise<BakeBoard> {
  return parseBakeBoard(
    await controlRead(controlPath(organisationId, "bakes"), signal),
  );
}

/**
 * The recipe that makes each product, by the inventory item of the product:
 * the active recipe whose stocked output is that item. The Today tab links a
 * bake to the card of its recipe. It is one read when the page opens.
 */
export async function readBakeRecipes(
  organisationId: string,
  signal: AbortSignal,
): Promise<ReadonlyMap<string, string>> {
  const { recipes } = parseRecipeCollection(
    await controlRead(controlPath(organisationId, "commerce/recipes"), signal),
  );
  return new Map(
    [...madeItems(recipes, () => false)].map(([inventoryItemId, recipe]) => [
      inventoryItemId,
      recipe.recipeId,
    ]),
  );
}

/**
 * The shop's time zone, for the reads of Plan 106: the browser's, as the
 * person who reads the page stands in the shop.
 */
export function shopTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Plan 106: the sell-outs of the last days, in the shop's time zone. */
export async function readSellOuts(
  organisationId: string,
  days: number,
  signal: AbortSignal,
): Promise<SellOutBoard> {
  const query = new URLSearchParams({
    days: String(days),
    timeZone: shopTimeZone(),
  });
  return parseSellOutBoard(
    await controlRead(
      `${controlPath(organisationId, "bakes/sell-outs")}?${query.toString()}`,
      signal,
    ),
  );
}

/** Plan 106 phase 2: the bake plan of tomorrow, in the shop's time zone. */
export async function readBakePlan(
  organisationId: string,
  timeZone: string,
  signal: AbortSignal,
): Promise<BakePlan> {
  const query = new URLSearchParams({ timeZone });
  return parseBakePlan(
    await controlRead(
      `${controlPath(organisationId, "bakes/plan")}?${query.toString()}`,
      signal,
    ),
  );
}

/** An admin or the owner accepts a suggested level of one weekday. */
export async function acceptBakePlan(
  organisationId: string,
  input: BakePlanAcceptInput,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "bake_plan.accept",
    input,
    idempotencyKey,
  );
}

/** Keep: the suggestion stays away for 4 more weeks of sales. */
export async function dismissBakePlan(
  organisationId: string,
  input: BakePlanDismissInput,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "bake_plan.dismiss",
    input,
    idempotencyKey,
  );
}

/**
 * D12: a price step for a product at its limit. It opens the Commerce price
 * action, which an owner or an admin approves on its card, and then records
 * the step for the paid-off line. `keys.action` stays the same for each
 * attempt of one step, so that a retry after a lost answer opens no second
 * action.
 */
export async function proposeBakePlanPrice(
  organisationId: string,
  step: Omit<BakePlanPriceStepInput, "fromMinor" | "toMinor"> &
    Readonly<{ action: BakePlanPriceAction }>,
  keys: Readonly<{ action: string; step: string }>,
): Promise<void> {
  const { action } = step;
  const money = (amountMinor: number) => ({
    price: { amountMinor, currency: action.currency },
    compareAtPrice: null,
  });
  parseCommerceActionRecordResponse(
    await controlMutation(
      controlPath(organisationId, "commerce/actions"),
      "POST",
      {
        kind: "change_menu_price",
        offerId: action.offerId,
        expectedOfferRevision: action.expectedOfferRevision,
        menuEntryId: action.menuEntryId,
        itemName: action.itemName,
        before: money(action.fromMinor),
        after: money(action.toMinor),
      },
      undefined,
      { kind: "prepared", idempotencyKey: keys.action },
    ),
  );
  const input: BakePlanPriceStepInput = {
    inventoryItemId: step.inventoryItemId,
    weekday: step.weekday,
    fromMinor: action.fromMinor,
    toMinor: action.toMinor,
    firstDate: step.firstDate,
    reasonText: step.reasonText,
  };
  await controlMutation(
    controlPath(organisationId, "bakes/plan/price-step"),
    "POST",
    input,
    undefined,
    { kind: "prepared", idempotencyKey: keys.step },
  );
}

/**
 * Plan 110 phase 2: the day of the shop on the Close the day sheet: the
 * sales, the refunds and the cash that the drawer should hold.
 */
export async function readShopDay(
  organisationId: string,
  signal: AbortSignal,
): Promise<ShopDayView> {
  return parseShopDayView(
    await controlRead(controlPath(organisationId, "bakes/shop-day"), signal),
  );
}

/**
 * Closes the day that the person saw with the cash count, through its
 * operation (FND-12). The sheet then reads the closed day.
 */
export async function closeShopDay(
  organisationId: string,
  input: ShopDayCloseInput & Readonly<{ businessDate: string }>,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "shop_day.close",
    { ...input, openingFloatMinor: input.openingFloatMinor ?? null },
    idempotencyKey,
  );
}

/** True when a sale or a refund came in after the person read the day. */
export function shopDayChanged(error: unknown): boolean {
  return (
    error instanceof ControlApiError &&
    isRecord(error.details) &&
    error.details.error === "shop_day_changed"
  );
}

/** Plan 106: Close the day discards the pieces left on the counter as waste. */
export async function discardLeftovers(
  organisationId: string,
  inventoryItemId: string,
  pieces: number,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "counter_leftovers.discard",
    { inventoryItemId, pieces },
    idempotencyKey,
  );
}

/** Sets a stock level, through its operation (FND-12). */
export async function saveBakeLevel(
  organisationId: string,
  level: BakeLevelChange,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "bake_level.set",
    level,
    idempotencyKey,
  );
}

/** Plan 24 S5: an admin sets the shadow or approval mode of a kitchen. */
export async function saveBakeAuthority(
  organisationId: string,
  authority: BakeAuthorityInput,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(organisationId, "bakes/authority"),
    "PUT",
    authority,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

export async function decideBake(
  organisationId: string,
  proposalId: string,
  decision: BakeDecisionInput,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    controlPath(
      organisationId,
      `bakes/proposals/${encodeURIComponent(proposalId)}/decision`,
    ),
    "POST",
    decision,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

/** The id of a new hand bake. The Portal makes it, so a repeat names the same bake. */
export function newHandRecordId(): string {
  return `hand_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

/**
 * One record, correction or undo of a hand bake (Plan 24). The same record id
 * and revision again finish the same write. It goes out when the page closes.
 */
export async function saveHandBake(
  organisationId: string,
  recordId: string,
  input: HandBakeInput,
  idempotencyKey: string,
): Promise<BakeHandRecordView> {
  return parseHandBakeAnswer(
    await controlMutation(
      controlPath(
        organisationId,
        `bakes/hand-records/${encodeURIComponent(recordId)}`,
      ),
      "POST",
      input,
      undefined,
      { kind: "prepared", idempotencyKey, keepalive: true },
    ),
  );
}

/** Plan 24 S4: the one read of a proposal's bake run. */
export async function readBakeRun(
  organisationId: string,
  proposalId: string,
  signal: AbortSignal,
): Promise<BakeRunRead> {
  return parseBakeRunRead(
    await controlRead(
      controlPath(
        organisationId,
        `bakes/proposals/${encodeURIComponent(proposalId)}/run`,
      ),
      signal,
    ),
  );
}

/**
 * One step of a bake run. A pause, a resume and a stop are operations
 * (FND-12); a start, a settle and a check keep the route of the run.
 */
export async function actOnBakeRun(
  organisationId: string,
  proposalId: string,
  action: BakeRunActionInput,
  idempotencyKey: string,
): Promise<void> {
  if (
    action.action === "pause" ||
    action.action === "resume" ||
    action.action === "stop"
  ) {
    await requestOperation(
      organisationId,
      `bake_run.${action.action}`,
      { proposalId },
      idempotencyKey,
    );
    return;
  }
  await controlMutation(
    controlPath(
      organisationId,
      `bakes/proposals/${encodeURIComponent(proposalId)}/run`,
    ),
    "POST",
    action,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}

/**
 * True when nobody knows if the write reached the stock: no answer, or an
 * answer that says so. The same write again finishes it. A refusal changed
 * nothing, and the same write again gets the same refusal.
 */
export function endIsUnknown(error: unknown): boolean {
  return !(
    error instanceof ControlApiError &&
    error.status !== null &&
    error.status < 500 &&
    isRecord(error.details) &&
    error.details.error !== "bake_stock_unavailable"
  );
}

/**
 * The Platform's words for a refused write in the person's language: the
 * words of an operation (FND-12), a sentence of `BAKE_TEXTS`, or of
 * `ORDER_TEXTS` for the refusal of a menu price. Else a general sentence.
 */
export function refusalText(
  language: Language,
  error: unknown,
  general = BAKES_MESSAGES[language].notSavedTryAgain,
): string {
  const words =
    error instanceof ControlApiError && isRecord(error.details)
      ? error.details.words
      : null;
  if (isRecord(words) && typeof words[language] === "string")
    return words[language];
  const message = refusalMessage(error);
  if (message === null) return general;
  return serverTextIn(language, message, [BAKE_TEXTS, ORDER_TEXTS]);
}
