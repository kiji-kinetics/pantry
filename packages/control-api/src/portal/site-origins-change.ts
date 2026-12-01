import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { NonNegativeInteger, textLimit } from "@kiji-kinetics/contract-schema";

/**
 * A new list of the sites that may show a storefront's checkout (Plan 98): the
 * whole list before and after, at the revision that the proposal read.
 */

const origins = Type.Array(
  textLimit(Type.String({ minLength: 1, maxLength: 255 })),
  { maxItems: 20, uniqueItems: true },
);

const siteOriginsChangeDetailsSchema = Type.Object(
  {
    kind: Type.Literal("change_storefront_site_origins"),
    storefrontId: Type.String({ pattern: "^[A-Za-z0-9_:.-]{1,255}$" }),
    /** 0 when the list was never set; a later revision is refused. */
    expectedRevision: NonNegativeInteger,
    before: origins,
    after: origins,
  },
  { additionalProperties: false },
);
export type SiteOriginsChangeDetails = Readonly<
  Static<typeof siteOriginsChangeDetailsSchema>
>;

export function isSiteOriginsChangeDetails(
  raw: unknown,
): raw is SiteOriginsChangeDetails {
  return Value.Check(siteOriginsChangeDetailsSchema, raw);
}

export function parseSiteOriginsChangeDetails(
  raw: unknown,
): SiteOriginsChangeDetails {
  if (!isSiteOriginsChangeDetails(raw))
    throw new Error("Site list details are invalid.");
  return raw;
}

/** The sites that the change adds and removes. */
export function siteOriginsDifference(
  details: Pick<SiteOriginsChangeDetails, "before" | "after">,
): Readonly<{ added: readonly string[]; removed: readonly string[] }> {
  return {
    added: details.after.filter((site) => !details.before.includes(site)),
    removed: details.before.filter((site) => !details.after.includes(site)),
  };
}
