// Plan 98 Slice 4: the Webhooks page. An admin adds a webhook of the shop's
// own system, reads its secret one time, and the system checks the signature
// of a real post with it. A rotation keeps the old secret for an hour, then a
// second one stops it at once. The secret is in exactly one answer: no second
// answer, list, receipt, D1 row, actor row or log line holds it. Pantry's own
// subscription is not in the list and cannot be changed. An operator and a
// viewer are refused everything.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { runScheduledCommerceOutboxReconciliation } from "@kiji-kinetics/area-commerce/server/outbox-worker";

import { commerceEngine, rowsHolding } from "./commerce-journey-support";
import {
  WebhookReceiver,
  actorRowsHolding,
  captureLogs,
  commerceRequest,
  failWebhook,
  openSettingsShop,
  records,
  webhooksOf,
  writeJourneyArtifact,
} from "./merchant-settings-support";
import { network } from "./network";
import { organisationDatabase } from "./organisation-database";

const ADDRESS = "https://hooks.shop.example/kiji";

it(
  "adds, rotates and deletes a webhook, shows each secret in exactly one answer, and refuses an operator and a viewer",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const logged = captureLogs();
    const receiver = new WebhookReceiver(ADDRESS);
    network.use(receiver.handler());
    const shop = await openSettingsShop("webhooks");
    const answers: unknown[] = [];
    const ask = async (
      session: typeof shop.admin,
      method: "GET" | "POST",
      path: string,
      body?: unknown,
      key?: string,
    ) => {
      const answer = await commerceRequest(
        shop.organisationId,
        session,
        method,
        path,
        body,
        key,
      );
      answers.push(answer.body);
      return answer;
    };
    const list = async () =>
      webhooksOf(await ask(shop.owner, "GET", "webhooks"));
    // Pantry's own subscription is in the engine, as in production.
    await runScheduledCommerceOutboxReconciliation(env, Date.now());
    expect(await engineWebhooks(shop.merchantId)).toMatchObject([
      { id: "pantry" },
    ]);

    // 1. An operator and a viewer read and change nothing.
    for (const session of [shop.operator, shop.viewer])
      for (const [method, path, body] of [
        ["GET", "webhooks", undefined],
        ["POST", "webhooks", { url: ADDRESS, topics: ["product.*"] }],
        ["POST", "webhooks/pantry/restart", { expectedRevision: 1 }],
        ["POST", "webhooks/pantry/deletion", { expectedRevision: 1 }],
        [
          "POST",
          "webhooks/pantry/secret-rotation",
          { expectedRevision: 1, keepPreviousSecretHours: 0 },
        ],
        ["POST", "webhooks/pantry/secret-display", { expectedRevision: 1 }],
      ] as const) {
        const refused = await ask(session, method, path, body);
        expect(refused.status).toBe(404);
        expect(refused.body.error).toBe("organisation_role_insufficient");
      }

    // 2. The list hides Pantry's own subscription, and an admin cannot change
    //    it, so nobody can cut Pantry off from its shop here.
    expect(await list()).toEqual([]);
    for (const session of [shop.admin, shop.owner])
      for (const [path, body] of [
        ["restart", { expectedRevision: 1 }],
        ["deletion", { expectedRevision: 1 }],
        [
          "secret-rotation",
          { expectedRevision: 1, keepPreviousSecretHours: 0 },
        ],
      ] as const) {
        const refused = await ask(
          session,
          "POST",
          `webhooks/pantry/${path}`,
          body,
        );
        expect([refused.status, refused.body]).toEqual([
          404,
          { ok: false, error: "webhook_not_found" },
        ]);
      }
    expect(
      (
        await ask(shop.admin, "POST", "webhooks/pantry/secret-display", {
          expectedRevision: 1,
        })
      ).body,
    ).toEqual({ ok: true, subscriptionId: "pantry", secret: null });
    expect(await engineWebhooks(shop.merchantId)).toMatchObject([
      { id: "pantry", revision: 1, state: "active" },
    ]);

    // 3. A wrong address or a wrong event is refused before and by the engine.
    const refusals: unknown[] = [];
    for (const [url, topics, error] of [
      [
        "http://hooks.shop.example/kiji",
        ["order.*"],
        "webhook_request_invalid",
      ],
      [
        "https://user:word@hooks.shop.example",
        ["order.*"],
        "webhook_request_invalid",
      ],
      [ADDRESS, [], "webhook_request_invalid"],
      [ADDRESS, ["orders"], "webhook_request_invalid"],
      ["https://10.0.0.5/kiji", ["order.*"], "webhook_url_refused"],
    ] as const) {
      const refused = await ask(shop.admin, "POST", "webhooks", {
        url,
        topics,
      });
      expect(refused.status).toBe(422);
      expect(refused.body.error).toBe(error);
      refusals.push({ url, topics, error });
    }

    // 4. An admin adds the webhook. No answer of the add holds a secret, and
    //    the same webhook is added once.
    const added = await ask(
      shop.admin,
      "POST",
      "webhooks",
      { url: ADDRESS, topics: ["product.*"] },
      "webhook-add",
    );
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    expect(Object.keys(added.body).sort()).toEqual([
      "ok",
      "revision",
      "subscriptionId",
    ]);
    const replayed = await ask(
      shop.admin,
      "POST",
      "webhooks",
      { url: ADDRESS, topics: ["product.*"] },
      "webhook-add",
    );
    expect(replayed.body).toEqual(added.body);
    const again = await ask(shop.owner, "POST", "webhooks", {
      url: ADDRESS,
      topics: ["product.*"],
    });
    expect([again.status, again.body.error]).toEqual([409, "webhook_exists"]);
    const id = String(added.body.subscriptionId);
    const path = `webhooks/${id}`;
    expect(await list()).toMatchObject([
      {
        id,
        revision: 1,
        url: ADDRESS,
        topics: ["product.*"],
        state: "active",
        pending: 0,
        failedEvents: 0,
        previousSecretExpiresAt: null,
        secretUnshown: true,
      },
    ]);

    // 5. The secret is shown one time, to one request: not for an old revision,
    //    not to a replay of that request, not to a second request, not to the
    //    owner.
    const early = await ask(shop.admin, "POST", `${path}/secret-display`, {
      expectedRevision: 2,
    });
    expect(early.body.secret).toBeNull();
    const first = await showSecret(shop, path, 1, "webhook-secret-1");
    for (const [session, key] of [
      [shop.admin, "webhook-secret-1"],
      [shop.admin, undefined],
      [shop.owner, undefined],
    ] as const) {
      const repeated = await ask(
        session,
        "POST",
        `${path}/secret-display`,
        { expectedRevision: 1 },
        key,
      );
      expect([repeated.status, repeated.body]).toEqual([
        200,
        { ok: true, subscriptionId: id, secret: null },
      ]);
    }
    expect((await list())[0]).toMatchObject({ secretUnshown: false });

    // 6. The shop's system checks a real post with the secret that it got.
    await shop.kitchen.describeProduct("ginger_cookie");
    await expect.poll(() => receiver.posts.length, { timeout: 30_000 }).toBe(1);
    const firstPost = receiver.posts[0]!;
    expect(firstPost.kind).toBe("product.updated");
    expect(firstPost.signatures).toHaveLength(1);
    expect(await receiver.signedBy(firstPost, first)).toBe(0);

    // 7. A rotation that keeps the old secret for an hour: the next post
    //    carries the new signature and the old one.
    for (const [body, error] of [
      [
        { expectedRevision: 1, keepPreviousSecretHours: 25 },
        "webhook_request_invalid",
      ],
      [
        { expectedRevision: 1, keepPreviousSecretHours: 0.5 },
        "webhook_request_invalid",
      ],
      [{ expectedRevision: 9, keepPreviousSecretHours: 1 }, "webhook_changed"],
    ] as const)
      expect(
        (await ask(shop.admin, "POST", `${path}/secret-rotation`, body)).body
          .error,
      ).toBe(error);
    const rotated = await ask(shop.owner, "POST", `${path}/secret-rotation`, {
      expectedRevision: 1,
      keepPreviousSecretHours: 1,
    });
    expect(rotated.body).toEqual({ ok: true, subscriptionId: id, revision: 2 });
    const [afterRotation] = await list();
    expect(afterRotation).toMatchObject({ revision: 2, secretUnshown: true });
    const keptFor =
      Date.parse(String(afterRotation?.previousSecretExpiresAt)) - Date.now();
    expect(keptFor).toBeGreaterThan(50 * 60_000);
    expect(keptFor).toBeLessThanOrEqual(60 * 60_000);
    const second = await showSecret(shop, path, 2, "webhook-secret-2");
    expect(second).not.toBe(first);
    await shop.kitchen.describeProduct("taro_cookie");
    await expect.poll(() => receiver.posts.length, { timeout: 30_000 }).toBe(2);
    expect(receiver.posts[1]?.signatures).toHaveLength(2);
    expect(await receiver.signedBy(receiver.posts[1]!, second)).toBe(0);
    expect(await receiver.signedBy(receiver.posts[1]!, first)).toBe(1);

    // 8. A rotation that keeps nothing stops the old secret at once.
    const cut = await ask(shop.admin, "POST", `${path}/secret-rotation`, {
      expectedRevision: 2,
      keepPreviousSecretHours: 0,
    });
    expect(cut.body).toMatchObject({ ok: true, revision: 3 });
    const third = await showSecret(shop, path, 3, "webhook-secret-3");
    await shop.kitchen.describeProduct("ginger_cookie");
    await expect.poll(() => receiver.posts.length, { timeout: 30_000 }).toBe(3);
    expect(receiver.posts[2]?.signatures).toHaveLength(1);
    expect(await receiver.signedBy(receiver.posts[2]!, third)).toBe(0);
    expect(await receiver.signedBy(receiver.posts[2]!, second)).toBe(-1);
    const [delivered] = await list();
    expect(delivered).toMatchObject({
      delivered: 3,
      pending: 0,
      previousSecretExpiresAt: null,
    });

    // 9. An active webhook has nothing to restart; a failing one restarts.
    const active = await ask(shop.admin, "POST", `${path}/restart`, {
      expectedRevision: 3,
    });
    expect([active.status, active.body.error]).toEqual([
      409,
      "webhook_not_failing",
    ]);
    receiver.down = true;
    await shop.kitchen.describeProduct("taro_cookie");
    await expect
      .poll(async () => (await list())[0]?.pending, { timeout: 30_000 })
      .toBe(1);
    await failWebhook(shop.merchantId, id);
    const [failing] = await list();
    expect(failing).toMatchObject({
      state: "failing",
      revision: 4,
      pending: 0,
      failedEvents: 1,
      delivered: 3,
    });
    receiver.down = false;
    const restarted = await ask(shop.admin, "POST", `${path}/restart`, {
      expectedRevision: 4,
    });
    expect(restarted.body).toEqual({
      ok: true,
      subscriptionId: id,
      revision: 5,
    });
    // The event that it did not get while it failed now arrives.
    await expect
      .poll(async () => (await list())[0], { timeout: 30_000 })
      .toMatchObject({
        state: "active",
        delivered: 4,
        pending: 0,
        failedEvents: 0,
        secretUnshown: false,
      });
    expect(receiver.posts).toHaveLength(4);
    expect(await receiver.signedBy(receiver.posts[3]!, third)).toBe(0);

    // 10. A stale delete changes nothing; then the admin deletes it, the list
    //     is empty, and a change of the shop posts nothing more.
    const stale = await ask(shop.admin, "POST", `${path}/deletion`, {
      expectedRevision: 1,
    });
    expect([stale.status, stale.body.error]).toEqual([409, "webhook_changed"]);
    expect(await list()).toHaveLength(1);
    const deleted = await ask(shop.admin, "POST", `${path}/deletion`, {
      expectedRevision: 5,
    });
    expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
    expect(await list()).toEqual([]);
    await shop.kitchen.describeProduct("taro_cookie");
    expect(await engineWebhooks(shop.merchantId)).toMatchObject([
      {
        id: "pantry",
        url: `https://localhost/hook/commerce/${shop.organisationId}`,
      },
    ]);
    expect(receiver.posts).toHaveLength(4);

    // 11. Nothing but the three answers that showed a secret holds one.
    const secrets = [first, second, third];
    for (const secret of secrets)
      expect(JSON.stringify(answers)).not.toContain(secret);
    // The search finds what Pantry does keep: the receipts name the webhook.
    expect(
      await rowsHolding(organisationDatabase(shop.organisationId), [id]),
    ).not.toEqual([]);
    const found = {
      globalRows: await rowsHolding(env.DB, secrets),
      organisationRows: await rowsHolding(
        organisationDatabase(shop.organisationId),
        secrets,
      ),
      actorRows: await actorRowsHolding(secrets),
      logLines: logged
        .lines()
        .filter((line) => secrets.some((secret) => line.includes(secret))),
    };
    expect(found).toEqual({
      globalRows: [],
      organisationRows: [],
      actorRows: [],
      logLines: [],
    });
    const logLinesRead = logged.lines().length;
    logged.restore();

    await writeJourneyArtifact("merchant-webhooks.json", {
      refusedRoles: ["operator", "viewer"],
      refusedAddresses: refusals,
      added: { url: ADDRESS, topics: ["product.*"] },
      secretShown: {
        answers: 1,
        repeatedAnswers: "null",
        cacheControl: "no-store",
      },
      posts: receiver.posts.map((post) => ({
        kind: post.kind,
        signatures: post.signatures.length,
      })),
      rotations: ["kept 1 hour: two signatures", "kept 0 hours: one signature"],
      restartOfActive: active.body.error,
      restartOfFailing: {
        before: { state: failing?.state, failedEvents: failing?.failedEvents },
        after: { state: "active", delivered: 4, failedEvents: 0 },
      },
      staleDelete: stale.body.error,
      deleted: true,
      secretsFound: { ...found, otherAnswers: 0, logLinesRead },
    });
  },
);

/** The one answer that holds the secret, as the page asks for it. */
async function showSecret(
  shop: Awaited<ReturnType<typeof openSettingsShop>>,
  path: string,
  expectedRevision: number,
  key: string,
): Promise<string> {
  const shown = await commerceRequest(
    shop.organisationId,
    shop.admin,
    "POST",
    `${path}/secret-display`,
    { expectedRevision },
    key,
  );
  expect(shown.status, JSON.stringify(shown.body)).toBe(200);
  expect(shown.cacheControl).toBe("no-store");
  const secret = shown.body.secret;
  if (typeof secret !== "string" || secret.length < 40)
    throw new Error(`No secret at revision ${expectedRevision}`);
  return secret;
}

async function engineWebhooks(merchantId: string) {
  const listed = await commerceEngine(merchantId, "webhook-subscriptions");
  return records(listed.subscriptions);
}
