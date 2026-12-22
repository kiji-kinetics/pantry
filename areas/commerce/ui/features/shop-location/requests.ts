import {
  parseSetCommerceShopLocationV1,
  type ShopLocation,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-location";
import {
  controlMutation,
  controlRead,
  controlRefusalCode,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { isRecord } from "@kiji-kinetics/std";

/** The calls of the shop location to the Platform (Plan 170 phase 4). */

export type ShopLocationSetting = Readonly<{
  /** 0: the shop never gave a location. */
  revision: number;
  /** Null: buyers see no location. */
  location: ShopLocation | null;
}>;

function locationPath(organisationId: string): string {
  return controlPath(organisationId, "commerce/shop-location");
}

/** Null: the workspace has no shop yet. */
export async function readShopLocation(
  organisationId: string,
  signal: AbortSignal,
): Promise<ShopLocationSetting | null> {
  let raw: unknown;
  try {
    raw = await controlRead(locationPath(organisationId), signal);
  } catch (error) {
    if (controlRefusalCode(error) === "commerce_binding_missing") return null;
    throw error;
  }
  const setting =
    isRecord(raw) && isRecord(raw.shopLocation) ? raw.shopLocation : {};
  const read = parseSetCommerceShopLocationV1({
    expectedRevision: setting.revision,
    location: setting.location,
  });
  if (!read.ok) throw new Error("The shop location answer is not valid.");
  return {
    revision: read.value.expectedRevision,
    location: read.value.location,
  };
}

export async function saveShopLocation(
  organisationId: string,
  change: Readonly<{ expectedRevision: number; location: ShopLocation | null }>,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    locationPath(organisationId),
    "PUT",
    change,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}
