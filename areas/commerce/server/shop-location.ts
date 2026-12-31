import type {
  CommerceAdminClient,
  ShopLocation,
} from "@kiji-kinetics/commerce-client";
import { parseSetCommerceShopLocationV1 } from "@kiji-kinetics/commerce-contracts/records/api-shop-location";

type ShopLocationContext = Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
}>;

type ShopLocationSetting = Readonly<{
  revision: number;
  location: ShopLocation | null;
}>;

export type ShopLocationPatch =
  | Readonly<{ kind: "remove" }>
  | Readonly<{
      kind: "set";
      address?: string;
      position?: ShopLocation["position"];
    }>;

type ShopLocationChange =
  | Readonly<{
      ok: true;
      setting: ShopLocationSetting;
      before: ShopLocation | null;
      changed: boolean;
    }>
  | Readonly<{
      ok: false;
      code:
        | "commerce_unavailable"
        | "shop_location_changed"
        | "shop_location_no_address";
    }>
  | Readonly<{
      ok: false;
      code: "shop_location_invalid";
      field: string;
    }>;

export async function readShopLocationSetting({
  client,
  merchantId,
}: ShopLocationContext): Promise<ShopLocationSetting | null> {
  const read = await client.readShopLocation(merchantId);
  return read.ok
    ? { revision: read.value.revision, location: read.value.location }
    : null;
}

export function patchedShopLocation(
  location: ShopLocation | null,
  patch: ShopLocationPatch,
):
  | Readonly<{ ok: true; location: ShopLocation | null }>
  | Readonly<{ ok: false; code: "shop_location_no_address" }>
  | Extract<ShopLocationChange, { code: "shop_location_invalid" }> {
  if (patch.kind === "remove") return { ok: true, location: null };
  const address = patch.address ?? location?.address;
  if (address === undefined)
    return { ok: false, code: "shop_location_no_address" };
  const position =
    patch.position === undefined
      ? (location?.position ?? null)
      : patch.position;
  const stored = parseSetCommerceShopLocationV1({
    expectedRevision: 0,
    location: { address, position },
  });
  return stored.ok
    ? { ok: true, location: stored.value.location }
    : { ok: false, code: "shop_location_invalid", field: stored.error.field };
}

export async function changeShopLocation(
  context: ShopLocationContext,
  patch: ShopLocationPatch,
  expectedRevision?: number,
): Promise<ShopLocationChange> {
  const current = await readShopLocationSetting(context);
  if (current === null) return { ok: false, code: "commerce_unavailable" };
  if (expectedRevision !== undefined && current.revision !== expectedRevision)
    return { ok: false, code: "shop_location_changed" };
  const next = patchedShopLocation(current.location, patch);
  if (!next.ok) return next;
  const before = current.location;
  if (sameLocation(before, next.location))
    return { ok: true, setting: current, before, changed: false };
  const { client, merchantId } = context;
  const set = await client.setShopLocation(merchantId, {
    expectedRevision: current.revision,
    location: next.location,
  });
  if (!set.ok)
    return set.error.kind === "http" && set.error.status === 400
      ? {
          ok: false,
          code: "shop_location_invalid",
          field: set.error.field ?? "location",
        }
      : { ok: false, code: "commerce_unavailable" };
  if (set.value.outcome === "stale")
    return { ok: false, code: "shop_location_changed" };
  const { revision, location } = set.value.shopLocation;
  return { ok: true, setting: { revision, location }, before, changed: true };
}

function sameLocation(
  one: ShopLocation | null,
  other: ShopLocation | null,
): boolean {
  if (one === null || other === null) return one === other;
  return (
    one.address === other.address &&
    one.position?.latitude === other.position?.latitude &&
    one.position?.longitude === other.position?.longitude
  );
}
