import type {
  CommerceAdminClient,
  ShopLocation,
} from "@kiji-kinetics/commerce-client";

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

export type ShopLocationChange =
  | Readonly<{ ok: true; setting: ShopLocationSetting }>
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

/** Replaces the location that a page showed at `expectedRevision`. */
export async function setShopLocation(
  { client, merchantId }: ShopLocationContext,
  change: Readonly<{ expectedRevision: number; location: ShopLocation | null }>,
): Promise<ShopLocationChange> {
  const set = await client.setShopLocation(merchantId, change);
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
  return { ok: true, setting: { revision, location } };
}

/** Changes the named parts of the location that the shop has now. */
export async function changeShopLocation(
  context: ShopLocationContext,
  patch: ShopLocationPatch,
): Promise<ShopLocationChange> {
  const current = await readShopLocationSetting(context);
  if (current === null) return { ok: false, code: "commerce_unavailable" };
  const { revision: expectedRevision, location } = current;
  if (patch.kind === "remove")
    return setShopLocation(context, { expectedRevision, location: null });
  const address = patch.address ?? location?.address;
  if (address === undefined)
    return { ok: false, code: "shop_location_no_address" };
  const position =
    patch.position === undefined
      ? (location?.position ?? null)
      : patch.position;
  return setShopLocation(context, {
    expectedRevision,
    location: { address, position },
  });
}
