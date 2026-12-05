// Plan 103 phase 1: menus in several languages. The owner writes the café
// menu in Japanese and adds English. Sous Chef translates the menu in one
// call, through the owner's own grant; each translation keeps the mark of
// its writer. A guest reads every language from one catalog: English names
// in English, Japanese names in Japanese. When a person changes a Japanese
// name, its English translation is outdated: the editor counts it, and an
// English guest reads the new Japanese name, never the old translation.
import { expect, it } from "vitest";
import { http, type HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";
import {
  localizeBuyerMenu,
  type CommerceBuyerMenuV1,
} from "@kiji-kinetics/commerce-client";
import { MenuDraftDoc } from "@kiji-kinetics/menu-draft-crdt";
import { enableCapability } from "./access-route-support";
import { closeSocket, openSocket } from "./hibernatable-socket-support";
import { toolOutput } from "./menu-board-journey-support";
import {
  catalogSnapshotExpires,
  guestCafeMenu,
  publishMenuDraftAs,
  readMenuDraftAs,
  submitMenuDraft,
  syncMenuDraft,
} from "./cafe-menu-journey-support";
import { network } from "./network";
import { givePortalHandles } from "./permission-request-support";
import {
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
    menuLanguages?: Record<string, unknown>;
  }
}

const BASE = `https://localhost/v1/control/organisations/${ORGANISATION_ID}`;
const SECTION = "section_main";

/** The menu as the owner writes it, in Japanese, and Sous Chef's English. */
const ITEMS = [
  {
    id: "item_taro",
    product: "Taro Milk Tea",
    ja: "タロイモミルクティー",
    description: "香ばしいタロイモと紅茶。",
    en: "Taro milk tea",
    enDescription: "Roasted taro with black tea.",
  },
  {
    id: "item_ginger",
    product: "Ginger Milk Tea",
    ja: "ジンジャーミルクティー",
    description: "",
    en: "Ginger milk tea",
    enDescription: "",
  },
] as const;

