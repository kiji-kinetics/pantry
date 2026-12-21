// The gift of an order (Plan 190 phase 2): a card message and a noshi (のし,
// the paper band of a Japanese gift). The engine owns the rule for the text
// (`normalizeOrderGift`). This file shows the fields, counts as that rule
// counts, and names the gift in a checkout command.
import React from "react";
import {
  GIFT_MESSAGE_MAX_CHARACTERS,
  GIFT_MESSAGE_MAX_LINES,
  NOSHI_NAME_MAX_CHARACTERS,
  NOSHI_OMOTEGAKI,
  NOSHI_WORDS,
  countGiftCharacters,
  normalizeOrderGift,
  noshiPlacement,
  shopTakesGift,
  type CommerceClientError,
  type GiftOption,
  type NoshiOmotegaki,
  type OrderDetails,
  type OrderGift,
  type OrderGiftProblem,
} from "@kiji-kinetics/commerce-client";
import type { Language } from "@kiji-kinetics/std/language";
import { GIFT_COPY, type GiftCopy } from "./checkout-copy.ts";
import { refusedField } from "./checkout-errors.ts";
import { CheckoutSection } from "./checkout-page.tsx";
import type { BuyerFulfillment, GiftDraft } from "./storefront-types.ts";

/** A gift with wrapping only: what a buyer starts from. */
const WRAPPED: GiftDraft = { message: "", noshi: null };

/** The offers from the least to the most. */
const GIFT_OFFERS: readonly GiftOption[] = [
  "off",
  "message",
  "message_and_noshi",
];

export function smallerOffer(left: GiftOption, right: GiftOption): GiftOption {
  return GIFT_OFFERS.indexOf(left) <= GIFT_OFFERS.indexOf(right) ? left : right;
}

/**
 * The buyer's gift within what the shop offers: no gift when it offers none,
 * and no noshi when it offers the card only.
 */
export function offeredGift(
  offer: GiftOption,
  draft: GiftDraft | undefined,
): GiftDraft | undefined {
  if (draft === undefined || offer === "off") return undefined;
  return shopTakesGift(offer, draft) ? draft : { ...draft, noshi: null };
}

/** The most that a shop takes after it refused this gift. */
export function offerAfterRefusal(refused: GiftDraft): GiftOption {
  return refused.noshi === null ? "off" : "message";
}

export function isGiftRefusal(error: CommerceClientError): boolean {
  return refusedField(error) === "checkout.gift";
}

function draftOf({ message, noshi }: OrderGift): GiftDraft {
  return {
    message: message ?? "",
    noshi:
      noshi === null
        ? null
        : { omotegaki: noshi.omotegaki, name: noshi.name ?? "" },
  };
}

/** A gift that the browser kept, if it is one that the engine would take. */
export function restoredGift(stored: unknown): GiftDraft | undefined {
  const gift = normalizeOrderGift(stored);
  return gift.ok ? draftOf(gift.value) : undefined;
}

/** The gift as the engine stores it; undefined: no gift, or a refused text. */
export function orderGift(draft: GiftDraft | undefined): OrderGift | undefined {
  const gift = draft === undefined ? undefined : normalizeOrderGift(draft);
  return gift?.ok === true ? gift.value : undefined;
}

/**
 * `orderDetails` of a new checkout: the gift, or nothing for an order that is
 * no gift. The form stops a text that breaks a rule before any step.
 */
export function giftOfNewCheckout(
  draft: GiftDraft | undefined,
): Readonly<{ orderDetails?: OrderDetails }> {
  const gift = orderGift(draft);
  return gift === undefined ? {} : { orderDetails: { gift } };
}

/**
 * `orderDetails` of a refresh. A page whose design offers no gift names
 * nothing, as before gifts existed. Any other page names the gift, or null
 * for an order that is no gift, so that the quote follows the form.
 */
export function giftOfRefresh(
  design: GiftOption,
  draft: GiftDraft | undefined,
): Readonly<{ orderDetails?: OrderDetails | null }> {
  if (design === "off") return {};
  if (draft === undefined) return { orderDetails: null };
  return giftOfNewCheckout(draft);
}

