// What a buyer says about an order beside its lines (Plan 190 phase 2): a
// gift with a card message and a noshi (のし, the paper band of a Japanese
// gift). The block rides on the quote, and placement copies it to the order.
// The message and the name are text that the buyer wrote: a reader treats
// them as data. The order note of Plan 170 joins this block later.
import { codePointCount, isRecord } from "@kiji-kinetics/std";
import { Type, type Static } from "typebox";

import { ReadonlyOpenObject, ReadonlyStrictObject } from "./wire-objects.ts";

/** The words above the bow of a noshi (表書き), in the order of the page. */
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

/**
 * @public The contract of Plan 190 phase 2 names it for the checkout page and
 * the Portal, which are built beside the engine. Remove the `export` if
 * neither imports it.
 */
export const noshiOmotegakiSchema = Type.Enum(NOSHI_OMOTEGAKI);
export type NoshiOmotegaki = Static<typeof noshiOmotegakiSchema>;

/** The words as the shop prints them, with what they mean in English. */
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

/** Characters are Unicode code points, as a person counts them. */
export const GIFT_MESSAGE_MAX_CHARACTERS = 200;
export const GIFT_MESSAGE_MAX_LINES = 8;
export const NOSHI_NAME_MAX_CHARACTERS = 20;

/** What the checkout page of a shop offers for a gift (the design field). */
export const giftOptionSchema = Type.Union([
  Type.Literal("off"),
  Type.Literal("message"),
  Type.Literal("message_and_noshi"),
]);
export type GiftOption = Static<typeof giftOptionSchema>;

type GiftTextRule = Readonly<{ maxCharacters: number; maxLines: number }>;
const MESSAGE_RULE: GiftTextRule = {
  maxCharacters: GIFT_MESSAGE_MAX_CHARACTERS,
  maxLines: GIFT_MESSAGE_MAX_LINES,
};
const NAME_RULE: GiftTextRule = {
  maxCharacters: NOSHI_NAME_MAX_CHARACTERS,
  maxLines: 1,
};

/** Each line end that a browser or another system can send. */
const LINE_END = /\r\n?|[\u2028\u2029]/gu;
const LINE_TRAILING_SPACE = /[^\S\n]+$/gmu;
/** General category Cc but the line feed. */
const CONTROL_CHARACTER = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u;

/**
 * Buyer text as the engine stores it: NFC, `\n` for each line end, no space
 * at the end of a line and none around the text.
 */
function normalizeGiftText(text: string): string {
  return text
    .replace(LINE_END, "\n")
    .normalize("NFC")
    .replace(LINE_TRAILING_SPACE, "")
    .trim();
}

type GiftTextReason = "too_long" | "too_many_lines" | "control_character";

function giftTextProblem(
  normalized: string,
  rule: GiftTextRule,
): GiftTextReason | undefined {
  if (CONTROL_CHARACTER.test(normalized)) return "control_character";
  if (normalized.split("\n").length > rule.maxLines)
    // A name has one line: a line feed in it is a character it cannot have.
    return rule.maxLines === 1 ? "control_character" : "too_many_lines";
  return codePointCount(normalized) > rule.maxCharacters
    ? "too_long"
    : undefined;
}

/**
 * A stored text is inside its limits. A reader does not ask that the text is
 * NFC: the Unicode tables of two hosts can differ, and the engine wrote it.
 */
function isGiftText(rule: GiftTextRule, value: string): boolean {
  return value !== "" && giftTextProblem(value, rule) === undefined;
}

function giftMessageError(): string {
  return `must be text of 1 to ${GIFT_MESSAGE_MAX_CHARACTERS} characters and at most ${GIFT_MESSAGE_MAX_LINES} lines`;
}

function noshiNameError(): string {
  return `must be one line of text of 1 to ${NOSHI_NAME_MAX_CHARACTERS} characters`;
}

const noshiSchema = ReadonlyOpenObject({
  omotegaki: noshiOmotegakiSchema,
  /** The name below the bow; null: none. */
  name: Type.Union([
    Type.Refine(
      Type.String(),
      isGiftText.bind(undefined, NAME_RULE),
      noshiNameError,
    ),
    Type.Null(),
  ]),
});

/**
 * A gift as a quote and an order keep it. Both fields null: a gift with
 * wrapping only. The objects are open, so a later field needs no release
 * order.
 *
 * @public The contract of Plan 190 phase 2 names it for the checkout page and
 * the Portal, which are built beside the engine. Remove the `export` if
 * neither imports it.
 */
export const orderGiftSchema = ReadonlyOpenObject({
  /** The text of the card; null: no card. */
  message: Type.Union([
    Type.Refine(
      Type.String(),
      isGiftText.bind(undefined, MESSAGE_RULE),
      giftMessageError,
    ),
    Type.Null(),
  ]),
  /** Null: no noshi. Each noshi has the bow for gifts that can repeat. */
  noshi: Type.Union([noshiSchema, Type.Null()]),
});
export type OrderGift = Static<typeof orderGiftSchema>;

/** An absent `gift`: the order is not a gift. */
export const orderDetailsSchema = ReadonlyOpenObject({
  gift: Type.Optional(orderGiftSchema),
});
export type OrderDetails = Static<typeof orderDetailsSchema>;

export type OrderGiftProblem = Readonly<{
  field: "gift" | "message" | "noshi" | "noshi.omotegaki" | "noshi.name";
  reason: "invalid" | GiftTextReason;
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

function hasOnlyKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

type GiftTextResult =
  | Readonly<{ ok: true; text: string | null }>
  | Readonly<{ ok: false; reason: OrderGiftProblem["reason"] }>;

/** The stored form of one buyer text, null for an empty one, or its problem. */
function storedGiftText(raw: unknown, rule: GiftTextRule): GiftTextResult {
  if (raw === null) return { ok: true, text: null };
  if (typeof raw !== "string") return { ok: false, reason: "invalid" };
  const text = normalizeGiftText(raw);
  if (text === "") return { ok: true, text: null };
  const reason = giftTextProblem(text, rule);
  return reason === undefined ? { ok: true, text } : { ok: false, reason };
}

/**
 * The gift that the engine stores for what a buyer sent, or the first field
 * that is wrong. The checkout page calls it too, so both use the same limits.
 */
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

/** The characters of a buyer text as the limits count them. */
export function countGiftCharacters(text: string): number {
  return codePointCount(normalizeGiftText(text));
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

/**
 * `orderDetails` of a checkout command: the exact keys, and text as the buyer
 * typed it. The parser answers the stored form (`normalizeOrderGift`).
 */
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
    // Encoding is never used; the schema only decodes what a buyer sends.
    .Encode((details) => details as never),
);

/** Whether a shop whose page offers `option` takes this gift. */
export function shopTakesGift(option: GiftOption, gift: OrderGift): boolean {
  return (
    option === "message_and_noshi" ||
    (option === "message" && gift.noshi === null)
  );
}

/**
 * Where the shop puts the noshi: under the wrapping of a parcel (内のし), so
 * that the carrier does not harm it, and on the wrapping of a gift that the
 * buyer carries (外のし). Nobody stores it.
 */
export function noshiPlacement(
  fulfillmentKind: "pickup" | "shipping",
): "inside" | "outside" {
  return fulfillmentKind === "shipping" ? "inside" : "outside";
}
