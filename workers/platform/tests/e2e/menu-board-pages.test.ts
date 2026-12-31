import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  MENU_BOARD_SCREENSHOT_WINDOW,
  MENU_SCREEN_PAGES_HEADER,
  parseMenuScreenFeed,
  type MenuBoardRelease,
} from "@kiji-kinetics/cafe-control-api";
import {
  newConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  MENU_BOARD_ROOT_PAGE_ID,
  menuBoardElementPageId,
  menuBoardPageElements,
  type MenuBoardElement,
} from "@kiji-kinetics/menu-board-crdt";

import { decodeBase64 } from "@kiji-kinetics/std";

import type {
  PlayerOptions,
  PlayerResult,
  PlayerStep,
} from "../browser-player-adapter";
import {
  publishMenuDraftAs,
  readMenuDraftAs,
} from "./cafe-menu-journey-support";
import { NO_PICTURE_MARK } from "./browser-run-network";
import { ChatSteps } from "./chat-steps-support";
import { controlBase } from "./device-fleet-support";
import { closeSocket } from "./hibernatable-socket-support";
import {
  BoardPeer,
  ORIGIN,
  feed,
  pairScreen,
} from "./menu-board-journey-support";
import {
  allow,
  boardOf,
  jpegSize,
  keep,
  lastPicture,
  makeBoard,
} from "./menu-board-look-support";
import { createConversation, installMemoryFixture } from "./memory-support";
import {
  activityCounts,
  decideOperation,
  grantToRoles,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";

const MERCHANT = "merchant_menu_board_pages";
const FOLDER = "menu-board-pages";
const NOTICE =
  "Fresh from the oven at ten and at three. Ask at the counter for a warm one.";
const SMALL_BOX = { x: 700, y: 40, width: 300, height: 60 };
const LARGE_BOX = { x: 700, y: 20, width: 460, height: 120 };

type Changed = Readonly<{
  edit: string;
  changed: boolean;
  revision: number;
  elements: readonly (string | null)[];
  pages: readonly (string | null)[];
}>;
type Fault = Readonly<{ kind: string; elementId?: string }>;
type Look = Readonly<{
  pageId?: string;
  pages?: readonly Readonly<{ pageId: string; title: string }>[];
  faults: readonly Fault[];
}>;
type Answer = Readonly<{ kind: string; outcome?: Changed }>;

function text(
  words: string,
  box: Readonly<{ x: number; y: number; width: number; height: number }>,
): Record<string, unknown> {
  return { kind: "add_text", frameId: "canvas", text: words, ...box };
}

it(
  "makes a tablet menu of three pages with tap targets, checks each page before the release, and gives a player from before the pages the first page",
  { timeout: 480_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, organisationId } = fixture;
    const products = await openDemoShop(owner, MERCHANT);
    await grantToRoles(owner, [
      CAPABILITY_KEYS.commerceMenuDraftEdit,
      CAPABILITY_KEYS.commerceMenuDraftRead,
    ]);
    const model = new ChatSteps();
    model.install();
    const base = controlBase(organisationId);
    const press = async (
      operation: string,
      input: Record<string, unknown>,
    ): Promise<Changed & Readonly<{ records?: readonly string[] }>> => {
      const made = await operate(fixture, owner, operation, input);
      expect(made.status, JSON.stringify(made.body)).toBe(200);
      return (made.body as { outcome: Changed }).outcome;
    };

    const added = await press("menu_draft.edit", {
      edits: ["Pastries", "Drinks"].map((title) => ({
        kind: "add_section",
        title,
      })),
    });
    const first = (await readMenuDraftAs(base, owner.session)).draft;
    const sectionIds = [first.sections[0]?.id ?? "", ...(added.records ?? [])];
    const names = [
      ["Soup of the day", "Mushroom quiche"],
      ["Almond croissant", "Kouign-amann"],
      ["Pour-over coffee", "Matcha latte"],
    ];
    await press("menu_draft.edit", {
      edits: names.flatMap((titles, section) =>
        titles.map((title, index) => ({
          kind: "add_item",
          productId: products[(section * 2 + index) % products.length],
          title,
          description: "Made in the shop every morning.",
          sectionId: sectionIds[section],
        })),
      ),
    });
    const menu = await readMenuDraftAs(base, owner.session);
    const itemId = (name: string): string => {
      const item = menu.draft.items.find((each) => each.displayName === name);
      if (item === undefined) throw new Error(`No item ${name}`);
      return item.id;
    };
    const opened = await publishMenuDraftAs(base, owner.session, menu.revision);
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);

    const boardId = await makeBoard(
      base,
      owner,
      "Table menu",
      "canvas_tablet",
      "blank",
    );
    const screen = await pairScreen(owner.session, boardId, "Table 4", base);
    const editor = await BoardPeer.open(
      `${base}/menu-boards/${boardId}/socket`,
      owner.session,
    );
    const results: Record<string, unknown> = {};
    try {
      const board = () => editor.read();
      const titles = (): readonly string[] =>
        board().pages.map((page) => page.title);
      const onPage = (pageId: string): readonly MenuBoardElement[] =>
        menuBoardPageElements(board().pages, board().elements, pageId);
      const element = (id: string | null | undefined): MenuBoardElement => {
        const found = board().elements.find((each) => each.id === id);
        if (found === undefined) throw new Error(`No element ${String(id)}`);
        return found;
      };
      expect(board().pages).toEqual([
        { id: MENU_BOARD_ROOT_PAGE_ID, title: "" },
      ]);

      const built = await press("menu_board.edit", {
        boardId,
        edits: [
          {
            kind: "rename_page",
            pageId: MENU_BOARD_ROOT_PAGE_ID,
            title: "Menu",
          },
          { kind: "add_page", title: "Pastries" },
          { kind: "add_page", title: "Drinks" },
          text("Kiji Café", { x: 60, y: 40, width: 600, height: 120 }),
          text("Pastries ›", {
            x: 60,
            y: 220,
            width: 320,
            height: 90,
          }),
          text("Drinks ›", { x: 60, y: 340, width: 320, height: 90 }),
          {
            kind: "set_tap_target",
            elementId: "new:4",
            pageId: "new:1",
          },
          {
            kind: "set_tap_target",
            elementId: "new:5",
            pageId: "new:2",
          },
          {
            kind: "add_item",
            frameId: "canvas",
            itemId: itemId("Soup of the day"),
            text: "card",
            x: 480,
            y: 220,
            width: 560,
            height: 420,
          },
          text("Pastries", { x: 60, y: 40, width: 600, height: 120 }),
          {
            kind: "move_to_page",
            elementId: "new:9",
            pageId: "new:1",
          },
          {
            kind: "add_item",
            frameId: "canvas",
            itemId: itemId("Almond croissant"),
            text: "card",
            x: 480,
            y: 220,
            width: 560,
            height: 420,
          },
          {
            kind: "move_to_page",
            elementId: "new:11",
            pageId: "new:1",
          },
          text("‹ Menu", { x: 60, y: 220, width: 320, height: 90 }),
          {
            kind: "move_to_page",
            elementId: "new:13",
            pageId: "new:1",
          },
          {
            kind: "set_tap_target",
            elementId: "new:13",
            pageId: MENU_BOARD_ROOT_PAGE_ID,
          },
          text("›", { x: 400, y: 245, width: 40, height: 40 }),
          {
            kind: "set_tap_target",
            elementId: "new:16",
            pageId: "new:1",
          },
        ],
      });
      const [, pastries, drinks] = built.pages;
      const [, , , headingId, toPastries, toDrinks] = built.elements;
      const markId = built.elements[16];
      if (typeof pastries !== "string" || typeof drinks !== "string")
        throw new Error("The call named no new pages");
      const filled = await press("menu_board.edit", {
        boardId,
        edits: [
          {
            ...text("Drinks", { x: 60, y: 40, width: 600, height: 120 }),
            pageId: drinks,
          },
          {
            kind: "add_item",
            frameId: "canvas",
            itemId: itemId("Matcha latte"),
            text: "card",
            x: 480,
            y: 220,
            width: 560,
            height: 420,
            pageId: drinks,
          },
          {
            ...text("‹ Menu", { x: 60, y: 220, width: 320, height: 90 }),
            pageId: drinks,
          },
          {
            kind: "set_tap_target",
            elementId: "new:2",
            pageId: MENU_BOARD_ROOT_PAGE_ID,
          },
          { ...text(NOTICE, SMALL_BOX), pageId: drinks },
        ],
      });
      const noticeId = filled.elements[4];
      if (typeof noticeId !== "string") throw new Error("No notice");
      await expect.poll(titles).toEqual(["Menu", "Pastries", "Drinks"]);
      await expect
        .poll(() =>
          board().pages.map((page) => onPage(page.id).map((each) => each.kind)),
        )
        .toEqual([
          ["text", "text", "text", "featured", "text"],
          ["text", "featured", "text"],
          ["text", "featured", "text", "text"],
        ]);
      expect(element(toPastries).tap).toEqual({
        kind: "page",
        pageId: pastries,
      });
      expect(element(toDrinks).tap).toEqual({ kind: "page", pageId: drinks });
      expect(board().unplaced).toEqual([]);
      results.built = { built, filled };

      const noPage = await operate(fixture, owner, "menu_board.edit", {
        boardId,
        edits: [
          { kind: "add_page", title: "Gifts" },
          {
            kind: "set_tap_target",
            elementId: headingId,
            pageId: "page_nobody",
          },
        ],
      });
      expect(noPage.status).toBe(409);
      expect(noPage.body).toMatchObject({
        error: "menu_board_page_missing",
        detail: { index: 1 },
      });
      const ninth = await operate(fixture, owner, "menu_board.edit", {
        boardId,
        edits: ["4", "5", "6", "7", "8", "9"].map((title) => ({
          kind: "add_page",
          title,
        })),
      });
      expect(ninth.status).toBe(422);
      expect(ninth.body).toMatchObject({
        error: "menu_board_edit_invalid",
        detail: { index: 5 },
      });
      expect(titles()).toEqual(["Menu", "Pastries", "Drinks"]);
      expect(element(headingId).tap).toBeUndefined();
      results.refused = { noPage: noPage.body, ninth: ninth.body };

      const pastryElements = onPage(pastries).map((each) => each.id);
      const removed = await press("menu_board.edit", {
        boardId,
        edits: [{ kind: "remove_page", pageId: pastries }],
      });
      await expect.poll(titles).toEqual(["Menu", "Drinks"]);
      expect(
        board().elements.filter((each) => pastryElements.includes(each.id)),
      ).toEqual([]);
      expect(element(toPastries).tap).toBeUndefined();
      expect(board().unplaced).toEqual([]);
      await press("menu_board.edit_undo", { boardId, edit: removed.edit });
      await expect.poll(titles).toEqual(["Menu", "Pastries", "Drinks"]);
      expect(onPage(pastries).map((each) => each.id)).toEqual(pastryElements);
      expect(element(toPastries).tap).toEqual({
        kind: "page",
        pageId: pastries,
      });

      const chat = newConversationId();
      await createConversation(owner, chat, fixture.route);
      const look = async (
        pageId: string | null,
      ): Promise<Readonly<{ look: Look; picture: Uint8Array }>> => {
        await model.turn(fixture, owner, chat, "How does the page look?", [
          model.find("menu_board_screenshot"),
          model.call("menu_board_screenshot", {
            boardId,
            languages: [],
            ...(pageId === null ? {} : { pageId }),
          }),
          model.reply("I looked at it."),
        ]);
        const picture = lastPicture(model);
        expect(jpegSize(picture)).toEqual(MENU_BOARD_SCREENSHOT_WINDOW.tablet);
        return { look: model.lastValue<Look>(), picture };
      };
      const cutOn = (seen: Look): readonly (string | undefined)[] =>
        seen.faults
          .filter((fault) => fault.kind === "text_cut_off")
          .map((fault) => fault.elementId);
      const cut = await look(drinks);
      expect(cut.look.pageId).toBe(drinks);
      expect(cutOn(cut.look)).toEqual([noticeId]);
      await keep(FOLDER, "page-3-drinks-with-cut-text.jpg", cut.picture);
      const firstPage = await look(null);
      expect(firstPage.look.pageId).toBe(MENU_BOARD_ROOT_PAGE_ID);
      expect(cutOn(firstPage.look)).toEqual([]);

      const publish = async (words: string): Promise<string> => {
        const summary = await boardOf(base, owner, boardId);
        await model.turn(fixture, owner, chat, words, [
          model.find("menu_board_publish"),
          model.call("menu_board_publish", {
            boardId,
            documentRevision: summary.documentRevision,
            expectedReleaseRevision: summary.release?.releaseRevision ?? null,
          }),
          model.reply("I told the owner."),
        ]);
        return model.lastOutput();
      };
      const busy = await press("menu_board.edit", {
        boardId,
        edits: [
          {
            ...text(NO_PICTURE_MARK, { x: 60, y: 700, width: 800, height: 90 }),
            pageId: pastries,
          },
        ],
      });
      const { output: refused } = JSON.parse(
        await publish("Put the table menu on the tablet."),
      ) as { output: string };
      expect(refused).toContain("A screen cuts text of this draft off.");
      expect(refused).toContain(
        JSON.stringify({
          elementIds: [noticeId],
          texts: 1,
          pagesNotChecked: 1,
        }),
      );
      expect(await waitingOperations(fixture, owner)).toEqual([]);
      expect((await feed(screen)).release).toBeNull();
      await press("menu_board.edit", {
        boardId,
        edits: [{ kind: "remove_element", elementId: busy.elements[0] }],
      });
      results.publication = { refused };

      await press("menu_board.edit", {
        boardId,
        edits: [{ kind: "place_on_canvas", elementId: noticeId, ...LARGE_BOX }],
      });
      const pictures: Uint8Array[] = [];
      for (const [index, page] of board().pages.entries()) {
        const seen = await look(page.id);
        expect(seen.look.pageId).toBe(page.id);
        expect(seen.look.pages).toEqual(
          board().pages.map(({ id, title }) => ({ pageId: id, title })),
        );
        expect(cutOn(seen.look), page.title).toEqual([]);
        pictures.push(seen.picture);
        await keep(
          FOLDER,
          `page-${String(index + 1)}-${page.title.toLowerCase()}.jpg`,
          seen.picture,
        );
      }
      expect(new Set(pictures.map((picture) => picture.join(","))).size).toBe(
        3,
      );
      expect(
        await publish("The notice has room now. Put it on the tablet."),
      ).toContain("operation_staged");
      await allow(fixture, owner, model, chat, "The table menu is on.");

      const live = await screenFeed(screen, true);
      const release = live.release;
      if (release === null) throw new Error("The screen has no release");
      expect(release).toMatchObject({ boardId, releaseRevision: 1 });
      expect(release.pages).toEqual([
        { id: MENU_BOARD_ROOT_PAGE_ID, title: "Menu" },
        { id: pastries, title: "Pastries" },
        { id: drinks, title: "Drinks" },
      ]);
      const released = (pageId: string) =>
        menuBoardPageElements(release.pages, release.elements, pageId);
      expect(release.pages?.map((page) => released(page.id).length)).toEqual([
        5, 3, 4,
      ]);
      expect(
        released(MENU_BOARD_ROOT_PAGE_ID).map((each) => each.pageId),
      ).toEqual([undefined, undefined, undefined, undefined, undefined]);
      expect(tapsOf(release)).toEqual(
        [
          [toPastries, pastries],
          [toDrinks, drinks],
          [markId, pastries],
          ...[pastries, drinks].map((pageId) => [
            released(pageId).find((each) => each.tap !== undefined)?.id,
            MENU_BOARD_ROOT_PAGE_ID,
          ]),
        ].sort(),
      );

      const old = await screenFeed(screen, false);
      expect(old.text).not.toMatch(/"pages"|"pageId"|"tap"/u);
      expect(old.release).toMatchObject({
        boardId,
        releaseRevision: 1,
        digest: release.digest,
      });
      expect(old.release?.elements.map((each) => each.id).sort()).toEqual(
        released(MENU_BOARD_ROOT_PAGE_ID)
          .map((each) => each.id)
          .sort(),
      );
      results.release = { pages: release.pages, taps: tapsOf(release) };

      results.player = await playTablet(screen, live.text, {
        pastries,
        drinks,
        markId,
        release,
      });

      await press("menu_board.edit", {
        boardId,
        edits: [{ kind: "remove_page", pageId: drinks }],
      });
      await expect.poll(titles).toEqual(["Menu", "Pastries"]);
      await press("menu_board_version.restore", {
        boardId,
        versionId: "version_release_1",
      });
      await expect.poll(titles).toEqual(["Menu", "Pastries", "Drinks"]);
      expect(
        onPage(drinks)
          .map((each) => each.id)
          .sort(),
      ).toEqual(
        released(drinks)
          .map((each) => each.id)
          .sort(),
      );
      expect(element(toDrinks).tap).toEqual({ kind: "page", pageId: drinks });
      expect(board().unplaced).toEqual([]);

      const reordered = await press("menu_board.edit", {
        boardId,
        edits: [{ kind: "move_page", pageId: pastries, order: 0 }],
      });
      await expect.poll(titles).toEqual(["Pastries", "Menu", "Drinks"]);
      const byHand = (
        id: string,
        words: string,
        pageId?: string,
      ): MenuBoardElement => ({
        id,
        kind: "text",
        placement: {
          frameId: "canvas",
          order: 90,
          rect: { x: 60, y: 780, width: 500, height: 80 },
          constraints: { horizontal: "scale", vertical: "scale" },
        },
        text: words,
        ...(pageId === undefined ? {} : { pageId }),
      });
      await editor.submit(
        "hand-on-pastries",
        editor.doc.addElement(
          byHand("element_hand_baked", "Baked today", pastries),
        ),
      );
      await editor.submit(
        "hand-on-no-page",
        editor.doc.addElement(byHand("element_hand_open", "Open daily")),
      );
      const pagesOfHand = (): readonly string[] =>
        ["element_hand_baked", "element_hand_open"].map((id) =>
          menuBoardElementPageId(element(id)),
        );
      expect(pagesOfHand()).toEqual([pastries, MENU_BOARD_ROOT_PAGE_ID]);
      await press("menu_board.edit_undo", { boardId, edit: reordered.edit });
      await expect.poll(titles).toEqual(["Menu", "Pastries", "Drinks"]);
      expect(pagesOfHand()).toEqual([pastries, MENU_BOARD_ROOT_PAGE_ID]);
      expect(board().unplaced).toEqual([]);

      const cards: PendingOperation[] = [];
      const ask = async (
        words: string,
        tool: string,
        input: Record<string, unknown>,
      ): Promise<Changed> => {
        await model.turn(fixture, owner, chat, words, [
          model.find(tool),
          model.call(tool, input),
          model.reply("Done."),
        ]);
        const answer = model.lastValue<Answer>();
        if (answer.kind === "operation_done" && answer.outcome !== undefined)
          return answer.outcome;
        expect(answer.kind).toBe("operation_staged");
        const [card, ...others] = await waitingOperations(fixture, owner);
        expect(others).toEqual([]);
        if (card === undefined) throw new Error("No card waits");
        cards.push(card);
        model.add(model.tell("The board has it."));
        const allowed = await decideOperation(fixture, owner, card, "allow");
        expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
        await model.settled(owner, chat);
        return (allowed.body as { outcome: Changed }).outcome;
      };
      const called = await ask(
        "Add a page for the seasonal sweets, and let the name of the café open it.",
        "menu_board_edit",
        {
          boardId,
          edits: [
            { kind: "add_page", title: "Seasonal" },
            { kind: "set_tap_target", elementId: headingId, pageId: "new:0" },
          ],
        },
      );
      const seasonal = called.pages[0];
      expect(called).toMatchObject({
        changed: true,
        elements: [null, headingId],
        pages: [expect.stringMatching(/^page_/u), null],
      });
      await expect
        .poll(titles)
        .toEqual(["Menu", "Pastries", "Drinks", "Seasonal"]);
      expect(element(headingId).tap).toEqual({
        kind: "page",
        pageId: seasonal,
      });
      const undone = await ask("Take that back.", "menu_board_edit_undo", {
        boardId,
        edit: called.edit,
      });
      expect(undone.changed).toBe(true);
      await expect.poll(titles).toEqual(["Menu", "Pastries", "Drinks"]);
      expect(element(headingId).tap).toBeUndefined();
      expect((await screenFeed(screen, true)).release).toMatchObject({
        releaseRevision: 1,
      });
      results.agent = { cards, called, undone };
    } finally {
      await closeSocket(editor.socket);
    }

    const counterId = await makeBoard(
      base,
      owner,
      "Counter",
      "canvas_landscape",
    );
    const counter = await press("menu_board.edit", {
      boardId: counterId,
      edits: [
        { kind: "rename_page", pageId: MENU_BOARD_ROOT_PAGE_ID, title: "All" },
        text("Today", { x: 60, y: 760, width: 400, height: 100 }),
        {
          kind: "set_tap_target",
          elementId: "new:1",
          pageId: MENU_BOARD_ROOT_PAGE_ID,
        },
      ],
    });
    expect(counter.changed).toBe(true);
    const counterScreen = await pairScreen(
      owner.session,
      counterId,
      "Counter TV",
      base,
    );
    const summary = await boardOf(base, owner, counterId);
    await press("menu_board.publish", {
      boardId: counterId,
      documentRevision: summary.documentRevision,
      expectedReleaseRevision: null,
    });
    const onePage = await screenFeed(counterScreen, true);
    expect(onePage.release).toMatchObject({
      boardId: counterId,
      releaseRevision: 1,
    });
    expect(onePage.release?.elements.map((each) => each.id)).toContain(
      counter.elements[1],
    );
    expect(onePage.text).not.toMatch(/"pages"|"pageId"|"tap"/u);

    const lines = {
      page: await activityCounts(fixture, "page"),
      agent: await activityCounts(fixture, "agent"),
    };
    expect(lines.agent).toEqual(
      expect.arrayContaining([
        { operation: "menu_board.edit", status: "done", n: 1 },
        { operation: "menu_board.edit_undo", status: "done", n: 1 },
        { operation: "menu_board.publish", status: "done", n: 1 },
      ]),
    );
    await keep(
      FOLDER,
      "journey.json",
      JSON.stringify({
        status: "passed",
        substituted: [
          "model provider (a script that only chooses tool calls)",
          "Browser Run (a local Chrome; the Portal's build answers its requests)",
          "the network of the player's browser (it gets the feed that the Worker gave the journey)",
        ],
        real: [
          "Pantry Worker, the board room and its socket, and the screen feed",
          "the Portal's build of the screenshot page and of the fonts",
          "the Portal's player of a shop screen, in a local Chrome",
          "Commerce fixture Worker",
        ],
        operations: [
          "menu_board.edit",
          "menu_board.edit_undo",
          "menu_board.publish",
        ],
        pictures: [
          "page-3-drinks-with-cut-text.jpg",
          "page-1-menu.jpg",
          "page-2-pastries.jpg",
          "page-3-drinks.jpg",
          "tablet-after-a-tap-on-pastries.jpg",
        ],
        results,
        lines,
      }),
    );
  },
);

