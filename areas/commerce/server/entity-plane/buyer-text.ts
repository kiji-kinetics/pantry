import type { CommerceGraphQueryResult } from "@kiji-kinetics/commerce-contracts";

/**
 * The attributes of an order that hold text that the buyer wrote (Plan 190,
 * D2): the card message of a gift and the name on its noshi. A new attribute
 * with buyer text, such as an order note, joins this list.
 */
const BUYER_WRITTEN_ORDER_ATTRIBUTES: ReadonlySet<string> = new Set([
  "gift_message",
  "gift_noshi_name",
]);

/**
 * True when a graph read returned text that a buyer wrote. A read of an agent
 * then records its observation under the outside-written label (Plan 89), so
 * the text is data: a later effect of the Session asks the person first.
 */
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
