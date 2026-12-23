import { openMemberMerchant } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import {
  delayedShipmentsPageQuery,
  openOrdersPageQuery,
} from "@kiji-kinetics/area-commerce-contract/ui/features/commerce/entity-plane/graph-queries";
import type { CommerceGraphQueryResult } from "@kiji-kinetics/commerce-contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  needsMe,
  partOfNoMerchant,
  type NeedsMePart,
} from "@kiji-kinetics/operations/needs-me";
import { readerOf } from "@kiji-kinetics/operations/needs-me-decisions";
import type { ReadContext } from "@kiji-kinetics/operations/read";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import { readMemberCommerceGraph } from "./graph";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The most records of one kind that one read looks at, as on Today. */
const READ_LIMIT = 50;

type OrderEntity = CommerceGraphQueryResult["entities"][number];

/**
 * The parts of commerce in "what needs me" (FND-12). An order and a payment
 * belong to a customer, so only the person who asked sees them.
 */
export const commerceNeedsMe: readonly NeedsMePart<Env>[] = [
  {
    id: "order_to_pack",
    role: "viewer",
    readers: "asker",
    run: async (context) => {
      const page = await readMemberCommerceGraph(
        context,
        openOrdersPageQuery({ limit: READ_LIMIT, cursor: null }),
      );
      if (!page.ok) return partOfNoMerchant(page.error, "orders");
      const orders = page.value.entities.map(orderToPack).sort(firstDueFirst);
      return needsMe(
        "orders",
        roleMayOperate(context.member.role),
        orders,
        page.value.nextCursor !== null,
      );
    },
  },
  {
    id: "delayed_shipment",
    role: "viewer",
    readers: "asker",
    run: async (context) => {
      const page = await readMemberCommerceGraph(
        context,
        delayedShipmentsPageQuery({ limit: READ_LIMIT, cursor: null }),
      );
      if (!page.ok) return partOfNoMerchant(page.error, "orders");
      return needsMe(
        "orders",
        roleMayOperate(context.member.role),
        page.value.entities.map(({ reference }) => ({
          id: String(reference.entityId),
          what: "The carrier reports a problem with this shipment",
        })),
        page.value.nextCursor !== null,
      );
    },
  },
  {
    id: "failed_payment",
    role: "operator",
    readers: "asker",
    run: failedPayments,
  },
];

/** The payments that a provider declined in the last 24 hours. */
async function failedPayments(context: ReadContext<Env>) {
  const merchant = await openMemberMerchant(context.env, readerOf(context));
  if (!merchant.ok) return partOfNoMerchant(merchant.error, "payments");
  const { client, merchantId } = merchant.value;
  const failed = await client.readFailedPayments(merchantId, {
    start: new Date(context.now - DAY_MS).toISOString(),
    end: new Date(context.now).toISOString(),
  });
  if (!failed.ok) return { kind: "unavailable" as const };
  // A paid step ends its chain, so the buyer needs nothing more.
  const paidAfter = new Set(
    failed.value.steps
      .filter(({ state }) => state === "paid")
      .map(({ follows }) => follows),
  );
  return needsMe(
    "payments",
    true,
    failed.value.steps
      .filter(
        ({ state, paymentAttemptId }) =>
          state === "declined" && !paidAfter.has(paymentAttemptId),
      )
      .map(({ paymentAttemptId, amount, channel, reasonCode, at }) => ({
        id: paymentAttemptId,
        what: `Declined ${channel} payment of ${amount.amountMinor} ${amount.currency}${reasonCode === null ? "" : ` (${reasonCode})`}`,
        since: Date.parse(at),
      })),
    failed.value.truncated,
  );
}

function orderToPack(order: OrderEntity) {
  const shipOn = attributeOf(order, "ship_on");
  const placedAt = attributeOf(order, "placed_at");
  return {
    id: String(order.reference.entityId),
    what: "Pack an order",
    since:
      placedAt?.kind === "timestamp"
        ? Date.parse(String(placedAt.value))
        : null,
    due: shipOn?.kind === "date" ? String(shipOn.value).slice(0, 10) : null,
  };
}

type OrderToPack = ReturnType<typeof orderToPack>;

/** By the ship day, then by the placed time, as on the Today page. */
function firstDueFirst(left: OrderToPack, right: OrderToPack): number {
  return (
    dueTime(left) - dueTime(right) ||
    (left.since ?? Number.MAX_SAFE_INTEGER) -
      (right.since ?? Number.MAX_SAFE_INTEGER)
  );
}

/** An order with no ship day waits since it was placed. */
function dueTime({ due, since }: OrderToPack): number {
  return due === null ? (since ?? Number.MAX_SAFE_INTEGER) : Date.parse(due);
}

function attributeOf(order: OrderEntity, attributeId: string) {
  return order.attributes.find(
    (attribute) => String(attribute.attributeId) === attributeId,
  )?.value;
}
