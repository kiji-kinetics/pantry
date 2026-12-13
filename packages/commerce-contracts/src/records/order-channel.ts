// Where an order was sold, from the kind of its origin (Plan 110 phase 2). The
// day close, the sales timeline, the order times and the pickup queue use this
// one grouping, so a marketplace or an agent order is never a counter sale.
import { Type, type Static } from "typebox";

export const orderChannelSchema = Type.Union([
  Type.Literal("counter"),
  Type.Literal("online"),
  Type.Literal("marketplace"),
  Type.Literal("agent"),
]);
export type CommerceOrderChannel = Static<typeof orderChannelSchema>;

type OrderOriginKind = "point_of_sale" | "online" | "marketplace" | "agent";

/** The one channel grouping of an order origin. */
export function orderChannelOf(
  originKind: OrderOriginKind,
): CommerceOrderChannel {
  return originKind === "point_of_sale" ? "counter" : originKind;
}

/**
 * The channel that a read gives: each of the four when the reader asks for
 * them (`channels=1`); else only `online` and `counter`, the two that a reader
 * before the four parses.
 */
export function readerOrderChannel(
  originKind: OrderOriginKind,
  channels: boolean,
): CommerceOrderChannel {
  if (channels) return orderChannelOf(originKind);
  return originKind === "online" ? "online" : "counter";
}