it(
  "keeps each element on its page when two people change the pages together, and makes a new page for each new call",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    await openDemoShop(owner, `${MERCHANT}_together`);
    await grantToRoles(owner, [
      CAPABILITY_KEYS.commerceMenuDraftEdit,
      CAPABILITY_KEYS.commerceMenuDraftRead,
    ]);
    const base = controlBase(organisationId);
    const press = async (
      operation: string,
      input: Record<string, unknown>,
      key?: string,
    ): Promise<Changed> => {
      const made = await operate(fixture, owner, operation, input, key);
      expect(made.status, JSON.stringify(made.body)).toBe(200);
      return (made.body as { outcome: Changed }).outcome;
    };
    const box = { x: 60, y: 60, width: 400, height: 90 };
    const results: Record<string, unknown> = {};

    const sharedId = await makeBoard(
      base,
      owner,
      "Shared",
      "canvas_tablet",
      "blank",
    );
    const made = await press("menu_board.edit", {
      boardId: sharedId,
      edits: [
        { kind: "rename_page", pageId: MENU_BOARD_ROOT_PAGE_ID, title: "A" },
        { kind: "add_page", title: "B" },
        text("On A", box),
        { ...text("On B", box), pageId: "new:1" },
      ],
    });
    const pageB = made.pages[1];
    if (typeof pageB !== "string") throw new Error("No page B");
    const socket = `${base}/menu-boards/${sharedId}/socket`;
    const one = await BoardPeer.open(socket, owner.session);
    const two = await BoardPeer.open(socket, admin.session);
    const handText = (id: string, pageId?: string): MenuBoardElement => ({
      id,
      kind: "text",
      placement: {
        frameId: "canvas",
        order: 50,
        rect: { x: 60, y: 300, width: 400, height: 90 },
        constraints: { horizontal: "scale", vertical: "scale" },
      },
      text: id,
      ...(pageId === undefined ? {} : { pageId }),
    });
    const both = <Value>(read: (peer: BoardPeer) => Value): Value[] =>
      [one, two].map(read);
    const pageOf = (peer: BoardPeer, id: string): string | null => {
      const board = peer.read();
      const found = board.elements.find((each) => each.id === id);
      return found === undefined ? null : menuBoardElementPageId(found);
    };
    try {
      const added = one.doc.addElement(handText("element_one"));
      const moved = two.doc.movePage(pageB, 0);
      await one.submit("one-adds", added);
      await two.submit("two-moves", moved);
      await expect
        .poll(() => both((peer) => peer.read().pages.map((page) => page.title)))
        .toEqual([
          ["B", "A"],
          ["B", "A"],
        ]);
      await expect
        .poll(() => both((peer) => pageOf(peer, "element_one")))
        .toEqual([MENU_BOARD_ROOT_PAGE_ID, MENU_BOARD_ROOT_PAGE_ID]);

      await one.submit(
        "one-adds-page",
        one.doc.addPage({ id: "page_by_hand", title: "New" }),
      );
      await expect
        .poll(() => two.read().pages.map((page) => page.id))
        .toContain("page_by_hand");
      await two.submit(
        "two-fills-page",
        two.doc.addElement(handText("element_two", "page_by_hand")),
      );
      await expect.poll(() => pageOf(one, "element_two")).toBe("page_by_hand");
      const kept = one.doc.removePage("page_by_hand", true);
      expect(kept).toMatchObject({
        ok: false,
        error: { code: "record_conflict" },
      });
      expect(pageOf(one, "element_two")).toBe("page_by_hand");
      await two.submit(
        "two-empties-page",
        two.doc.removeElement("element_two"),
      );
      await expect.poll(() => pageOf(one, "element_two")).toBeNull();
      await one.submit(
        "one-takes-page-back",
        one.doc.removePage("page_by_hand", true),
      );
      await expect
        .poll(() => both((peer) => peer.read().pages.map((page) => page.title)))
        .toEqual([
          ["B", "A"],
          ["B", "A"],
        ]);

      const late = one.doc.addElement(handText("element_late"));
      const removed = two.doc.removePage(MENU_BOARD_ROOT_PAGE_ID);
      await one.submit("one-adds-late", late);
      await two.submit("two-removes-root", removed);
      await expect
        .poll(() =>
          both((peer) => ({
            pages: peer.read().pages.map((page) => page.title),
            shown: peer.read().elements.map((each) => each.id),
            unplaced: peer.read().unplaced.map((each) => each.id),
          })),
        )
        .toEqual(
          both(() => ({
            pages: ["B"],
            shown: [made.elements[3]],
            unplaced: ["element_late"],
          })),
        );
      const summary = await boardOf(base, owner, sharedId);
      const unplaced = await operate(fixture, owner, "menu_board.publish", {
        boardId: sharedId,
        documentRevision: summary.documentRevision,
        expectedReleaseRevision: null,
      });
      expect(unplaced.status).toBe(422);
      expect(unplaced.body).toMatchObject({ error: "menu_board_unplaced" });
      results.together = { pages: one.read().pages, unplaced: unplaced.body };
    } finally {
      await closeSocket(one.socket);
      await closeSocket(two.socket);
    }

    const fullId = await makeBoard(
      base,
      owner,
      "Full",
      "canvas_tablet",
      "blank",
    );
    const small = (index: number): Record<string, unknown> =>
      text(`Line ${String(index + 1)}`, {
        x: 20 + (index % 8) * 140,
        y: 20 + Math.floor(index / 8) * 100,
        width: 130,
        height: 60,
      });
    for (const [from, to] of [
      [0, 20],
      [20, 40],
      [40, 48],
    ] as const)
      await press("menu_board.edit", {
        boardId: fullId,
        edits: Array.from({ length: to - from }, (_, at) => small(from + at)),
      });
    const overfull = await operate(fixture, owner, "menu_board.edit", {
      boardId: fullId,
      edits: [small(48)],
    });
    expect(overfull.status).toBe(422);
    expect(overfull.body).toMatchObject({
      error: "menu_board_edit_invalid",
      detail: { index: 0 },
    });
    const second = await press("menu_board.edit", {
      boardId: fullId,
      edits: [
        { kind: "add_page", title: "More" },
        { ...small(48), pageId: "new:0" },
      ],
    });
    const morePage = second.pages[0];
    const moreText = second.elements[1];
    if (typeof morePage !== "string" || typeof moreText !== "string")
      throw new Error("The call named no page and no text");

    const key = `journey-specials-${crypto.randomUUID()}`;
    const specials = {
      boardId: fullId,
      edits: [{ kind: "add_page", title: "Specials" }],
    };
    const firstCall = await press("menu_board.edit", specials, key);
    const sameCall = await press("menu_board.edit", specials, key);
    expect(sameCall.pages).toEqual(firstCall.pages);
    const firstSpecials = firstCall.pages[0];
    await press("menu_board.edit", {
      boardId: fullId,
      edits: [{ kind: "rename_page", pageId: firstSpecials, title: "Today" }],
    });
    const laterCall = await press("menu_board.edit", {
      boardId: fullId,
      edits: [
        { kind: "add_page", title: "Specials" },
        { ...text("Soup", box), pageId: "new:0" },
      ],
    });
    const laterSpecials = laterCall.pages[0];
    expect(laterSpecials).not.toBe(firstSpecials);
    const reader = await BoardPeer.open(
      `${base}/menu-boards/${fullId}/socket`,
      owner.session,
    );
    try {
      const board = reader.read();
      expect(board.pages).toEqual([
        { id: MENU_BOARD_ROOT_PAGE_ID, title: "" },
        { id: morePage, title: "More" },
        { id: firstSpecials, title: "Today" },
        { id: laterSpecials, title: "Specials" },
      ]);
      const idsOn = (pageId: string | null | undefined): readonly string[] =>
        board.elements
          .filter((each) => menuBoardElementPageId(each) === pageId)
          .map((each) => each.id);
      expect(idsOn(MENU_BOARD_ROOT_PAGE_ID)).toHaveLength(48);
      expect(idsOn(morePage)).toEqual([moreText]);
      expect(idsOn(firstSpecials)).toEqual([]);
      expect(idsOn(laterSpecials)).toEqual([laterCall.elements[1]]);
      expect(board.unplaced).toEqual([]);
      results.calls = { firstCall, sameCall, laterCall, pages: board.pages };
    } finally {
      await closeSocket(reader.socket);
    }
    await keep(
      FOLDER,
      "together.json",
      JSON.stringify({
        status: "passed",
        substituted: [],
        real: ["Pantry Worker, the board room and its socket"],
        operations: ["menu_board.edit", "menu_board.publish"],
        results,
      }),
    );
  },
);

