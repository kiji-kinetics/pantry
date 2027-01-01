import type {
  OrderQueueAction,
  OrderQueueEntry,
  SoldOutItem,
} from "@kiji-kinetics/control-api";
import { menuEntryNames } from "@kiji-kinetics/commerce-client";
import type {
  CommerceAdminClient,
  CommerceClientResult,
  CommerceMutationErrorV1,
  CommerceMutationResultV1,
  CommercePickupQueueEntryV2,
  CommerceSoldOutMarksV1,
} from "@kiji-kinetics/commerce-client";

import { presentOrderGift } from "@kiji-kinetics/area-commerce-contract/server/order-gift";

import {
  CAFE_MENU_ID,
  cafeVariantPhotos,
  type CafeVariantPhotos,
} from "./menu-publication";
import { stockCovers } from "./stock-covers";

export type OrderQueueContext = Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
}>;

type OrderQueueAdvanceResult =
  | Readonly<{ ok: true; moved: boolean }>
  | Readonly<{
      ok: false;
      code: "commerce_unavailable";
      nothingChanged: boolean;
    }>
  | Readonly<{
      ok: false;
      code:
        | "order_queue_changed"
        | "order_queue_payment_missing"
        | "order_queue_busy";
    }>
  | Readonly<{
      ok: false;
      code: "order_queue_refused";
      step: string;
      detail: string;
      field: string | null;
    }>;

type SoldOutMark =
  Readonly<{ kind: "today"; timeZone: string }> | Readonly<{ kind: "cleared" }>;

type SoldOutMarkResult =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; code: "sold_out_refused" | "sold_out_busy" }>
  | CommerceGaveNoAnswer;

export type CommerceGaveNoAnswer = Readonly<{
  ok: false;
  code: "commerce_unavailable";
  nothingChanged: boolean;
}>;

export type CafeSoldOutMenu = Readonly<{
  locationId: string;
  merchantRevision: number;
  timeZone: string | null;
  items: readonly SoldOutItem[];
  names: ReadonlyMap<string, readonly string[]>;
}>;

const DEFAULT_STATION_ID = "station_counter";
const STEP_LIMIT = 10;
const MARK_ATTEMPT_LIMIT = 4;

const NO_PHOTOS: CafeVariantPhotos = new Map();

export function presentOrderQueueEntry(
  entry: CommercePickupQueueEntryV2,
  photos: CafeVariantPhotos = NO_PHOTOS,
): OrderQueueEntry {
  return {
    fulfillmentId: entry.fulfillmentId,
    orderId: entry.orderId,
    code: entry.code,
    channel: entry.channel,
    stage: entry.stage,
    since: entry.since,
    placedAt: entry.placedAt,
    expectedBy: entry.expectedBy,
    pickupChosen: entry.pickupChosen,
    preparation: entry.preparation.state,
    lines: entry.lines.map((line) => ({
      title: line.title,
      quantity: line.quantity,
      modifiers: line.modifiers,
      image:
        line.variantId === undefined
          ? null
          : (photos.get(line.variantId) ?? null),
    })),
    gift:
      entry.orderDetails?.gift === undefined
        ? null
        : presentOrderGift(entry.orderDetails.gift, "pickup"),
  };
}

type Step = Readonly<{
  name: string;
  run: (
    base: Readonly<{
      merchantId: string;
      expectedMerchantRevision: number;
      idempotencyKey: string;
    }>,
  ) => Promise<CommerceClientResult<CommerceMutationResultV1>>;
}>;

export async function advanceOrderQueueEntry(
  context: OrderQueueContext,
  fulfillmentId: string,
  action: OrderQueueAction,
  idempotencyKey: string,
): Promise<OrderQueueAdvanceResult> {
  let moved = false;
  for (let attempt = 0; attempt < STEP_LIMIT; attempt += 1) {
    const queue = await context.client.readPickupQueue(context.merchantId);
    if (!queue.ok)
      return {
        ok: false,
        code: "commerce_unavailable",
        nothingChanged: !moved,
      };
    const entry = queue.value.entries.find(
      (candidate) => candidate.fulfillmentId === fulfillmentId,
    );
    if (entry === undefined)
      return moved
        ? { ok: true, moved }
        : { ok: false, code: "order_queue_changed" };
    const step = nextStep(context.client, entry, action);
    if (step === "done") return { ok: true, moved };
    if (step === "changed") return { ok: false, code: "order_queue_changed" };
    if (step === "no_payment")
      return { ok: false, code: "order_queue_payment_missing" };
    const result = await step.run({
      merchantId: context.merchantId,
      expectedMerchantRevision: queue.value.merchantRevision,
      idempotencyKey: `${idempotencyKey}_${attempt}_${step.name}`,
    });
    if (!result.ok)
      return {
        ok: false,
        code: "commerce_unavailable",
        nothingChanged: false,
      };
    if (result.value.outcome === "rejected") {
      const code = result.value.error.code;
      if (
        code === "stale_merchant_revision" ||
        code === "stale_resource_revision"
      )
        continue;
      return {
        ok: false,
        code: "order_queue_refused",
        step: step.name,
        detail: code,
        field: "field" in result.value.error ? result.value.error.field : null,
      };
    }
    moved = true;
  }
  return { ok: false, code: "order_queue_busy" };
}

