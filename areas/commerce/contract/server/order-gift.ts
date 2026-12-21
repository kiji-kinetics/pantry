import {
  NOSHI_WORDS,
  noshiPlacement,
  type OrderGift,
} from "@kiji-kinetics/commerce-client";
import type { OrderGiftView } from "@kiji-kinetics/control-api";

/**
 * The gift of an order as staff read it (Plan 190 phase 2): the words of the
 * noshi as the shop prints them, and where the noshi goes. A parcel gets it
 * under the wrapping (内のし); an order that the buyer carries gets it on the
 * wrapping (外のし). The message and the name stay as the buyer wrote them.
 */
export function presentOrderGift(
  gift: OrderGift,
  fulfillmentKind: string,
): OrderGiftView {
  const { noshi } = gift;
  return {
    message: gift.message,
    noshi:
      noshi === null
        ? null
        : {
            words: NOSHI_WORDS[noshi.omotegaki].ja,
            meaning: NOSHI_WORDS[noshi.omotegaki].en,
            name: noshi.name,
            placement: noshiPlacement(
              fulfillmentKind === "shipping" ? "shipping" : "pickup",
            ),
          },
  };
}

/**
 * The gift with no text of the buyer, for a read of an agent that does not
 * carry the outside-written label (Plan 89): the fixed words of the noshi,
 * and whether the order has a card and a name.
 */
export type OrderGiftMark = Readonly<{
  noshi: string | null;
  card: boolean;
  noshiName: boolean;
}>;

export function orderGiftMark(gift: OrderGiftView): OrderGiftMark {
  return {
    noshi: gift.noshi?.words ?? null,
    card: gift.message !== null,
    noshiName: gift.noshi !== null && gift.noshi.name !== null,
  };
}