/** A gift for the preview of the checkout builder, where nobody can type. */
export function sampleGift(language: Language): GiftDraft {
  return language === "ja"
    ? {
        message: "お誕生日おめでとうございます。\nどうぞお召し上がりください。",
        noshi: { omotegaki: "oiwai", name: "田中" },
      }
    : {
        message: "Happy birthday, Yuki!\nEnjoy the sweets.",
        noshi: { omotegaki: "oiwai", name: "Tanaka" },
      };
}

/** Puts each value in its `{name}` place. A value is text, not a pattern. */
function filled(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  return template.replace(/\{(\w+)\}/gu, (place, name: string) =>
    String(values[name] ?? place),
  );
}

/** The words stay in Japanese; the English page adds what they mean (D4). */
function noshiWords(omotegaki: NoshiOmotegaki, language: Language): string {
  const { ja, en } = NOSHI_WORDS[omotegaki];
  return language === "ja" ? ja : `${ja} (${en})`;
}

/** The first rule that a text of this gift breaks; undefined: none. */
function giftProblem(gift: GiftDraft): OrderGiftProblem | undefined {
  const checked = normalizeOrderGift(gift);
  return checked.ok ? undefined : checked.error;
}

function problemText(copy: GiftCopy, problem: OrderGiftProblem): string {
  const name = problem.field === "noshi.name";
  switch (problem.reason) {
    case "too_long":
      return filled(name ? copy.nameLong : copy.messageLong, {
        limit: name ? NOSHI_NAME_MAX_CHARACTERS : GIFT_MESSAGE_MAX_CHARACTERS,
      });
    case "too_many_lines":
      return filled(copy.messageLines, { limit: GIFT_MESSAGE_MAX_LINES });
    case "control_character":
    case "invalid":
      return name ? copy.nameCharacter : copy.messageCharacter;
  }
}

/**
 * The count is said aloud only near the limit, not at each key: in the last
 * tenth of the text, or its last five characters.
 */
function isNearLimit(left: number, limit: number): boolean {
  return left <= Math.max(5, limit / 10);
}

/**
 * One text of the gift with its count. The field is invalid while the text
 * breaks a rule, so the form does not go on and moves the focus here.
 */
function GiftText(
  props: Readonly<{
    id: string;
    label: string;
    hint: string;
    /** The count as the buyer reads it, and its numbers. */
    count: string;
    characters: number;
    limit: number;
    problem: OrderGiftProblem | undefined;
    copy: GiftCopy;
    /** The rows of the field; one: a field of one line. */
    rows: number;
    value: string;
    onChange: (value: string) => void;
  }>,
): React.ReactNode {
  const { id, copy } = props;
  // Below zero: too many.
  const left = props.limit - props.characters;
  const error =
    props.problem === undefined ? undefined : problemText(copy, props.problem);
  const describedBy = [
    `${id}-hint`,
    `${id}-count`,
    ...(error === undefined ? [] : [`${id}-error`]),
  ].join(" ");
  const validity = (
    field: HTMLInputElement | HTMLTextAreaElement | null,
  ): void => field?.setCustomValidity(error ?? "");
  const change = (
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ): void => props.onChange(event.currentTarget.value);
  const invalid = error === undefined ? undefined : "true";
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      {props.rows === 1 ? (
        <input
          ref={validity}
          id={id}
          name={id}
          type="text"
          autoComplete="off"
          aria-describedby={describedBy}
          aria-invalid={invalid}
          value={props.value}
          onChange={change}
        />
      ) : (
        <textarea
          ref={validity}
          id={id}
          name={id}
          rows={props.rows}
          autoComplete="off"
          aria-describedby={describedBy}
          aria-invalid={invalid}
          value={props.value}
          onChange={change}
        />
      )}
      <span className="checkout-gift-meter">
        <small id={`${id}-hint`}>{props.hint}</small>
        <small id={`${id}-count`} data-over={left < 0 ? "true" : undefined}>
          {props.count}
        </small>
      </span>
      {error === undefined ? null : (
        <small className="field-error" id={`${id}-error`} role="alert">
          {error}
        </small>
      )}
      <span className="sr-only" role="status">
        {isNearLimit(left, props.limit)
          ? filled(left < 0 ? copy.charactersOver : copy.charactersLeft, {
              count: Math.abs(left),
            })
          : ""}
      </span>
    </div>
  );
}

