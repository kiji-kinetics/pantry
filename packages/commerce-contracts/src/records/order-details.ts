import { codePointCount, hasOnlyKeys, isRecord } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";

import { ReadonlyOpenObject, ReadonlyStrictObject } from "./wire-objects.ts";
import {
  isWrittenText,
  normalizeWrittenText,
  writtenTextProblem,
  type WrittenTextReason,
  type WrittenTextRule,
} from "./written-text.ts";

export const NOSHI_OMOTEGAKI = [
  "plain",
  "orei",
  "oiwai",
  "uchiiwai",
  "ochugen",
  "oseibo",
  "onenga",
  "soshina",
] as const;

const noshiOmotegakiSchema = Type.Enum(NOSHI_OMOTEGAKI);
export type NoshiOmotegaki = Static<typeof noshiOmotegakiSchema>;

export const NOSHI_WORDS: Readonly<
  Record<NoshiOmotegaki, Readonly<{ ja: string; en: string }>>
> = {
  plain: { ja: "無地", en: "Plain" },
  orei: { ja: "御礼", en: "Thank you" },
  oiwai: { ja: "御祝", en: "Celebration" },
  uchiiwai: { ja: "内祝", en: "Return gift for a celebration" },
  ochugen: { ja: "御中元", en: "Midsummer gift" },
  oseibo: { ja: "御歳暮", en: "Year-end gift" },
  onenga: { ja: "御年賀", en: "New Year gift" },
  soshina: { ja: "粗品", en: "Small gift" },
};

export const GIFT_MESSAGE_MAX_CHARACTERS = 200;
export const GIFT_MESSAGE_MAX_LINES = 8;
export const NOSHI_NAME_MAX_CHARACTERS = 20;

export const giftOptionSchema = Type.Union([
  Type.Literal("off"),
  Type.Literal("message"),
  Type.Literal("message_and_noshi"),
]);
export type GiftOption = Static<typeof giftOptionSchema>;

const MESSAGE_RULE: WrittenTextRule = {
  maxCharacters: GIFT_MESSAGE_MAX_CHARACTERS,
  maxLines: GIFT_MESSAGE_MAX_LINES,
};
const NAME_RULE: WrittenTextRule = {
  maxCharacters: NOSHI_NAME_MAX_CHARACTERS,
  maxLines: 1,
};

function giftMessageError(): string {
  return `must be text of 1 to ${GIFT_MESSAGE_MAX_CHARACTERS} characters and at most ${GIFT_MESSAGE_MAX_LINES} lines`;
}

function noshiNameError(): string {
  return `must be one line of text of 1 to ${NOSHI_NAME_MAX_CHARACTERS} characters`;
}

const noshiSchema = ReadonlyOpenObject({
  omotegaki: noshiOmotegakiSchema,
  name: Type.Union([
    Type.Refine(
      Type.String(),
      isWrittenText.bind(undefined, NAME_RULE),
      noshiNameError,
    ),
    Type.Null(),
  ]),
});

const orderGiftSchema = ReadonlyOpenObject({
  message: Type.Union([
    Type.Refine(
      Type.String(),
      isWrittenText.bind(undefined, MESSAGE_RULE),
      giftMessageError,
    ),
    Type.Null(),
  ]),
  noshi: Type.Union([noshiSchema, Type.Null()]),
});
export type OrderGift = Static<typeof orderGiftSchema>;

export const orderDetailsSchema = ReadonlyOpenObject({
  gift: Type.Optional(orderGiftSchema),
});
export type OrderDetails = Static<typeof orderDetailsSchema>;

export type OrderGiftProblem = Readonly<{
  field: "gift" | "message" | "noshi" | "noshi.omotegaki" | "noshi.name";
  reason: "invalid" | WrittenTextReason;
}>;

type OrderGiftResult =
  | Readonly<{ ok: true; value: OrderGift }>
  | Readonly<{ ok: false; error: OrderGiftProblem }>;

function giftRefused(
  field: OrderGiftProblem["field"],
  reason: OrderGiftProblem["reason"] = "invalid",
): OrderGiftResult {
  return { ok: false, error: { field, reason } };
}

type GiftTextResult =
  | Readonly<{ ok: true; text: string | null }>
  | Readonly<{ ok: false; reason: OrderGiftProblem["reason"] }>;

function storedGiftText(raw: unknown, rule: WrittenTextRule): GiftTextResult {
  if (raw === null) return { ok: true, text: null };
  if (typeof raw !== "string") return { ok: false, reason: "invalid" };
  const text = normalizeWrittenText(raw);
  if (text === "") return { ok: true, text: null };
  const reason = writtenTextProblem(text, rule);
  return reason === undefined ? { ok: true, text } : { ok: false, reason };
}

export function normalizeOrderGift(raw: unknown): OrderGiftResult {
  if (!isRecord(raw) || !hasOnlyKeys(raw, ["message", "noshi"]))
    return giftRefused("gift");
  const message = storedGiftText(raw.message, MESSAGE_RULE);
  if (!message.ok) return giftRefused("message", message.reason);
  const { noshi } = raw;
  if (noshi === null)
    return { ok: true, value: { message: message.text, noshi: null } };
  if (!isRecord(noshi) || !hasOnlyKeys(noshi, ["omotegaki", "name"]))
    return giftRefused("noshi");
  const omotegaki = NOSHI_OMOTEGAKI.find((code) => code === noshi.omotegaki);
  if (omotegaki === undefined) return giftRefused("noshi.omotegaki");
  const name = storedGiftText(noshi.name, NAME_RULE);
  return name.ok
    ? {
        ok: true,
        value: { message: message.text, noshi: { omotegaki, name: name.text } },
      }
    : giftRefused("noshi.name", name.reason);
}

export function countGiftCharacters(text: string): number {
  return codePointCount(normalizeWrittenText(text));
}

function isOrderDetailsInput(details: { readonly gift?: unknown }): boolean {
  return details.gift === undefined || normalizeOrderGift(details.gift).ok;
}

function orderDetailsInputError(): string {
  return `gift.message has at most ${GIFT_MESSAGE_MAX_CHARACTERS} characters and ${GIFT_MESSAGE_MAX_LINES} lines, gift.noshi.name at most ${NOSHI_NAME_MAX_CHARACTERS} characters on one line, and neither has a control character`;
}

function storedOrderDetails(details: {
  readonly gift?: unknown;
}): OrderDetails {
  const gift =
    details.gift === undefined ? undefined : normalizeOrderGift(details.gift);
  return gift?.ok === true ? { gift: gift.value } : {};
}

const giftInputText = Type.Union([Type.String(), Type.Null()]);

export const orderDetailsInputSchema = Type.Unsafe<OrderDetails>(
  Type.Codec(
    Type.Refine(
      ReadonlyStrictObject({
        gift: Type.Optional(
          ReadonlyStrictObject({
            message: giftInputText,
            noshi: Type.Union([
              ReadonlyStrictObject({
                omotegaki: noshiOmotegakiSchema,
                name: giftInputText,
              }),
              Type.Null(),
            ]),
          }),
        ),
      }),
      isOrderDetailsInput,
      orderDetailsInputError,
    ),
  )
    .Decode(storedOrderDetails)
    .Encode((details) => details as never),
);

export function shopTakesGift(option: GiftOption, gift: OrderGift): boolean {
  return (
    option === "message_and_noshi" ||
    (option === "message" && gift.noshi === null)
  );
}

export function noshiPlacement(
  fulfillmentKind: "pickup" | "shipping",
): "inside" | "outside" {
  return fulfillmentKind === "shipping" ? "inside" : "outside";
}
