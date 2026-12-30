import { Type } from "typebox";
import type {
  CounterSaleReadRequest,
  CounterSaleToolRead,
  SoldOutToolRead,
} from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import type { OrderAheadToolRead } from "@kiji-kinetics/area-cafe-contract/server/order-ahead-commands";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  defineToolFamily,
  noArguments,
} from "@kiji-kinetics/agent-tools/define-tool";
import type { PageViewExecute } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";

type CounterSaleReadTool = (
  request: CounterSaleReadRequest,
) => Promise<CounterSaleToolRead>;

type SoldOutReadTool = () => Promise<SoldOutToolRead>;

/** What a turn gives to the order queue and Register tools. */
export type CafeToolServices = {
  readonly readCounterSale?: CounterSaleReadTool;
  readonly readSoldOut: SoldOutReadTool;
  readonly readOrderAhead: () => Promise<OrderAheadToolRead>;
  /** Stages items in the basket of Café › Register on the person's screen. */
  readonly executeRegisterViewCommand?: PageViewExecute;
};

export const defineCafeTool = defineToolFamily<CafeToolServices>()("cafe");

const ID_PATTERN = "^[A-Za-z0-9_:-]{1,128}$";

export const soldOutRead = defineCafeTool({
  name: "sold_out_read",
  description:
    "Read the items of the café's published menu, as staff see them on the order queue page: each item's variantId, title, soldOutUntil and outOfStock. soldOutUntil is the end of a mark that staff set, or null. outOfStock is true when the counted stock does not cover one piece. An item with a mark or with outOfStock true is sold out: guests cannot buy it.",
  input: noArguments(),
  decode: () => null,
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "sold out read is unavailable",
  handler: ({ readSoldOut }) =>
    readSoldOut === undefined ? undefined : () => readSoldOut(),
});

export const counterSaleRead = defineCafeTool({
  name: "counter_sale_read",
  description:
    "Read one counter sale from Café › Register by checkoutId: its state, quote total, pickup code, payment method, cash change, and fulfillment stage. It changes nothing. A step of a sale is an operation that a person confirms on a card: counter_sale_open, counter_sale_cash, counter_sale_reconcile, counter_sale_cancel and counter_receipt_print. No tool charges a card terminal.",
  input: Type.Object(
    {
      checkoutId: Type.String({ pattern: ID_PATTERN }),
    },
    { additionalProperties: false },
  ),
  decode: (input) => ({ checkoutId: input.checkoutId }),
  effect: "read",
  rerun: { kind: "any_caller", reason: "A read changes nothing." },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceEntityPlaneContext,
  },
  unavailable: "counter sale read is unavailable",
  handler: ({ readCounterSale }) =>
    readCounterSale === undefined
      ? undefined
      : (request) => readCounterSale(request),
});