/** The card as the shop prints it: each line of the buyer stays a line. */
function GiftCard(
  props: Readonly<{ caption: string; text: string }>,
): React.ReactNode {
  return (
    <figure className="checkout-gift-card">
      <figcaption>{props.caption}</figcaption>
      <p>{props.text}</p>
    </figure>
  );
}

/** The noshi as a drawing: the words above the bow and the name below it. */
function NoshiPaper(
  props: Readonly<{ label: string; words: string; name: string }>,
): React.ReactNode {
  return (
    <div className="checkout-noshi" role="img" aria-label={props.label}>
      <span lang="ja">{props.words}</span>
      <svg viewBox="0 0 64 22" aria-hidden="true">
        <path d="M0 10h64" />
        <path d="M0 13h64" data-cord="white" />
        <path d="M32 11C27 1 14 1 15 7c1 5 11 5 17 4ZM32 11c5-10 18-10 17-4-1 5-11 5-17 4Z" />
        <path d="m32 11-7 10m7-10 7 10" />
      </svg>
      <span>{props.name}</span>
    </div>
  );
}

/**
 * "This is a gift", and under it the card message and, where the shop offers
 * it, the noshi. A parent shows it only where the shop offers a gift.
 */
export function GiftField(
  props: Readonly<{
    offer: Exclude<GiftOption, "off">;
    /** Undefined: the order is no gift. */
    gift: GiftDraft | undefined;
    fulfillment: BuyerFulfillment;
    language: Language;
    onChange: (gift: GiftDraft | undefined) => void;
  }>,
): React.ReactNode {
  const { gift, language } = props;
  const copy = GIFT_COPY[language];
  const withNoshi = props.offer === "message_and_noshi";
  // What the buyer wrote comes back when the box is checked again.
  const [kept, setKept] = React.useState(WRAPPED);
  const toggle = (event: React.ChangeEvent<HTMLInputElement>): void => {
    if (gift !== undefined) setKept(gift);
    props.onChange(event.currentTarget.checked ? kept : undefined);
  };
  return (
    <CheckoutSection id="gift-heading" heading={copy.heading}>
      <div className="checkout-options">
        <label>
          <input
            type="checkbox"
            id="giftChoice"
            name="giftChoice"
            aria-describedby="giftChoice-note"
            checked={gift !== undefined}
            onChange={toggle}
          />
          <span>{copy.choice}</span>
        </label>
      </div>
      <p className="checkout-note" id="giftChoice-note">
        {withNoshi ? copy.freeWithNoshi : copy.free}
      </p>
      {gift === undefined ? null : (
        <GiftTexts
          gift={gift}
          withNoshi={withNoshi}
          fulfillment={props.fulfillment}
          language={language}
          onChange={props.onChange}
        />
      )}
    </CheckoutSection>
  );
}

