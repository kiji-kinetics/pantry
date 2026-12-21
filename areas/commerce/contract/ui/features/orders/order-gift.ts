import type { OrderGiftView } from "@kiji-kinetics/control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

/**
 * The words of a gift order (Plan 190 phase 2), one wording on the order
 * page, the Order queue ticket and the packing slip. This file is a public
 * file of the commerce area, so the café can import it. A contract reads no
 * Portal state, so the caller gives the language (Plan 101).
 *
 * The words of a noshi stay Japanese in each language, with what they mean in
 * the English Portal. The card message and the name are the buyer's text.
 */
const MESSAGES = defineMessages({
  en: {
    gift: "Gift",
    wrappingOnly: "Wrapping only",
    card: "Card message",
    noshi: "Noshi",
    noshiName: "Name on the noshi",
    noName: "No name",
    placementLabel: "Where the noshi goes",
    placement: {
      inside: "Under the wrapping (内のし)",
      outside: "On the wrapping (外のし)",
    },
    noshiWords: (words: string, meaning: string) => `${words} (${meaning})`,
    /** English says what the words of a noshi mean. */
    noshiMeaning: (meaning: string): string | null => meaning,
  },
  ja: {
    gift: "ギフト",
    wrappingOnly: "包装のみ",
    card: "メッセージカード",
    noshi: "のし",
    noshiName: "名入れ",
    noName: "名入れなし",
    placementLabel: "のしの位置",
    placement: {
      inside: "内のし（包装紙の内側）",
      outside: "外のし（包装紙の外側）",
    },
    noshiWords: (words) => words,
    noshiMeaning: () => null,
  },
});

/**
 * A gift as a page shows it. The order page knows where the noshi goes only
 * after its read of the packing slip, so the placement can be absent.
 */
export type OrderGiftFacts = Readonly<{
  message: string | null;
  noshi: Readonly<{
    words: string;
    meaning: string;
    name: string | null;
    placement: OrderGiftPlacement | null;
  }> | null;
}>;

type OrderGiftPlacement = NonNullable<OrderGiftView["noshi"]>["placement"];

/** The word "Gift", as a heading and a column. */
export function orderGiftHeading(language: Language): string {
  return MESSAGES[language].gift;
}

/**
 * What a gift needs, in a few words, the same in each language: "御歳暮 · 田中"
 * for a noshi with a name, else "Card message" or "Wrapping only".
 */
export function orderGiftSummary(
  gift: OrderGiftFacts,
  language: Language,
): string {
  const text = MESSAGES[language];
  if (gift.noshi !== null)
    return gift.noshi.name === null
      ? gift.noshi.words
      : `${gift.noshi.words} · ${gift.noshi.name}`;
  return gift.message === null ? text.wrappingOnly : text.card;
}

/** The gift line of a ticket: "Gift · 御礼 · Tanaka". */
export function orderGiftLine(
  gift: OrderGiftFacts,
  language: Language,
): string {
  return `${MESSAGES[language].gift} · ${orderGiftSummary(gift, language)}`;
}

/**
 * The second line of a ticket for a gift with a noshi: where the noshi goes,
 * and in English what its words mean. Null for a gift with no noshi.
 */
export function orderGiftNoshiNote(
  gift: OrderGiftFacts,
  language: Language,
): string | null {
  const text = MESSAGES[language];
  if (gift.noshi === null) return null;
  const { meaning, placement } = gift.noshi;
  const parts = [
    text.noshiMeaning(meaning),
    placement === null ? null : text.placement[placement],
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(" · ");
}

/** The label of the card message of a gift. */
export function orderGiftCardLabel(language: Language): string {
  return MESSAGES[language].card;
}

export type OrderGiftFact = Readonly<{
  id: "card" | "noshi" | "noshi_name" | "placement" | "wrapping";
  label: string;
  value: string;
  /** The text keeps its line breaks. */
  prose: boolean;
}>;

/**
 * The gift as label and value rows, for the order page and the packing slip:
 * the card, the words of the noshi, the name and where the noshi goes.
 */
export function orderGiftFactRows(
  gift: OrderGiftFacts,
  language: Language,
): readonly OrderGiftFact[] {
  const text = MESSAGES[language];
  const rows: OrderGiftFact[] = [];
  const { noshi } = gift;
  if (noshi !== null) {
    rows.push(
      {
        id: "noshi",
        label: text.noshi,
        value: text.noshiWords(noshi.words, noshi.meaning),
        prose: false,
      },
      {
        id: "noshi_name",
        label: text.noshiName,
        value: noshi.name ?? text.noName,
        prose: false,
      },
    );
    if (noshi.placement !== null)
      rows.push({
        id: "placement",
        label: text.placementLabel,
        value: text.placement[noshi.placement],
        prose: false,
      });
  }
  if (gift.message !== null)
    rows.push({
      id: "card",
      label: text.card,
      value: gift.message,
      prose: true,
    });
  if (rows.length === 0)
    rows.push({
      id: "wrapping",
      label: text.gift,
      value: text.wrappingOnly,
      prose: false,
    });
  return rows;
}
