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
  type BakeAuthorityMode,
  type BakeBoard,
  type BakeKitchen,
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

import {
  ControlApiError,
  controlMutation,
  controlRead,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import {
  requestOperation,
  requestOperationOrAsk,
} from "@kiji-kinetics/control/portal/operation-client";
import { BAKES_MESSAGES } from "./bakes-messages";

export async function readBakes(
  organisationId: string,
  signal: AbortSignal,
): Promise<BakeBoard> {
  return parseBakeBoard(
    await controlRead(controlPath(organisationId, "bakes"), signal),
  );
}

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

export function shopTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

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

export async function changeBakePlanPrice(
  organisationId: string,
  step: Omit<BakePlanPriceStepInput, "fromMinor" | "toMinor"> &
    Readonly<{ action: BakePlanPriceAction }>,
  keys: Readonly<{ action: string; step: string }>,
): Promise<"changed" | "asked"> {
  const { action } = step;
  const end = await requestOperationOrAsk(
    organisationId,
    "menu_item_price.change",
    {
      itemId: action.menuEntryId,
      priceMinor: action.toMinor,
      deal: false,
      expectedPriceMinor: action.fromMinor,
    },
    keys.action,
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
  return end.kind === "done" ? "changed" : "asked";
}

export async function readShopDay(
  organisationId: string,
  signal: AbortSignal,
): Promise<ShopDayView> {
  return parseShopDayView(
    await controlRead(controlPath(organisationId, "bakes/shop-day"), signal),
  );
}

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

export function shopDayChanged(error: unknown): boolean {
  return (
    error instanceof ControlApiError &&
    isRecord(error.details) &&
    error.details.error === "shop_day_changed"
  );
}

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

export async function saveBakeAuthority(
  organisationId: string,
  { kitchenLocation }: BakeKitchen,
  mode: BakeAuthorityMode,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    mode === "approval" ? "bake_authority.give" : "bake_authority.take_back",
    { kitchenLocation },
    idempotencyKey,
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

export function newHandRecordId(): string {
  return `hand_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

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

export function endIsUnknown(error: unknown): boolean {
  return !(
    error instanceof ControlApiError &&
    error.status !== null &&
    error.status < 500 &&
    isRecord(error.details) &&
    error.details.error !== "bake_stock_unavailable"
  );
}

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
