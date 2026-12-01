// The governed action that replaces the list of sites that may show a
// storefront's checkout (Plan 98 Slice 4). The proposal freezes the whole list
// before and after, at the revision that was read; a list that another person
// changed since is refused.
import {
  isCommerceSiteOrigin,
  type CommerceStorefrontSiteOriginsV1,
} from "@kiji-kinetics/commerce-contracts/records/api-site-origins";
import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { isSiteOriginsChangeDetails } from "@kiji-kinetics/control-api/portal/site-origins-change";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { ChangeSiteOriginsAction } from "@kiji-kinetics/area-commerce-contract/server/action-requests";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  definitionActionPath,
  parseDefinitionActionPath,
} from "./definition-path";
import {
  failedEngineCall,
  settledEngineRecord,
  type EngineChangeOutcome,
} from "./engine-receipt";
import { readSiteOrigins, setSiteOrigins } from "./site-origins";

export const SITE_ORIGINS_CHANGE_VERB =
  "commerce.storefront.change_site_origins";

type ParseError = Readonly<{ code: "commerce_action_invalid"; field: string }>;

/** A refusal that the agent can act on, returned as the tool's words. */
class SiteOriginsRequestError extends ToolRequestError {}

/** What the agent asks: a storefront (or the only one) and its whole new list. */
export type SiteOriginsChangeRequest = Readonly<{
  storefrontId: string | null;
  expectedRevision: number;
  siteOrigins: string[];
}>;

export function parseChangeSiteOriginsAction(
  raw: Record<string, unknown>,
): Result<ChangeSiteOriginsAction, ParseError> {
  return isSiteOriginsChangeDetails(raw) &&
    raw.after.every(isCommerceSiteOrigin)
    ? { ok: true, value: raw }
    : { ok: false, error: { code: "commerce_action_invalid", field: "after" } };
}

function siteOriginsPathname(action: ChangeSiteOriginsAction): string {
  return `/storefronts/${encodeURIComponent(action.storefrontId)}/site-origins`;
}

export function siteOriginsActionPath(action: ChangeSiteOriginsAction): string {
  return definitionActionPath(siteOriginsPathname(action), action);
}

export function parseSiteOriginsActionPath(
  url: URL,
): Result<ChangeSiteOriginsAction, ParseError> {
  return parseDefinitionActionPath(
    url,
    "change_storefront_site_origins",
    parseChangeSiteOriginsAction,
    siteOriginsPathname,
  );
}

/** The site list of each storefront, as the Checkout page shows it. */
export async function readStorefrontSites(
  client: CommerceAdminClient,
  merchantId: string,
): Promise<readonly CommerceStorefrontSiteOriginsV1[]> {
  const storefronts = await client.listStorefrontIds(merchantId);
  if (!storefronts.ok) throw new Error("storefronts unavailable");
  return Promise.all(
    storefronts.value.map(async (storefrontId) => {
      const read = await readSiteOrigins(client, merchantId, storefrontId);
      if (!read.ok) throw new Error("site origins unavailable");
      return read.value;
    }),
  );
}

/**
 * Freezes a new site list. It refuses, in words the agent can act on, a
 * storefront that it cannot name, a list that changed since it was read, an
 * origin of the wrong form and a list that changes nothing.
 */
export async function planSiteOriginsChange(
  client: CommerceAdminClient,
  merchantId: string,
  request: SiteOriginsChangeRequest,
): Promise<ChangeSiteOriginsAction> {
  const storefronts = await readStorefrontSites(client, merchantId);
  const current =
    request.storefrontId === null && storefronts.length === 1
      ? storefronts[0]
      : storefronts.find(
          (candidate) => candidate.storefrontId === request.storefrontId,
        );
  if (current === undefined)
    throw new SiteOriginsRequestError(
      storefronts.length === 0
        ? "The shop has no storefront."
        : `Name the storefront: ${storefronts.map((candidate) => candidate.storefrontId).join(", ")}. Read them with commerce_site_origins_read.`,
    );
  if (current.revision !== request.expectedRevision)
    throw new SiteOriginsRequestError(
      `Another person changed the list: it is now at revision ${current.revision}. Read it again with commerce_site_origins_read.`,
    );
  const wrong = request.siteOrigins.find((site) => !isCommerceSiteOrigin(site));
  if (wrong !== undefined)
    throw new SiteOriginsRequestError(
      `"${wrong}" is not the origin of a site. Give https:// and the host, with no path, no final slash and no wildcard, such as https://shop.example.`,
    );
  const before = [...current.siteOrigins];
  const after = request.siteOrigins;
  if (
    before.length === after.length &&
    before.every((site) => after.includes(site))
  )
    throw new SiteOriginsRequestError(
      "The list already holds exactly these sites. Nothing needs approval.",
    );
  const action = parseChangeSiteOriginsAction({
    kind: "change_storefront_site_origins",
    storefrontId: current.storefrontId,
    expectedRevision: current.revision,
    before,
    after,
  });
  if (!action.ok)
    throw new SiteOriginsRequestError(
      "Name each site once, and at most 20 sites.",
    );
  return action.value;
}

/**
 * Replaces the list as the approval signed it, or, in `reconcile` mode, only
 * reads whether the list is that one. The engine writes nothing for the same
 * list again, so a lost answer is settled by a second run.
 */
export async function runSiteOriginsChange(
  client: CommerceAdminClient,
  input: Readonly<{
    merchantId: string;
    action: ChangeSiteOriginsAction;
    mode: "execute" | "reconcile";
  }>,
): Promise<EngineChangeOutcome> {
  const { merchantId, action } = input;
  const result =
    input.mode === "execute"
      ? await setSiteOrigins(client, merchantId, action.storefrontId, {
          expectedRevision: action.expectedRevision,
          siteOrigins: action.after,
        })
      : await readSiteOrigins(client, merchantId, action.storefrontId);
  if (!result.ok)
    return result.error.code === "commerce_unavailable"
      ? failedEngineCall(result.error.error)
      : { kind: "absent" };
  const list = result.value;
  if (
    list.updatedAt === null ||
    JSON.stringify(list.siteOrigins) !== JSON.stringify(action.after)
  )
    return { kind: "absent" };
  return settledEngineRecord(client, merchantId, {
    receiptId: `site_origins_${action.storefrontId}_${list.revision}`,
    resourceId: action.storefrontId,
    revision: list.revision,
    committedAt: list.updatedAt,
  });
}
