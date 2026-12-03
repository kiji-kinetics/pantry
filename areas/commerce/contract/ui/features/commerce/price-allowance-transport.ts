import { isRecord } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import {
  type OfferPriceAllowanceView,
  type PricedOffer,
  parseOfferPriceAllowanceView,
  parsePricedOffers,
} from "@kiji-kinetics/control-api/portal/price-allowance";

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

export type OfferPriceAllowanceTransport = Readonly<{
  save: (
    organisationId: string,
    offerId: string,
    body: Readonly<{
      expectedRevision: number | null;
      maxMovementBps: number;
      expectedOfferRevision?: number;
    }>,
  ) => Promise<unknown>;
  withdraw: (
    organisationId: string,
    offerId: string,
    expectedRevision: number,
  ) => Promise<unknown>;
}>;

/** How the commerce page reads and writes the price allowances of its offers. */
export type OfferPriceAllowanceInteraction = Readonly<{
  canConfigure: boolean;
  transport: OfferPriceAllowanceTransport | undefined;
  fetcher?: Fetcher;
}>;

const BASE = (organisationId: string) =>
  `/v1/control/organisations/${encodeURIComponent(organisationId)}`;

export async function readPricedOffers(
  organisationId: string,
  fetcher: Fetcher = globalThis.fetch.bind(globalThis),
): Promise<readonly PricedOffer[]> {
  const response = await fetcher(
    `${BASE(organisationId)}/commerce/priced-offers`,
    {
      method: "GET",
      headers: { accept: "application/json" },
    },
  );
  return parsePricedOffers(await response.json());
}

export async function readOfferPriceAllowance(
  organisationId: string,
  offerId: string,
  fetcher: Fetcher = globalThis.fetch.bind(globalThis),
): Promise<OfferPriceAllowanceView> {
  const response = await fetcher(
    `${BASE(organisationId)}/commerce/offers/${encodeURIComponent(offerId)}/price-policy`,
    { method: "GET", headers: { accept: "application/json" } },
  );
  return parseOfferPriceAllowanceView(await response.json());
}

/**
 * The allowance transport, over the same route the Portal reads.
 *
 * Every write carries an idempotency key derived from what it is changing, so
 * a retried save reports what it did instead of re-driving into a refusal
 * about a revision its own first attempt advanced.
 */
export function offerPriceAllowanceTransport(
  csrfToken: string,
  /** The language of a refusal: the Portal passes `portalLanguage`. */
  language: () => Language,
  fetcher: Fetcher = globalThis.fetch.bind(globalThis),
): OfferPriceAllowanceTransport {
  const write = async (
    organisationId: string,
    offerId: string,
    method: "PUT" | "DELETE",
    body: Readonly<Record<string, unknown>>,
    key: string,
  ): Promise<unknown> => {
    const response = await fetcher(
      `${BASE(organisationId)}/commerce/offers/${encodeURIComponent(offerId)}/price-policy`,
      {
        method,
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "x-pantry-csrf": csrfToken,
          "idempotency-key": key,
        },
        body: JSON.stringify(body),
      },
    );
    const parsed: unknown = await response.json();
    if (!response.ok)
      throw new Error(allowanceRouteMessage(parsed, language()));
    return parsed;
  };
  return {
    save: (organisationId, offerId, body) =>
      write(
        organisationId,
        offerId,
        "PUT",
        body,
        `allowance:${offerId}:${body.expectedRevision ?? "new"}:${body.maxMovementBps}`,
      ),
    withdraw: (organisationId, offerId, expectedRevision) =>
      write(
        organisationId,
        offerId,
        "DELETE",
        { expectedRevision },
        `allowance:${offerId}:${expectedRevision}:withdraw`,
      ),
  };
}

/** The refusals of the allowance routes; the allowance form shares `notSaved`. */
export const ALLOWANCE_ROUTE_MESSAGES = defineMessages({
  en: {
    stale: "Someone changed this allowance first. Reload and try again.",
    priceMoved:
      "The price changed after this page loaded. Reload to see the new price, then set the allowance against it.",
    invalid: "That allowance is not a value this offer can take.",
    notListed: "This offer is not listed, so it has no price to govern.",
    unavailable: "Commerce is unavailable right now.",
    notSaved: "The allowance could not be saved.",
    notSavedCode: (code: string) =>
      `The allowance could not be saved (${code}).`,
  },
  ja: {
    stale:
      "ほかの人が先にこの許容範囲を変更しました。再読み込みして、もう一度お試しください。",
    priceMoved:
      "このページを開いた後に価格が変わりました。再読み込みして新しい価格を確認してから、許容範囲を設定してください。",
    invalid: "その許容範囲は、この販売条件に設定できない値です。",
    notListed: "この販売条件は掲載されていないため、管理する価格がありません。",
    unavailable: "現在、販売システムを利用できません。",
    notSaved: "許容範囲を保存できませんでした。",
    notSavedCode: (code) => `許容範囲を保存できませんでした（${code}）。`,
  },
});

/** Says what the route refused, in words an operator can act on. */
function allowanceRouteMessage(body: unknown, language: Language): string {
  const messages = ALLOWANCE_ROUTE_MESSAGES[language];
  const code =
    isRecord(body) && typeof body.error === "string"
      ? body.error
      : isRecord(body) && typeof body.code === "string"
        ? body.code
        : null;
  switch (code) {
    case "offer_price_policy_stale":
      return messages.stale;
    case "offer_price_moved":
      return messages.priceMoved;
    case "offer_price_policy_invalid":
      return messages.invalid;
    case "offer_not_listed":
      return messages.notListed;
    case "commerce_binding_missing":
    case "commerce_unavailable":
      return messages.unavailable;
    case null:
      return messages.notSaved;
    default:
      return messages.notSavedCode(code);
  }
}
