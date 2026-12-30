// Plan 103 phase 2: one board plays on two screens in two languages. The
// owner writes the café menu in Japanese, adds English and gives each item
// and the drinks section an English name. The owner makes a board and writes
// its heading detail in Japanese. Sous Chef reads the board, sees which texts
// have no English, and translates the heading title in one call, through the
// owner's own grant. A write in the menu's source language is refused in
// words that the model can act on. The owner publishes the board and pairs
// two TVs: one in English, one in 日本語 with English under each name. Each
// TV shows what its languages give: the English TV shows the English title
// and names and the Japanese detail, which has no English (D6); the
// two-language TV shows Japanese with the English names on the second line.
import { expect, it, type TestContext } from "vitest";
import type { MenuBoardElement } from "@kiji-kinetics/menu-board-crdt";
import type { MenuScreenFeed } from "@kiji-kinetics/cafe-control-api";
import { localizeBoardContent } from "@kiji-kinetics/area-cafe/ui/features/menu-boards/board-languages";
import { isRecord } from "@kiji-kinetics/std";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { closeSocket } from "./hibernatable-socket-support";
import {
  BASE,
  BoardPeer,
  boardIdOf,
  changeDraft,
  delivered,
  feed,
  installBoardJourney,
  pairScreen,
  publishBoard,
  redactIds,
  toolOutput,
  createBoard,
  boardOperation,
  BOARD_SHOP,
} from "./menu-board-journey-support";
import { decideOperation, waitingOperations } from "./operation-support";
import { sendListingMessage } from "./pi-sdk-effect-support";
import {
  ROOT_TS,
  openRouterText,
  openRouterToolCall,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    menuBoardLanguages?: Record<string, unknown>;
  }
}

const DRINKS = "section_drinks";
const BOARD_TITLE = "本日のメニュー";
const BOARD_TITLE_EN = "Today's menu";
const DETAIL = "価格は税込です";
const PICKUP_TITLE = "お受け取り";

/** The menu as the owner writes it, in Japanese, with each English name. */
const ITEMS = [
  {
    id: "item_taro",
    product: "Taro Milk Tea",
    ja: "タロイモミルクティー",
    en: "Taro milk tea",
  },
  {
    id: "item_ginger",
    product: "Ginger Milk Tea",
    ja: "ジンジャーミルクティー",
    en: "Ginger milk tea",
  },
] as const;

type Script = {
  boardId: string;
  headingId: string;
  steps: number;
  /** What the board read gave for the heading, before the translation. */
  headingBefore: unknown;
  refusal: string;
  /** The board's texts after the translation. */
  written: unknown;
  /** The record of the translation of Sous Chef. */
  translationEdit: string;
  /** The board with the pickup codes. */
  pickupId: string;
};

