// Plan 98 Slice 4: the agent adds, rotates, restarts and deletes a webhook of
// the shop and changes the sites of a storefront, each after an owner's
// step-up approval. No secret is in the chat: after the approvals the owner
// reads the secret on the Webhooks page, and the value is in no model request,
// Slack message, action, receipt, D1 row, actor row or log line. A site list
// that the owner changed meanwhile is refused at its approval. Pantry's own
// subscription is hidden and cannot be changed. An operator's reads and
// proposals are refused, and a viewer's message starts no turn.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { HttpResponse, http, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";
import { commerceActionTitle } from "@kiji-kinetics/area-commerce-contract/ui/features/governed-actions/commerce";
import { parseCommerceActionRecordResponse } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import { mutationHeaders } from "./access-route-support";
import { setActorRole } from "./bake-slack-support";
import { required } from "./cafe-order-support";
import { toolOutput } from "./chat-journey-support";
import { rowsHolding } from "./commerce-journey-support";
import {
  actorRowsHolding,
  captureLogs,
  commerceRequest,
  failWebhook,
  record,
  webhooksOf,
  writeJourneyArtifact,
} from "./merchant-settings-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import {
  MERCHANT,
  approveAndExecuteAsOwner,
  approveAsOwner,
  grantOperatorProposals,
  installEffectAuthority,
  listingNonce,
  postControl,
  providerClient,
  sendListingMessage,
} from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  discoverSlackChannel,
  installSlackActorFixture,
  openRouterText,
  openRouterToolCall,
  slackSimulator,
} from "./slack-journey-support";

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}`;
const ADDRESS = "https://hooks.shop.example/kiji";
const SITE = "https://shop.example";
const SECOND = "https://www.shop.example";
/** What a model looks for; the default of eight matches must hold the tools. */
const SEARCH = "webhook, sites that may show the checkout";

/** One answer of the model, after a look at the result before it. */
type Step = (last: string) => Response;

it(
  "adds, rotates, restarts and deletes a webhook and changes a storefront's sites after an owner's approval, with no secret in the chat; an operator and a viewer are refused",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const logged = captureLogs();
    const fixture = await installSlackActorFixture();
    const slack = slackSimulator();
    const model = new ScriptedModel();
    const ephemeral: unknown[] = [];
    network.use(
      http.post(
        "https://slack.com/api/chat.postEphemeral",
        async ({ request }) => {
          ephemeral.push(await request.json());
          return HttpResponse.json({
            ok: true,
            message_ts: "1710000900.000200",
          });
        },
      ),
      slack.handler,
      http.post("https://openrouter.ai/api/v1/chat/completions", (input) =>
        model.respond(input),
      ),
    );
    const session = await installEffectAuthority(
      fixture.selectedIntegrationAccountId,
      "plugin",
    );
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    await grantOperatorProposals();
    const engine = providerClient();
    await required(
      engine.provisionDemo({
        schemaVersion: "commerce.provision-demo.v2",
        externalReference: ORGANISATION_ID,
        merchantId: MERCHANT,
        profile: "cafe_patisserie",
        createdAt: new Date().toISOString(),
      }),
    );
    // Pantry's own subscription. Nobody read its secret, so a display that
    // is not refused would show it.
    const own = await required(
      engine.createWebhookSubscription({
        merchantId: MERCHANT,
        idempotencyKey: "pantry-own",
        subscriptionId: "pantry",
        url: `https://localhost/hook/commerce/${ORGANISATION_ID}`,
        topics: ["*"],
        showSecret: "later",
      }),
    );
    expect(own.mutation.outcome).toBe("applied");
    let message = 0;
    /** One thread of the owner: the agent works until it says `done`. */
    const ask = async (
      text: string,
      steps: readonly Step[],
    ): Promise<string> => {
      message += 1;
      const ts = `17100${String(message).padStart(5, "0")}.000100`;
      const done = `PI_WEBHOOKS_DONE_${message}`;
      model.script([
        () => call("tool_search", { query: SEARCH, limit: 8 }, "discover"),
        ...steps,
        () => openRouterText(done, `pi_webhooks_${message}`),
      ]);
      await sendListingMessage(
        "app_mention",
        `EvPiWebhooks${message}`,
        ts,
        `<@U0PANTRY> ${text}`,
        ts,
      );
      await expect
        .poll(
          () =>
            model.problem ?? slack.messages.map((post) => post.text).join("\n"),
          { timeout: 40_000 },
        )
        .toContain(done);
      return done;
    };
    const proposedNonce = async (name: string) => {
      const nonce = listingNonce(model.requests);
      const early = await postControl(
        session,
        `/${nonce}/execute`,
        {},
        `${name}-early`,
      );
      expect(early.status).toBe(409);
      return nonce;
    };
    const listed = async () => {
      const all = await required(engine.listWebhookSubscriptions(MERCHANT));
      expect(all.find((item) => item.id === "pantry")).toMatchObject({
        revision: 1,
        state: "active",
        secretUnshown: true,
      });
      return all.filter((item) => item.id !== "pantry");
    };
    const sites = () =>
      required(engine.readStorefrontSiteOrigins(MERCHANT, CAFE_STOREFRONT_ID));

    // 1. The owner asks for a webhook. The read hides Pantry's own one, a
    //    delete of it and an http address are refused, and the right add
    //    waits for approval. Nothing changes before it.
    await ask("Send our order events to our stock system.", [
      () => call("commerce_webhooks_read", {}, "read"),
      (last) => {
        expect(last).toContain("subscriptions");
        expect(last).not.toContain("hook/commerce");
        return call(
          "commerce_propose_webhook",
          change("delete", { subscriptionId: "pantry", expectedRevision: 1 }),
          "own",
        );
      },
      (last) => {
        expect(last).toContain("No webhook of the shop has this id");
        return call(
          "commerce_propose_webhook",
          change("add", {
            url: "http://hooks.shop.example",
            topics: ["order.*"],
          }),
          "wrong",
        );
      },
      (last) => {
        expect(last).toContain("https address");
        return call(
          "commerce_propose_webhook",
          change("add", { url: ADDRESS, topics: ["order.*"] }),
          "add",
        );
      },
      (last) => {
        expect(last).toContain("commerce_action_proposed");
        expect(last).toContain("shows the new secret one time");
        return call("commerce_webhooks_read", {}, "read_again");
      },
    ]);
    const addNonce = listingNonce(model.requests);
    const addCard = await readCard(session, addNonce);
    expect(addCard.title).toBe("Add a webhook");
    expect(addCard.details).toMatchObject({
      kind: "change_webhook_subscription",
      change: { operation: "add", url: ADDRESS, topics: ["order.*"] },
    });
    const early = await postControl(
      session,
      `/${addNonce}/execute`,
      {},
      "add-early",
    );
    expect(early.status).toBe(409);
    expect(await listed()).toEqual([]);
    const added = await approveAndExecuteAsOwner(session, addNonce, "add");
    expect(added).toMatchObject({
      ok: true,
      action: { state: "confirmed" },
      receipt: { projectionKind: "webhook_subscription", revision: 1 },
    });
    const replayed = await postControl(
      session,
      `/${addNonce}/execute`,
      {},
      "add-execute",
    );
    expect(await replayed.json()).toEqual(added);
    const [subscription] = await listed();
    expect(subscription).toMatchObject({
      url: ADDRESS,
      topics: ["order.*"],
      revision: 1,
      secretUnshown: true,
    });
    const id = subscription!.id;

    // 2. The owner reads the secret on the Webhooks page, one time.
    const first = await showSecret(session, id, 1);
    expect(await showSecret(session, id, 1)).toBeNull();
    expect(await showSecret(session, "pantry", 1)).toBeNull();

    // 3. The agent proposes a new secret; the old one signs for two hours.
    await ask("Give the stock system a new secret.", [
      (last) => {
        expect(last).toContain("commerce_propose_webhook");
        return call(
          "commerce_propose_webhook",
          change("rotate_secret", {
            subscriptionId: id,
            expectedRevision: 7,
            keepPreviousSecretHours: 2,
          }),
          "stale",
        );
      },
      (last) => {
        expect(last).toContain("now at revision 1");
        return call(
          "commerce_propose_webhook",
          change("rotate_secret", {
            subscriptionId: id,
            expectedRevision: 1,
            keepPreviousSecretHours: 2,
          }),
          "rotate",
        );
      },
    ]);
    const rotateNonce = await proposedNonce("rotate");
    expect((await readCard(session, rotateNonce)).title).toBe(
      "Change a webhook's secret",
    );
    expect(
      await approveAndExecuteAsOwner(session, rotateNonce, "rotate"),
    ).toMatchObject({ receipt: { revision: 2 } });
    const [rotated] = await listed();
    expect(rotated).toMatchObject({ revision: 2, secretUnshown: true });
    const keptFor =
      Date.parse(rotated!.previousSecretExpiresAt ?? "") - Date.now();
    expect(Math.round(keptFor / 600_000)).toBe(12);
    const second = await showSecret(session, id, 2);

    // 4. A restart of an active webhook is refused; after its posts failed for
    //    48 hours, the approved restart makes it active again.
    await ask("Restart the stock system's webhook.", [
      () =>
        call(
          "commerce_propose_webhook",
          change("restart", { subscriptionId: id, expectedRevision: 2 }),
          "restart_active",
        ),
      (last) => {
        expect(last).toContain("nothing to restart");
        return openRouterToolCall("commerce_webhooks_read", {}, "read_active");
      },
    ]);
    await failWebhook(MERCHANT, id);
    expect((await listed())[0]).toMatchObject({
      state: "failing",
      revision: 3,
    });
    await ask("Its posts failed. Restart it.", [
      () =>
        call(
          "commerce_propose_webhook",
          change("restart", { subscriptionId: id, expectedRevision: 3 }),
          "restart",
        ),
    ]);
    const restartNonce = await proposedNonce("restart");
    await approveAndExecuteAsOwner(session, restartNonce, "restart");
    expect((await listed())[0]).toMatchObject({ state: "active", revision: 4 });

    // 5. The agent proposes a site. A wrong origin is refused in words that
    //    give the form. The owner changes the list on the Checkout page before
    //    the approval, so the approved change is refused and the owner's stays.
    const propose = (
      expectedRevision: number,
      siteOrigins: readonly string[],
      name: string,
    ) =>
      call(
        "commerce_propose_site_origins",
        { storefrontId: CAFE_STOREFRONT_ID, expectedRevision, siteOrigins },
        name,
      );
    const proposeSite = (
      revision: number,
      after: readonly string[],
    ): Step[] => [
      () => call("commerce_site_origins_read", {}, "sites_read"),
      (last) => {
        expect(last).toContain(CAFE_STOREFRONT_ID);
        return propose(
          revision,
          [...after, "https://shop.example/pay"],
          "wrong",
        );
      },
      (last) => {
        expect(last).toContain("is not the origin of a site");
        return propose(revision, after, "sites");
      },
    ];
    await ask("Let shop.example show our checkout.", proposeSite(0, [SITE]));
    const staleNonce = await proposedNonce("sites-stale");
    const byOwner = await commerceRequest(
      ORGANISATION_ID,
      session,
      "PUT",
      `storefronts/${CAFE_STOREFRONT_ID}/site-origins`,
      { expectedRevision: 0, siteOrigins: [SECOND] },
    );
    expect(byOwner.status, JSON.stringify(byOwner.body)).toBe(200);
    await approveAsOwner(session, staleNonce, "sites-stale");
    const staleRun = await postControl(
      session,
      `/${staleNonce}/execute`,
      {},
      "sites-stale-execute",
    );
    const staleAnswer: unknown = await staleRun.json();
    expect(staleRun.status, JSON.stringify(staleAnswer)).not.toBe(200);
    expect(await actionState(staleNonce)).toBe("failed");
    expect(await sites()).toMatchObject({ revision: 1, siteOrigins: [SECOND] });

    // 6. A list read again goes through: the engine has both sites.
    await ask(
      "Read it again and keep both sites.",
      proposeSite(1, [SECOND, SITE]),
    );
    const sitesNonce = await proposedNonce("sites");
    const sitesCard = await readCard(session, sitesNonce);
    expect(sitesCard.title).toBe("Change the sites of a storefront");
    expect(sitesCard.details).toMatchObject({
      before: [SECOND],
      after: [SECOND, SITE],
      expectedRevision: 1,
    });
    expect(
      await approveAndExecuteAsOwner(session, sitesNonce, "sites"),
    ).toMatchObject({ receipt: { projectionKind: "storefront_site_origins" } });
    expect(await sites()).toMatchObject({
      revision: 2,
      siteOrigins: [SECOND, SITE],
    });

    // 7. The agent proposes the delete, and the owner approves it.
    await ask("Delete the stock system's webhook.", [
      () =>
        call(
          "commerce_propose_webhook",
          change("delete", { subscriptionId: id, expectedRevision: 4 }),
          "delete",
        ),
    ]);
    const deleteNonce = await proposedNonce("delete");
    await approveAndExecuteAsOwner(session, deleteNonce, "delete");
    expect(await listed()).toEqual([]);
    expect(
      webhooksOf(
        await commerceRequest(ORGANISATION_ID, session, "GET", "webhooks"),
      ),
    ).toEqual([]);

    // 8. An operator's reads and proposals are refused, and nothing changes.
    await setActorRole("operator");
    const refusedByRole: Step[] = [
      () => call("commerce_webhooks_read", {}, "op_read"),
      (last) => {
        expect(last).toContain("admin role");
        return call(
          "commerce_propose_webhook",
          change("add", { url: ADDRESS, topics: ["*"] }),
          "op_add",
        );
      },
      (last) => {
        expect(last).toContain("admin role");
        return call("commerce_site_origins_read", {}, "op_sites_read");
      },
      (last) => {
        expect(last).toContain("admin role");
        return propose(2, [], "op_sites");
      },
      (last) => {
        expect(last).toContain("admin role");
        return call("tool_search", { query: SEARCH, limit: 8 }, "op_end");
      },
    ];
    await ask("Add a webhook and remove the sites.", refusedByRole);
    expect(await listed()).toEqual([]);
    expect(await sites()).toMatchObject({ revision: 2 });

    // 9. A viewer's message starts no turn.
    await setActorRole("viewer");
    const modelRequests = model.requests.length;
    await sendListingMessage(
      "app_mention",
      "EvPiWebhooksViewer",
      "1710000900.000100",
      "<@U0PANTRY> Add a webhook.",
      "1710000900.000100",
    );
    await expect.poll(() => ephemeral.length, { timeout: 15_000 }).toBe(1);
    expect(model.requests).toHaveLength(modelRequests);

    // 10. The two secrets are nowhere but in the two answers that showed them.
    const secrets = [first, second].map((secret) => {
      if (secret === null) throw new Error("A secret was not shown");
      return secret;
    });
    const actions = await Promise.all(
      [
        addNonce,
        rotateNonce,
        restartNonce,
        staleNonce,
        sitesNonce,
        deleteNonce,
      ].map(actionText),
    );
    const held = (texts: readonly string[]) =>
      texts.filter((text) => secrets.some((secret) => text.includes(secret)));
    const found = {
      modelRequests: held(model.requests.map((item) => JSON.stringify(item))),
      slackMessages: held(
        [...slack.messages, ...ephemeral].map((item) => JSON.stringify(item)),
      ),
      actions: held(actions),
      receipts: held([JSON.stringify(added)]),
      globalRows: await rowsHolding(env.DB, secrets),
      organisationRows: await rowsHolding(fixtureDatabase(), secrets),
      actorRows: await actorRowsHolding(secrets),
      logLines: held(logged.lines()),
    };
    expect(found).toEqual({
      modelRequests: [],
      slackMessages: [],
      actions: [],
      receipts: [],
      globalRows: [],
      organisationRows: [],
      actorRows: [],
      logLines: [],
    });
    // The same search finds what Pantry does keep: the address of the webhook.
    const kept = await actorRowsHolding([id]);
    expect(kept).not.toEqual([]);
    const logLinesRead = logged.lines().length;
    logged.restore();

    await writeJourneyArtifact("pi-webhooks.json", {
      proposals: {
        add: addCard,
        sites: sitesCard,
        staleSites: { state: "failed", engineKept: [SECOND] },
      },
      pantrySubscription:
        "hidden, delete and secret display refused, unchanged at the end",
      operator: "read and proposal refused",
      viewer: "refused before a turn",
      secretsFound: { ...found, logLinesRead, searchedActorTables: kept },
    });
  },
);

