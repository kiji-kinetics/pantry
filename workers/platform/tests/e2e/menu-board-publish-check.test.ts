// CAFE-01, a full menu on the screens: a menu of 48 items fits each fixed
// layout, Sous Chef sees it in the fonts of the screens, and its request to
// publish a board passes a check of the draft before a person gets the card.
//
// The owner has a published menu of 48 items in five sections, and three
// boards on the fixed layouts that cut a long list off before: two columns on
// a TV, a list on a portrait TV and two columns on a tablet. Sous Chef looks
// at each of them: a Chrome draws the draft with the renderer of the TV, and
// the page reports no text that is cut off and no font that is missing. The
// fonts come from the Portal's build, as on a screen.
//
// The owner also has a Window board with a notice that is too long for its
// box, and a paired screen. She asks Sous Chef to publish it. The gate draws
// the draft and refuses: nobody gets a card. She says to publish it as it
// is: the card then names the cut text, and she says no. Sous Chef gives the
// notice room, publishes the new draft, and the card names no cut text. She
// allows it and the screen plays the release. A press in the board editor
// publishes a draft with a cut text at once: the person has it in front of
// them.
//
// The model answers from a script and only chooses the tool calls. Artifact:
// output/menu-board-publish-check/ with one picture for each fixed layout
// and journey.json.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  MENU_BOARD_SCREENSHOT_WINDOW,
  type MenuBoardSummary,
} from "@kiji-kinetics/cafe-control-api";
import {
  newConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  MENU_BOARD_LAYOUTS,
  type MenuBoardLayout,
} from "@kiji-kinetics/menu-board-crdt/board";
import { decodeBase64, isRecord } from "@kiji-kinetics/std";

import {
  publishMenuDraftAs,
  readMenuDraftAs,
} from "./cafe-menu-journey-support";
import { ChatSteps } from "./chat-steps-support";
import { controlBase, send } from "./device-fleet-support";
import { boardIdOf, feed, pairScreen } from "./menu-board-journey-support";
import { createConversation, installMemoryFixture } from "./memory-support";
import {
  activityCounts,
  decideOperation,
  grantToRoles,
  openDemoShop,
  operate,
  waitingOperations,
} from "./operation-support";

const MERCHANT = "merchant_menu_board_publish_check";
const FOLDER = "menu-board-publish-check";
/** The menu: the title of each section with its items. The draft starts with "Menu". */
const MENU: Readonly<Record<string, readonly string[]>> = {
  Menu: [
    "Soup of the day with bread",
    "Mushroom and miso quiche",
    "Smoked duck sandwich",
    "Winter vegetable salad",
  ],
  Financiers: [
    "Black sesame financier",
    "Hazelnut financier",
    "Maple financier",
    "Matcha financier",
    "Ginger citrus financier",
    "Apple cinnamon financier",
    "Coffee financier",
    "Houjicha financier",
    "Chestnut financier",
    "Pistachio financier",
    "Brown butter financier",
    "Yuzu financier",
  ],
  Pies: [
    "Steak and pepper pie",
    "Beef and carrot pie",
    "Taiwanese braised beef pie",
    "Curry chicken pie",
    "Chicken and vegetables pie",
    "Chicken and leek pie",
    "Pumpkin and sage pie",
    "Salmon and dill pie",
    "Lamb and rosemary pie",
    "Mushroom and thyme pie",
  ],
  Pastries: [
    "Apple pastry",
    "Pear pastry",
    "Nectarine pastry",
    "Candied orange madeleine",
    "Chestnut tart",
    "Apple and calvados turnover",
    "Pistachio escargot",
    "Buckwheat canelé",
    "Almond croissant",
    "Kouign-amann",
  ],
  Drinks: [
    "Pour-over coffee",
    "Espresso",
    "Caffè latte",
    "Matcha latte",
    "Houjicha latte",
    "Black sesame latte",
    "Ginger latte",
    "Yuzu honey tea",
    "Roasted rice latte",
    "Brown sugar milk",
    "Hot chocolate with sea salt",
    "Sparkling plum soda",
  ],
};
/** The fixed layouts that cut a menu of 48 items off before, by the title of their board. */
const FIXED: Readonly<Record<string, MenuBoardLayout>> = {
  "Counter TV": "two_columns",
  "Door TV": "portrait_list",
  "Table tablet": "tablet_two_columns",
};
const NOTICE =
  "Fresh from the oven at ten and at three. Ask at the counter for a warm one.";
