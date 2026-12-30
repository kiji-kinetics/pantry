import type { CommerceGraphQueryResult } from "@kiji-kinetics/commerce-contracts";

const BUYER_WRITTEN_ORDER_ATTRIBUTES: ReadonlySet<string> = new Set([
  "gift_message",
  "gift_noshi_name",
]);

export function holdsBuyerWrittenText(
  result: Pick<CommerceGraphQueryResult, "entities">,
): boolean {
  return result.entities.some(
    (entity) =>
      entity.reference.origin === "system" &&
      entity.reference.typeId === "order" &&
      entity.attributes.some((attribute) =>
        BUYER_WRITTEN_ORDER_ATTRIBUTES.has(String(attribute.attributeId)),
      ),
  );
}