it(
  "translates the café menu with Sous Chef and shows a guest each language, with the source text for an outdated translation",
  async ({ task }) => {
    const fixture = await installSlackActorFixture();
    const slack = slackSimulator();
    const requests: Record<string, unknown>[] = [];
    network.use(
      slack.handler,
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        respond.bind(null, requests),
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
        grantId: `grant_pi_menu_languages_${capabilityId.replaceAll(".", "_")}`,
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

    // 1. The owner writes the menu in Japanese and adds English.
    const socket = await openSocket(`${BASE}/collaboration/menu-draft/socket`, session);
    const draft = MenuDraftDoc.createReplica();
    try {
      await syncMenuDraft(socket, draft);
      await submitMenuDraft(socket, "languages", draft.setLanguages("ja", ["en"]));
      await submitMenuDraft(socket, "title", draft.rename("秋のメニュー"));
      for (const [order, item] of ITEMS.entries())
        await submitMenuDraft(
          socket,
          `add-${item.id}`,
          draft.addItem({
            id: item.id,
            productId: productNamed(shop.value, item.product),
            displayName: item.ja,
            description: item.description,
            placement: { sectionId: SECTION, order },
          }),
        );

      // 2. Sous Chef translates the whole menu in one call.
      await sendListingMessage(
        "app_mention",
        "EvPiMenuTranslate",
        ROOT_TS,
        "<@U0PANTRY> Translate the menu into English for our guests.",
      );
      await expect
        .poll(slack.visibleMessageCount, { timeout: 30_000 })
        .toBe(1);
      expect(delivered(slack)).toContain("PI_MENU_TRANSLATED");
      const translated = await readMenuDraftAs(BASE, session);
      expect(translated.draft.sourceLanguage).toBe("ja");
      expect(translated.draft.languages).toEqual(["en"]);
      const taro = translated.draft.items.find((item) => item.id === "item_taro");
      expect(taro?.translations?.en?.displayName).toMatchObject({
        text: "Taro milk tea",
        by: "agent",
      });
      // Sous Chef wrote translations only: every source text stays.
      expect(translated.draft.items.map((item) => item.displayName)).toEqual(
        ITEMS.map((item) => item.ja),
      );

      // 3. The owner publishes. No text shows the source text in English.
      const first = await publishMenuDraftAs(BASE, session, translated.revision);
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      expect(first.body).toMatchObject({
        ok: true,
        menu: { entries: 2, sourceTextCounts: { en: 0 } },
      });
      await catalogSnapshotExpires();
      const menu = await guestCafeMenu(MERCHANT);
      expect(menu.sourceLanguage).toBe("ja");
      expect(menu.languages).toEqual(["en"]);
      const english = localizeBuyerMenu(menu, "en");
      const japanese = localizeBuyerMenu(menu, "ja");
      expect(english.name).toBe("Autumn menu");
      expect(entryNames(english)).toEqual(ITEMS.map((item) => item.en));
      expect(entryNames(japanese)).toEqual(ITEMS.map((item) => item.ja));
      expect(english.entries[0]?.description).toBe("Roasted taro with black tea.");

      // 4. A person changes a Japanese name. Its English translation is
      // outdated, and an English guest reads the new Japanese name.
      await submitMenuDraft(
        socket,
        "rename-taro",
        draft.renameItem("item_taro", "紫いもミルクティー"),
      );
      const changed = await readMenuDraftAs(BASE, session);
      const second = await publishMenuDraftAs(BASE, session, changed.revision);
      expect(second.status, JSON.stringify(second.body)).toBe(200);
      expect(second.body).toMatchObject({
        menu: { sourceTextCounts: { en: 1 } },
      });
      await catalogSnapshotExpires();
      const after = localizeBuyerMenu(await guestCafeMenu(MERCHANT), "en");
      expect(entryNames(after)).toEqual(["紫いもミルクティー", "Ginger milk tea"]);
      // The description did not change, so its translation stays current.
      expect(after.entries[0]?.description).toBe("Roasted taro with black tea.");

      task.meta.menuLanguages = {
        sourceLanguage: menu.sourceLanguage,
        languages: menu.languages,
        english: { menu: english.name, items: entryNames(english) },
        japanese: { menu: japanese.name, items: entryNames(japanese) },
        afterRename: {
          sourceTextCounts: isRecord(second.body) ? second.body.menu : null,
          englishItems: entryNames(after),
        },
        agentCalls: requests.length,
      };
    } finally {
      draft.destroy();
      await closeSocket(socket);
    }
  },
  120_000,
);

async function respond(
  requests: Record<string, unknown>[],
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid menu model request");
  requests.push(body);
  switch (requests.length) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: "menu_draft_read menu_translation_write", limit: 2 },
        "pi_menu_languages_discover",
      );
    case 2:
      return openRouterToolCall("menu_draft_read", {}, "pi_menu_languages_read");
    case 3: {
      // The read lists each text with its English state: all missing.
      const text = toolOutput(body);
      let read: unknown;
      try {
        read = JSON.parse(text);
      } catch {
        throw new Error(`menu_draft_read did not answer in JSON: ${text}`);
      }
      if (!isRecord(read) || !Array.isArray(read.texts))
        throw new Error(`No texts in ${JSON.stringify(read)}`);
      expect(read.languages).toEqual(["en"]);
      expect(
        read.texts.every(
          (text) =>
            isRecord(text) &&
            isRecord(text.translations) &&
            isRecord(text.translations.en) &&
            text.translations.en.state === "missing",
        ),
      ).toBe(true);
      return openRouterToolCall(
        "menu_translation_write",
        {
          boardId: null,
          translations: [
            {
              target: "menu_title",
              id: null,
              prop: null,
              language: "en",
              text: "Autumn menu",
            },
            {
              target: "section_title",
              id: SECTION,
              prop: null,
              language: "en",
              text: "Menu",
            },
            ...ITEMS.flatMap((item) => [
              {
                target: "item_name",
                id: item.id,
                prop: null,
                language: "en",
                text: item.en,
              },
              ...(item.description.length === 0
                ? []
                : [
                    {
                      target: "item_description",
                      id: item.id,
                      prop: null,
                      language: "en",
                      text: item.enDescription,
                    },
                  ]),
            ]),
          ],
        },
        "pi_menu_languages_write",
      );
    }
    case 4:
      return openRouterText("PI_MENU_TRANSLATED", "pi_menu_languages_done");
    default:
      throw new Error(`Unexpected menu model request ${requests.length}`);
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

function entryNames(menu: CommerceBuyerMenuV1): readonly (string | undefined)[] {
  return menu.entries.map((entry) => entry.name);
}