export function orderQueueMoveOfNow(
  client: CommerceAdminClient,
  entry: CommercePickupQueueEntryV2,
  action: OrderQueueAction,
): "moves" | "done" | "changed" | "no_payment" {
  const step = nextStep(client, entry, action);
  return typeof step === "string" ? step : "moves";
}

function nextStep(
  client: CommerceAdminClient,
  entry: CommercePickupQueueEntryV2,
  action: OrderQueueAction,
): Step | "done" | "changed" | "no_payment" {
  const target = {
    orderId: entry.orderId,
    orderRevision: entry.orderRevision,
    fulfillmentId: entry.fulfillmentId,
    fulfillmentRevision: entry.fulfillmentRevision,
  };
  if (action === "hand_over") {
    if (entry.stage !== "ready") return "changed";
    if (entry.payment === null) return "no_payment";
    const payment = entry.payment;
    return {
      name: "complete_pickup",
      run: (base) =>
        client.completePickup({
          ...base,
          ...target,
          paymentId: payment.paymentId,
          paymentRevision: payment.paymentRevision,
        }),
    };
  }
  if (entry.stage === "ready") return action === "ready" ? "done" : "changed";
  const preparation = entry.preparation;
  switch (preparation.state) {
    case "not_started": {
      if (preparation.stationId === null)
        return {
          name: "create_station",
          run: (base) =>
            client.createPreparationStation({
              ...base,
              station: {
                stationId: DEFAULT_STATION_ID,
                locationId: entry.locationId,
                name: "Counter",
              },
            }),
        };
      const stationId = preparation.stationId;
      return {
        name: "create_ticket",
        run: (base) =>
          client.managePreparationTicket({
            ...base,
            operation: {
              kind: "create",
              ticketId: preparation.ticketId,
              orderId: entry.orderId,
              fulfillmentId: entry.fulfillmentId,
              stationId,
            },
          }),
      };
    }
    case "queued":
      return {
        name: "start_ticket",
        run: (base) =>
          client.managePreparationTicket({
            ...base,
            operation: {
              kind: "start",
              ticketId: preparation.ticketId,
              expectedTicketRevision: preparation.ticketRevision,
            },
          }),
      };
    case "preparing":
      if (action === "start") return "done";
      return {
        name: "complete_ticket",
        run: (base) =>
          client.managePreparationTicket({
            ...base,
            operation: {
              kind: "complete",
              ticketId: preparation.ticketId,
              expectedTicketRevision: preparation.ticketRevision,
            },
          }),
      };
    case "not_needed":
    case "completed":
      if (action === "start") return "done";
      return {
        name: "mark_ready",
        run: (base) => client.markPickupReady({ ...base, ...target }),
      };
    default:
      return preparation satisfies never;
  }
}

export async function setSoldOutMark(
  context: OrderQueueContext,
  item: Readonly<{ locationId: string; variantId: string }>,
  mark: SoldOutMark,
  idempotencyKey: string,
): Promise<SoldOutMarkResult> {
  const marked = await runAtMerchantRevision(context, idempotencyKey, (base) =>
    context.client.markSoldOut({ ...base, ...item, mark }),
  );
  switch (marked.kind) {
    case "applied":
      return { ok: true };
    case "unavailable":
      return {
        ok: false,
        code: "commerce_unavailable",
        nothingChanged: !marked.sent,
      };
    case "rejected":
      return { ok: false, code: "sold_out_refused" };
    case "busy":
      return { ok: false, code: "sold_out_busy" };
  }
}

type MerchantRevisionRun =
  | Readonly<{ kind: "applied" }>
  | Readonly<{ kind: "rejected"; error: CommerceMutationErrorV1 }>
  | Readonly<{ kind: "unavailable"; sent: boolean }>
  | Readonly<{ kind: "busy" }>;

