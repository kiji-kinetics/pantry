import type {
  CommerceAdminClient,
  CommerceDeliverySchedulePolicyV1,
} from "@kiji-kinetics/commerce-client";

/**
 * The delivery schedule of the shop (Plan 190 phase 1): the days that it ships
 * and the delivery dates that a buyer can choose. The Orders page and the
 * Portal chat agent run these commands, so the two cannot differ. Commerce
 * owns the rule and refuses a policy that makes no sense.
 */
type DeliveryScheduleContext = Readonly<{
  client: CommerceAdminClient;
  merchantId: string;
}>;

export type ShopDeliverySchedule = Readonly<{
  /** 0: the shop never set a schedule. */
  revision: number;
  policy: CommerceDeliverySchedulePolicyV1;
}>;

export type DeliverySchedulePatch = Partial<CommerceDeliverySchedulePolicyV1>;

export type DeliveryScheduleChange =
  | Readonly<{ ok: true; schedule: ShopDeliverySchedule }>
  | Readonly<{
      ok: false;
      code:
        | "commerce_unavailable"
        /** The shop has no storefront that ships. */
        | "delivery_no_shipping"
        /** Another person changed the schedule since this one read it. */
        | "delivery_schedule_changed"
        | "delivery_schedule_invalid";
    }>;

/** The storefronts that ship, in a fixed order. Null: no answer. */
async function shippingStorefronts({
  client,
  merchantId,
}: DeliveryScheduleContext): Promise<readonly string[] | null> {
  const ids = await client.listStorefrontIds(merchantId);
  if (!ids.ok) return null;
  const storefronts = await Promise.all(
    [...ids.value].sort().map((id) => client.readStorefront(merchantId, id)),
  );
  const shipping: string[] = [];
  for (const storefront of storefronts) {
    if (!storefront.ok) return null;
    if (
      storefront.value.fulfillment.kind === "shipping" &&
      storefront.value.lifecycle.state === "active"
    )
      shipping.push(storefront.value.storefrontId);
  }
  return shipping;
}

/** `none`: the shop does not ship. Null: Commerce gave no answer. */
export async function readShopDeliverySchedule(
  context: DeliveryScheduleContext,
): Promise<ShopDeliverySchedule | "none" | null> {
  const [first] = (await shippingStorefronts(context)) ?? [null];
  if (first === null) return null;
  return first === undefined ? "none" : readSchedule(context, first);
}

async function readSchedule(
  { client, merchantId }: DeliveryScheduleContext,
  storefrontId: string,
): Promise<ShopDeliverySchedule | null> {
  const read = await client.readStorefrontDeliverySchedule(
    merchantId,
    storefrontId,
  );
  return read.ok
    ? { revision: read.value.revision, policy: read.value.policy }
    : null;
}

/**
 * Changes the named parts of the schedule. The shop has one schedule, so each
 * storefront that ships gets it. A repeat writes nothing where it stands.
 * `expectedRevision` is the revision that a page showed.
 */
export async function changeShopDeliverySchedule(
  context: DeliveryScheduleContext,
  patch: DeliverySchedulePatch,
  expectedRevision?: number,
): Promise<DeliveryScheduleChange> {
  const unavailable = { ok: false, code: "commerce_unavailable" } as const;
  const storefronts = await shippingStorefronts(context);
  if (storefronts === null) return unavailable;
  let schedule: ShopDeliverySchedule | undefined;
  for (const storefrontId of storefronts) {
    const current = await readSchedule(context, storefrontId);
    if (current === null) return unavailable;
    if (
      schedule === undefined &&
      expectedRevision !== undefined &&
      current.revision !== expectedRevision
    )
      return { ok: false, code: "delivery_schedule_changed" };
    const policy = schedule?.policy ?? { ...current.policy, ...patch };
    const set = await context.client.setStorefrontDeliverySchedule(
      context.merchantId,
      storefrontId,
      { expectedRevision: current.revision, policy },
    );
    if (!set.ok)
      return set.error.kind === "http" && set.error.status === 400
        ? { ok: false, code: "delivery_schedule_invalid" }
        : unavailable;
    if (set.value.outcome === "stale")
      return { ok: false, code: "delivery_schedule_changed" };
    schedule ??= { revision: set.value.deliverySchedule.revision, policy };
  }
  return schedule === undefined
    ? { ok: false, code: "delivery_no_shipping" }
    : { ok: true, schedule };
}
