import { textLimit } from "@kiji-kinetics/contract-schema";
import { Type } from "typebox";
import { isIanaTimezone } from "@kiji-kinetics/control-api";
import type {
  CounterSaleReadRequest,
  CounterSaleToolRead,
  SoldOutMarkRequest,
  SoldOutToolRead,
} from "@kiji-kinetics/area-cafe-contract/server/order-queue-commands";
import type {
  OrderAheadPatch,
  OrderAheadToolRead,
} from "@kiji-kinetics/area-cafe-contract/server/order-ahead-commands";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  defineToolFamily,
  noArguments,
} from "@kiji-kinetics/agent-tools/define-tool";
import type { PageViewExecute } from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { ProposalArgumentError } from "@kiji-kinetics/agent-tools/errors";
import type { PreparedEffect } from "@kiji-kinetics/agent-tools/tool-effect";

type CounterSaleReadTool = (
  request: CounterSaleReadRequest,
) => Promise<CounterSaleToolRead>;

type SoldOutReadTool = () => Promise<SoldOutToolRead>;

type SoldOutMarkTool = (
  request: SoldOutMarkRequest,
  operationId: string,
) => Promise<PreparedEffect>;

type SellOutAskRecordTool = (
  request: Readonly<{ variantId: string }>,
  operationId: string,
) => Promise<PreparedEffect>;

/** What a turn gives to the order queue and Register tools. */
export type CafeToolServices = {
  readonly readCounterSale?: CounterSaleReadTool;
  readonly readSoldOut: SoldOutReadTool;
  readonly markSoldOut: SoldOutMarkTool;
  readonly recordSellOutAsk: SellOutAskRecordTool;
  readonly readOrderAhead: () => Promise<OrderAheadToolRead>;
  readonly setOrderAhead: (
    patch: OrderAheadPatch,
    operationId: string,
  ) => Promise<PreparedEffect>;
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

export const soldOutMark = defineCafeTool({
  name: "sold_out_mark",
  description:
    "Mark one menu item sold out today, or clear its mark, as staff do on the order queue page. Use a variantId from sold_out_read. " +
    "With soldOut true, give timeZone: the shop's IANA time zone, such as Asia/Tokyo. The mark ends at the next midnight there. If you do not know the shop's time zone, ask the person. " +
    "With soldOut false, set timeZone to null. Screens and the order page show the mark, and checkout refuses the item. The stock count and the price do not change.",
  input: Type.Object(
    {
      variantId: Type.String({ pattern: ID_PATTERN }),
      soldOut: Type.Boolean(),
      timeZone: Type.Unsafe<string | null>(
        textLimit({
          type: ["string", "null"],
          maxLength: 64,
        }),
      ),
    },
    { additionalProperties: false },
  ),
  decode: (input): SoldOutMarkRequest => {
    if (!input.soldOut) {
      if (input.timeZone !== null) {
        throw new TypeError(
          "sold_out_mark timeZone must be null to clear a mark",
        );
      }
      return { variantId: input.variantId, mark: { kind: "cleared" } };
    }
    if (!isIanaTimezone(input.timeZone)) {
      throw new ProposalArgumentError(
        "sold_out_mark needs the shop's IANA time zone, such as Asia/Tokyo. Ask the person if you do not know it.",
      );
    }
    return {
      variantId: input.variantId,
      mark: { kind: "today", timeZone: input.timeZone },
    };
  },
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "The same receipt answers a repeated mark, and a mark that stands has the same result.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceSoldOutMark,
  },
  unavailable: "sold out mark is unavailable",
  prepare: ({ markSoldOut }) =>
    markSoldOut === undefined
      ? undefined
      : (request, call) => markSoldOut(request, call.operationId),
});

export const sellOutAskRecord = defineCafeTool({
  name: "sell_out_ask_record",
  description:
    'Record one customer who asked for a menu item that is sold out now, as staff do with Customer asked on the Register. Use a variantId from sold_out_read. Record one call for each customer; a message such as "two people asked for croissants" is two calls. It records no customer data. ' +
    "The shop refuses an item that is on sale. The asks show on the Bakes page beside the sell-outs.",
  input: Type.Object(
    { variantId: Type.String({ pattern: ID_PATTERN }) },
    { additionalProperties: false },
  ),
  decode: (input) => ({ variantId: input.variantId }),
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "The ask's id comes from the call, so a repeated call records one ask.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.commerceSoldOutMark,
  },
  unavailable: "sell out ask is unavailable",
  prepare: ({ recordSellOutAsk }) =>
    recordSellOutAsk === undefined
      ? undefined
      : (request, call) => recordSellOutAsk(request, call.operationId),
});

export const counterSaleRead = defineCafeTool({
  name: "counter_sale_read",
  description:
    "Read one counter sale from Café › Register by checkoutId: its state, quote total, pickup code, payment method, cash change, and fulfillment stage. Read-only: agents cannot charge terminals, accept cash, kick drawers, or issue unapproved refunds.",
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
