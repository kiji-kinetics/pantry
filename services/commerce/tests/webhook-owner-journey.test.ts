// Pantry, installed on the café as an app, has its own webhook subscription
// `pantry` beside the subscription of the café's accounting system. The
// accounting system, with an API key of `webhooks:write`, adds, restarts and
// deletes its own subscription and changes and shows its secret. Every write
// of Pantry's subscription takes Pantry's installation or the operator token:
// two API keys with every scope that a key may hold, one from the operator and
// one from Pantry, and another installed app are refused, also before Pantry
// has subscribed, and change nothing. Pantry restarts its subscription after
// its endpoint was down for 57 hours and gets every order event once, takes a
// new secret, and moves to a new address. Set WEBHOOK_OWNER_ARTIFACT_DIR to
// keep the run's evidence; the file repeats byte for byte for the same commit.
import {
  COMMERCE_API_SCOPES,
  CommerceAdminClient,
  webhookTopicMatches,
  type CommerceClientResult,
} from "@kiji-kinetics/commerce-client";
import { expect, it } from "vitest";

import {
  BASE_URL,
  Buyer,
  NOW,
  StaffDesk,
  catalogLine,
  merchantId,
  organisationId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { Endpoints, HookDesk, secretOf } from "./webhook-desk.ts";

const PANTRY = "pantry";
const PANTRY_URL = "https://pantry.example/hook/commerce/cafe";
const PANTRY_NEW_URL = "https://new.pantry.example/hook/commerce/cafe";
const BOOKS = "books";
const BOOKS_URL = "https://books.example/hook";
const TOPICS = ["order.*"];
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const REFUSED = "refused with 403: Only Pantry may change its own webhook";

type Backend = Awaited<ReturnType<typeof startBackend>>;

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
    const install = async (appId: string) =>
      (
        await required(
          admin.installApp(merchantId, appId, {
            scopes: COMMERCE_API_SCOPES,
            externalReference: organisationId,
          }),
        )
      ).token;
    const pantryClient = client(backend, await install(PANTRY));
    const pantry = new HookDesk(pantryClient, PANTRY, TOPICS);
    const key = async (issuer: CommerceAdminClient, label: string) =>
      (
        await required(
          issuer.issueApiKey(merchantId, {
            label,
            scopes: COMMERCE_API_SCOPES.filter(
              (scope) =>
                scope !== "payments:record" && scope !== "credentials:write",
            ),
          }),
        )
      ).key;
    const booksKey = client(backend, await key(admin, "Accounting"));
    const books = new HookDesk(booksKey, BOOKS, TOPICS);
    const others = {
      operatorsKey: booksKey,
      pantrysKey: client(backend, await key(pantryClient, "Shop server")),
      otherApp: client(backend, await install("partner_console")),
    };

    // 1. Nobody else takes the id before Pantry subscribes.
    const start = (await required(admin.readEvents(merchantId))).nextCursor;
    const before = await eachCaller(others, (caller) => [
      ["add", add(caller, "early")],
    ]);
    expect(before).toEqual(allRefused(others, ["add"]));
    expect(await operator.list()).toEqual([]);

    // 2. Pantry and the accounting system subscribe.
    endpoints.secrets.set(
      PANTRY_URL,
      await pantry.subscribe(PANTRY, PANTRY_URL),
    );
    endpoints.secrets.set(BOOKS_URL, await books.subscribe(BOOKS, BOOKS_URL));

    // 3. Both endpoints are down for 57 hours, so both subscriptions fail.
    // Nobody else restarts, changes or deletes Pantry's.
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
      [
        "show secret",
        caller.showWebhookSecret({
          merchantId,
          subscriptionId: PANTRY,
          expectedRevision: revision,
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
        "show secret",
        "delete",
      ]),
    );
    expect(await operator.subscription(PANTRY)).toEqual(failing);

    // 4. Pantry restarts its own, and gets every order event once.
    expect(await pantry.restart(PANTRY, revision)).toMatchObject({
      outcome: "applied",
    });
    // 5. The key restarts its own, too.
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

    // 6. Pantry takes a new secret, and so does the key for its own.
    const pantryRotated = await pantry.rotate(
      PANTRY,
      (await pantry.subscription(PANTRY)).revision,
      0,
    );
    endpoints.secrets.set(PANTRY_URL, secretOf(pantryRotated.secret));
    const booksNow = await books.subscription(BOOKS);
    expect(
      await books.rotate(BOOKS, booksNow.revision, 0, "later"),
    ).toMatchObject({ mutation: { outcome: "applied" }, secret: null });
    endpoints.secrets.set(
      BOOKS_URL,
      secretOf(await books.showSecret(BOOKS, booksNow.revision + 1)),
    );
    await order("noa");
    await tick(5, 2);
    for (const url of [PANTRY_URL, BOOKS_URL])
      expect(endpoints.all(url).at(-1)?.status).toBe(200);

    // 7. Pantry moves to a new address: it deletes its subscription and adds
    // it again. The operator can change it, and the key deletes its own.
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

type Attempts = readonly (readonly [
  string,
  Promise<CommerceClientResult<unknown>>,
])[];

/** What each caller's attempts answer, by the caller and the attempt. */
async function eachCaller(
  callers: Readonly<Record<string, CommerceAdminClient>>,
  attempts: (caller: CommerceAdminClient) => Attempts,
): Promise<Record<string, Record<string, string>>> {
  const answers: Record<string, Record<string, string>> = {};
  for (const [name, caller] of Object.entries(callers)) {
    const answered: Record<string, string> = {};
    for (const [attempt, pending] of attempts(caller))
      answered[attempt] = answer(await pending);
    answers[name] = answered;
  }
  return answers;
}

function answer(result: CommerceClientResult<unknown>): string {
  if (result.ok) return "answered";
  return result.error.kind === "http"
    ? `refused with ${result.error.status}: ${result.error.message}`
    : result.error.kind;
}

function allRefused(
  callers: Readonly<Record<string, CommerceAdminClient>>,
  attempts: readonly string[],
): Record<string, Record<string, string>> {
  const refused = Object.fromEntries(attempts.map((name) => [name, REFUSED]));
  return Object.fromEntries(
    Object.keys(callers).map((name) => [name, refused]),
  );
}

/** An add with the id of Pantry's subscription. */
function add(
  caller: CommerceAdminClient,
  attempt: string,
): Promise<CommerceClientResult<unknown>> {
  return caller.createWebhookSubscription({
    merchantId,
    // With "first", the key that Pantry's own add has.
    idempotencyKey: `pantry_subscribe_pantry_${attempt}`,
    subscriptionId: PANTRY,
    url: PANTRY_URL,
    topics: TOPICS,
  });
}

function client(backend: Backend, token: string): CommerceAdminClient {
  return new CommerceAdminClient({
    baseUrl: BASE_URL,
    serviceToken: token,
    fetch: backend.fetch,
  });
}
