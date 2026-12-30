import type {
  CommerceAdminClient,
  ShopLocation,
} from "@kiji-kinetics/commerce-client";
import { parseSetCommerceShopLocationV1 } from "@kiji-kinetics/commerce-contracts/records/api-shop-location";

/**
 * The location of the shop (Plan 170 phase 4): the address that a buyer of a
 * pickup order reads, and the position of its pin when the map finds the wrong
 * place. The Hours & roster page and the Portal chat agent run these commands,
 * so the two cannot differ. Commerce owns the rule and names the wrong field.
 */
type ShopLocationContext = Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
}>;

type ShopLocationSetting = Readonly<{
  /** 0: the shop never gave a location. */
  revision: number;
  /** Null: the shop gives buyers no location. */
  location: ShopLocation | null;
}>;

/** What the agent changes: a part that is absent stays as it is. */
export type ShopLocationPatch =
  | Readonly<{ kind: "remove" }>
  | Readonly<{
      kind: "set";
      address?: string;
      /** Null: the map finds the address again. */
      position?: ShopLocation["position"];
    }>;

type ShopLocationChange =
  | Readonly<{
      ok: true;
      setting: ShopLocationSetting;
      /** The location before the change. */
      before: ShopLocation | null;
      /** False: the shop had this location already, and nothing was written. */
      changed: boolean;
    }>
  | Readonly<{
      ok: false;
      code:
        | "commerce_unavailable"
        /** Another person changed the location since this one read it. */
        | "shop_location_changed"
        /** A position needs an address, and the shop has none. */
        | "shop_location_no_address";
    }>
  | Readonly<{
      ok: false;
      code: "shop_location_invalid";
      /** The wrong field, such as `address` or `position.latitude`. */
      field: string;
    }>;

/** Null: Commerce gave no answer. */
export async function readShopLocationSetting({
  client,
  merchantId,
}: ShopLocationContext): Promise<ShopLocationSetting | null> {
  const read = await client.readShopLocation(merchantId);
  return read.ok
    ? { revision: read.value.revision, location: read.value.location }
    : null;
}

/**
 * The location after a patch of the location of now, in the form that
 * Commerce stores, or the refusal: a position needs an address, and Commerce's
 * rule names a wrong field.
 */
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

/**
 * Changes the named parts of the location that the shop has now. A shop that
 * has the location already gets no write, so a repeat changes nothing.
 * `expectedRevision` is the revision that a page showed.
 */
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
