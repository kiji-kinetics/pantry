// Plan 98 Slice 3, item 7: the agent reads which payment account takes each
// method of the shop's checkout, and proposes a change of the routes. The
// change waits for an owner's step-up approval; then Pantry publishes and
// activates a new revision of the live profile with the routes, as the
// Checkout page does. A route to an account that does not take its method is
// refused in words that the agent can act on. An operator's proposal is
// refused. A viewer may not command the agent in Slack at all; the Checkout
// page shows a viewer the routes (`checkout-payment-routes.test.ts`). Stripe
// is a fake that only answers; no call goes to KOMOJU.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { HttpResponse, http, type HttpResponseResolver } from "msw";
import { isRecord } from "@purin-labs/std";
import { commerceActionTitle } from "@purin-labs/area-commerce-contract/ui/features/governed-actions/commerce";
import { parseCommerceActionRecordResponse } from "@purin-labs/commerce-control-api/portal/commerce-actions";
import { requireActiveOrganisationActor } from "@purin-labs/actor-runtime/actors/actor-router";
import { compilePublishAndActivateOrganisationPolicy } from "@purin-labs/authority/policy-snapshot";
import { CAFE_STOREFRONT_ID } from "@purin-labs/area-cafe-contract/server/menu-publication";

import { required } from "./cafe-order-support";
import { network } from "./network";
import { fixtureDatabase } from "./organisation-database";
import { setActorRole } from "./bake-slack-support";
import {
  ACCOUNT,
  MERCHANT,
  approveAndExecuteAsOwner,
  installEffectAuthority,
  listingNonce,
  postControl,
  providerClient,
  sendListingMessage,
} from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  ROOT_TS,
  createRequiredGrant,
  discoverSlackChannel,
  installSlackActorFixture,
  openRouterText,
  openRouterToolCall,
  slackSimulator,
} from "./slack-journey-support";
import { toolOutput } from "./chat-journey-support";
import { mutationHeaders } from "./access-route-support";

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}`;
const STRIPE_BINDING = "payment_binding_primary_online";
const KOMOJU_BINDING = "payment_binding_komoju";
const STRIPE_ACCOUNT = "acct_piroutescafe01";
const TOOLS = "commerce_payment_routes_read commerce_propose_payment_routes";
const OPERATOR_THREAD = "1710000300.000100";
const VIEWER_THREAD = "1710000400.000100";

it(
  "reads the routes, proposes card to Stripe and konbini to KOMOJU, and changes the live checkout only after an owner approves; an operator and a viewer cannot propose",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const fixture = await installSlackActorFixture();
    const slack = slackSimulator();
    const requests: Record<string, unknown>[] = [];
    const ephemeral: unknown[] = [];
    network.use(
      http.post(
        "https://slack.com/api/chat.postEphemeral",
        async ({ request }) => {
          ephemeral.push(await request.json());
          return HttpResponse.json({
            ok: true,
            message_ts: "1710000400.000200",
          });
        },
      ),
      slack.handler,
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        respond.bind(null, requests),
      ),
      http.get(`https://api.stripe.com/v1/accounts/${STRIPE_ACCOUNT}`, () =>
        HttpResponse.json({
          object: "account",
          id: STRIPE_ACCOUNT,
          country: "JP",
          default_currency: "jpy",
          charges_enabled: true,
          details_submitted: true,
          capabilities: { card_payments: "active" },
          business_profile: { name: "Pi routes café" },
        }),
      ),
    );
    const session = await installEffectAuthority(
      fixture.selectedIntegrationAccountId,
      "plugin",
    );
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    await grantOperator();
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
    await required(
      engine.linkStripeAccount(MERCHANT, {
        paymentProviderBindingId: STRIPE_BINDING,
        accountId: STRIPE_ACCOUNT,
      }),
    );
    await required(
      engine.connectKomojuAccount(MERCHANT, {
        paymentProviderBindingId: KOMOJU_BINDING,
        publishableKey: "pk_test_pi_routes",
        secretKey: "sk_test_pi_routes",
        webhookSecret: "whsec_pi_routes",
        methods: ["konbini", "paypay"],
      }),
    );
    const before = await liveRoutes();

    // 1. The owner asks; the agent reads the routes, is refused a route that
    //    Stripe does not take, and proposes the right one.
    await sendListingMessage(
      "app_mention",
      "EvPiRoutesOwner",
      ROOT_TS,
      "<@U0PANTRY> Take konbini through KOMOJU, and keep cards on Stripe.",
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 30_000 })
      .toContain("PI_ROUTES_WAITING");
    const nonce = listingNonce(requests);

    // 2. The card reads the record that the approval signs.
    const card = parseCommerceActionRecordResponse(
      await (
        await exports.default.fetch(`${BASE}/commerce/actions/${nonce}`, {
          headers: mutationHeaders(session),
        })
      ).json(),
    );
    expect(commerceActionTitle(card.verb)).toBe(
      "Change the checkout's payment methods",
    );
    if (card.details.kind !== "change_checkout_payment_routes")
      throw new Error(`Unexpected card ${card.details.kind}`);
    expect(card.details.storefrontId).toBe(CAFE_STOREFRONT_ID);
    expect(card.details.after).toEqual([
      { method: "card", paymentProviderBindingId: STRIPE_BINDING },
      { method: "konbini", paymentProviderBindingId: KOMOJU_BINDING },
    ]);

    // 3. Nothing changes before the approval.
    const early = await postControl(
      session,
      `/${nonce}/execute`,
      {},
      "pi-routes-early",
    );
    expect(early.status).toBe(409);
    expect(await liveRoutes()).toEqual(before);

    // 4. The owner approves with a step-up sign-in; the live checkout of the
    //    café storefront then has the new routes, in a new profile revision.
    const result = await approveAndExecuteAsOwner(session, nonce, "pi-routes");
    expect(result).toMatchObject({
      ok: true,
      action: { state: "confirmed" },
      receipt: { projectionKind: "checkout_profile" },
    });
    const after = await liveRoutes();
    expect(after.routes).toEqual([
      { method: "card", paymentProviderBindingId: STRIPE_BINDING },
      { method: "konbini", paymentProviderBindingId: KOMOJU_BINDING },
    ]);
    expect(after.profile).not.toBe(before.profile);
    const replayed = await postControl(
      session,
      `/${nonce}/execute`,
      {},
      "pi-routes-execute",
    );
    expect(await replayed.json()).toEqual(result);
    expect(await liveRoutes()).toEqual(after);

    // 5. An operator asks for PayPay; the proposal is refused.
    await setActorRole("operator");
    await sendListingMessage(
      "app_mention",
      "EvPiRoutesOperator",
      OPERATOR_THREAD,
      "<@U0PANTRY> Add PayPay through KOMOJU.",
      OPERATOR_THREAD,
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 30_000 })
      .toContain("PI_ROUTES_OPERATOR_REFUSED");

    // 6. A viewer's request is refused before any turn: the agent reads and
    //    proposes nothing for a viewer.
    await setActorRole("viewer");
    const modelRequests = requests.length;
    await sendListingMessage(
      "app_mention",
      "EvPiRoutesViewer",
      VIEWER_THREAD,
      "<@U0PANTRY> Which account takes konbini? Add PayPay.",
      VIEWER_THREAD,
    );
    await expect.poll(() => ephemeral.length, { timeout: 15_000 }).toBe(1);
    expect(requests).toHaveLength(modelRequests);
    expect(await liveRoutes()).toEqual(after);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-98/pi-payment-routes.json",
      {
        method: "PUT",
        body: JSON.stringify(
          {
            before,
            proposal: {
              title: commerceActionTitle(card.verb),
              after: card.details.after,
            },
            earlyExecute: early.status,
            receipt: "checkout_profile",
            after,
            operator: "refused",
            viewer: "refused before a turn",
          },
          null,
          2,
        ),
      },
    );
    expect(written.status).toBe(200);
  },
);