export async function runAtMerchantRevision(
  context: OrderQueueContext,
  idempotencyKey: string,
  run: (
    base: Readonly<{
      merchantId: string;
      expectedMerchantRevision: number;
      idempotencyKey: string;
    }>,
  ) => Promise<CommerceClientResult<CommerceMutationResultV1>>,
): Promise<MerchantRevisionRun> {
  for (let attempt = 0; attempt < MARK_ATTEMPT_LIMIT; attempt += 1) {
    const marks = await context.client.readSoldOutMarks(context.merchantId);
    if (!marks.ok) return { kind: "unavailable", sent: false };
    const result = await run({
      merchantId: context.merchantId,
      expectedMerchantRevision: marks.value.merchantRevision,
      idempotencyKey: `${idempotencyKey}_${attempt}`,
    });
    if (!result.ok) return { kind: "unavailable", sent: true };
    if (result.value.outcome !== "rejected") return { kind: "applied" };
    if (result.value.error.code !== "stale_merchant_revision")
      return { kind: "rejected", error: result.value.error };
  }
  return { kind: "busy" };
}

export async function readCafeSoldOutMenu(
  context: OrderQueueContext,
  commerceBase?: string,
): Promise<CafeSoldOutMenu | null> {
  const [stock, marks, library] = await Promise.all([
    context.client.readStockSnapshot(context.merchantId),
    context.client.readSoldOutMarks(context.merchantId),
    commerceBase === undefined
      ? null
      : context.client.listMedia(context.merchantId),
  ]);
  if (!stock.ok || !marks.ok) return null;
  const photos: CafeVariantPhotos =
    commerceBase !== undefined && library !== null && library.ok
      ? cafeVariantPhotos(
          stock.value.commerce,
          library.value,
          commerceBase,
          context.merchantId,
        )
      : NO_PHOTOS;
  const merchantRevision = marks.value.merchantRevision;
  const menu = stock.value.foodService.resources.menus.find(
    (candidate) => candidate.menuId === CAFE_MENU_ID,
  );
  if (menu?.scope.kind !== "location")
    return {
      locationId: "",
      merchantRevision,
      timeZone: null,
      items: [],
      names: new Map(),
    };
  const { locationId } = menu.scope;
  const timeZone =
    menu.validity.kind === "schedule" ? menu.validity.timeZone : null;
  const { consumptionPlans, usable } = stock.value;
  const { resources } = stock.value.commerce;
  const { offers, variants, products } = resources;
  const counted = { resources, consumptionPlans, usable };
  const items = new Map<string, SoldOutItem>();
  const names = new Map<string, readonly string[]>();
  for (const entry of menu.entries) {
    const offer = offers.find((candidate) => candidate.id === entry.offerId);
    const variant = variants.find(
      (candidate) => candidate.id === offer?.variantId,
    );
    const product = products.find(
      (candidate) => candidate.id === variant?.productId,
    );
    if (variant === undefined || product === undefined) continue;
    names.set(variant.id, menuEntryNames(entry, product.title));
    items.set(variant.id, {
      variantId: variant.id,
      title: product.title,
      soldOutUntil: markUntil(marks.value, locationId, variant.id),
      outOfStock: !stockCovers(counted, variant.id, locationId),
      ...(commerceBase === undefined
        ? {}
        : { image: photos.get(variant.id) ?? null }),
    });
  }
  return {
    locationId,
    merchantRevision,
    timeZone,
    items: [...items.values()],
    names,
  };
}

function markUntil(
  marks: CommerceSoldOutMarksV1,
  locationId: string,
  variantId: string,
): string | null {
  return (
    marks.marks.find(
      (mark) => mark.locationId === locationId && mark.variantId === variantId,
    )?.until ?? null
  );
}

export type CounterSaleReadRequest =
  Readonly<{ checkoutId: string }> | Readonly<{ pickupCode: string }>;

export type CounterSaleSameCode = Readonly<{
  checkoutId: string;
  orderId: string;
  placedAt: string | null;
  amountMinor: number;
  currency: string;
}>;

export type CounterSaleToolRead = Readonly<{
  checkoutId: string;
  pantryLocationId: string;
  state: string;
  collectable: boolean;
  orderId: string | null;
  pickupCode: string | null;
  paymentMethod: string | null;
  tenderBrand: string | null;
  providerRefundable: boolean | null;
  amountMinor: number | null;
  currency: string | null;
  cashReceivedMinor: number | null;
  changeDueMinor: number | null;
  cancelWith: "counter_sale_cancel" | "commerce_propose_action" | null;
  olderSalesWithThisCode: readonly CounterSaleSameCode[];
  afterSale: Readonly<{
    orderState: string;
    paymentState: string;
    fulfillmentState: string;
    refundState: string;
  }> | null;
}>;

export type SoldOutToolRead = Readonly<{ items: readonly SoldOutItem[] }>;
