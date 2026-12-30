import type {
  CounterRegisterMenu,
  CounterRegisterModifierGroup,
  CounterRegisterSnapshot,
  OrderQueueEntry,
  SoldOutItem,
} from "@kiji-kinetics/control-api";
import { isOrderQueueAction } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";

import {
  isRead,
  NOT_SAVED,
  ok,
  operationInput,
  refused,
  type DemoAnswer,
  type DemoArea,
  type DemoRequest,
} from "./answers";
import {
  DRINK_OPTION_NAMES,
  ITEMS,
  itemBy,
  MENU_NAME,
  MENU_SECTIONS,
  type DemoItem,
} from "./catalogue";
import { iso, startOfLocalDay, DAY } from "./clock";
import { amountOf, type Sale, type SaleLine } from "./generate/orders";
import { demoText } from "./language";
import { fulfillmentOf, type DemoShop, type OpenOrder } from "./shop";

/* The Register, the order queue and "Sold out today" of the demo shop. */

const TEXT = demoText(
  defineMessages({
    en: {
      options: "Options",
      noSale: "There is no such sale.",
      moved: "This order moved before.",
    },
    ja: {
      options: "オプション",
      noSale: "この会計はありません。",
      moved: "この注文はすでに進んでいます。",
    },
  }),
);

const MENU_ID = "menu_cafe_main";
const COUNTER = "main-counter";
const OAT_MILK = "modifier_option_oat_milk";
const EXTRA_SHOT = "modifier_option_extra_shot";

const DRINK_OPTIONS: CounterRegisterModifierGroup = {
  modifierGroupId: "modifier_group_drinks",
  revision: 1,
  name: TEXT.options,
  minimumSelections: 0,
  maximumSelections: 2,
  options: [
    {
      modifierOptionId: OAT_MILK,
      name: DRINK_OPTION_NAMES.oatMilk,
      priceDeltaMinor: 0,
      currency: "JPY",
    },
    {
      modifierOptionId: EXTRA_SHOT,
      name: DRINK_OPTION_NAMES.extraShot,
      priceDeltaMinor: 0,
      currency: "JPY",
    },
  ],
};

const OPTION_NAMES = new Map(
  DRINK_OPTIONS.options.map((option) => [option.modifierOptionId, option.name]),
);

function soldOutUntil(shop: DemoShop, item: DemoItem): string | null {
  const until = shop.soldOut.get(item.variantId);
  return until === undefined ? null : iso(until);
}

function outOfStock(shop: DemoShop, item: DemoItem): boolean {
  return item.stocked && shop.counter(item) <= 0;
}

function menu(shop: DemoShop): CounterRegisterMenu {
  return {
    menuId: MENU_ID,
    name: MENU_NAME,
    sections: MENU_SECTIONS.map((section, position) => ({
      sectionId: section.id,
      name: section.name,
      position,
      entries: ITEMS.filter((item) => item.item.section === section.id).map(
        (item) => {
          const until = soldOutUntil(shop, item);
          return {
            menuEntryId: item.menuEntryId,
            sectionId: section.id,
            offerId: item.offerId,
            variantId: item.variantId,
            title: item.title,
            description: item.description,
            image: item.image,
            unitPrice: { amountMinor: item.priceMinor, currency: "JPY" },
            soldOutUntil: until,
            available: until === null && !outOfStock(shop, item),
            modifierGroups: item.stocked ? [] : [DRINK_OPTIONS],
          };
        },
      ),
    })),
  };
}

function queueEntry(
  gifts: DemoShop["gifts"],
  order: OpenOrder,
): OrderQueueEntry | null {
  if (order.stage === "finished") return null;
  const { sale } = order;
  const drinks = sale.lines.some((line) => !line.item.stocked);
  return {
    fulfillmentId: fulfillmentOf(sale),
    orderId: sale.orderId,
    code: sale.code,
    channel: sale.online ? "online" : "counter",
    stage: order.stage,
    since: iso(order.since),
    placedAt: iso(sale.at),
    expectedBy: iso(order.expectedBy),
    pickupChosen: false,
    preparation: !drinks
      ? "not_needed"
      : order.stage === "ready"
        ? "completed"
        : order.started
          ? "preparing"
          : "not_started",
    lines: sale.lines.map((line) => ({
      title: line.item.title,
      quantity: line.quantity,
      modifiers: line.modifiers,
      image: line.item.image,
    })),
    gift: gifts.get(sale.orderId) ?? null,
  };
}

