import { isRecord } from "@kiji-kinetics/std";

const ORDER_QUEUE_RESOURCES: readonly unknown[] = [
  "order",
  "fulfillment",
  "preparation_ticket",
];

export function touchesOrderQueue(resources: unknown): boolean {
  return (
    Array.isArray(resources) &&
    resources.some(
      (resource: unknown) =>
        isRecord(resource) && ORDER_QUEUE_RESOURCES.includes(resource.kind),
    )
  );
}
