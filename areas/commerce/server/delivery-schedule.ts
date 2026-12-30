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
  | Readonly<{
      ok: true;
      schedule: ShopDeliverySchedule;
      /** The policy before the change. It is the same policy when nothing changed. */
      before: CommerceDeliverySchedulePolicyV1;
      changed: boolean;
    }>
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
 * storefront that ships gets it. A storefront that has the policy already
 * gets no write, so a repeat changes nothing. `expectedRevision` is the
 * revision that a page showed.
 */
export async function changeShopDeliverySchedule(
  context: DeliveryScheduleContext,
  patch: DeliverySchedulePatch,
  expectedRevision?: number,
): Promise<DeliveryScheduleChange> {
  const unavailable = { ok: false, code: "commerce_unavailable" } as const;
  const storefronts = await shippingStorefronts(context);
  if (storefronts === null) return unavailable;
  let first:
    | Readonly<{
        schedule: ShopDeliverySchedule;
        before: CommerceDeliverySchedulePolicyV1;
      }>
    | undefined;
  let changed = false;
  for (const storefrontId of storefronts) {
    const current = await readSchedule(context, storefrontId);
    if (current === null) return unavailable;
    if (
      first === undefined &&
      expectedRevision !== undefined &&
      current.revision !== expectedRevision
    )
      return { ok: false, code: "delivery_schedule_changed" };
    const policy = first?.schedule.policy ?? { ...current.policy, ...patch };
    let { revision } = current;
    if (!samePolicy(policy, current.policy)) {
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
      ({ revision } = set.value.deliverySchedule);
      changed = true;
    }
    first ??= { schedule: { revision, policy }, before: current.policy };
  }
  return first === undefined
    ? { ok: false, code: "delivery_no_shipping" }
    : { ok: true, ...first, changed };
}

function samePolicy(
  one: CommerceDeliverySchedulePolicyV1,
  other: CommerceDeliverySchedulePolicyV1,
): boolean {
  const days = (policy: CommerceDeliverySchedulePolicyV1): string =>
    policy.shipWeekdays === null
      ? "open"
      : [...policy.shipWeekdays].sort().join(",");
  return (
    one.state === other.state &&
    one.preparationDays === other.preparationDays &&
    one.cutoff === other.cutoff &&
    days(one) === days(other) &&
    one.daysAhead === other.daysAhead &&
    one.shipDayCapacity === other.shipDayCapacity &&
    one.timeSlots === other.timeSlots
  );
}