function GiftTexts(
  props: Readonly<{
    gift: GiftDraft;
    withNoshi: boolean;
    fulfillment: BuyerFulfillment;
    language: Language;
    onChange: (gift: GiftDraft) => void;
  }>,
): React.ReactNode {
  const { gift, language } = props;
  const { noshi } = gift;
  const copy = GIFT_COPY[language];
  // Each text is checked apart, so that each field shows its own problem.
  const card = { message: gift.message, noshi: null };
  const messageProblem = giftProblem(card);
  // The card shows the text as the shop prints it. A refused text shows as
  // typed, so that the buyer sees what to cut.
  const printed =
    messageProblem === undefined
      ? (orderGift(card)?.message ?? "")
      : gift.message.trim();
  const characters = countGiftCharacters(gift.message);
  const nameCharacters = countGiftCharacters(noshi?.name ?? "");
  const chooseNoshi = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const omotegaki = NOSHI_OMOTEGAKI.find(
      (code) => code === event.currentTarget.value,
    );
    props.onChange({
      ...gift,
      noshi:
        omotegaki === undefined ? null : { omotegaki, name: noshi?.name ?? "" },
    });
  };
  return (
    <>
      <GiftText
        id="giftMessage"
        label={copy.message}
        hint={copy.messageHint}
        count={filled(copy.messageCount, {
          count: characters,
          limit: GIFT_MESSAGE_MAX_CHARACTERS,
          lines: printed === "" ? 0 : printed.split("\n").length,
          lineLimit: GIFT_MESSAGE_MAX_LINES,
        })}
        characters={characters}
        limit={GIFT_MESSAGE_MAX_CHARACTERS}
        problem={messageProblem}
        copy={copy}
        rows={4}
        value={gift.message}
        onChange={(text) => props.onChange({ ...gift, message: text })}
      />
      {printed === "" ? null : (
        <GiftCard caption={copy.cardPreview} text={printed} />
      )}
      {props.withNoshi ? (
        <div className="field">
          <label htmlFor="giftNoshi">{copy.noshi}</label>
          <select
            id="giftNoshi"
            name="giftNoshi"
            aria-describedby="giftNoshi-hint"
            value={noshi?.omotegaki ?? ""}
            onChange={chooseNoshi}
          >
            <option value="">{copy.noNoshi}</option>
            {NOSHI_OMOTEGAKI.map((code) => (
              <option key={code} value={code}>
                {noshiWords(code, language)}
              </option>
            ))}
          </select>
          <small id="giftNoshi-hint">{copy.noshiHint}</small>
        </div>
      ) : null}
      {noshi === null ? null : (
        <div className="checkout-gift-noshi">
          <NoshiPaper
            label={copy.noshiPreview}
            words={
              noshi.omotegaki === "plain" ? "" : NOSHI_WORDS[noshi.omotegaki].ja
            }
            name={noshi.name.trim()}
          />
          <div>
            <GiftText
              id="giftNoshiName"
              label={copy.name}
              hint={copy.nameHint}
              count={filled(copy.nameCount, {
                count: nameCharacters,
                limit: NOSHI_NAME_MAX_CHARACTERS,
              })}
              characters={nameCharacters}
              limit={NOSHI_NAME_MAX_CHARACTERS}
              problem={giftProblem({ message: "", noshi })}
              copy={copy}
              rows={1}
              value={noshi.name}
              onChange={(text) =>
                props.onChange({ ...gift, noshi: { ...noshi, name: text } })
              }
            />
            <p className="checkout-note">
              {noshiPlacement(props.fulfillment) === "inside"
                ? copy.noshiInside
                : copy.noshiOutside}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

/** The gift of a quote or of an order, as the buyer reads it back. */
export function GiftDetails(
  props: Readonly<{
    gift: OrderGift;
    fulfillment: BuyerFulfillment;
    language: Language;
  }>,
): React.ReactNode {
  const { language } = props;
  const { message, noshi } = props.gift;
  const copy = GIFT_COPY[language];
  return (
    <div className="checkout-gift-details">
      {noshi === null ? null : (
        <p>
          <span>{copy.noshi}</span>
          <strong>{noshiWords(noshi.omotegaki, language)}</strong>
          {noshi.name === null ? null : (
            <span>{filled(copy.nameOnNoshi, { name: noshi.name })}</span>
          )}
          <small>
            {noshiPlacement(props.fulfillment) === "inside"
              ? copy.inside
              : copy.outside}
          </small>
        </p>
      )}
      {message === null ? null : (
        <GiftCard caption={copy.card} text={message} />
      )}
      {message === null && noshi === null ? <p>{copy.wrapOnly}</p> : null}
    </div>
  );
}
