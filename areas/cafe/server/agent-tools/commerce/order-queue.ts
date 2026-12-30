import { textLimit } from "@kiji-kinetics/contract-schema";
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
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";

type CounterSaleReadTool = (
  request: CounterSaleReadRequest,
) => Promise<CounterSaleToolRead>;

type SoldOutReadTool = () => Promise<SoldOutToolRead>;

export type CafeToolServices = {
  readonly readCounterSale?: CounterSaleReadTool;
  readonly readSoldOut: SoldOutReadTool;
  readonly readOrderAhead: () => Promise<OrderAheadToolRead>;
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
    "Read one counter sale from Café › Register: its state, quote total, pickup code, payment method, cash change, and fulfillment stage. It changes nothing. " +
    "Give pickupCode, the code that a person says or that the receipt shows, such as Y-536, with checkoutId null; or give the checkoutId that counter_sale_open answered, with pickupCode null. Never put a pickup code into checkoutId. " +
    "A sale that is not paid has no pickup code yet: counter_register_read lists the unfinished sales of a counter with their checkoutId. " +
    "The answer has the checkoutId that each step of a sale takes: counter_sale_cash, counter_sale_reconcile, counter_sale_cancel and counter_receipt_print are operations that a person confirms on a card. No tool charges a card terminal. " +
    "A sale with a pickup code is paid: it is an order. cancelWith names the tool that cancels this sale now. commerce_propose_action: propose cancel_order for orderId (read the order with commerce_entity_context first); an owner or admin approves it. counter_sale_cancel: it only stops a card payment that waits on the terminal. null: nothing to cancel. " +
    "A shop uses a code again after some weeks. The answer is the newest sale of the code, and olderSalesWithThisCode lists the others: when it is not empty, tell the person the time and the total of the sale and ask if it is the one that they mean.",
  input: Type.Object(
    {
      checkoutId: Type.Unsafe<string | null>({
        type: ["string", "null"],
        pattern: ID_PATTERN,
      }),
      pickupCode: Type.Unsafe<string | null>(
        textLimit({ type: ["string", "null"], maxLength: 16 }),
      ),
    },
    { additionalProperties: false },
  ),
  decode: ({ checkoutId, pickupCode }): CounterSaleReadRequest => {
    if (pickupCode !== null && checkoutId === null) return { pickupCode };
    if (checkoutId !== null && pickupCode === null) return { checkoutId };
    throw new ProposalArgumentError(
      "counter_sale_read takes a pickupCode or a checkoutId, and null for the other one.",
    );
  },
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
