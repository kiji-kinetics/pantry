// The checkout profiles of the Checkout page, as operations (FND-12): the
// agent makes a draft, changes two of its fields in one call and takes them
// back, and asks for the publication and the activation, which wait for an
// owner or an admin. A buyer gets the new cart limit only after the
// activation.
import { env } from "cloudflare:workers";
import { http } from "msw";
import { expect, it } from "vitest";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { CommerceStorefrontClient } from "@kiji-kinetics/commerce-client";
import { isRecord } from "@kiji-kinetics/std";

import { toolValue } from "./bake-support";
import { publishCafeMenu, required } from "./cafe-order-support";
import { chatDirect } from "./chat-journey-support";
import {
  chatThrough,
  replyToModel,
  type ChatScript,
  type ScriptedChat,
} from "./chat-script-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { network } from "./network";
import {
  activityCounts,
  agentKnowsTheEnd,
  allowWaitingOperation,
  decideOperation,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";

const MERCHANT_ID = "merchant_checkout_profile_operations";
const NAME = "Weekend checkout";
const CAPABILITY = "commerce.checkout_profile.change";
const KOMOJU_BINDING = "payment_binding_komoju";
const CHANGES = [
  {
    field: "cart_limits",
    minimumLines: null,
    maximumLines: 2,
    maximumTotalQuantity: 2,
  },
  {
    field: "design",
    design: { discountCode: true, accentColor: "#a23b2a" },
  },
  {
    field: "payment_routes",
    routes: [
      { method: "card", paymentProviderBindingId: KOMOJU_BINDING },
      { method: "konbini", paymentProviderBindingId: KOMOJU_BINDING },
    ],
  },
];

type Profile = Readonly<{
  checkoutProfileId: string;
  revision: number;
  name: string;
  state: string;
  cart: Readonly<Record<string, unknown>>;
  design: unknown;
}>;

it(
  "makes, changes, publishes and activates a checkout profile through the chat agent, with the checks of the Checkout page, and a buyer gets it only after the activation",
  { timeout: 480_000 },
  checkoutProfileJourney,
);

async function checkoutProfileJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author: owner, reviewer: admin, viewer } = fixture;
  const staff = await joinMember(
    fixture.organisationId,
    "checkout-profile-staff",
    "operator",
  );
  await openDemoShop(owner, MERCHANT_ID);
  await publishCafeMenu(MERCHANT_ID);
  // The shop takes cards and konbini payments through a KOMOJU test account.
  const komoju = await send(
    `${controlBase(fixture.organisationId)}/commerce/payment-accounts/komoju`,
    owner.session,
    "PUT",
    {
      publishableKey: "pk_test_profile_cafe",
      secretKey: "sk_test_profile_cafe",
      webhookSecret: "whsec_profile_cafe",
      methods: ["card", "konbini"],
      offlinePaymentDays: 3,
    },
  );
  expect(komoju.status, JSON.stringify(komoju.body)).toBe(200);
  const scripts: Record<string, ChatScript> = {};
  const journey: ScriptedChat = { outputs: {}, modelRequests: 0 };
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, scripts),
    ),
  );

  const page = async (person: Member) => {
    const read = await send(
      `${controlBase(fixture.organisationId)}/commerce/checkout-profiles`,
      person.session,
      "GET",
    );
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    const body = isRecord(read.body) ? read.body : {};
    const profiles = (Array.isArray(body.profiles) ? body.profiles : []).map(
      (summary: unknown): Profile => {
        const profile =
          isRecord(summary) && isRecord(summary.profile) ? summary.profile : {};
        const configuration = isRecord(profile.configuration)
          ? profile.configuration
          : {};
        return {
          checkoutProfileId: String(profile.checkoutProfileId),
          revision: Number(profile.revision),
          name: String(profile.name),
          state: isRecord(profile.lifecycle)
            ? String(profile.lifecycle.state)
            : "",
          cart: isRecord(configuration.cartPolicy)
            ? configuration.cartPolicy
            : {},
          design: isRecord(configuration.presentationPolicy)
            ? (configuration.presentationPolicy.design ?? null)
            : null,
        };
      },
    );
    const live = (Array.isArray(body.activations) ? body.activations : [])
      .filter(isRecord)
      .find((activation) => activation.storefrontId === CAFE_STOREFRONT_ID);
    return {
      profiles,
      live: profiles.find(
        (profile) =>
          profile.checkoutProfileId === live?.checkoutProfileId &&
          profile.revision === live.checkoutProfileRevision,
      ),
    };
  };
  const profile = async (checkoutProfileId: string): Promise<Profile> => {
    const found = (await page(viewer)).profiles.find(
      (each) => each.checkoutProfileId === checkoutProfileId,
    );
    if (found === undefined) throw new Error("No such checkout profile");
    return found;
  };
  const buyer = new CommerceStorefrontClient({
    baseUrl: "http://commerce.test",
    fetch: env.COMMERCE.fetch.bind(env.COMMERCE),
  });
  const visitorProfile = async (): Promise<string> =>
    (
      await required(
        buyer.createSession(MERCHANT_ID, CAFE_STOREFRONT_ID, {
          schemaVersion: "commerce.create-buyer-session.v1",
          buyer: { kind: "guest" },
        }),
      )
    ).checkoutProfile.checkoutProfileId;
  let carts = 0;
  // The payment methods that a buyer of that many pieces gets, or null when
  // the checkout does not take the order.
  const buyerCheckout = async (quantity: number): Promise<unknown> => {
    carts += 1;
    const session = await required(
      buyer.createSession(MERCHANT_ID, CAFE_STOREFRONT_ID, {
        schemaVersion: "commerce.create-buyer-session.v1",
        buyer: { kind: "guest" },
      }),
    );
    const cart = await buyer.createCart(
      MERCHANT_ID,
      CAFE_STOREFRONT_ID,
      session.token,
      {
        schemaVersion: "commerce.create-buyer-cart.v1",
        idempotencyKey: `cart-profile-${String(carts)}`,
        lines: [
          {
            kind: "menu",
            menuId: "menu_cafe_main",
            menuEntryId: "item_cookie",
            modifierOptionIds: [],
            quantity,
          },
        ],
      },
    );
    if (!cart.ok) return null;
    const day = new Date(Date.now() + 3 * 86_400_000);
    day.setUTCHours(2, 0, 0, 0);
    const checkout = await buyer.createPickupCheckout(
      MERCHANT_ID,
      CAFE_STOREFRONT_ID,
      session.token,
      {
        schemaVersion: "commerce.create-buyer-pickup-checkout.v1",
        idempotencyKey: `checkout-profile-${String(carts)}`,
        cartId: cart.value.cartId,
        cartRevision: cart.value.revision,
        buyer: {
          kind: "guest",
          contact: { kind: "email", email: "profile-buyer@example.test" },
        },
        pickupAt: day.toISOString(),
      },
    );
    if (!checkout.ok) return null;
    const read = await required(
      buyer.readCheckout(
        MERCHANT_ID,
        CAFE_STOREFRONT_ID,
        checkout.value.checkoutId,
        session.token,
      ),
    );
    return read.paymentMethods;
  };
  const change = (person: Member, operation: string, input: unknown) =>
    operate(fixture, person, `checkout_profile.${operation}`, input);

  const { live } = await page(owner);
  if (live === undefined) throw new Error("The demo shop has no live checkout");
  const methodsBefore = await buyerCheckout(3);
  expect(methodsBefore).not.toBeNull();

  // A person without the role of an admin changes nothing.
  for (const person of [staff, viewer]) {
    const refusals = [
      await change(person, "create", {
        checkoutProfileId: null,
        name: NAME,
        sourceCheckoutProfileId: live.checkoutProfileId,
        design: null,
      }),
      await change(person, "publish", {
        checkoutProfileId: live.checkoutProfileId,
        expectedRevision: null,
      }),
      await change(person, "activate", {
        storefrontId: CAFE_STOREFRONT_ID,
        checkoutProfileId: live.checkoutProfileId,
        checkoutProfileRevision: null,
      }),
      await change(person, "retire", {
        checkoutProfileId: live.checkoutProfileId,
        expectedRevision: null,
      }),
    ];
    for (const refusal of refusals)
      expect(refusal.body).toMatchObject({
        error: "organisation_role_insufficient",
      });
  }
  const profilesBefore = (await page(owner)).profiles.length;

  // 1. The agent reads the profiles, and makes a draft on one card.
  scripts.LOOK = {
    tool: "checkout_profiles_read",
    args: { checkoutProfileId: live.checkoutProfileId },
  };
  await chatThrough(fixture, owner, "GETREADY");
  await chatDirect(fixture, owner, "LOOK");
  expect(toolValue(journey.outputs.LOOK ?? "")).toMatchObject({
    profiles: expect.arrayContaining([
      {
        checkoutProfileId: live.checkoutProfileId,
        name: live.name,
        revision: live.revision,
        state: "published",
        live: true,
      },
    ]),
    profile: {
      checkoutProfileId: live.checkoutProfileId,
      cartLimits: {
        maximumTotalQuantity: live.cart.maximumTotalQuantity,
      },
    },
  });
  scripts.DRAFT = {
    tool: "checkout_profile_create",
    args: {
      checkoutProfileId: null,
      name: NAME,
      sourceCheckoutProfileId: live.checkoutProfileId,
      design: null,
    },
    ask: { capabilityIds: [CAPABILITY], entityTypeReads: [] },
  };
  const draftChat = await chatThrough(
    fixture,
    owner,
    "DRAFT",
    "Change the checkout profiles of the shop",
  );
  expect(toolValue(journey.outputs.DRAFT ?? "")).toMatchObject({
    kind: "operation_staged",
    operation: "checkout_profile.create",
  });
  const [draftCard] = await waitingOperations(fixture, owner);
  expect(draftCard).toMatchObject({
    operation: "checkout_profile.create",
    level: 2,
    facts: [
      { label: { en: "Name" }, after: NAME, written: true },
      { label: { en: "Copy of" }, after: live.name, written: true },
    ],
  });
  expect(await waitingOperations(fixture, admin)).toEqual([]);
  expect((await page(owner)).profiles).toHaveLength(profilesBefore);
  const made = await allowWaitingOperation(fixture, owner, draftChat);
  expect(made.status, JSON.stringify(made.body)).toBe(200);
  expect(made.body).toMatchObject({ outcome: { revision: 1, created: true } });
  const draftId = (await page(owner)).profiles.find(
    (each) => each.name === NAME,
  )?.checkoutProfileId;
  if (draftId === undefined) throw new Error("The draft is not on the page");
  expect(await profile(draftId)).toMatchObject({
    state: "draft",
    revision: 1,
    cart: live.cart,
  });

  // 2. Three changes in one call. The chat is private and the draft is a
  //    record of each member, so the person allows one card with each value.
  const editArgs = {
    checkoutProfileId: draftId,
    expectedRevision: null,
    changes: CHANGES,
  };
  scripts.EDIT = { tool: "checkout_profile_edit", args: editArgs };
  const editChat = await chatDirect(fixture, owner, "EDIT");
  expect(toolValue(journey.outputs.EDIT ?? "")).toMatchObject({
    kind: "operation_staged",
    operation: "checkout_profile.edit",
  });
  const [editCard, ...otherCards] = await waitingOperations(fixture, owner);
  expect(otherCards).toEqual([]);
  expect(editCard).toMatchObject({
    operation: "checkout_profile.edit",
    level: 1,
    facts: [
      { label: { en: "Checkout profile" }, after: NAME, written: true },
      {
        label: { en: "Cart limits" },
        after: { en: "1 to 2 lines, 2 pieces at most" },
      },
      { label: { en: "Payment methods" }, after: "card, konbini" },
      {
        label: { en: "Design" },
        after:
          "Accent colour: shop's own → #a23b2a · Discount code field: off → on",
      },
    ],
  });
  expect(await profile(draftId)).toMatchObject({ revision: 1 });
  const edited = await allowWaitingOperation(fixture, owner, editChat);
  expect(edited.status, JSON.stringify(edited.body)).toBe(200);
  expect(edited.body).toMatchObject({
    outcome: { revision: 2, replacedRevision: 1, changed: true },
  });
  const afterEdit = await profile(draftId);
  expect(afterEdit).toMatchObject({
    revision: 2,
    cart: { maximumLines: 2, maximumTotalQuantity: 2 },
    design: { discountCode: true, accentColor: "#a23b2a" },
  });
  expect(await buyerCheckout(3)).toEqual(methodsBefore);

  // 3. "Undo that" names the call and no text, so it runs at once and gives
  //    the draft of revision 1 back. A later change of a person stops an undo.
  const undoArgs = {
    checkoutProfileId: draftId,
    revision: 2,
    replacedRevision: 1,
  };
  scripts.UNDO = { tool: "checkout_profile_edit_undo", args: undoArgs };
  await chatDirect(fixture, owner, "UNDO");
  expect(toolValue(journey.outputs.UNDO ?? "")).toMatchObject({
    kind: "operation_done",
    outcome: { revision: 3, replacedRevision: 2, changed: true },
    undo: {
      tool: "checkout_profile_edit_undo",
      input: { checkoutProfileId: draftId, revision: 3, replacedRevision: 2 },
    },
  });
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  expect(await profile(draftId)).toMatchObject({
    revision: 3,
    cart: live.cart,
    design: live.design,
  });
  expect((await change(owner, "edit_undo", undoArgs)).body).toMatchObject({
    outcome: { revision: 3, changed: false },
  });
  const renamed = await change(owner, "edit", {
    checkoutProfileId: draftId,
    expectedRevision: 3,
    changes: [{ field: "support_contact", value: "weekend@example.test" }],
  });
  expect(renamed.body).toMatchObject({ outcome: { revision: 4 } });
  const staleUndo = await change(owner, "edit_undo", {
    checkoutProfileId: draftId,
    revision: 3,
    replacedRevision: 2,
  });
  expect(staleUndo).toMatchObject({
    status: 409,
    body: { error: "checkout_profile_conflict", detail: { revision: 4 } },
  });
  const staleEdit = await change(owner, "edit", {
    ...editArgs,
    expectedRevision: 3,
  });
  expect(staleEdit).toMatchObject({
    status: 409,
    body: { error: "checkout_profile_conflict", detail: { revision: 4 } },
  });
  // The agent names fields. The whole configuration is the form of the page.
  scripts.WHOLE = {
    tool: "checkout_profile_edit",
    args: {
      checkoutProfileId: draftId,
      expectedRevision: null,
      changes: [{ field: "configuration", name: NAME, configuration: {} }],
    },
  };
  await chatDirect(fixture, owner, "WHOLE");
  expect(journey.outputs.WHOLE).toContain(
    "The checkout profile cannot take these values. Nothing changed.",
  );
  expect(journey.outputs.WHOLE).not.toContain("operation_staged");
  expect(await profile(draftId)).toMatchObject({ revision: 4 });
  const limited = await change(owner, "edit", editArgs);
  expect(limited.body).toMatchObject({
    outcome: { revision: 5, replacedRevision: 4, changed: true },
  });
  expect((await change(owner, "edit", editArgs)).body).toMatchObject({
    outcome: { revision: 5, changed: false },
  });

  // 4. The publication waits for an owner or an admin.
  scripts.PUBLISH = {
    tool: "checkout_profile_publish",
    args: { checkoutProfileId: draftId, expectedRevision: null },
  };
  const publishChat = await chatDirect(fixture, owner, "PUBLISH");
  expect(toolValue(journey.outputs.PUBLISH ?? "")).toMatchObject({
    kind: "operation_staged",
    operation: "checkout_profile.publish",
    facts: [
      { label: "Checkout profile" },
      { label: "State", before: "draft", after: "published" },
      { label: "Payment methods" },
    ],
  });
  expect(await waitingOperations(fixture, staff)).toEqual([]);
  const [publishCard] = await waitingOperations(fixture, admin);
  if (publishCard === undefined) throw new Error("No card of the publication");
  expect(publishCard).toMatchObject({ level: 3 });
  expect(
    (await decideOperation(fixture, staff, publishCard, "allow")).status,
  ).not.toBe(200);
  expect(await profile(draftId)).toMatchObject({ state: "draft" });
  const published = await decideOperation(fixture, admin, publishCard, "allow");
  expect(published.status, JSON.stringify(published.body)).toBe(200);
  expect(published.body).toMatchObject({
    outcome: { checkoutProfileId: draftId, revision: 5, changed: true },
  });
  await agentKnowsTheEnd(owner, publishChat);
  expect(await profile(draftId)).toMatchObject({ state: "published" });
  // A published profile is not live: the buyer still gets the old limit.
  expect(await buyerCheckout(3)).toEqual(methodsBefore);
  expect((await change(owner, "edit", editArgs)).body).toMatchObject({
    error: "checkout_profile_not_draft",
  });

  // 5. The activation waits too. Then a buyer gets the new limit.
  scripts.ACTIVATE = {
    tool: "checkout_profile_activate",
    args: {
      storefrontId: CAFE_STOREFRONT_ID,
      checkoutProfileId: draftId,
      checkoutProfileRevision: null,
    },
  };
  const activateChat = await chatDirect(fixture, owner, "ACTIVATE");
  const [activateCard] = await waitingOperations(fixture, owner);
  if (activateCard === undefined) throw new Error("No card of the activation");
  expect(activateCard).toMatchObject({
    operation: "checkout_profile.activate",
    level: 3,
    facts: [
      { label: { en: "Storefront" }, after: CAFE_STOREFRONT_ID },
      {
        label: { en: "Checkout profile" },
        before: live.name,
        after: NAME,
        written: true,
      },
      { label: { en: "Payment methods" } },
    ],
  });
  expect((await page(owner)).live).toMatchObject({
    checkoutProfileId: live.checkoutProfileId,
  });
  const activated = await decideOperation(
    fixture,
    owner,
    activateCard,
    "allow",
  );
  expect(activated.status, JSON.stringify(activated.body)).toBe(200);
  expect(activated.body).toMatchObject({
    outcome: {
      storefrontId: CAFE_STOREFRONT_ID,
      checkoutProfileId: draftId,
      replacedCheckoutProfileId: live.checkoutProfileId,
      replacedRevision: live.revision,
      changed: true,
    },
  });
  await agentKnowsTheEnd(owner, activateChat);
  expect((await page(owner)).live).toMatchObject({
    checkoutProfileId: draftId,
    revision: 5,
    cart: { maximumLines: 2, maximumTotalQuantity: 2 },
  });
  // A new visitor gets the live profile from a snapshot of two seconds.
  await expect.poll(visitorProfile, { timeout: 20_000 }).toBe(draftId);
  const buyerAfter = {
    threePieces: await buyerCheckout(3),
    twoPieces: await buyerCheckout(2),
  };
  expect(buyerAfter).toEqual({
    threePieces: null,
    twoPieces: ["card", "konbini"],
  });

  // 6. A live profile does not retire. The profile of before comes back with
  //    one press, and then the new one retires.
  const liveRetire = await change(owner, "retire", {
    checkoutProfileId: draftId,
    expectedRevision: null,
  });
  expect(liveRetire).toMatchObject({
    status: 409,
    body: {
      error: "checkout_profile_active",
      detail: { storefrontId: CAFE_STOREFRONT_ID },
    },
  });
  const back = await change(owner, "activate", {
    storefrontId: CAFE_STOREFRONT_ID,
    checkoutProfileId: live.checkoutProfileId,
    checkoutProfileRevision: live.revision,
  });
  expect(back.body).toMatchObject({
    outcome: { replacedCheckoutProfileId: draftId, changed: true },
  });
  await expect
    .poll(visitorProfile, { timeout: 20_000 })
    .toBe(live.checkoutProfileId);
  expect(await buyerCheckout(3)).toEqual(methodsBefore);
  const retired = await change(owner, "retire", {
    checkoutProfileId: draftId,
    expectedRevision: 5,
  });
  expect(retired.body).toMatchObject({ outcome: { changed: true } });
  expect(await profile(draftId)).toMatchObject({ state: "retired" });
  expect(
    (
      await change(owner, "activate", {
        storefrontId: CAFE_STOREFRONT_ID,
        checkoutProfileId: draftId,
        checkoutProfileRevision: null,
      })
    ).body,
  ).toMatchObject({ error: "checkout_profile_not_published" });

  const lines = {
    page: await activityCounts(fixture, "page"),
    agent: await activityCounts(fixture, "agent"),
  };
  expect(lines.agent).toEqual(
    expect.arrayContaining([
      { operation: "checkout_profile.activate", status: "done", n: 1 },
      { operation: "checkout_profile.create", status: "done", n: 1 },
      { operation: "checkout_profile.edit", status: "done", n: 1 },
      { operation: "checkout_profile.edit_undo", status: "done", n: 1 },
      { operation: "checkout_profile.publish", status: "done", n: 1 },
    ]),
  );
  expect(lines.page).toEqual(
    expect.arrayContaining([
      { operation: "checkout_profile.activate", status: "done", n: 1 },
      { operation: "checkout_profile.edit", status: "done", n: 3 },
      { operation: "checkout_profile.edit_undo", status: "done", n: 1 },
      { operation: "checkout_profile.retire", status: "done", n: 1 },
    ]),
  );

  const artifact = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/operations/checkout-profile-operations.json",
    {
      method: "PUT",
      body: JSON.stringify(
        {
          live,
          draft: { afterEdit },
          cards: {
            draft: draftCard,
            edit: editCard,
            publish: publishCard,
            activate: activateCard,
          },
          edit: edited.body,
          staleUndo: staleUndo.body,
          staleEdit: staleEdit.body,
          published: published.body,
          activated: activated.body,
          buyerAfter,
          liveRetire: liveRetire.body,
          retired: retired.body,
          lines,
        },
        null,
        2,
      ),
    },
  );
  expect(artifact.status).toBe(200);
}
