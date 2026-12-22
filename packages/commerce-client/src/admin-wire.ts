// Paths and decoders of the admin client that need nothing of the client
// class. They live here so that admin-client.ts stays under the file size
// limit.
import {
  parseCommerceAppInstallationV1Record,
  parseCommerceMerchantClosureV1Record,
  type CommerceMerchantClosureV1,
} from "@kiji-kinetics/commerce-contracts/records/api-access";
import { parseMigrationInventoryRecord } from "@kiji-kinetics/commerce-contracts/records/api-admin";
import type { CommerceApiScope } from "./app-access.ts";
import { decodeRecord } from "./entity-plane/record-decoding.ts";
import type { CommerceMigrationInventoryV2 } from "./mutations.ts";
import { requireText } from "./wire-readers.ts";

export type CommerceAppInstallationV1 = Readonly<{
  credentialId: string;
  appId: string;
  scopes: readonly CommerceApiScope[];
  token: string;
}>;

export function parseMerchantClosure(
  value: unknown,
): CommerceMerchantClosureV1 {
  return decodeRecord(parseCommerceMerchantClosureV1Record, value);
}

export function parseAppInstallation(
  value: unknown,
): CommerceAppInstallationV1 {
  return decodeRecord(parseCommerceAppInstallationV1Record, value);
}

export function parseMigrationInventory(
  value: unknown,
): CommerceMigrationInventoryV2 {
  return decodeRecord(parseMigrationInventoryRecord, value);
}

/** The path of a record that a merchant has one of. */
function merchantRecordPath(merchantId: string, record: string): string {
  return `/v1/admin/merchants/${encodeURIComponent(requireText(merchantId, "merchantId"))}/${record}`;
}

export function shopHoursPath(merchantId: string): string {
  return merchantRecordPath(merchantId, "food-service/shop-hours");
}

export function shopLocationPath(merchantId: string): string {
  return merchantRecordPath(merchantId, "shop-location");
}

export function squarePath(merchantId: string): string {
  return `/v1/admin/merchants/${encodeURIComponent(merchantId)}/square`;
}

export function webhookSubscriptionPath(
  command: Readonly<{ merchantId: string; subscriptionId: string }>,
): string {
  return `/v1/admin/merchants/${encodeURIComponent(command.merchantId)}/webhook-subscriptions/${encodeURIComponent(command.subscriptionId)}`;
}
