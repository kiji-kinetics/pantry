// Site origins (Plan 98). A storefront lists the origins of the sites that
// may embed its payment frame and send buyer requests from a browser. Every
// other origin is refused.
import {
  NonNegativeInteger,
  PositiveInteger,
  textLimit,
} from "@kiji-kinetics/contract-schema";
import { Type, type Static } from "typebox";
import { normalizedTextSchema, utcTimestampSchema } from "./fields.ts";
import {
  ImmutableArray,
  ReadonlyStrictObject,
  wireRecordParser,
} from "./wire-objects.ts";

// The runtime global used below; the package compiles with ES types only.
declare const URL: new (input: string) => {
  protocol: string;
  hostname: string;
  origin: string;
};

const text = normalizedTextSchema;

/** The most sites that one storefront can list. */
export const COMMERCE_SITE_ORIGIN_LIMIT = 20;

/**
 * Whether the text is the exact origin of a site: `https://shop.example`,
 * with a port when it is not 443. A path, a wildcard, capitals and a final
 * slash are refused, because the browser compares the exact text. A site that
 * a developer runs on this computer can use http. The list is part of a
 * policy header, so a host has letters, digits, dots and hyphens only: a URL
 * also takes a semicolon or a comma, which would end the directive.
 */
export function isCommerceSiteOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    const local =
      url.hostname === "localhost" ||
      url.hostname === "127.0.0.1" ||
      url.hostname.endsWith(".localhost");
    return (
      url.origin === value &&
      /^[a-z0-9.-]+$/u.test(url.hostname) &&
      (url.protocol === "https:" || (url.protocol === "http:" && local))
    );
  } catch {
    return false;
  }
}

function siteOriginError(): string {
  return "must be an https origin, such as https://shop.example";
}

const siteOriginsSchema = ImmutableArray(
  Type.Refine(
    textLimit(Type.String({ maxLength: 255 })),
    isCommerceSiteOrigin,
    siteOriginError,
  ),
  { uniqueItems: true, maxItems: COMMERCE_SITE_ORIGIN_LIMIT },
);

/** The sites of a storefront, for its merchant. Revision 0: never set. */
const commerceStorefrontSiteOriginsV1Schema = ReadonlyStrictObject({
  schemaVersion: Type.Literal("commerce.storefront-site-origins.v1"),
  merchantId: text,
  storefrontId: text,
  revision: NonNegativeInteger,
  siteOrigins: siteOriginsSchema,
  updatedAt: Type.Union([utcTimestampSchema, Type.Null()]),
});
export type CommerceStorefrontSiteOriginsV1 = Static<
  typeof commerceStorefrontSiteOriginsV1Schema
>;

/** The body of `PUT .../storefronts/:storefrontId/site-origins`. */
const setCommerceStorefrontSiteOriginsV1Schema = ReadonlyStrictObject({
  /** The revision that the list was read at; a stale one is refused. */
  expectedRevision: NonNegativeInteger,
  siteOrigins: siteOriginsSchema,
});
export type SetCommerceStorefrontSiteOriginsV1 = Static<
  typeof setCommerceStorefrontSiteOriginsV1Schema
>;

const commerceStorefrontSiteOriginsChangeV1Schema = Type.Union([
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.storefront-site-origins-change.v1"),
    outcome: Type.Literal("set"),
    siteOrigins: commerceStorefrontSiteOriginsV1Schema,
  }),
  ReadonlyStrictObject({
    schemaVersion: Type.Literal("commerce.storefront-site-origins-change.v1"),
    outcome: Type.Literal("stale"),
    actualRevision: Type.Union([PositiveInteger, Type.Literal(0)]),
  }),
]);
export type CommerceStorefrontSiteOriginsChangeV1 = Static<
  typeof commerceStorefrontSiteOriginsChangeV1Schema
>;

export const parseCommerceStorefrontSiteOriginsV1 = wireRecordParser(
  commerceStorefrontSiteOriginsV1Schema,
);
export const parseSetCommerceStorefrontSiteOriginsV1 = wireRecordParser(
  setCommerceStorefrontSiteOriginsV1Schema,
);
export const parseCommerceStorefrontSiteOriginsChangeV1 = wireRecordParser(
  commerceStorefrontSiteOriginsChangeV1Schema,
);