it(
  "translates a board heading with Sous Chef, plays the board on an English TV and a 日本語 + English TV, and puts another board on a TV only after the owner's yes",
  { timeout: 300_000 },
  async ({ task }: TestContext): Promise<void> => {
    const script: Script = {
      boardId: "",
      headingId: "",
      steps: 0,
      headingBefore: null,
      refusal: "",
      written: null,
      translationEdit: "",
      pickupId: "",
    };
    const journey = await installBoardJourney("languages", (body) =>
      respond(script, body),
    );

    // 1. The owner writes the menu in Japanese, adds English, and names the
    //    drinks section and each item in English.
    await changeDraft(journey.owner, "japanese-menu", (draft) => {
      const product = (title: string): string => {
        const id = journey.products.get(title);
        if (id === undefined) throw new Error(`No product ${title}`);
        return id;
      };
      for (const result of [
        draft.setLanguages("ja", ["en"]),
        draft.rename("秋のメニュー"),
        draft.addSection({ id: DRINKS, title: "ドリンク", order: 1 }),
        ...ITEMS.map((item, order) =>
          draft.addItem({
            id: item.id,
            productId: product(item.product),
            displayName: item.ja,
            description: "",
            placement: { sectionId: DRINKS, order },
          }),
        ),
      ])
        if (!result.ok) return result;
      return draft.translate(
        [
          {
            target: { kind: "section_title", sectionId: DRINKS },
            language: "en",
            text: "Drinks",
          },
          ...ITEMS.map((item) => ({
            target: { kind: "item_name" as const, itemId: item.id },
            language: "en" as const,
            text: item.en,
          })),
        ],
        "person",
      );
    });

    // 2. The owner makes a board and writes its heading detail in Japanese.
    const created = await createBoard(BASE, journey.owner, {
      title: BOARD_TITLE,
      layout: "three_columns",
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    script.boardId = boardIdOf(created.body);
    const peer = await BoardPeer.open(
      `${BASE}/menu-boards/${script.boardId}/socket`,
      journey.owner,
    );
    try {
      const heading = headingOf(peer.read().elements);
      script.headingId = heading.id;
      await peer.submit(
        "owner-detail",
        peer.doc.updateElement(heading.id, { detail: DETAIL }),
      );

      // 3. Sous Chef reads the board and translates the heading title. The
      //    open editor gets the translation at once; no source text changes.
      await sendListingMessage(
        "app_mention",
        "EvPiBoardTranslate",
        ROOT_TS,
        "<@U0PANTRY> Translate the board's heading title into English.",
      );
      await expect
        .poll(delivered.bind(null, journey.slack), { timeout: 45_000 })
        .toContain("PI_BOARD_TRANSLATED");
      expect(script.headingBefore).toEqual([
        {
          elementId: script.headingId,
          prop: "title",
          source: BOARD_TITLE,
          translations: { en: { text: null, state: "missing", by: null } },
        },
        {
          elementId: script.headingId,
          prop: "detail",
          source: DETAIL,
          translations: { en: { text: null, state: "missing", by: null } },
        },
      ]);
      expect(script.refusal).toContain("does not have that language");
      expect(textsOf(script.written, script.headingId)).toEqual({
        title: { text: BOARD_TITLE_EN, state: "current", by: "agent" },
        detail: { text: null, state: "missing", by: null },
      });
      await expect
        .poll(
          () => headingOf(peer.read().elements).translations?.en?.title?.text,
          {
            timeout: 15_000,
          },
        )
        .toBe(BOARD_TITLE_EN);
      const translated = headingOf(peer.read().elements);
      expect(translated).toMatchObject({ title: BOARD_TITLE, detail: DETAIL });
      expect(translated.translations?.en?.detail).toBeUndefined();

      // 4. The owner publishes the board and pairs two TVs: one English, and
      //    one in Japanese with English under each name.
      await publishBoard(journey.owner, script.boardId, null);
      const englishToken = await pairScreen(
        journey.owner,
        script.boardId,
        "Window TV",
      );
      const bilingualToken = await pairScreen(
        journey.owner,
        script.boardId,
        "Counter TV",
      );
      await setLanguages(journey.owner, englishToken, ["en"]);
      await setLanguages(journey.owner, bilingualToken, ["ja", "en"]);

      // 5. Each TV shows the board in its own languages.
      const english = shown(await feed(englishToken));
      const bilingual = shown(await feed(bilingualToken));
      expect(english.languages).toEqual(["en"]);
      expect(english.heading).toEqual({
        eyebrow: "",
        title: BOARD_TITLE_EN,
        detail: DETAIL,
      });
      expect(english.drinks).toEqual({
        title: "Drinks",
        items: ITEMS.map((item) => item.en),
        second: null,
      });
      expect(bilingual.languages).toEqual(["ja", "en"]);
      expect(bilingual.heading).toEqual({
        eyebrow: "",
        title: BOARD_TITLE,
        detail: DETAIL,
      });
      expect(bilingual.drinks).toEqual({
        title: "ドリンク",
        items: ITEMS.map((item) => item.ja),
        second: {
          language: "en",
          title: "Drinks",
          items: ITEMS.map((item) => item.en),
        },
      });

      // 6. The owner makes a board for the pickup codes and publishes it.
      //    Sous Chef is asked to show it on the Window TV: the other board
      //    waits on one card for the owner, and the TV keeps its menu.
      const pickupMade = await createBoard(BASE, journey.owner, {
        title: PICKUP_TITLE,
        layout: "pickup_board",
      });
      expect(pickupMade.status, JSON.stringify(pickupMade.body)).toBe(200);
      script.pickupId = boardIdOf(pickupMade.body);
      await publishBoard(journey.owner, script.pickupId, null);
      await sendListingMessage(
        "message",
        "EvPiBoardScreen",
        "1710000300.000100",
        "Show the pickup board on the Window TV.",
        ROOT_TS,
      );
      // The turn read the names of the screens, so its words to the channel
      // wait for an approval of their own. The card of the step is there.
      const owner = { session: journey.owner };
      await expect
        .poll(async () => (await waitingOperations(BOARD_SHOP, owner)).length, {
          timeout: 45_000,
        })
        .toBe(1);
      expect((await feed(englishToken)).release?.boardId).toBe(script.boardId);
      const [card, ...others] = await waitingOperations(BOARD_SHOP, owner);
      expect(others).toEqual([]);
      const posts = journey.slack.messages.length;
      expect(card).toMatchObject({
        operation: "menu_screen.assign",
        level: 2,
        facts: [
          { label: { en: "Screen" }, after: "Window TV", written: true },
          {
            label: { en: "Menu board on the screen" },
            before: BOARD_TITLE,
            after: PICKUP_TITLE,
            written: true,
          },
        ],
      });
      if (card === undefined) throw new Error("No card waits");
      const allowed = await decideOperation(BOARD_SHOP, owner, card, "allow");
      expect([allowed.status, allowed.body]).toMatchObject([
        200,
        {
          outcome: {
            boardId: script.pickupId,
            previousBoardId: script.boardId,
            changed: true,
          },
        },
      ]);
      // The turn that tells Sous Chef the end of the card ends in the thread.
      await expect
        .poll(() => journey.slack.messages.length, { timeout: 45_000 })
        .toBeGreaterThan(posts);
      const windowScreen = (await feed(englishToken)).screen.screenId;
      expect((await feed(englishToken)).release).toMatchObject({
        boardId: script.pickupId,
        layout: "pickup_board",
      });
      // The Counter TV keeps the menu.
      expect((await feed(bilingualToken)).release?.boardId).toBe(script.boardId);

      // 7. A viewer may not change a screen. The owner puts the menu back on
      //    the Window TV with the undo of the step, and the same request a
      //    second time changes nothing.
      const back = { screenId: windowScreen, boardId: script.boardId };
      const viewerAssign = await boardOperation(
        BASE,
        journey.viewer,
        "menu_screen.assign",
        back,
      );
      expect([viewerAssign.status, viewerAssign.body]).toMatchObject([
        404,
        { error: "organisation_role_insufficient" },
      ]);
      expect((await feed(englishToken)).release?.boardId).toBe(script.pickupId);
      const undone = await boardOperation(
        BASE,
        journey.owner,
        "menu_screen.assign",
        back,
      );
      expect(undone.body).toMatchObject({
        outcome: { previousBoardId: script.pickupId, changed: true },
      });
      expect(shown(await feed(englishToken)).heading.title).toBe(BOARD_TITLE_EN);
      const again = await boardOperation(
        BASE,
        journey.owner,
        "menu_screen.assign",
        back,
      );
      expect(again.body).toMatchObject({ outcome: { changed: false } });

      // 8. The owner takes the translation of Sous Chef back with its undo.
      //    The heading has no English title, and the source texts stay.
      const untranslated = await boardOperation(
        BASE,
        journey.owner,
        "menu_board.edit_undo",
        { boardId: script.boardId, edit: script.translationEdit },
      );
      expect([untranslated.status, untranslated.body]).toMatchObject([
        200,
        { outcome: { changed: true } },
      ]);
      await expect
        .poll(
          () =>
            headingOf(peer.read().elements).translations?.en?.title?.text ??
            null,
          { timeout: 15_000 },
        )
        .toBeNull();
      expect(headingOf(peer.read().elements)).toMatchObject({
        title: BOARD_TITLE,
        detail: DETAIL,
      });

      task.meta.menuBoardLanguages = {
        substituted: [
          "model provider (deterministic OpenRouter transport)",
          "Slack (signed events)",
        ],
        real: [
          "Pantry Worker, the menu room and the board room",
          "Commerce fixture Worker",
          "screen feeds and localizeBoardContent of the TV player",
        ],
        refusal: script.refusal,
        translatedTexts: JSON.parse(redactIds(JSON.stringify(script.written))),
        screens: { english, bilingual },
        otherBoardOnScreen: {
          card: { operation: card.operation, level: card.level },
          allowed: allowed.body,
          viewer: [viewerAssign.status, viewerAssign.body],
          undone: undone.body,
          again: again.body,
        },
        translationUndone: untranslated.body,
      };
    } finally {
      await closeSocket(peer.socket);
    }
  },
);

function respond(script: Script, body: Record<string, unknown>): Response {
  script.steps += 1;
  const last = toolOutput(body);
  switch (script.steps) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: "menu_board_read menu_board_translation_write", limit: 2 },
        "pi_board_languages_discover",
      );
    case 2:
      return openRouterToolCall(
        "menu_board_read",
        { boardId: script.boardId },
        "pi_board_languages_read",
      );
    case 3: {
      const read: unknown = JSON.parse(last);
      const board =
        isRecord(read) && Array.isArray(read.boards) ? read.boards[0] : null;
      if (!isRecord(board) || !Array.isArray(board.texts))
        throw new Error(`No board texts in ${last}`);
      script.headingBefore = board.texts.filter(
        (text: unknown) =>
          isRecord(text) && text.elementId === script.headingId,
      );
      // The texts give each translation once: no element carries its own.
      expect(JSON.stringify(board.elements)).not.toContain('"translations"');
      // The model first writes the source language, which the menu refuses.
      return openRouterToolCall(
        "menu_board_translation_write",
        boardTitle(script, "ja", BOARD_TITLE),
        "pi_board_languages_wrong",
      );
    }
    case 4:
      script.refusal = last;
      return openRouterToolCall(
        "menu_board_translation_write",
        boardTitle(script, "en", BOARD_TITLE_EN),
        "pi_board_languages_write",
      );
    case 5: {
      // The answer names the edit and holds no text of the board.
      expect(last).toContain("operation_done");
      expect(last).not.toContain(BOARD_TITLE_EN);
      const answer: unknown = JSON.parse(last);
      script.translationEdit =
        isRecord(answer) &&
        isRecord(answer.outcome) &&
        typeof answer.outcome.edit === "string"
          ? answer.outcome.edit
          : "";
      return openRouterToolCall(
        "menu_board_read",
        { boardId: script.boardId },
        "pi_board_languages_read_again",
      );
    }
    case 6: {
      const read: unknown = JSON.parse(last);
      script.written =
        isRecord(read) && Array.isArray(read.boards) ? read.boards[0] : null;
      return openRouterText("PI_BOARD_TRANSLATED", "pi_board_languages_done");
    }
    // The second request: another board on one TV.
    case 7:
      return openRouterToolCall(
        "tool_search",
        { query: "menu_screens_read menu_screen_assign", limit: 4 },
        "pi_board_screen_discover",
      );
    case 8:
      return openRouterToolCall("menu_screens_read", {}, "pi_board_screen_read");
    case 9: {
      const read: unknown = JSON.parse(last);
      const screens =
        isRecord(read) && Array.isArray(read.screens) ? read.screens : [];
      const window: unknown = screens.find(
        (screen: unknown) => isRecord(screen) && screen.name === "Window TV",
      );
      if (!isRecord(window) || typeof window.screenId !== "string")
        throw new Error(`No Window TV in ${last}`);
      return openRouterToolCall(
        "menu_screen_assign",
        { screenId: window.screenId, boardId: script.pickupId },
        "pi_board_screen_assign",
      );
    }
    case 10:
      // Guests see another board at once, so the step waits for the owner.
      expect(JSON.parse(last)).toMatchObject({ kind: "operation_staged" });
      return openRouterText("PI_SCREEN_WAITS", "pi_board_screen_waits");
    default:
      throw new Error(`Unexpected board languages request ${script.steps}`);
  }
}

