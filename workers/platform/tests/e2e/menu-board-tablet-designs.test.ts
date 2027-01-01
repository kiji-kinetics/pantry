import { expect, it } from "vitest";
import { newConversationId } from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  MENU_BOARD_ROOT_PAGE_ID,
  menuBoardPageElements,
} from "@kiji-kinetics/menu-board-crdt";

import type { PlayerStep } from "../browser-player-adapter";
import {
  publishMenuDraftAs,
  readMenuDraftAs,
} from "./cafe-menu-journey-support";
import { ChatSteps } from "./chat-steps-support";
import { controlBase } from "./device-fleet-support";
import { closeSocket } from "./hibernatable-socket-support";
import { BoardPeer, pairScreen } from "./menu-board-journey-support";
import { boardOf, keep, lastPicture } from "./menu-board-look-support";
import { playBoard, screenFeed } from "./menu-board-player-support";
import { createConversation, installMemoryFixture } from "./memory-support";
import { grantToRoles, openDemoShop, operate } from "./operation-support";

const MERCHANT = "merchant_menu_board_tablet_designs";
const FOLDER = "menu-board-tablet-designs";
const TABLET = { width: 1194, height: 834 };
const TABLET_ONLY = /"contents"|"strip"|"story"|"journal"|"condensed"/u;
const MENU = [
  ["Almond croissant", "Kouign-amann", "Pain au chocolat"],
  ["Pour-over coffee", "Matcha latte", "Houjicha latte", "Espresso"],
  ["Steak and pepper pie", "Curry chicken pie"],
] as const;

type Look = Readonly<{
  faults: readonly Readonly<{ kind: string; elementId?: string }>[];
}>;
type Shown = Readonly<{
  page: string | null;
  title: string | null;
  place: string | null;
  story: string | null;
}>;
type Slid = Readonly<{ current: string | null; left: number; inView: boolean }>;

const SHOWN = `JSON.stringify({
  page: document.querySelector('[data-contents-entry][aria-current="true"]')?.dataset.contentsEntry ?? null,
  title: document.querySelector(".menu-board-section-title")?.textContent ?? null,
  place: document.querySelector(".menu-board-journal-line")?.lastElementChild?.textContent ?? null,
  story: document.querySelector("[data-story-item]")?.dataset.storyItem ?? null,
})`;

const AT_REST = `
    for (let at = -1, still = 0; still < 20; ) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      still = strip.scrollLeft === at ? still + 1 : 0;
      at = strip.scrollLeft;
    }`;

function slid(sectionId: string, first = ""): string {
  return `(async () => {
    const strip = document.querySelector(".menu-board-strip");${first}
    const box = strip.getBoundingClientRect();
    const section = strip
      .querySelector('[data-strip-section="${sectionId}"]')
      .getBoundingClientRect();
    return JSON.stringify({
      current: document.querySelector('[data-contents-entry][aria-current="true"]')?.dataset.contentsEntry ?? null,
      left: Math.round(strip.scrollLeft),
      inView: section.left >= box.left - 2 && section.left < box.right,
    });
  })()`;
}

const opened = (entry: string): PlayerStep => ({
  kind: "wait",
  selector: `[data-contents-entry="${entry}"][aria-current="true"]`,
});
const tapEntry = (entry: string): PlayerStep => ({
  kind: "tap",
  selector: `[data-contents-entry="${entry}"]`,
});