/** The model of the journey: the owner's thread, then the operator's. */
async function respond(
  requests: Record<string, unknown>[],
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid routes model request");
  requests.push(body);
  const last = toolOutput(body);
  const proposal = (routes: readonly (readonly [string, string])[]) => ({
    storefrontId: null,
    routes: routes.map(([method, paymentProviderBindingId]) => ({
      method,
      paymentProviderBindingId,
    })),
  });
  switch (requests.length) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: TOOLS, limit: 2 },
        "pi_routes_discover",
      );
    case 2:
      return openRouterToolCall(
        "commerce_payment_routes_read",
        {},
        "pi_routes_read",
      );
    case 3:
      expect(last).toContain(CAFE_STOREFRONT_ID);
      expect(last).toContain(KOMOJU_BINDING);
      expect(last).not.toContain("sk_test_pi_routes");
      return openRouterToolCall(
        "commerce_propose_payment_routes",
        proposal([
          ["card", STRIPE_BINDING],
          ["konbini", STRIPE_BINDING],
        ]),
        "pi_routes_wrong",
      );
    case 4:
      expect(last).toContain("does not take Konbini");
      return openRouterToolCall(
        "commerce_propose_payment_routes",
        proposal([
          ["card", STRIPE_BINDING],
          ["konbini", KOMOJU_BINDING],
        ]),
        "pi_routes_propose",
      );
    case 5:
      expect(last).toContain("commerce_action_proposed");
      return openRouterText("PI_ROUTES_WAITING", "pi_routes_waiting");
    case 6:
      return openRouterToolCall(
        "tool_search",
        { query: TOOLS, limit: 2 },
        "pi_operator_discover",
      );
    case 7:
      return openRouterToolCall(
        "commerce_propose_payment_routes",
        proposal([
          ["card", STRIPE_BINDING],
          ["konbini", KOMOJU_BINDING],
          ["paypay", KOMOJU_BINDING],
        ]),
        "pi_operator_propose",
      );
    case 8:
      expect(last).toContain("admin role");
      return openRouterText(
        "PI_ROUTES_OPERATOR_REFUSED",
        "pi_operator_refused",
      );
    default:
      throw new Error(`Unexpected model request ${requests.length}`);
  }
}

