// Plan 81 slice 4: an agent edits the shared menu draft in the room that
// people use, and asks for its publication with the operation
// `cafe_menu.publish` (FND-12). Nothing goes live before an owner or an admin
// allows the card, which names what goes on the menu. A request for a stale
// draft revision and one with an item that the café cannot sell are refused
// in words that the agent can act on, and no card waits for them. A card is
// for one revision of the draft: a draft that changed after the request is
// not published, and the agent asks again. When the shop published a menu
// after the card was made, the card shows the new values, and the person
// answers again. A publication of the agent keeps the serving hours that a
// person set.
import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { http, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";
import { enableCapability, mutationHeaders } from "./access-route-support";
import { readMenuDraftAs } from "./cafe-menu-journey-support";
import {
  menuDraftEditArgs,
  menuDraftReadCall,
  toolOutput,
} from "./menu-board-journey-support";
import { network } from "./network";
import { decideOperation, waitingOperations } from "./operation-support";
import { givePortalHandles } from "./permission-request-support";
import {
  LISTING_OUTCOME_REPLY,
  MERCHANT,
  installEffectAuthority,
  providerClient,
  sendListingMessage,
  answeringApprovalFollowUps,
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

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}`;
const MENU_ID = "menu_cafe_main";
const SECTION = "section_main";
const LATER_THREAD = "1710000200.000100";

const SERVING_HOURS = {
  timeZone: "UTC",
  slots: [
    {
      days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      startsAt: "00:00",
      endsAt: "23:59",
    },
  ],
};

type Script = {
  cookieId: string;
  latteId: string;
  cookieItemId: string;
  notSoldItemId: string;
  draftRevision: number;
};

it("publishes an agent's menu only after an owner allows the card of that draft revision", async ({
  task,
}) => {
  const fixture = await installSlackActorFixture();
  const slack = slackSimulator();
  const requests: Record<string, unknown>[] = [];
  const script: Script = {
    cookieId: "",
    latteId: "",
    cookieItemId: "",
    notSoldItemId: "",
    draftRevision: 0,
  };
  network.use(
    slack.handler,
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      answeringApprovalFollowUps(respond.bind(null, requests, script)),
    ),
  );
  const session = await installEffectAuthority(
    fixture.selectedIntegrationAccountId,
    "plugin",
  );
  await givePortalHandles(ORGANISATION_ID);
  await discoverSlackChannel("public_channel", Date.now() - 60_000);
  // An edit answers with its record, so the agent also reads the draft.
  for (const capabilityId of [
    "commerce.menu_draft.read",
    "commerce.menu_draft.edit",
  ] as const) {
    await enableCapability(ORGANISATION_ID, session, capabilityId);
    await createRequiredGrant({
      grantId: `grant_pi_${capabilityId.replaceAll(".", "_")}`,
      subject: { kind: "organisation_role", role: "owner" },
      target: {
        kind: "platform_capability",
        capabilityId,
        capabilityVersion: 1,
      },
      now: Date.now(),
    });
  }
  const shop = await providerClient().provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: ORGANISATION_ID,
    merchantId: MERCHANT,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  if (!shop.ok) throw new Error(JSON.stringify(shop.error));
  script.cookieId = productNamed(shop.value, "Taro Milk Tea");
  script.latteId = productNamed(shop.value, "Ginger Milk Tea");
  Object.assign(task.meta, {
    piSdkEvidence: {
      scenario: "cafe-menu-publication",
      requests,
      delivered: slack.messages,
    },
  });
  const liveBefore = await liveMenu();
  const organisation = { organisationId: ORGANISATION_ID };
  const person = { session };
  const cards = () => waitingOperations(organisation, person);

  // Turn 1: the agent edits the draft. Two requests are refused in words it
  // can act on, and no card waits for them. The third waits for the owner.
  await sendListingMessage(
    "app_mention",
    "EvPiMenuFirst",
    ROOT_TS,
    "<@U0PANTRY> Call the menu Autumn menu, put the sesame cookie on it and set it up to publish.",
  );
  await expect
    .poll(delivered.bind(null, slack), { timeout: 30_000 })
    .toContain("PI_MENU_AWAITING_APPROVAL");
  const draft = await readMenuDraftAs(BASE, session);
  expect(draft.draft.title).toBe("Autumn menu");
  expect(draft.draft.items.map((item) => item.displayName)).toEqual([
    "Sesame cookie",
  ]);
  expect(await liveMenu()).toEqual(liveBefore);

  // The card names what the publication puts on the menu. The name of an
  // item is text of a person, so the card in the thread shows no name.
  const [first, ...others] = await cards();
  expect(others).toEqual([]);
  expect(first).toMatchObject({
    operation: "cafe_menu.publish",
    level: 3,
    facts: [
      { label: { en: "Items on the menu" }, before: "0", after: "1" },
      {
        label: { en: "New on the menu" },
        after: "Sesame cookie",
        written: true,
      },
    ],
  });
  if (first === undefined) throw new Error("No card of the publication");
  const inThread = slack.messages.find((message) =>
    message.blocks?.includes("Publish the café menu"),
  );
  if (inThread === undefined) throw new Error("No card in the thread");
  expect(inThread.blocks).toContain("Items on the menu");
  expect(inThread.blocks).not.toContain("Sesame cookie");

  // Turn 2: a later draft edit from another thread, while the card waits.
  await sendListingMessage(
    "app_mention",
    "EvPiMenuLater",
    LATER_THREAD,
    "<@U0PANTRY> Add the ginger milk tea to the menu too.",
    LATER_THREAD,
  );
  await expect
    .poll(delivered.bind(null, slack), { timeout: 20_000 })
    .toContain("PI_MENU_LATTE_IN_DRAFT");
  expect(
    (await readMenuDraftAs(BASE, session)).draft.items.map(
      (item) => item.displayName,
    ),
  ).toEqual(["Sesame cookie", "Hojicha latte"]);

  // The owner allows the first card. It is for the draft that the agent
  // read, and the draft changed: nothing goes live.
  const late = await decideOperation(organisation, person, first, "allow");
  expect(late.status, JSON.stringify(late.body)).toBe(409);
  expect(late.body).toMatchObject({ error: "menu_draft_changed" });
  expect(await liveMenu()).toEqual(liveBefore);
  expect(await cards()).toEqual([]);

  // Turn 3: the agent asks for the newer draft, and the owner allows its
  // card. The menu that buyers see is that draft.
  await sendListingMessage(
    "message",
    "EvPiMenuSecond",
    "1710000300.000100",
    "Set up the ginger milk tea for publishing as well.",
    LATER_THREAD,
  );
  await expect
    .poll(delivered.bind(null, slack), { timeout: 20_000 })
    .toContain("PI_MENU_SECOND_WAITING");
  const [second] = await cards();
  if (second === undefined) throw new Error("No card of the second request");
  expect(second.id).not.toBe(first.id);
  const allowed = await decideOperation(organisation, person, second, "allow");
  expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  expect(allowed.body).toMatchObject({
    outcome: { menuId: MENU_ID, entries: 2 },
  });
  const live = await liveMenu();
  if (live === undefined) throw new Error("The menu did not go live");
  expect(live.name).toBe("Autumn menu");
  expect(live.entries.map((entry) => entry.menuEntryId)).toContain(
    script.cookieItemId,
  );
  expect(live.entries).toHaveLength(2);
  // A second answer to the same card changes nothing.
  const again = await decideOperation(organisation, person, second, "allow");
  expect(again.status).toBe(409);
  expect((await liveMenu())?.revision).toBe(live.revision);

  // Turn 4: the agent asks one more time. Before the owner answers the card,
  // the owner publishes from the Menu Designer page with serving hours. The
  // card still shows the menu that its publication makes, so the answer of
  // the owner publishes the draft again. The serving hours of the owner stay.
  await sendListingMessage(
    "message",
    "EvPiMenuThird",
    "1710000400.000100",
    "Set the menu up to publish again.",
    LATER_THREAD,
  );
  await expect
    .poll(delivered.bind(null, slack), { timeout: 20_000 })
    .toContain("PI_MENU_THIRD_WAITING");
  const [third] = await cards();
  if (third === undefined) throw new Error("No card of the third request");
  expect(third).toMatchObject({
    facts: [{ label: { en: "Items on the menu" }, before: "2", after: "2" }],
  });
  const byPerson = await exports.default.fetch(
    `${BASE}/operations/cafe_menu.publish`,
    {
      method: "POST",
      headers: mutationHeaders(session),
      body: JSON.stringify({
        input: {
          documentRevision: (await readMenuDraftAs(BASE, session)).revision,
          hours: { kind: "schedule", ...SERVING_HOURS },
        },
      }),
    },
  );
  expect(byPerson.status, await byPerson.clone().text()).toBe(200);
  const afterPerson = await liveMenu();
  expect(afterPerson?.revision).toBe(live.revision + 1);
  expect(afterPerson?.validity).toEqual({ kind: "schedule", ...SERVING_HOURS });
  const byAgent = await decideOperation(organisation, person, third, "allow");
  expect(byAgent.status, JSON.stringify(byAgent.body)).toBe(200);
  const afterAgent = await liveMenu();
  expect(afterAgent?.revision).toBe(live.revision + 2);
  expect(afterAgent?.validity).toEqual({ kind: "schedule", ...SERVING_HOURS });
}, 120_000);

// A private channel is private content (Plan 27C): the edit asks the person
// on one card, and the shared menu stays as it is until the person allows it.
it("asks a person on one card before content of a private channel enters the shared menu", async () => {
  const fixture = await installSlackActorFixture();
  const slack = slackSimulator();
  const outputs: string[] = [];
  network.use(
    slack.handler,
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      answeringApprovalFollowUps(respondPrivate.bind(null, outputs)),
    ),
  );
  const session = await installEffectAuthority(
    fixture.selectedIntegrationAccountId,
    "plugin",
  );
  await givePortalHandles(ORGANISATION_ID);
  await enableCapability(ORGANISATION_ID, session, "commerce.menu_draft.edit");
  await createRequiredGrant({
    grantId: "grant_pi_menu_edit",
    subject: { kind: "organisation_role", role: "owner" },
    target: {
      kind: "platform_capability",
      capabilityId: "commerce.menu_draft.edit",
      capabilityVersion: 1,
    },
    now: Date.now(),
  });
  await sendListingMessage(
    "app_mention",
    "EvPiMenuPrivate",
    ROOT_TS,
    "<@U0PANTRY> Call the menu Secret menu.",
  );
  await expect
    .poll(delivered.bind(null, slack), { timeout: 20_000 })
    .toContain("PI_MENU_ASKED");
  expect(outputs.join("\n")).toContain("operation_staged");
  const draftText = async (): Promise<string> => {
    const response = await exports.default.fetch(
      `${BASE}/collaboration/menu-draft`,
      { headers: mutationHeaders(session) },
    );
    return response.text();
  };
  // No edit ran, so the Organisation still has no draft to read.
  expect(await draftText()).not.toContain("Secret menu");
  // The person allows the one card, and the server runs the edit. Nobody
  // asks the agent again.
  const shop = { organisationId: ORGANISATION_ID };
  const [card, ...others] = await waitingOperations(shop, { session });
  expect(others).toEqual([]);
  expect(card).toMatchObject({
    operation: "menu_draft.edit",
    facts: [
      { label: { en: "Change" }, after: { en: "Rename the menu" } },
      { label: { en: "Title" }, after: "Secret menu", written: true },
    ],
  });
  if (card === undefined) throw new Error("No card waits");
  const answered = slack.messages.length;
  const allowed = await decideOperation(shop, { session }, card, "allow");
  expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  expect(allowed.body).toMatchObject({ outcome: { changed: true } });
  expect(await draftText()).toContain("Secret menu");
  expect(await waitingOperations(shop, { session })).toEqual([]);
  // The agent learns the end of the card and answers in the thread.
  await expect
    .poll(() => slack.messages.at(-1)?.text, { timeout: 20_000 })
    .toContain(LISTING_OUTCOME_REPLY);
  expect(slack.messages).toHaveLength(answered + 1);
}, 60_000);

async function respondPrivate(
  outputs: string[],
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid menu model request");
  const last = toolOutput(body);
  outputs.push(last);
  switch (outputs.length) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: "menu_draft_edit", limit: 1 },
        "pi_menu_private_discover",
      );
    case 2:
      return openRouterToolCall(
        "menu_draft_edit",
        menuDraftEditArgs({ kind: "rename_menu", title: "Secret menu" }),
        "pi_menu_private_edit",
      );
    default:
      return openRouterText("PI_MENU_ASKED", "pi_menu_private_asked");
  }
}

function productNamed(
  shop: Readonly<{
    resources: Readonly<{
      products: readonly Readonly<{ id: string; title: string }>[];
    }>;
  }>,
  title: string,
): string {
  const product = shop.resources.products.find(
    (candidate) => candidate.title === title,
  );
  if (product === undefined) throw new Error(`No product ${title}`);
  return product.id;
}

function delivered(slack: ReturnType<typeof slackSimulator>): string {
  return slack.messages.map((message) => message.text).join("\n");
}

async function liveMenu() {
  const stock = await providerClient().readStockSnapshot(MERCHANT);
  if (!stock.ok) throw new Error(JSON.stringify(stock.error));
  return stock.value.foodService.resources.menus.find(
    (menu) => menu.menuId === MENU_ID,
  );
}

function revisionIn(toolText: string): number {
  const match = toolText.match(/"revision":(\d+)/u);
  if (match?.[1] === undefined) throw new Error(`No revision in ${toolText}`);
  return Number(match[1]);
}

function itemIdNamed(toolText: string, displayName: string): string {
  const parsed: unknown = JSON.parse(toolText);
  const items =
    isRecord(parsed) && isRecord(parsed.draft) && Array.isArray(parsed.draft.items)
      ? (parsed.draft.items as unknown[])
      : [];
  for (const item of items) {
    if (
      isRecord(item) &&
      item.displayName === displayName &&
      typeof item.id === "string"
    )
      return item.id;
  }
  throw new Error(`No item ${displayName} in ${toolText}`);
}

/** The agent asks for the publication of one revision of the draft. */
function publishCall(documentRevision: number, callId: string): Response {
  return openRouterToolCall(
    "cafe_menu_publish",
    { documentRevision, hours: { kind: "keep" } },
    callId,
  );
}

async function respond(
  requests: Record<string, unknown>[],
  script: Script,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid menu model request");
  requests.push(body);
  const step = requests.length;
  const last = toolOutput(body);
  switch (step) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        {
          query: "menu_draft_edit menu_draft_read cafe_menu_publish",
          limit: 3,
        },
        "pi_menu_discover",
      );
    case 2:
      return openRouterToolCall(
        "menu_draft_edit",
        menuDraftEditArgs({ kind: "rename_menu", title: "Autumn menu" }),
        "pi_menu_rename",
      );
    case 3:
      return openRouterToolCall(
        "menu_draft_edit",
        menuDraftEditArgs({
          kind: "add_item",
          productId: script.cookieId,
          title: "Sesame cookie",
          description: "Baked this morning.",
          sectionId: SECTION,
        }),
        "pi_menu_add_cookie",
      );
    case 4:
      return openRouterToolCall(
        "menu_draft_edit",
        menuDraftEditArgs({
          kind: "add_item",
          productId: "product_not_sold_here",
          title: "Not sold here",
          description: "",
          sectionId: SECTION,
        }),
        "pi_menu_add_not_sold",
      );
    // An edit answers with its record. The read gives the two new items.
    case 5:
      return menuDraftReadCall("pi_menu_read");
    case 6:
      script.cookieItemId = itemIdNamed(last, "Sesame cookie");
      script.notSoldItemId = itemIdNamed(last, "Not sold here");
      // One revision behind what the read returned.
      return publishCall(revisionIn(last) - 1, "pi_menu_propose_stale");
    case 7: {
      expect(last).toContain("The menu draft changed after it was read");
      const current = last.match(/"documentRevision":(\d+)/u)?.[1];
      return publishCall(Number(current), "pi_menu_propose_not_sold");
    }
    case 8:
      expect(last).toContain("The café cannot sell some items of the draft");
      expect(last).toContain("Not sold here");
      return openRouterToolCall(
        "menu_draft_edit",
        menuDraftEditArgs({ kind: "remove_item", itemId: script.notSoldItemId }),
        "pi_menu_remove",
      );
    case 9:
      return publishCall(revisionIn(last), "pi_menu_propose");
    case 10:
      expect(last).toContain("operation_staged");
      expect(last).toContain("a person with the admin role or higher");
      return openRouterText("PI_MENU_AWAITING_APPROVAL", "pi_menu_waiting");
    case 11:
      // The later thread is a new Session, with its own discovery.
      return openRouterToolCall(
        "tool_search",
        { query: "menu_draft_edit cafe_menu_publish", limit: 2 },
        "pi_menu_discover_later",
      );
    case 12:
      return openRouterToolCall(
        "menu_draft_edit",
        menuDraftEditArgs({
          kind: "add_item",
          productId: script.latteId,
          title: "Hojicha latte",
          description: "",
          sectionId: SECTION,
        }),
        "pi_menu_add_latte",
      );
    case 13:
      return openRouterText("PI_MENU_LATTE_IN_DRAFT", "pi_menu_later");
    case 14:
      script.draftRevision = revisionIn(last);
      return publishCall(script.draftRevision, "pi_menu_propose_second");
    case 15:
      expect(last).toContain("operation_staged");
      return openRouterText("PI_MENU_SECOND_WAITING", "pi_menu_second");
    case 16:
      return publishCall(script.draftRevision, "pi_menu_propose_third");
    case 17:
      expect(last).toContain("operation_staged");
      return openRouterText("PI_MENU_THIRD_WAITING", "pi_menu_third");
    default:
      throw new Error(`Unexpected menu model request ${step}`);
  }
}
