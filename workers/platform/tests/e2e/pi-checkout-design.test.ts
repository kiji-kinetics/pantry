// Plan 170 phase 3: the agent reads the design of the shop's checkout page and
// proposes a change of it. A colour too pale for white text is refused in
// words that the agent can act on. The change waits for an owner's step-up
// approval; then Pantry publishes and activates a new revision of the live
// profile with the design, as the checkout builder does, and the payment
// routes stay. An operator's proposal is refused.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { http, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";
import { commerceActionTitle } from "@kiji-kinetics/area-commerce-contract/ui/features/governed-actions/commerce";
import { parseCommerceActionRecordResponse } from "@kiji-kinetics/commerce-control-api/portal/commerce-actions";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { DEFAULT_CHECKOUT_DESIGN } from "@kiji-kinetics/commerce-contracts/checkout-design";

import { required } from "./cafe-order-support";
import { network } from "./network";
import { setActorRole } from "./bake-slack-support";
import {
  answeringApprovalFollowUps,
  MERCHANT,
  approveAndExecuteAsOwner,
  grantOperatorProposals,
  installEffectAuthority,
  listingNonce,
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

const PROPOSE = "commerce_propose_checkout_design";
const TOOLS = `commerce_payment_routes_read ${PROPOSE}`;
const OPERATOR_THREAD = "1710000300.000100";
const CHANGE = {
  accentColor: "#a23b2a",
  addressProblem: "block",
  discountCode: true,
} as const;

it(
  "reads the checkout's design, proposes a new one, and changes the live page only after an owner approves; an operator cannot propose",
  { timeout: 180_000 },
  async (): Promise<void> => {
    const fixture = await installSlackActorFixture();
    const slack = slackSimulator();
    const requests: Record<string, unknown>[] = [];
    network.use(
      slack.handler,
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        answeringApprovalFollowUps(respond.bind(null, requests)),
      ),
    );
    const delivered = (): string =>
      slack.messages.map((message) => JSON.stringify(message)).join("\n");
    const session = await installEffectAuthority(
      fixture.selectedIntegrationAccountId,
      "plugin",
    );
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    await grantOperatorProposals();
    await required(
      providerClient().provisionDemo({
        schemaVersion: "commerce.provision-demo.v2",
        externalReference: ORGANISATION_ID,
        merchantId: MERCHANT,
        profile: "cafe_patisserie",
        createdAt: new Date().toISOString(),
      }),
    );
    const before = await liveCheckout();
    expect(before.design).toBeUndefined();

    // 1. The owner asks; a pale colour is refused, and the next one waits.
    await sendListingMessage(
      "app_mention",
      "EvPiDesignOwner",
      ROOT_TS,
      "<@U0PANTRY> Make the checkout brick red, and stop orders with a wrong address.",
    );
    await expect
      .poll(delivered, { timeout: 30_000 })
      .toContain("PI_DESIGN_WAITING");
    const nonce = listingNonce(requests);

    // 2. The card reads the record that the approval signs.
    const card = parseCommerceActionRecordResponse(
      await (
        await exports.default.fetch(
          `https://localhost/v1/control/organisations/${ORGANISATION_ID}/commerce/actions/${nonce}`,
          { headers: mutationHeaders(session) },
        )
      ).json(),
    );
    expect(commerceActionTitle(card.verb, "en")).toBe(
      "Change the checkout's design",
    );
    if (card.details.kind !== "change_checkout_design")
      throw new Error(`Unexpected card ${card.details.kind}`);
    expect(card.details).toMatchObject({
      storefrontId: CAFE_STOREFRONT_ID,
      before: DEFAULT_CHECKOUT_DESIGN,
      after: { ...DEFAULT_CHECKOUT_DESIGN, ...CHANGE },
    });

    // 3. Nothing changes before the approval. After it, the live page has the
    //    design, and the payment routes are the same.
    const early = await postControl(
      session,
      `/${nonce}/execute`,
      {},
      "pi-design-early",
    );
    expect(early.status).toBe(409);
    expect(await liveCheckout()).toEqual(before);
    const result = await approveAndExecuteAsOwner(session, nonce, "pi-design");
    expect(result).toMatchObject({
      ok: true,
      action: { state: "confirmed" },
      receipt: { projectionKind: "checkout_profile" },
    });
    const after = await liveCheckout();
    expect(after.design).toEqual({ ...DEFAULT_CHECKOUT_DESIGN, ...CHANGE });
    expect(after.routes).toEqual(before.routes);
    expect(after.profile).not.toBe(before.profile);

    // 4. An operator asks; the proposal is refused.
    await setActorRole("operator");
    await sendListingMessage(
      "app_mention",
      "EvPiDesignOperator",
      OPERATOR_THREAD,
      "<@U0PANTRY> Make the checkout corners round.",
      OPERATOR_THREAD,
    );
    await expect
      .poll(delivered, { timeout: 30_000 })
      .toContain("PI_DESIGN_OPERATOR_REFUSED");
    expect(await liveCheckout()).toEqual(after);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-170/pi-checkout-design.json",
      {
        method: "PUT",
        body: JSON.stringify(
          { before, card: card.details, after, operator: "refused" },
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
  if (!isRecord(body)) throw new Error("Invalid design model request");
  requests.push(body);
  const last = toolOutput(body);
  const step = `pi_design_${requests.length}`;
  const propose = (design: object): Response =>
    openRouterToolCall(PROPOSE, { storefrontId: null, design }, step);
  const search = (): Response =>
    openRouterToolCall("tool_search", { query: TOOLS, limit: 2 }, step);
  switch (requests.length) {
    case 1:
      return search();
    case 2:
      return openRouterToolCall("commerce_payment_routes_read", {}, step);
    case 3:
      expect(last).toContain("addressProblem");
      return propose({ ...CHANGE, accentColor: "#ffb3a7" });
    case 4:
      expect(last).toContain("dark enough for white text");
      return propose(CHANGE);
    case 5:
      expect(last).toContain("commerce_action_proposed");
      return openRouterText("PI_DESIGN_WAITING", step);
    case 6:
      return search();
    case 7:
      return propose({ corners: "round" });
    case 8:
      expect(last).toContain("admin role");
      return openRouterText("PI_DESIGN_OPERATOR_REFUSED", step);
    default:
      throw new Error(`Unexpected model request ${requests.length}`);
  }
}

/** The live checkout of the café storefront, from the engine. */
async function liveCheckout() {
  const { profile } = await required(
    providerClient().readActiveCheckoutProfile(MERCHANT, CAFE_STOREFRONT_ID),
  );
  const { presentationPolicy, paymentPolicy } = profile.configuration;
  return {
    profile: `${profile.checkoutProfileId}@${profile.revision}`,
    design: presentationPolicy.design,
    routes: paymentPolicy,
  };
}