function queue(shop: DemoShop): readonly OrderQueueEntry[] {
  return shop.open.flatMap((order) => queueEntry(shop.gifts, order) ?? []);
}

function register(shop: DemoShop): CounterRegisterSnapshot {
  const open = queue(shop);
  return {
    schemaVersion: "pantry.counter-register.v1",
    merchantId: "merchant_demo",
    pantryLocationId: COUNTER,
    currency: "JPY",
    policy: {
      revision: 1,
      currency: "JPY",
      cashEnabled: true,
      catalogScope: {
        kind: "published_menu",
        menuId: MENU_ID,
        maxQuantityPerLine: 20,
      },
      tax: { kind: "percentage", basisPoints: 800, inclusion: "included" },
    },
    menu: menu(shop),
    terminal: {
      assigned: true,
      provider: "square_terminal",
      assignmentRevision: 1,
      targetKind: "sandbox_simulated",
      deviceId: "device_terminal",
      gatewayId: null,
      deviceSourceKey: null,
      ready: true,
      blockedReason: null,
      supportedMethods: ["card", "felica", "qr_code"],
    },
    openQueueCount: open.length,
    openOrders: open,
  };
}

type Checkout = {
  readonly lines: readonly SaleLine[];
  state: "awaiting_collection" | "complete";
  sale: Sale | null;
  cash: number | null;
};

const checkouts = new Map<string, Checkout>();

/** The lines of the input of `counter_sale.open`. */
function linesOf(
  input: Readonly<Record<string, unknown>>,
): readonly SaleLine[] {
  if (!Array.isArray(input.lines)) return [];
  return input.lines.flatMap((line: unknown): readonly SaleLine[] => {
    if (!isRecord(line)) return [];
    const item =
      itemBy("menuEntryId", String(line.menuEntryId)) ??
      itemBy("variantId", String(line.variantId));
    const modifiers = Array.isArray(line.modifierOptionIds)
      ? line.modifierOptionIds.flatMap(
          (id) => OPTION_NAMES.get(String(id)) ?? [],
        )
      : [];
    return item === undefined
      ? []
      : [{ item, quantity: Number(line.quantity), modifiers }];
  });
}

/** The sale as the Register reads it. */
function counterSale(shop: DemoShop, checkoutId: string, checkout: Checkout) {
  const amountMinor = amountOf(checkout.lines);
  const { sale, cash } = checkout;
  const stage = sale === null ? null : shop.stageOf(sale).stage;
  return {
    counterSale: {
      schemaVersion: "pantry.counter-sale.v1",
      checkoutId,
      pantryLocationId: COUNTER,
      revision: 1,
      state: checkout.state,
      collectable: checkout.state === "awaiting_collection",
      recoverable: null,
      quote: {
        quoteDigest: `quote_${"d".repeat(64)}`,
        checkoutRevision: 1,
        lineCount: checkout.lines.length,
        amount: { amountMinor, currency: "JPY" },
      },
      orderId: sale?.orderId ?? null,
      capturedPaymentReference:
        sale === null || cash !== null ? null : `demo_${sale.orderId}`,
      pickupCode: sale?.code ?? null,
      paymentMethod: sale === null || cash !== null ? null : "card",
      tenderBrand: null,
      providerRefundable: null,
      manualTender:
        cash === null
          ? null
          : {
              cashReceivedMinor: cash,
              changeDueMinor: cash - amountMinor,
              currency: "JPY",
            },
      afterSale:
        sale === null
          ? null
          : {
              order: {
                id: sale.orderId,
                revision: 1,
                state:
                  stage === "finished" ? "fulfilled" : "fulfillment_pending",
              },
              payment: {
                id: `payment_${sale.orderId}`,
                revision: 1,
                state: "captured",
              },
              fulfillment: {
                id: fulfillmentOf(sale),
                revision: 1,
                state: FULFILLMENT_STATE[stage ?? "preparing"],
              },
              refundState: "none",
            },
    },
  };
}

