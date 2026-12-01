import { isRecord } from "@kiji-kinetics/std";

/** What an open order on the order queue shows comes from these resources. */
const ORDER_QUEUE_RESOURCES: readonly unknown[] = [
  "order",
  "fulfillment",
  "preparation_ticket",
];

/**
 * Whether the resources of a Commerce event change the order queue. The post of
 * an event and the feed read that follows it both use this rule, so that a
 * catalogue or stock change costs no open page a read.
 */
export function touchesOrderQueue(resources: unknown): boolean {
  return (
    Array.isArray(resources) &&
    resources.some(
      (resource: unknown) =>
        isRecord(resource) && ORDER_QUEUE_RESOURCES.includes(resource.kind),
    )
  );
}
