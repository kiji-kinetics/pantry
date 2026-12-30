import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { HttpResponse, http, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";
import { commerceActionTitle } from "@kiji-kinetics/area-commerce-contract/ui/features/governed-actions/commerce";
import { parseCommerceActionRecordResponse } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";

import { required } from "./cafe-order-support";
import { network } from "./network";
import { setActorRole } from "./bake-slack-support";
import {
  answeringApprovalFollowUps,
  approveAndExecuteAsOwner,
  grantOperatorProposals,
  installEffectAuthority,
  listingNonce,
  MERCHANT,
  postControl,
  providerClient,
  sendListingMessage,
} from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  ROOT_TS,
  discoverSlackChannel,
  installSlackActorFixture,
  openRouterText,
  openRouterToolCall,
  slackSimulator,
} from "./slack-journey-support";
import { toolOutput } from "./chat-journey-support";
import { mutationHeaders } from "./access-route-support";

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}`;
const KOMOJU_BINDING = "payment_binding_komoju";
const TOOLS = "commerce_payment_routes_read commerce_propose_payment_routes";
const OPERATOR_THREAD = "1710000300.000100";
const VIEWER_THREAD = "1710000400.000100";

it(
  "reads the routes, proposes card and konbini to KOMOJU, and changes the live checkout only after an owner approves; an operator and a viewer cannot propose",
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
        answeringApprovalFollowUps(respond.bind(null, requests)),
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
    await required(
      engine.connectKomojuAccount(MERCHANT, {
        paymentProviderBindingId: KOMOJU_BINDING,
        publishableKey: "pk_test_pi_routes",
        secretKey: "sk_test_pi_routes",
        webhookSecret: "whsec_pi_routes",
        methods: ["card", "konbini", "paypay"],
      }),
    );
    const before = await liveRoutes();

    await sendListingMessage(
      "app_mention",
      "EvPiRoutesOwner",
      ROOT_TS,
      "<@U0PANTRY> Take cards and konbini through KOMOJU.",
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 30_000 })
      .toContain("PI_ROUTES_WAITING");
    const nonce = listingNonce(requests);

    const card = parseCommerceActionRecordResponse(
      await (
        await exports.default.fetch(`${BASE}/commerce/actions/${nonce}`, {
          headers: mutationHeaders(session),
        })
      ).json(),
    );
    expect(commerceActionTitle(card.verb, "en")).toBe(
      "Change the checkout's payment methods",
    );
    if (card.details.kind !== "change_checkout_payment_routes")
      throw new Error(`Unexpected card ${card.details.kind}`);
    expect(card.details.storefrontId).toBe(CAFE_STOREFRONT_ID);
    expect(card.details.after).toEqual([
      { method: "card", paymentProviderBindingId: KOMOJU_BINDING },
      { method: "konbini", paymentProviderBindingId: KOMOJU_BINDING },
    ]);

    const early = await postControl(
      session,
      `/${nonce}/execute`,
      {},
      "pi-routes-early",
    );
    expect(early.status).toBe(409);
    expect(await liveRoutes()).toEqual(before);

    const result = await approveAndExecuteAsOwner(session, nonce, "pi-routes");
    expect(result).toMatchObject({
      ok: true,
      action: { state: "confirmed" },
      receipt: { projectionKind: "checkout_profile" },
    });
    const after = await liveRoutes();
    expect(after.routes).toEqual([
      { method: "card", paymentProviderBindingId: KOMOJU_BINDING },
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
              title: commerceActionTitle(card.verb, "en"),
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
          ["card", KOMOJU_BINDING],
          ["bank_transfer", KOMOJU_BINDING],
        ]),
        "pi_routes_wrong",
      );
    case 4:
      expect(last).toContain("does not take Bank transfer");
      return openRouterToolCall(
        "commerce_propose_payment_routes",
        proposal([
          ["card", KOMOJU_BINDING],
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
          ["card", KOMOJU_BINDING],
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