/** The steps of a sale that are operations (FND-12): the sale is the outcome. */
function saleOperation(request: DemoRequest): DemoAnswer | null {
  const { shop } = request;
  const opened = operationInput(request, "counter_sale.open");
  if (opened !== null) {
    const lines = linesOf(opened);
    if (lines.length === 0) return NOT_SAVED;
    checkouts.set(String(opened.checkoutId), {
      lines,
      state: "awaiting_collection",
      sale: null,
      cash: null,
    });
  }
  const cash = operationInput(request, "counter_sale.cash");
  const step =
    opened ??
    cash ??
    operationInput(request, "counter_sale.cancel") ??
    operationInput(request, "counter_sale.reconcile");
  if (step === null) return null;
  const checkoutId = String(step.checkoutId);
  const checkout = checkouts.get(checkoutId);
  if (checkout === undefined)
    return refused("counter_sale_not_found", TEXT.noSale, 404);
  if (cash !== null) pay(shop, checkout, Number(cash.cashReceivedMinor));
  return ok({
    outcome: { ...counterSale(shop, checkoutId, checkout), drawer: null },
  });
}

/** The engine's name of each stage of an order. */
const FULFILLMENT_STATE = {
  preparing: "requested",
  ready: "ready_for_pickup",
  finished: "completed",
} as const;

/** A card payment passes a moment after the terminal shows it. */
function pay(shop: DemoShop, checkout: Checkout, cash: number | null): void {
  if (checkout.sale !== null) return;
  checkout.cash = cash;
  checkout.sale = shop.addSale(checkout.lines, cash === null ? "card" : "cash");
  checkout.state = "complete";
}

function sales(request: DemoRequest): DemoAnswer | null {
  const { path, shop } = request;
  const operation = saleOperation(request);
  if (operation !== null) return operation;
  const match = /^\/commerce\/counter-sales\/([^/]+)(?:\/([a-z-]+))?$/u.exec(
    path,
  );
  if (match === null) return null;
  const checkoutId = decodeURIComponent(match[1] ?? "");
  const checkout = checkouts.get(checkoutId);
  if (checkout === undefined)
    return refused("counter_sale_not_found", TEXT.noSale, 404);
  switch (match[2]) {
    case "collection":
      pay(shop, checkout, null);
      return ok({
        collection: {
          outcome: "ready",
          paymentAttemptId: `attempt_${checkoutId}`,
          session: null,
        },
      });
    case "ready":
    case "handover": {
      const order = shop.order(checkout.sale?.orderId ?? "");
      if (order !== undefined)
        shop.advance(order, match[2] === "ready" ? "ready" : "hand_over");
      break;
    }
    case undefined:
      break;
    default:
      return NOT_SAVED;
  }
  return ok(counterSale(shop, checkoutId, checkout));
}

function soldOut(request: DemoRequest): DemoAnswer | null {
  const { path, shop } = request;
  if (path === "/commerce/sold-out" && isRead(request)) {
    const items: readonly SoldOutItem[] = ITEMS.map((item) => ({
      variantId: item.variantId,
      title: item.title,
      soldOutUntil: soldOutUntil(shop, item),
      outOfStock: outOfStock(shop, item),
      image: item.image,
    }));
    return ok({ items });
  }
  // The operation `sold_out.mark`, as the order queue page asks for it.
  const input = operationInput(request, "sold_out.mark");
  if (input === null || typeof input.variantId !== "string") return null;
  const { variantId } = input;
  const soldOut = input.soldOut === true;
  if (soldOut) shop.soldOut.set(variantId, startOfLocalDay(Date.now()) + DAY);
  else shop.soldOut.delete(variantId);
  return ok({ outcome: { variantId, soldOut, changed: true } });
}

export const cafeArea: DemoArea = (request) => {
  const { path, shop } = request;
  if (path === "/commerce/counter-register" && isRead(request))
    return ok({ register: register(shop) });
  if (path === "/commerce/order-queue" && isRead(request))
    return ok({ entries: queue(shop) });
  // The operation `order_queue.advance`, as the order queue page asks for it.
  const moved = operationInput(request, "order_queue.advance");
  if (moved !== null) {
    const { fulfillmentId, action } = moved;
    const order =
      typeof fulfillmentId === "string" ? shop.order(fulfillmentId) : undefined;
    if (order === undefined || !isOrderQueueAction(action))
      return refused("order_queue_changed", TEXT.moved);
    shop.advance(order, action);
    return ok({ outcome: { fulfillmentId, action, moved: true } });
  }
  return sales(request) ?? soldOut(request);
};