const SMALL_TABLET = { width: 600, height: 450 };
const SHOWN = `JSON.stringify([...document.querySelectorAll("[data-element-id]")].map((element) => element.dataset.elementId).sort())`;

async function playTablet(
  token: string,
  feedText: string,
  board: Readonly<{
    pastries: string;
    drinks: string;
    markId: string | null | undefined;
    release: MenuBoardRelease;
  }>,
): Promise<unknown> {
  const { pastries, drinks, release } = board;
  const ids = (pageId: string): readonly string[] =>
    menuBoardPageElements(release.pages, release.elements, pageId)
      .map((element) => element.id)
      .sort();
  const tapTo = (pageId: string): string =>
    `.menu-board-tap[data-tap-page="${pageId}"]`;
  const mark = `.menu-board-tap[data-tap-for="${String(board.markId)}"]`;
  const steps: readonly PlayerStep[] = [
    { kind: "wait", selector: tapTo(pastries) },
    { kind: "read", name: "first", expression: SHOWN },
    {
      kind: "read",
      name: "control",
      expression: `(() => {
        const control = document.querySelector(${JSON.stringify(mark)});
        const box = control.getBoundingClientRect();
        const drawn = document
          .querySelector('[data-element-id="' + control.dataset.tapFor + '"]')
          .getBoundingClientRect();
        return JSON.stringify({
          tag: control.tagName,
          name: control.getAttribute("aria-label"),
          element: control.dataset.tapFor,
          width: box.width,
          height: box.height,
          drawn: { width: drawn.width, height: drawn.height },
        });
      })()`,
    },
    { kind: "tap", selector: mark },
    { kind: "wait", selector: tapTo(MENU_BOARD_ROOT_PAGE_ID) },
    { kind: "read", name: "afterTap", expression: SHOWN },
    { kind: "picture", name: "tablet-after-a-tap-on-pastries" },
    { kind: "key", key: "Tab" },
    {
      kind: "read",
      name: "focused",
      expression: `JSON.stringify(document.activeElement?.getAttribute("aria-label") ?? null)`,
    },
    { kind: "key", key: "Enter" },
    { kind: "wait", selector: tapTo(drinks) },
    { kind: "read", name: "afterEnter", expression: SHOWN },
    { kind: "tap", selector: tapTo(drinks) },
    { kind: "wait", selector: tapTo(MENU_BOARD_ROOT_PAGE_ID) },
    { kind: "read", name: "onDrinks", expression: SHOWN },
    { kind: "pass", ms: 59_000 },
    { kind: "read", name: "beforeTheMinute", expression: SHOWN },
    { kind: "pass", ms: 2_000 },
    { kind: "read", name: "afterTheMinute", expression: SHOWN },
  ];
  const played = await env.BROWSER_RUN_ADAPTER.fetch("http://adapter/player", {
    method: "POST",
    body: JSON.stringify({
      viewport: SMALL_TABLET,
      token,
      feed: feedText,
      steps,
    } satisfies PlayerOptions),
  });
  const body = (await played.json()) as {
    success: boolean;
    result?: PlayerResult;
    errors?: unknown;
  };
  if (!body.success || body.result === undefined)
    throw new Error(`The player did not play: ${JSON.stringify(body.errors)}`);
  const { reads, pictures, feedReads } = body.result;
  expect(feedReads[0]).toMatchObject({
    authorization: `Bearer ${token}`,
    [MENU_SCREEN_PAGES_HEADER]: "1",
  });
  expect(reads.first).toEqual(ids(MENU_BOARD_ROOT_PAGE_ID));
  expect(reads.control).toMatchObject({
    tag: "BUTTON",
    name: "Open Pastries",
    element: board.markId,
    drawn: { width: 20, height: 20 },
  });
  const control = reads.control as { width: number; height: number };
  expect(control.width).toBeCloseTo(44, 0);
  expect(control.height).toBeCloseTo(44, 0);
  expect(reads.afterTap).toEqual(ids(pastries));
  expect(reads.focused).toBe("Open Menu");
  expect(reads.afterEnter).toEqual(ids(MENU_BOARD_ROOT_PAGE_ID));
  expect(reads.onDrinks).toEqual(ids(drinks));
  expect(reads.beforeTheMinute).toEqual(ids(drinks));
  expect(reads.afterTheMinute).toEqual(ids(MENU_BOARD_ROOT_PAGE_ID));
  for (const [name, picture] of Object.entries(pictures)) {
    const bytes = decodeBase64(picture);
    if (bytes === null) throw new Error("The picture is not base64");
    await keep(FOLDER, `${name}.jpg`, bytes);
  }
  return { reads, feedReads: feedReads.length };
}

async function screenFeed(
  token: string,
  pages: boolean,
): Promise<Readonly<{ text: string; release: MenuBoardRelease | null }>> {
  const response = await exports.default.fetch(`${ORIGIN}/v1/screens/feed`, {
    headers: {
      Authorization: `Bearer ${token}`,
      ...(pages ? { [MENU_SCREEN_PAGES_HEADER]: "1" } : {}),
    },
  });
  expect(response.status).toBe(200);
  const text = await response.text();
  const parsed = parseMenuScreenFeed(JSON.parse(text));
  if (parsed === null)
    throw new Error(`The screen feed did not parse: ${text}`);
  return { text, release: parsed.release };
}

function tapsOf(
  release: MenuBoardRelease,
): readonly (readonly (string | undefined)[])[] {
  return release.elements
    .flatMap((element) =>
      element.tap === undefined ? [] : [[element.id, element.tap.pageId]],
    )
    .sort();
}