/** A box that is too small for the notice, and one with room for it. */
const SMALL_BOX = { x: 1100, y: 40, width: 300, height: 60 };
const LARGE_BOX = { x: 1100, y: 20, width: 460, height: 120 };

type Look = Readonly<{ faults: readonly unknown[]; prices: string }>;
type Staged = Readonly<{
  kind: string;
  facts?: readonly Readonly<{ label: string; after: string | null }>[];
}>;

it(
  "shows a menu of 48 items whole on each fixed layout, and checks the draft that Sous Chef asks to publish before a person gets the card",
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
    const edit = async (
      operation: "menu_draft.edit" | "menu_board.edit",
      input: Record<string, unknown>,
    ): Promise<readonly (string | null)[]> => {
      const made = await operate(fixture, owner, operation, input);
      expect(made.status, JSON.stringify(made.body)).toBe(200);
      const { outcome } = made.body as {
        outcome: { records?: (string | null)[]; elements?: (string | null)[] };
      };
      return outcome.records ?? outcome.elements ?? [];
    };

    // 1. The menu of 48 items, open to guests.
    const titles = Object.keys(MENU).slice(1);
    const added = await edit("menu_draft.edit", {
      edits: titles.map((title) => ({ kind: "add_section", title })),
    });
    const draft = (await readMenuDraftAs(base, owner.session)).draft;
    const sectionIds = [draft.sections[0]?.id ?? "", ...added];
    let item = 0;
    for (const [index, names] of Object.values(MENU).entries())
      await edit("menu_draft.edit", {
        edits: names.map((title) => ({
          kind: "add_item",
          productId: products[item++ % products.length],
          title,
          description: "Made in the shop every morning.",
          sectionId: sectionIds[index],
        })),
      });
    const menu = await readMenuDraftAs(base, owner.session);
    expect(menu.draft.items).toHaveLength(48);
    const opened = await publishMenuDraftAs(base, owner.session, menu.revision);
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);

    // 2. Sous Chef looks at the three fixed layouts.
    const chat = newConversationId();
    await createConversation(owner, chat, fixture.route);
    const looks: Record<string, unknown> = {};
    for (const [title, layout] of Object.entries(FIXED)) {
      const boardId = await makeBoard(base, owner, title, layout);
      await model.turn(fixture, owner, chat, `How does ${title} look?`, [
        model.find("menu_board_screenshot"),
        model.call("menu_board_screenshot", { boardId, languages: [] }),
        model.reply("Each item shows."),
      ]);
      const look = model.lastValue<Look>();
      // No text is cut off, and the fonts of the Portal are in the picture.
      expect(look.faults, title).toEqual([]);
      const picture = lastPicture(model);
      expect(jpegSize(picture)).toEqual(
        MENU_BOARD_SCREENSHOT_WINDOW[MENU_BOARD_LAYOUTS[layout].shape],
      );
      await keep(`${layout.replaceAll("_", "-")}.jpg`, picture);
      looks[layout] = look;
    }

    // 3. The Window board has a notice that is too long for its box, and a
    //    screen plays the board.
    const windowId = await makeBoard(base, owner, "Window", "canvas_landscape");
    const [noticeId] = await edit("menu_board.edit", {
      boardId: windowId,
      edits: [
        { kind: "add_text", frameId: "canvas", text: NOTICE, ...SMALL_BOX },
      ],
    });
    const screen = await pairScreen(owner.session, windowId, "Window TV", base);
    const publish = async (
      words: string,
      more: Readonly<Record<string, unknown>> = {},
    ): Promise<string> => {
      const board = await boardOf(base, owner, windowId);
      await model.turn(fixture, owner, chat, words, [
        model.find("menu_board_publish"),
        model.call("menu_board_publish", {
          boardId: windowId,
          documentRevision: board.documentRevision,
          expectedReleaseRevision: board.release?.releaseRevision ?? null,
          ...more,
        }),
        model.reply("I told the owner."),
      ]);
      return model.lastOutput();
    };
    const waiting = (): Promise<readonly PendingOperation[]> =>
      waitingOperations(fixture, owner);

    // 4. Sous Chef asks to publish: the gate looks at the draft first.
    const { output: refused } = JSON.parse(
      await publish("Put the Window menu on the screen."),
    ) as { output: string };
    expect(refused).toContain("A screen cuts text of this draft off.");
    expect(refused).toContain("Nothing changed.");
    expect(refused).toContain(
      JSON.stringify({ elementIds: [noticeId], texts: 1 }),
    );
    expect(await waiting()).toEqual([]);
    expect((await feed(screen)).release).toBeNull();

    // 5. The owner says to publish it as it is. The card names the cut text,
    //    and she says no.
    const passed = await publish("Publish it as it is.", {
      publishCutText: true,
    });
    expect(passed).toContain("operation_staged");
    const [withCut, ...others] = await waiting();
    expect(others).toEqual([]);
    if (withCut === undefined) throw new Error("No card waits");
    expect(withCut).toMatchObject({
      operation: "menu_board.publish",
      level: 2,
    });
    expect(withCut.facts.at(-1)).toMatchObject({
      label: { en: "Texts that a screen cuts off" },
      after: "1",
    });
    model.add(model.tell("The Window menu is not on the screen."));
    const declined = await decideOperation(fixture, owner, withCut, "refuse");
    expect(declined.status, JSON.stringify(declined.body)).toBe(200);
    await model.settled(owner, chat);
    expect((await feed(screen)).release).toBeNull();

    // 6. Sous Chef gives the notice room and publishes the new draft: the
    //    card names no cut text. The owner allows it, and the screen plays it.
    await model.turn(fixture, owner, chat, "Give the notice more room.", [
      model.find("menu_board_edit"),
      model.call("menu_board_edit", {
        boardId: windowId,
        edits: [{ kind: "place_on_canvas", elementId: noticeId, ...LARGE_BOX }],
      }),
      model.reply("The notice has room."),
    ]);
    expect(model.lastValue<Staged>().kind).toBe("operation_staged");
    await allow(fixture, owner, model, chat, "The notice has room.");
    const corrected = await publish("Now put it on the screen.");
    expect(corrected).toContain("operation_staged");
    const [clean] = await waiting();
    if (clean === undefined) throw new Error("No card waits");
    expect(clean.facts.map((fact) => fact.label.en)).not.toContain(
      "Texts that a screen cuts off",
    );
    await allow(
      fixture,
      owner,
      model,
      chat,
      "The Window menu is on the screen.",
    );
    const live = (await feed(screen)).release;
    expect(live).toMatchObject({ boardId: windowId, releaseRevision: 1 });
    expect(
      live?.elements.find((element) => element.id === noticeId),
    ).toMatchObject({ placement: { rect: LARGE_BOX } });

    // 7. A press in the board editor publishes a draft with a cut text.
    await edit("menu_board.edit", {
      boardId: windowId,
      edits: [{ kind: "place_on_canvas", elementId: noticeId, ...SMALL_BOX }],
    });
    const board = await boardOf(base, owner, windowId);
    const pressed = await operate(fixture, owner, "menu_board.publish", {
      boardId: windowId,
      documentRevision: board.documentRevision,
      expectedReleaseRevision: 1,
    });
    expect(pressed.status, JSON.stringify(pressed.body)).toBe(200);
    expect((await feed(screen)).release).toMatchObject({ releaseRevision: 2 });

    const lines = await activityCounts(fixture, "agent");
    expect(lines).toEqual(
      expect.arrayContaining([
        { operation: "menu_board.publish", status: "done", n: 1 },
      ]),
    );
    const written = await env.JOURNEY_ARTIFACTS.fetch(
      `https://artifacts.test/${FOLDER}/journey.json`,
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          substituted: [
            "model provider (a script that only chooses tool calls)",
            "Browser Run (a local Chrome; the Portal's build answers its requests)",
          ],
          real: [
            "Pantry Worker, the board room and the screen feed",
            "the Portal's build of the screenshot page and of the fonts",
            "Commerce fixture Worker",
          ],
          menu: { sections: menu.draft.sections.length, items: 48 },
          looks,
          publication: {
            refused,
            cardWithCutText: withCut.facts,
            card: clean.facts,
          },
          lines,
        }),
      },
    );
    expect(written.status, await written.text()).toBe(200);
  },
);

