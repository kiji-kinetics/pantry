import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import {
  parseSalesTimeline,
  type SalesTimeline,
} from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { readShopTimeZone } from "./data/shop-hours";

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
