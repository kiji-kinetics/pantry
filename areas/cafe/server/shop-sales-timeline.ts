import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import {
  parseSalesTimeline,
  type SalesTimeline,
} from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { readShopTimeZone } from "./data/shop-hours";

/**
 * The sales of a window for each half hour, with the marketplace and the agent
 * orders apart, and the time zone of the shop hours (Plan 110 phase 2). The
 * Sales today card starts the shop's day at midnight in that zone, as the day
 * close and the books do. The engine read and the zone read run together.
 */
export async function readShopSalesTimeline(
  input: Readonly<{
    client: CommerceAdminClient;
    merchantId: string;
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    window: Readonly<{ start: string; end: string }>;
  }>,
): Promise<Result<SalesTimeline, "commerce_unavailable">> {
  const [read, timeZone] = await Promise.all([
    input.client.readSalesTimeline(input.merchantId, input.window),
    readShopTimeZone(input.db, input.organisationId),
  ]);
  if (!read.ok) return { ok: false, error: "commerce_unavailable" };
  return {
    ok: true,
    value: parseSalesTimeline({ ...read.value, timeZone }),
  };
}
