import {
  parseOrderQueueEntries,
  parseSoldOutItems,
  type OrderQueueAdvanceInput,
  type OrderQueueEntry,
  type SoldOutItem,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";

/** The order queue's calls to the Platform. */

/** A read ends after this, so that a lost connection holds no read open. */
const READ_LIMIT_MS = 10_000;
/** A move ends after this, so that its order is not hidden for longer. */
const MOVE_LIMIT_MS = 15_000;

function queuePath(organisationId: string): string {
  return controlPath(organisationId, "commerce/order-queue");
}

/** The page's signal socket. */
export function orderQueueSocketPath(organisationId: string): string {
  return `${queuePath(organisationId)}/socket`;
}

function soldOutPath(organisationId: string): string {
  return controlPath(organisationId, "commerce/sold-out");
}

export async function readOrderQueue(
  organisationId: string,
  signal: AbortSignal,
): Promise<readonly OrderQueueEntry[]> {
  const raw = await controlRead(
    queuePath(organisationId),
    endsWithin(signal, READ_LIMIT_MS),
  );
  const entries = isRecord(raw) ? parseOrderQueueEntries(raw.entries) : null;
  if (entries === null) throw new Error("The order queue answer is not valid.");
  return entries;
}

/**
 * Starts an order, marks it ready or hands it over, through the operation
 * `order_queue.advance` (FND-12).
 */
export async function advanceOrder(
  organisationId: string,
  input: OrderQueueAdvanceInput,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "order_queue.advance",
    input,
    idempotencyKey,
    AbortSignal.timeout(MOVE_LIMIT_MS),
  );
}

/** A signal that ends with `signal`, and at the latest after `limitMs`. */
function endsWithin(signal: AbortSignal, limitMs: number): AbortSignal {
  const limit = AbortSignal.timeout(limitMs);
  const ended = new AbortController();
  for (const source of [signal, limit])
    source.addEventListener("abort", () => ended.abort(source.reason), {
      once: true,
      signal: ended.signal,
    });
  if (signal.aborted) ended.abort(signal.reason);
  return ended.signal;
}

export async function readSoldOutItems(
  organisationId: string,
  signal: AbortSignal,
): Promise<readonly SoldOutItem[]> {
  const raw = await controlRead(
    soldOutPath(organisationId),
    endsWithin(signal, READ_LIMIT_MS),
  );
  const items = isRecord(raw) ? parseSoldOutItems(raw.items) : null;
  if (items === null) throw new Error("The sold-out answer is not valid.");
  return items;
}

/**
 * Marks an item as sold out until midnight, or puts it back on sale, through
 * the operation `sold_out.mark` (FND-12). The shop's own time zone ends the
 * mark; the zone of this device counts only for a shop with no hours yet.
 */
export function writeSoldOut(
  organisationId: string,
  item: SoldOutItem,
  idempotencyKey: string,
): Promise<unknown> {
  return requestOperation(
    organisationId,
    "sold_out.mark",
    {
      variantId: item.variantId,
      soldOut: item.soldOutUntil === null,
      deviceTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    idempotencyKey,
  );
}
