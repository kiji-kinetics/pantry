import {
  webhookTopicMatches,
  type CommerceAdminClient,
  type CommerceClientResult,
} from "@kiji-kinetics/commerce-client";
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
import { Endpoints, HookDesk, secretOf } from "./webhook-desk.ts";

const PANTRY = "pantry";
const PANTRY_URL = "https://pantry.example/hook/commerce/cafe";
const PANTRY_NEW_URL = "https://new.pantry.example/hook/commerce/cafe";
const BOOKS = "books";
const BOOKS_URL = "https://books.example/hook";
const TOPICS = ["order.*"];
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

it(
  "lets only Pantry and the operator write Pantry's webhook subscription",
  { timeout: 60_000 },
  ownWebhookSubscriptions,
);

async function ownWebhookSubscriptions(): Promise<void> {
  let clock = Date.parse(NOW);
  const now = () => new Date(clock).toISOString();
  const endpoints = new Endpoints(() => clock);
  const backend = await startBackend({ now, webhooks: endpoints });
  const evidence: Evidence = { clock: NOW, merchantId };
  const tick = async (minutes: number, steps: number) => {
    for (let step = 0; step < steps; step += 1) {
      clock += minutes * MINUTE;
      await backend.dispatchWebhooks();
    }
  };
  try {
    const { admin, buyer } = backend;
    const operator = new HookDesk(admin, "operator", TOPICS);
    await new StaffDesk(admin, "staff").createTea();
    const { pantry: pantryClient, others } = await startCallers(backend);
    const pantry = new HookDesk(pantryClient, PANTRY, TOPICS);
    const books = new HookDesk(others.otherApp, BOOKS, TOPICS);

    const start = (await required(admin.readEvents(merchantId))).nextCursor;
    const before = await eachCaller(others, (caller) => [
      ["add", add(caller, "early")],
    ]);
    expect(before).toEqual(allRefused(others, ["add"]));
    expect(await operator.list()).toEqual([]);

    endpoints.secrets.set(
      PANTRY_URL,
      await pantry.subscribe(PANTRY, PANTRY_URL),
    );
    endpoints.secrets.set(BOOKS_URL, await books.subscribe(BOOKS, BOOKS_URL));

    endpoints.downUntil.set(PANTRY_URL, clock + 57 * HOUR);
    endpoints.downUntil.set(BOOKS_URL, clock + 57 * HOUR);
    const order = async (name: string) =>
      (await Buyer.start(buyer, name)).buyLines([
        catalogLine("variant_tea_small_sencha"),
      ]);
    await order("mio");
    await tick(60, 57);
    const failing = await operator.subscription(PANTRY);
    expect(failing).toMatchObject({ state: "failing", url: PANTRY_URL });
    const { revision } = failing;
    const during = await eachCaller(others, (caller) => [
      ["add", add(caller, "late")],
      ["repeat of Pantry's add", add(caller, "first")],
      ["restart", caller.restartWebhookSubscription(change("restart"))],
      [
        "new secret",
        caller.rotateWebhookSecret({
          ...change("rotate"),
          keepPreviousSecretSeconds: 0,
        }),
      ],
      ["delete", caller.deleteWebhookSubscription(change("delete"))],
    ]);
    function change(name: string) {
      return {
        merchantId,
        idempotencyKey: `other_${name}`,
        subscriptionId: PANTRY,
        expectedRevision: revision,
      };
    }
    expect(during).toEqual(
      allRefused(others, [
        "add",
        "repeat of Pantry's add",
        "restart",
        "new secret",
        "delete",
      ]),
    );
    expect(await operator.subscription(PANTRY)).toEqual(failing);

    expect(await pantry.restart(PANTRY, revision)).toMatchObject({
      outcome: "applied",
    });
    const booksFailing = await books.subscription(BOOKS);
    expect(await books.restart(BOOKS, booksFailing.revision)).toMatchObject({
      outcome: "applied",
    });
    await order("kai");
    await tick(5, 2);
    const orderEvents = (
      await required(
        admin.readEvents(merchantId, {
          ...(start === null ? {} : { after: start }),
          limit: 100,
        }),
      )
    ).events
      .filter((event) =>
        TOPICS.some((topic) => webhookTopicMatches(topic, event.kind)),
      )
      .map((event) => event.eventId)
      .sort();
    for (const url of [PANTRY_URL, BOOKS_URL])
      expect(
        endpoints
          .delivered(url)
          .map((post) => post.eventId)
          .sort(),
      ).toEqual(orderEvents);

    const pantryRotated = await pantry.rotate(
      PANTRY,
      (await pantry.subscription(PANTRY)).revision,
      0,
    );
    endpoints.secrets.set(PANTRY_URL, secretOf(pantryRotated.secret));
    const booksNow = await books.subscription(BOOKS);
    const booksRotated = await books.rotate(BOOKS, booksNow.revision, 0);
    endpoints.secrets.set(BOOKS_URL, secretOf(booksRotated.secret));
    await order("noa");
    await tick(5, 2);
    for (const url of [PANTRY_URL, BOOKS_URL])
      expect(endpoints.all(url).at(-1)?.status).toBe(200);

    const moved = await pantry.subscription(PANTRY);
    expect(await pantry.remove(PANTRY, moved.revision)).toMatchObject({
      outcome: "applied",
    });
    await pantry.subscribe(PANTRY, PANTRY_NEW_URL, "moved");
    const operatorRotated = await operator.rotate(PANTRY, 1, 0);
    endpoints.secrets.set(PANTRY_NEW_URL, secretOf(operatorRotated.secret));
    const booksLast = await books.subscription(BOOKS);
    expect(await books.remove(BOOKS, booksLast.revision)).toMatchObject({
      outcome: "applied",
    });
    const booksPosts = endpoints.all(BOOKS_URL).length;
    await order("lea");
    await tick(5, 2);
    expect(endpoints.all(PANTRY_NEW_URL).length).toBeGreaterThan(0);
    expect(
      endpoints.all(PANTRY_NEW_URL).every((post) => post.status === 200),
    ).toBe(true);
    expect(endpoints.all(BOOKS_URL)).toHaveLength(booksPosts);

    Object.assign(evidence, {
      beforePantrySubscribed: before,
      whileSubscribed: during,
      receipts: {
        pantry: pantry.receipts,
        books: books.receipts,
        operator: operator.receipts,
      },
      deliveries: Object.fromEntries(
        [PANTRY_URL, BOOKS_URL, PANTRY_NEW_URL].map((url) => [
          url,
          endpoints.all(url).map((post) => [post.kind, post.at, post.status]),
        ]),
      ),
      subscriptions: await operator.list(),
    });
  } finally {
    writeEvidence("WEBHOOK_OWNER_ARTIFACT_DIR", "webhook-owner", evidence);
    backend.close();
  }
}

function add(
  caller: CommerceAdminClient,
  attempt: string,
): Promise<CommerceClientResult<unknown>> {
  return caller.createWebhookSubscription({
    merchantId,
    idempotencyKey: `pantry_subscribe_pantry_${attempt}`,
    subscriptionId: PANTRY,
    url: PANTRY_URL,
    topics: TOPICS,
  });
}