/**
 * The tools reach an operator as they reach the owner, so that the role
 * check of the proposal, not a missing grant, refuses the operator.
 */
async function grantOperator(): Promise<void> {
  const now = Date.now();
  await createRequiredGrant({
    grantId: "grant_pi_routes_context_operator",
    subject: { kind: "organisation_role", role: "operator" },
    target: {
      kind: "platform_capability",
      capabilityId: "commerce.entity_plane.context",
      capabilityVersion: 1,
    },
    now,
  });
  await createRequiredGrant({
    grantId: "grant_pi_routes_propose_operator",
    subject: { kind: "organisation_role", role: "operator" },
    target: {
      kind: "provider_resource",
      capabilityId: "commerce.action.propose",
      capabilityVersion: 1,
      integrationAccountId: ACCOUNT,
      resourceScope: "*",
    },
    now,
  });
  const organisation = await requireActiveOrganisationActor({
    env,
    organisationId: ORGANISATION_ID,
    now,
  });
  const published = await compilePublishAndActivateOrganisationPolicy({
    bindings: { db: fixtureDatabase(), kv: env.POLICY_KV },
    organisationId: ORGANISATION_ID,
    organisation,
    now,
  });
  if (!published.ok) throw new Error(published.error.code);
}

/** The live profile of the café storefront and its routes, from the engine. */
async function liveRoutes(): Promise<
  Readonly<{ profile: string; routes: unknown }>
> {
  const active = await required(
    providerClient().readActiveCheckoutProfile(MERCHANT, CAFE_STOREFRONT_ID),
  );
  const policy = active.profile.configuration.paymentPolicy;
  return {
    profile: `${active.profile.checkoutProfileId}@${active.profile.revision}`,
    routes:
      policy.kind === "method_routes"
        ? policy.routes
        : [
            {
              method: "card",
              paymentProviderBindingId: policy.paymentProviderBindingId,
            },
          ],
  };
}

function delivered(slack: ReturnType<typeof slackSimulator>): string {
  return slack.messages.map((message) => message.text).join("\n");
}