/** A model that answers from the script of each thread, in order. */
class ScriptedModel {
  readonly requests: Record<string, unknown>[] = [];
  /** A failed check of a step, so that the journey stops with its words. */
  problem: string | null = null;
  #steps: Step[] = [];

  script(steps: readonly Step[]): void {
    this.#steps = [...steps];
  }

  async respond({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Invalid model request");
    this.requests.push(body);
    const step = this.#steps.shift();
    try {
      if (step === undefined) throw new Error("Unexpected model request");
      return step(toolOutput(body));
    } catch (error) {
      this.problem ??= `${String(error)} after ${toolOutput(body).slice(0, 600)}`;
      return openRouterText("PI_WEBHOOKS_FAILED", "pi_webhooks_failed");
    }
  }
}

let callNumber = 0;
function call(
  tool: string,
  input: Record<string, unknown>,
  name: string,
): Response {
  callNumber += 1;
  return openRouterToolCall(tool, input, `pi_webhooks_${name}_${callNumber}`);
}

/** The flat arguments of commerce_propose_webhook. */
function change(
  operation: string,
  given: Record<string, unknown>,
): Record<string, unknown> {
  return {
    operation,
    subscriptionId: null,
    expectedRevision: null,
    url: null,
    topics: null,
    keepPreviousSecretHours: null,
    ...given,
  };
}

async function readCard(session: IssuedControlSession, nonce: string) {
  const response = await exports.default.fetch(
    `${BASE}/commerce/actions/${nonce}`,
    { headers: mutationHeaders(session) },
  );
  const card = parseCommerceActionRecordResponse(await response.json());
  return { title: commerceActionTitle(card.verb, "en"), details: card.details };
}

async function readAction(nonce: string) {
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now: Date.now(),
  });
  const action = await organisation.getAction({
    organisationId: ORGANISATION_ID,
    nonce,
    now: Date.now(),
  });
  if (!action.ok) throw new Error(action.error.code);
  return action.value;
}

async function actionState(nonce: string): Promise<string> {
  return (await readAction(nonce)).state;
}

async function actionText(nonce: string): Promise<string> {
  return JSON.stringify(await readAction(nonce));
}

/** The secret as the owner's Webhooks page asks for it; null the second time. */
async function showSecret(
  session: IssuedControlSession,
  id: string,
  expectedRevision: number,
): Promise<string | null> {
  const shown = await commerceRequest(
    ORGANISATION_ID,
    session,
    "POST",
    `webhooks/${id}/secret-display`,
    { expectedRevision },
  );
  expect([shown.status, shown.cacheControl]).toEqual([200, "no-store"]);
  const { secret } = record(shown.body);
  return typeof secret === "string" ? secret : null;
}
