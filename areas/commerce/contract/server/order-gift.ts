import {
  NOSHI_WORDS,
  noshiPlacement,
  type OrderGift,
} from "@kiji-kinetics/commerce-client";
import type { OrderGiftView } from "@kiji-kinetics/control-api";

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

type OrderGiftMark = Readonly<{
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