/** One translation of the heading title, as the model writes it. */
function boardTitle(script: Script, language: string, text: string) {
  return {
    boardId: script.boardId,
    translations: [
      { elementId: script.headingId, prop: "title", language, text },
    ],
  };
}

function headingOf(
  elements: readonly MenuBoardElement[],
): Extract<MenuBoardElement, { kind: "heading" }> {
  const heading = elements.find((element) => element.kind === "heading");
  if (heading === undefined || heading.kind !== "heading")
    throw new Error("The board has no heading");
  return heading;
}

/** The translations of an element's texts in English, by prop. */
function textsOf(written: unknown, elementId: string): Record<string, unknown> {
  const texts =
    isRecord(written) && Array.isArray(written.texts) ? written.texts : [];
  return Object.fromEntries(
    texts
      .filter((text: unknown) => isRecord(text) && text.elementId === elementId)
      .map((text: Record<string, unknown>) => [
        text.prop,
        isRecord(text.translations) ? text.translations.en : null,
      ]),
  );
}

/** The owner sets a TV's languages, as the Screens sheet does. */
async function setLanguages(
  session: IssuedControlSession,
  token: string,
  languages: readonly string[],
): Promise<void> {
  const screenId = (await feed(token)).screen.screenId;
  const set = await boardOperation(BASE, session, "menu_screen.languages_set", {
    screenId,
    languages,
  });
  expect(set.status, JSON.stringify(set.body)).toBe(200);
}

/**
 * What a guest sees on one TV: the board as its player localizes it with the
 * screen's languages, reduced to the heading and the drinks section.
 */
function shown(screen: MenuScreenFeed) {
  const release = screen.release;
  if (release === null) throw new Error("The screen shows no release");
  const content = localizeBoardContent(release, screen.screen.languages);
  const heading = headingOf(content.elements);
  const drinks = content.sections.find(
    (section) => section.sectionId === DRINKS,
  );
  if (drinks === undefined) throw new Error("The board shows no drinks");
  const name = (itemId: string): string =>
    content.items.find((item) => item.itemId === itemId)?.name ?? "";
  const second = content.second;
  return {
    name: screen.screen.name,
    languages: screen.screen.languages,
    heading: {
      eyebrow: heading.eyebrow,
      title: heading.title,
      detail: heading.detail,
    },
    drinks: {
      title: drinks.title,
      items: drinks.itemIds.map(name),
      second:
        second === undefined
          ? null
          : {
              language: second.language,
              title: second.sections[DRINKS] ?? null,
              items: drinks.itemIds.map(
                (itemId) => second.items[itemId] ?? null,
              ),
            },
    },
  };
}
