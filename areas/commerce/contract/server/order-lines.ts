import type { CommerceOrderV1 } from "@kiji-kinetics/commerce-client";

type OrderLine = CommerceOrderV1["lineItems"][number];

export function orderLineSummary(line: OrderLine): {
  title: string;
  quantity: number;
  choices: string[];
} {
  return {
    title: line.title,
    quantity: line.quantity.amount / 10 ** line.quantity.scale,
    choices:
      line.source.kind === "food_service"
        ? line.source.modifiers.map((modifier) => modifier.name)
        : [],
  };
}