type Fixture = Awaited<ReturnType<typeof installMemoryFixture>>;
type Owner = Fixture["author"];

async function makeBoard(
  base: string,
  owner: Owner,
  title: string,
  layout: MenuBoardLayout,
): Promise<string> {
  const created = await send(`${base}/menu-boards`, owner.session, "POST", {
    title,
    layout,
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  return boardIdOf(created.body);
}

async function boardOf(
  base: string,
  owner: Owner,
  boardId: string,
): Promise<MenuBoardSummary> {
  const read = await send(`${base}/menu-boards`, owner.session, "GET");
  const { boards } = read.body as { boards: readonly MenuBoardSummary[] };
  const board = boards.find((candidate) => candidate.boardId === boardId);
  if (board === undefined) throw new Error(`No board ${boardId}`);
  return board;
}

/** The owner allows the card that waits, and the agent hears the end. */
async function allow(
  fixture: Fixture,
  owner: Owner,
  model: ChatSteps,
  chat: ReturnType<typeof newConversationId>,
  words: string,
): Promise<void> {
  const [card] = await waitingOperations(fixture, owner);
  if (card === undefined) throw new Error("No card waits");
  model.add(model.tell(words));
  const allowed = await decideOperation(fixture, owner, card, "allow");
  expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  await model.settled(owner, chat);
}

async function keep(name: string, body: Uint8Array): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `https://artifacts.test/${FOLDER}/${name}`,
    { method: "PUT", body: new Uint8Array(body) },
  );
  expect(written.status, await written.text()).toBe(200);
}

/** The newest picture that the model got. */
function lastPicture(model: ChatSteps): Uint8Array {
  const request: unknown = JSON.parse(model.requests.at(-1) ?? "{}");
  const pictures = recordsOf(request, "messages").flatMap((message) =>
    recordsOf(message, "content").flatMap((part) => {
      const url = isRecord(part.image_url) ? String(part.image_url.url) : "";
      const bytes = decodeBase64(url.replace("data:image/jpeg;base64,", ""));
      return url === "" || bytes === null ? [] : [bytes];
    }),
  );
  const picture = pictures.at(-1);
  if (picture === undefined) throw new Error("The model got no picture");
  return picture;
}

function recordsOf(value: unknown, key: string): Record<string, unknown>[] {
  const list = isRecord(value) ? value[key] : null;
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

/** The size in the first frame header of a JPEG file. */
function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 2;
  while (at + 9 < bytes.length) {
    const marker = view.getUint8(at + 1);
    if (marker === 0xc0 || marker === 0xc2)
      return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    at += 2 + view.getUint16(at + 2);
  }
  throw new Error("The picture is not a JPEG file");
}