it(
  "makes a Journal and a Slip for a tablet, lets Sous Chef complete a page, plays both for a guest, and gives an older player a form that it can read",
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
    const press = async <Outcome>(
      operation: string,
      input: Record<string, unknown>,
    ): Promise<Outcome> => {
      const made = await operate(fixture, owner, operation, input);
      expect(made.status, JSON.stringify(made.body)).toBe(200);
      return (made.body as { outcome: Outcome }).outcome;
    };

    const added = await press<{ records: readonly string[] }>(
      "menu_draft.edit",
      {
        edits: ["Drinks", "Pies", "Gifts"].map((title) => ({
          kind: "add_section",
          title,
        })),
      },
    );
    const start = (await readMenuDraftAs(base, owner.session)).draft;
    const [drinks = "", pies = "", gifts = ""] = added.records;
    const sectionIds = [start.sections[0]?.id ?? "", drinks, pies];
    await press("menu_draft.edit", {
      edits: MENU.flatMap((titles, section) =>
        titles.map((title, index) => ({
          kind: "add_item",
          productId: products[(section * 4 + index) % products.length],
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
    const published = await publishMenuDraftAs(
      base,
      owner.session,
      menu.revision,
    );
    expect(published.status, JSON.stringify(published.body)).toBe(200);

    const onTv = await operate(fixture, owner, "menu_board.create", {
      title: "TV",
      layout: "canvas_landscape",
      start: "journal",
    });
    expect(onTv.status).toBe(422);
    expect(onTv.body).toMatchObject({ error: "menu_board_start_unfit" });
    const make = async (title: string, design: string): Promise<string> =>
      (
        await press<{ boardId: string }>("menu_board.create", {
          title,
          layout: "canvas_tablet",
          start: design,
        })
      ).boardId;
    const journalId = await make("Table menu", "journal");
    const slipId = await make("Counter menu", "slip");

    const peer = await BoardPeer.open(
      `${base}/menu-boards/${journalId}/socket`,
      owner.session,
    );
    const results: Record<string, unknown> = {};
    const chat = newConversationId();
    await createConversation(owner, chat, fixture.route);
    const look = async (
      boardId: string,
      place: Readonly<{ pageId?: string; sectionId?: string }>,
      name: string,
    ): Promise<string> => {
      await model.turn(fixture, owner, chat, "How does the menu look?", [
        model.find("menu_board_screenshot"),
        model.call("menu_board_screenshot", {
          boardId,
          languages: [],
          ...place,
        }),
        model.reply("I looked at it."),
      ]);
      expect(
        model
          .lastValue<Look>()
          .faults.filter(({ kind }) => kind === "text_cut_off"),
        name,
      ).toEqual([]);
      const picture = lastPicture(model);
      await keep(FOLDER, `${name}.jpg`, picture);
      return picture.join(",");
    };
    let addedPage = "";
    try {
      const kindsOf = (pageId: string): readonly string[] => {
        const board = peer.read();
        return menuBoardPageElements(board.pages, board.elements, pageId)
          .map((element) =>
            element.kind === "featured"
              ? `featured:${element.look ?? ""}`
              : element.kind === "section"
                ? `section:${element.sectionId}`
                : element.kind,
          )
          .sort();
      };
      const board = peer.read();
      expect(board.pages.map(({ id }) => kindsOf(id))).toEqual(
        sectionIds.map((id) => ["contents", "featured:story", `section:${id}`]),
      );

      const box = { frameId: "canvas", x: 506, y: 36, width: 640, height: 700 };
      const refused = await Promise.all(
        [
          { kind: "add_part", text: "section", itemId: "section_nobody" },
          { kind: "add_part", text: "section" },
          { kind: "add_part", text: "contents", itemId: gifts },
          { kind: "add_part", text: "carousel" },
        ].map((edit) =>
          operate(fixture, owner, "menu_board.edit", {
            boardId: journalId,
            edits: [{ ...edit, ...box }],
          }),
        ),
      );
      expect(refused.map(({ status }) => status)).toEqual([422, 422, 422, 422]);
      results.refused = refused.map(({ body }) => body);

      const page = await press<{
        pages: readonly (string | null)[];
        elements: readonly (string | null)[];
      }>("menu_board.edit", {
        boardId: journalId,
        edits: [
          { kind: "add_page", title: "Bestsellers" },
          {
            kind: "add_part",
            text: "section",
            itemId: pies,
            ...box,
            pageId: "new:0",
          },
          {
            kind: "add_item",
            text: "story",
            itemId: itemId("Curry chicken pie"),
            frameId: "canvas",
            x: 0,
            y: 0,
            width: 448,
            height: 900,
            pageId: "new:0",
          },
          {
            kind: "add_part",
            text: "contents",
            frameId: "canvas",
            x: 506,
            y: 792,
            width: 640,
            height: 108,
            pageId: "new:0",
          },
        ],
      });
      addedPage = page.pages[0] ?? "";
      await expect.poll(() => peer.read().pages.length).toBe(4);
      expect(kindsOf(addedPage)).toEqual([
        "contents",
        "featured:story",
        `section:${pies}`,
      ]);
      for (const [index, { id }] of peer.read().pages.entries())
        await look(journalId, { pageId: id }, `journal-${String(index + 1)}`);
      const slipStart = await look(slipId, {}, "slip-start");
      const slipPies = await look(slipId, { sectionId: pies }, "slip-pies");
      expect(slipPies).not.toBe(slipStart);
    } finally {
      await closeSocket(peer.socket);
    }

    const show = async (boardId: string, name: string) => {
      const screen = await pairScreen(owner.session, boardId, name, base);
      const summary = await boardOf(base, owner, boardId);
      await press("menu_board.publish", {
        boardId,
        documentRevision: summary.documentRevision,
        expectedReleaseRevision: null,
      });
      const live = await screenFeed(screen, true);
      const old = await screenFeed(screen, false);
      expect(live.text).toMatch(TABLET_ONLY);
      expect(old.text).not.toMatch(TABLET_ONLY);
      expect(old.text).not.toMatch(/"pages"|"pageId"|"tap"/u);
      const sections = old.release?.elements.flatMap((element) =>
        element.kind === "section" ? [element.sectionId] : [],
      );
      results[`${name} on an older player`] = old.release?.elements;
      return { screen, live, sections };
    };

    const journal = await show(journalId, "Table 4");
    expect(journal.sections).toEqual([sectionIds[0]]);
    const secondPage = journal.live.release?.pages?.[1]?.id ?? "";
    const croissant = itemId("Almond croissant");
    const matcha = itemId("Matcha latte");
    const played = await playBoard(FOLDER, {
      viewport: TABLET,
      token: journal.screen,
      feed: journal.live.text,
      steps: [
        opened(MENU_BOARD_ROOT_PAGE_ID),
        { kind: "read", name: "first", expression: SHOWN },
        tapEntry(secondPage),
        opened(secondPage),
        { kind: "tap", selector: `[data-tap-item="${matcha}"]` },
        { kind: "wait", selector: `[data-story-item="${matcha}"]` },
        { kind: "read", name: "drink", expression: SHOWN },
        { kind: "picture", name: "journal-after-a-tap-on-matcha" },
        tapEntry(addedPage),
        opened(addedPage),
        { kind: "read", name: "bySousChef", expression: SHOWN },
        { kind: "pass", ms: 59_000 },
        { kind: "read", name: "beforeTheMinute", expression: SHOWN },
        { kind: "pass", ms: 2_000 },
        { kind: "read", name: "afterTheMinute", expression: SHOWN },
      ],
    });
    const reads = played.reads as Readonly<Record<string, Shown>>;
    const first = {
      page: MENU_BOARD_ROOT_PAGE_ID,
      title: start.sections[0]?.title,
      place: "01 / 04",
      story: croissant,
    };
    expect(reads.first).toEqual(first);
    expect(reads.drink).toEqual({
      page: secondPage,
      title: "Drinks",
      place: "02 / 04",
      story: matcha,
    });
    expect(reads.bySousChef).toEqual({
      page: addedPage,
      title: "Pies",
      place: "04 / 04",
      story: itemId("Curry chicken pie"),
    });
    expect(reads.beforeTheMinute).toEqual(reads.bySousChef);
    expect(reads.afterTheMinute).toEqual(first);
    results.journal = reads;

    const slip = await show(slipId, "Counter tablet");
    expect(slip.sections).toEqual(sectionIds);
    const slides = (
      await playBoard(FOLDER, {
        viewport: TABLET,
        token: slip.screen,
        feed: slip.live.text,
        steps: [
          opened(sectionIds[0] ?? ""),
          { kind: "read", name: "first", expression: slid(pies) },
          tapEntry(pies),
          opened(pies),
          { kind: "read", name: "pies", expression: slid(pies, AT_REST) },
          { kind: "picture", name: "slip-after-a-tap-on-pies" },
          { kind: "pass", ms: 61_000 },
          { kind: "read", name: "afterTheMinute", expression: slid(pies) },
        ],
      })
    ).reads as Readonly<Record<string, Slid>>;
    expect(slides.first).toMatchObject({ current: sectionIds[0], left: 0 });
    expect(slides.pies).toMatchObject({ current: pies, inView: true });
    expect(slides.pies?.left).toBeGreaterThan(200);
    expect(slides.afterTheMinute).toMatchObject({
      current: sectionIds[0],
      left: 0,
    });
    results.slip = slides;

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
          "menu_board.create",
          "menu_board.edit",
          "menu_board.publish",
        ],
        results,
      }),
    );
  },
);
