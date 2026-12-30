import { Type, type Static } from "typebox";

export const orderChannelSchema = Type.Union([
  Type.Literal("counter"),
  Type.Literal("online"),
  Type.Literal("marketplace"),
  Type.Literal("agent"),
]);
export type CommerceOrderChannel = Static<typeof orderChannelSchema>;

type OrderOriginKind = "point_of_sale" | "online" | "marketplace" | "agent";

export function orderChannelOf(
  originKind: OrderOriginKind,
): CommerceOrderChannel {
  return originKind === "point_of_sale" ? "counter" : originKind;
}

export function readerOrderChannel(
  originKind: OrderOriginKind,
  channels: boolean,
): CommerceOrderChannel {
  if (channels) return orderChannelOf(originKind);
  return originKind === "online" ? "online" : "counter";
}
