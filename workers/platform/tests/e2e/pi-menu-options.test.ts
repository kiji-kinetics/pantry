// Plan 108 phase 2: options for menu items. The owner's café menu is in
// Japanese with English. In the Menu items sheet the owner adds the option
// group ミルクの種類 with オーツミルク +¥100 and 豆乳 +¥80 and links it to
// the milk tea. Sous Chef translates the names in one call and asks for the
// publication. Its card names the new option prices, and the owner allows it. An
// English guest reads "Oat milk" and orders the milk tea with it, and the
// kitchen screen shows オーツミルク. The owner raises oat milk to ¥120: the
// publication answer names "¥100 → ¥120", and the next order costs ¥20 more
// before tax, while the first order keeps its price.
import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { http, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";
import { localizeBuyerMenu } from "@kiji-kinetics/commerce-client";
import { parseOrderQueueEntries } from "@kiji-kinetics/control-api";
import { MenuDraftDoc } from "@kiji-kinetics/menu-draft-crdt";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  priceChangeText,
} from "@kiji-kinetics/area-cafe-contract/server/menu-options";
import { enableCapability, mutationHeaders } from "./access-route-support";
import {
  catalogSnapshotExpires,
  guestCafeMenu,
  publicationPriceChanges,
  publishMenuDraftAs,
  readMenuDraftAs,
  submitMenuDraft,
  syncMenuDraft,
} from "./cafe-menu-journey-support";
import { placePickupOrder } from "./cafe-order-support";
import { closeSocket, openSocket } from "./hibernatable-socket-support";
import { toolOutput } from "./menu-board-journey-support";
import { network } from "./network";
import { decideOperation, waitingOperations } from "./operation-support";
import { givePortalHandles } from "./permission-request-support";
import {
  answeringApprovalFollowUps,
  MERCHANT,
  installEffectAuthority,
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

declare module "vitest" {
  interface TaskMeta {
    menuOptions?: Record<string, unknown>;
  }
}

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}`;
const MENU_ID = "menu_cafe_main";
const SECTION = "section_main";
const TEA = "item_taro_tea";
const GROUP = "option_group_milk_kind";
const OAT = "option_oat";
const SOY = "option_soy";
const BUYER_EMAIL = "buyer-private@example.test";

it(
  "lets the owner and Sous Chef make, translate and publish options, and charges the next guest the raised price",
  async ({ task }) => {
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
    const session = await installEffectAuthority(
      fixture.selectedIntegrationAccountId,
      "plugin",
    );
    await givePortalHandles(ORGANISATION_ID);
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    for (const capabilityId of [
      "commerce.menu_draft.read",
      "commerce.menu_draft.edit",
    ]) {
      await enableCapability(ORGANISATION_ID, session, capabilityId);
      await createRequiredGrant({
        grantId: `grant_pi_menu_options_${capabilityId.replaceAll(".", "_")}`,
        subject: { kind: "organisation_role", role: "owner" },
        target: {
          kind: "platform_capability",
          capabilityId,
          capabilityVersion: 1,
        },
        now: Date.now(),
      });
    }
    const admin = providerClient();
    const shop = await admin.provisionDemo({
      schemaVersion: "commerce.provision-demo.v2",
      externalReference: ORGANISATION_ID,
      merchantId: MERCHANT,
      profile: "cafe_patisserie",
      createdAt: new Date().toISOString(),
    });
    if (!shop.ok) throw new Error(JSON.stringify(shop.error));
    const tea = shop.value.resources.products.find(
      (product) => product.title === "Taro Milk Tea",
    );
    if (tea === undefined) throw new Error("No milk tea");

    // 1. The owner writes the menu in Japanese with English, and adds the
    //    milk choice to the milk tea in the Menu items sheet.
    const socket = await openSocket(
      `${BASE}/collaboration/menu-draft/socket`,
      session,
    );
    const draft = MenuDraftDoc.createReplica();
    try {
      await syncMenuDraft(socket, draft);
      await submitMenuDraft(socket, "languages", draft.setLanguages("ja", ["en"]));
      await submitMenuDraft(
        socket,
        "tea",
        draft.addItem({
          id: TEA,
          productId: tea.id,
          displayName: "タロイモミルクティー",
          description: "",
          placement: { sectionId: SECTION, order: 0 },
        }),
      );
      await submitMenuDraft(
        socket,
        "group",
        draft.addOptionGroup({
          id: GROUP,
          name: "ミルクの種類",
          order: 0,
          minimum: 0,
          maximum: 1,
        }),
      );
      await submitMenuDraft(
        socket,
        "oat",
        draft.addOption(GROUP, { id: OAT, name: "オーツミルク", price: 100, order: 0 }),
      );
      await submitMenuDraft(
        socket,
        "soy",
        draft.addOption(GROUP, { id: SOY, name: "豆乳", price: 80, order: 1 }),
      );
      await submitMenuDraft(socket, "link", draft.setItemOptionGroups(TEA, [GROUP]));

      // 2. Sous Chef translates the names in one call and asks for the
      //    publication; its card names the new option prices.
      await sendListingMessage(
        "app_mention",
        "EvPiMenuOptions",
        ROOT_TS,
        "<@U0PANTRY> Translate the milk options into English and set the menu up to publish.",
      );
      await expect
        .poll(slack.visibleMessageCount, { timeout: 40_000 })
        .toBeGreaterThanOrEqual(1);
      await expect
        .poll(() => delivered(slack), { timeout: 20_000 })
        .toContain("PI_MENU_OPTIONS_WAITING");
      const translated = await readMenuDraftAs(BASE, session);
      const options = translated.draft.optionGroups?.[0]?.options ?? [];
      expect(
        options.map((option) => [option.name, option.translations?.en?.name]),
      ).toEqual([
        ["オーツミルク", { text: "Oat milk", sourceDigest: expect.any(String), by: "agent" }],
        ["豆乳", { text: "Soy milk", sourceDigest: expect.any(String), by: "agent" }],
      ]);

      // 3. The owner allows the card of that draft. Commerce has the group
      //    with its English names, and the menu pins its first revision.
      const shop = { organisationId: ORGANISATION_ID };
      const [card] = await waitingOperations(shop, { session });
      if (card === undefined) throw new Error("No card of the publication");
      expect(card).toMatchObject({ operation: "cafe_menu.publish", level: 3 });
      expect(card.facts).toContainEqual({
        label: { en: "Option prices", ja: "オプションの価格" },
        before: null,
        after: "オーツミルク: ¥100 (new); 豆乳: ¥80 (new)",
        written: true,
      });
      const allowed = await decideOperation(shop, { session }, card, "allow");
      expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
      await catalogSnapshotExpires();
      const english = drinkAsShown(localizeBuyerMenu(await guestCafeMenu(MERCHANT), "en"));
      expect(english).toEqual({
        group: "Milk",
        revision: 1,
        options: [
          { id: OAT, name: "Oat milk", price: 100 },
          { id: SOY, name: "Soy milk", price: 80 },
        ],
      });

      // 4. The English guest orders the milk tea with "Oat milk"; the
      //    kitchen screen shows the shop's own name.
      const oat = english.options.find((option) => option.name === "Oat milk");
      if (oat === undefined) throw new Error("The guest sees no oat milk");
      const first = await orderTea(oat.id, "options-first");
      expect(await kitchenModifiers(session, first.orderId)).toEqual([["オーツミルク"]]);

      // 5. The owner raises oat milk to ¥120 and publishes. The answer
      //    names the change, and Commerce has revision 2.
      await submitMenuDraft(socket, "raise", draft.editOption(GROUP, OAT, { price: 120 }));
      const raised = await readMenuDraftAs(BASE, session);
      const published = await publishMenuDraftAs(BASE, session, raised.revision);
      expect(published.status, JSON.stringify(published.body)).toBe(200);
      const changes = publicationPriceChanges(published.body, raised.draft);
      expect(changes.map(priceChangeText)).toEqual(["オーツミルク: ¥100 → ¥120"]);
      await catalogSnapshotExpires();
      const after = drinkAsShown(localizeBuyerMenu(await guestCafeMenu(MERCHANT), "en"));
      expect(after.revision).toBe(2);
      expect(after.options.find((option) => option.id === OAT)?.price).toBe(120);

      // 6. The next order costs ¥20 more before tax; the first keeps its price.
      const second = await orderTea(OAT, "options-second");
      const orders = await admin.readSnapshot(MERCHANT);
      if (!orders.ok) throw new Error(JSON.stringify(orders.error));
      const subtotal = (orderId: string): number => {
        const order = orders.value.resources.orders.find(
          (candidate) => candidate.id === orderId,
        );
        if (order === undefined) throw new Error(`No order ${orderId}`);
        return order.totals.subtotal.amountMinor;
      };
      expect(subtotal(second.orderId) - subtotal(first.orderId)).toBe(20);
      expect(await kitchenModifiers(session, second.orderId)).toEqual([["オーツミルク"]]);

      task.meta.menuOptions = {
        draftOptions: translated.draft.optionGroups,
        guestEnglish: english,
        guestAfterRaise: after,
        kitchen: await kitchenModifiers(session, first.orderId),
        publicationPriceChanges: changes.map(priceChangeText),
        subtotals: {
          first: subtotal(first.orderId),
          second: subtotal(second.orderId),
        },
        agentCalls: requests.length,
      };
    } finally {
      draft.destroy();
      await closeSocket(socket);
    }
  },
  180_000,
);

async function respond(
  requests: Record<string, unknown>[],
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid menu model request");
  requests.push(body);
  const last = toolOutput(body);
  switch (requests.length) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        {
          query: "menu_draft_read menu_translation_write cafe_menu_publish",
          limit: 3,
        },
        "pi_menu_options_discover",
      );
    case 2:
      return openRouterToolCall("menu_draft_read", {}, "pi_menu_options_read");
    case 3: {
      // The read gives the group, its options and their English state.
      const read: unknown = JSON.parse(last);
      if (!isRecord(read) || !isRecord(read.draft) || !Array.isArray(read.texts))
        throw new Error(`No options in ${last}`);
      expect(read.draft.optionGroups).toMatchObject([
        {
          id: GROUP,
          name: "ミルクの種類",
          options: [
            { id: OAT, name: "オーツミルク", price: 100 },
            { id: SOY, name: "豆乳", price: 80 },
          ],
        },
      ]);
      expect(read.texts).toContainEqual(
        expect.objectContaining({
          target: "option_name",
          id: `${GROUP}/${OAT}`,
          source: "オーツミルク",
          translations: { en: { text: null, state: "missing", by: null } },
        }),
      );
      return openRouterToolCall(
        "menu_translation_write",
        {
          translations: [
            { target: "option_group_name", id: GROUP, language: "en", text: "Milk" },
            { target: "option_name", id: `${GROUP}/${OAT}`, language: "en", text: "Oat milk" },
            { target: "option_name", id: `${GROUP}/${SOY}`, language: "en", text: "Soy milk" },
          ],
        },
        "pi_menu_options_translate",
      );
    }
    case 4: {
      const revision = Number(last.match(/"revision":(\d+)/u)?.[1]);
      if (!Number.isSafeInteger(revision)) throw new Error(`No revision in ${last}`);
      return openRouterToolCall(
        "cafe_menu_publish",
        { documentRevision: revision, hours: { kind: "keep" } },
        "pi_menu_options_propose",
      );
    }
    case 5:
      // The names of the options are text of a person: they stay on the card.
      expect(last).toContain("operation_staged");
      expect(last).not.toContain("オーツミルク");
      return openRouterText("PI_MENU_OPTIONS_WAITING", "pi_menu_options_done");
    default:
      throw new Error(`Unexpected menu model request ${requests.length}`);
  }
}

/** One paid QR order of the milk tea with one option. */
function orderTea(optionId: string, key: string) {
  return placePickupOrder(
    MERCHANT,
    CAFE_STOREFRONT_ID,
    [
      {
        kind: "menu",
        menuId: MENU_ID,
        menuEntryId: TEA,
        modifierOptionIds: [optionId],
        quantity: 1,
      },
    ],
    { key, email: BUYER_EMAIL },
  );
}

/** The option names of an order's lines on the kitchen screen. */
async function kitchenModifiers(
  session: IssuedControlSession,
  orderId: string,
): Promise<unknown> {
  const response = await exports.default.fetch(`${BASE}/commerce/order-queue`, {
    headers: mutationHeaders(session),
  });
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  const entries = parseOrderQueueEntries(isRecord(body) ? body.entries : null);
  return entries
    ?.find((entry) => entry.orderId === orderId)
    ?.lines.map((line) => line.modifiers);
}

/** The milk tea's option group as a guest reads it in one language. */
function drinkAsShown(menu: ReturnType<typeof localizeBuyerMenu>) {
  const group = menu.entries.find((entry) => entry.menuEntryId === TEA)
    ?.modifierGroups[0];
  if (group === undefined) throw new Error("The guest sees no milk choice");
  return {
    group: group.name,
    revision: group.revision,
    options: group.options.map((option) => ({
      id: option.modifierOptionId,
      name: option.name,
      price: option.priceDelta.amountMinor,
    })),
  };
}

function delivered(slack: ReturnType<typeof slackSimulator>): string {
  return slack.messages.map((message) => message.text).join("\n");
}
