import type { CommerceAdminClient } from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import {
  Buyer,
  NOW,
  StaffDesk,
  catalogLine,
  merchantId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { allRefused, eachCaller, startCallers } from "./pantry-callers.ts";

const PANTRY = "pantry";
const BOOKS = "books";
const ATTEMPTS = ["move the cursor", "settle", "reject"];

it(
  "lets only Pantry and the operator move Pantry's cursor and settle a delivery",
  { timeout: 60_000 },
  pantryFeed,
);

async function pantryFeed(): Promise<void> {
  const backend = await startBackend();
  const evidence: Evidence = { clock: NOW, merchantId };
  try {
    const { admin, buyer } = backend;
    await new StaffDesk(admin, "staff").createTea();
    const { pantry, others } = await startCallers(backend);
    const order = async (name: string) =>
      (await Buyer.start(buyer, name)).buyLines([
        catalogLine("variant_tea_small_sencha"),
      ]);
    await order("mio");
    const start = await cursorOf(pantry, PANTRY);
    const first = await readAll(admin, start);
    expect(first.length).toBeGreaterThan(0);

    const before = await attemptAll(others, first);
    expect(before).toEqual(allRefused(others, ATTEMPTS));

    const head = last(first).cursor;
    expect(await move(others.otherApp, BOOKS, head)).toBe(head);
    expect(await cursorOf(pantry, PANTRY)).toBe(start);
    expect(await cursorOf(others.otherApp, BOOKS)).toBe(head);

    const rejected = await required(
      pantry.acknowledgeDelivery(
        settlement(first[0], { reason: "unknown_product" }),
      ),
    );
    expect(rejected.outcome).toBe("rejected");
    const applied = await readAll(pantry, start);
    expect(applied).toEqual(first);
    expect(await move(pantry, PANTRY, head)).toBe(head);
    const passed = await required(
      pantry.acknowledgeDelivery(settlement(last(first))),
    );
    expect(passed.outcome).toBe("already_acknowledged");

    await order("kai");
    await order("noa");
    const second = await readAll(admin, head);
    expect(second.length).toBeGreaterThan(1);
    const during = await attemptAll(others, second);
    expect(during).toEqual(allRefused(others, ATTEMPTS));
    expect(await cursorOf(pantry, PANTRY)).toBe(head);
    const operatorSettled = await required(
      admin.acknowledgeDelivery(settlement(second[0])),
    );
    expect(operatorSettled.outcome).toBe("acknowledged");
    const pantrySettled = await required(
      pantry.acknowledgeDelivery(settlement(second[1])),
    );
    expect(pantrySettled.outcome).toBe("acknowledged");
    const end = last(second).cursor;
    expect(await readAll(pantry, await cursorOf(pantry, PANTRY))).toEqual(
      second,
    );
    expect(await move(pantry, PANTRY, end)).toBe(end);

    await order("lea");
    const third = last(await readAll(admin, end)).cursor;
    expect(await move(admin, PANTRY, third)).toBe(third);
    expect(await cursorOf(others.otherApp, PANTRY)).toBe(third);
    expect(await move(others.otherApp, "partner_reader", third)).toBe(third);

    Object.assign(evidence, {
      beforePantryMoved: before,
      afterPantryMoved: during,
      events: { first: first.length, second: second.length },
      rejected: rejected.outcome,
      passed: passed.outcome,
      operatorSettled: operatorSettled.outcome,
      pantrySettled: pantrySettled.outcome,
      cursors: { start, head, end, third },
    });
  } finally {
    writeEvidence("PANTRY_FEED_ARTIFACT_DIR", "pantry-feed", evidence);
    backend.close();
  }
}

type FeedEvent = Readonly<{ eventId: string; kind: string; cursor: string }>;

function attemptAll(
  callers: Readonly<Record<string, CommerceAdminClient>>,
  events: readonly FeedEvent[],
) {
  return eachCaller(callers, (caller) => [
    [
      "move the cursor",
      caller.advanceFeedConsumer(merchantId, PANTRY, last(events).cursor),
    ],
    ["settle", caller.acknowledgeDelivery(settlement(last(events)))],
    [
      "reject",
      caller.acknowledgeDelivery(
        settlement(events[0], { reason: "not_wanted" }),
      ),
    ],
  ]);
}

function settlement(
  event: FeedEvent | undefined,
  rejection?: Readonly<{ reason: string }>,
) {
  if (event === undefined) throw new Error("The feed has no event");
  return {
    schemaVersion: "commerce.acknowledge-commerce-delivery.v2" as const,
    merchantId,
    deliveryId: event.eventId,
    acknowledgedAt: NOW,
    ...(rejection === undefined ? {} : { rejection }),
  };
}

function last(events: readonly FeedEvent[]): FeedEvent {
  const event = events.at(-1);
  if (event === undefined) throw new Error("The feed has no event");
  return event;
}

async function cursorOf(
  reader: CommerceAdminClient,
  consumerId: string,
): Promise<string> {
  return (await required(reader.readFeedConsumer(merchantId, consumerId)))
    .cursor;
}

async function move(
  reader: CommerceAdminClient,
  consumerId: string,
  cursor: string,
): Promise<string> {
  return (
    await required(reader.advanceFeedConsumer(merchantId, consumerId, cursor))
  ).cursor;
}

async function readAll(
  reader: CommerceAdminClient,
  after: string,
): Promise<readonly FeedEvent[]> {
  const events: FeedEvent[] = [];
  let cursor = after;
  for (;;) {
    const page = await required(
      reader.readEvents(merchantId, { after: cursor, limit: 100 }),
    );
    events.push(
      ...page.events.map(({ eventId, kind, cursor: at }) => ({
        eventId,
        kind,
        cursor: at,
      })),
    );
    if (page.nextCursor === null || page.events.length < 100) return events;
    cursor = page.nextCursor;
  }
}
