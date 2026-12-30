import type { OrderGiftView } from "@kiji-kinetics/control-api";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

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

export function orderGiftHeading(language: Language): string {
  return MESSAGES[language].gift;
}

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

export function orderGiftLine(
  gift: OrderGiftFacts,
  language: Language,
): string {
  return `${MESSAGES[language].gift} · ${orderGiftSummary(gift, language)}`;
}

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

export function orderGiftCardLabel(language: Language): string {
  return MESSAGES[language].card;
}

export type OrderGiftFact = Readonly<{
  id: "card" | "noshi" | "noshi_name" | "placement" | "wrapping";
  label: string;
  value: string;
  prose: boolean;
}>;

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
