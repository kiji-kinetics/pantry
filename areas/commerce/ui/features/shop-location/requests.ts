import {
  parseSetCommerceShopLocationV1,
  type ShopLocation,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-location";
import {
  controlRead,
  controlRefusalCode,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { isRecord } from "@kiji-kinetics/std";

export type ShopLocationSetting = Readonly<{
  revision: number;
  location: ShopLocation | null;
}>;

function locationPath(organisationId: string): string {
  return controlPath(organisationId, "commerce/shop-location");
}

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
  {
    expectedRevision,
    location,
  }: Readonly<{
    expectedRevision: number;
    location: ShopLocation | null;
  }>,
  idempotencyKey: string,
): Promise<void> {
  const position = location?.position ?? null;
  await requestOperation(
    organisationId,
    "shop_location.set",
    {
      change:
        location === null
          ? "remove"
          : position === null
            ? "clear_position"
            : "set",
      address: location?.address ?? null,
      latitude: position?.latitude ?? null,
      longitude: position?.longitude ?? null,
      expectedRevision,
    },
    idempotencyKey,
  );
}
