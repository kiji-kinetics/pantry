// CAFE-01, "Sous Chef looks at a menu": the agent sees the menu that it made
// and corrects it before a person publishes it. The owner has a published
// menu, a board on the free canvas and a photo in the library. Sous Chef puts
// the photo and a notice on the board. The notice is too long for its box and
// lies on the list of drinks. The screenshot is a real one: a Chrome draws the
// draft with the renderer of the editor and the TV, and the model request
// carries the picture and the faults that the page measured. Sous Chef moves
// the notice and looks again: no fault is left. All of this is a draft: the
// public address of the photo answers nothing. When the owner takes the right
// to read the menu draft away, Sous Chef gets no picture.
//
// Artifact: output/menu-board-screenshot/ with before.jpg, after.jpg and
// journey.json.
import { env, exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { MENU_BOARD_SCREENSHOT_WINDOW } from "@kiji-kinetics/cafe-control-api";
import { decodeBase64, isRecord } from "@kiji-kinetics/std";
import { revokeGrant } from "./access-route-support";
import {
  BASE,
  ORIGIN,
  addDraftSections,
  boardIdOf,
  changeDraft,
  delivered,
  installBoardJourney,
  menuRevision,
  readHeaders,
  redactIds,
  send,
  toolOutput,
  type BoardJourney,
} from "./menu-board-journey-support";
import { sendListingMessage } from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  ROOT_TS,
  openRouterText,
  openRouterToolCall,
} from "./slack-journey-support";

const PHOTO_ALT = "Morning bake on the counter";
const NOTICE =
  "Fresh from the oven at ten and at three. Ask at the counter for a warm one.";
/** A small box on the first items of the drinks. */
const BAD_PLACE = { x: 48, y: 250, width: 300, height: 64 };
/** The free room below the two lists. */
const GOOD_PLACE = { x: 48, y: 720, width: 992, height: 120 };
const PHOTO_PLACE = { x: 560, y: 440, width: 480, height: 240 };
const MENU = {
  section_drinks: ["Taro Milk Tea", "Matcha Tea"],
  section_pastries: ["Sesame Financier"],
} as const;

type Look = Readonly<{
  answer: Record<string, unknown>;
  picture: Uint8Array;
}>;
type Script = {
  boardId: string;
  mediaId: string;
  drinksId: string;
  noticeId: string;
  looks: Look[];
  /** The pictures in the first request of the turn without the right. */
  picturesBefore: number;
  refused: Readonly<{ answer: string; pictures: number }> | null;
  steps: number;
};

it(
  "shows Sous Chef its finished menu as a picture, so that it moves the notice that no guest can read",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const script: Script = {
      boardId: "",
      mediaId: "",
      drinksId: "",
      noticeId: "",
      looks: [],
      picturesBefore: 0,
      refused: null,
      steps: 0,
    };
    const journey = await installBoardJourney("look", (body) =>
      respond(script, body),
    );
    await publishMenu(journey);
    script.mediaId = await addPhoto(journey);
    const created = await send(`${BASE}/menu-boards`, journey.owner, "POST", {
      title: "Window",
      layout: "canvas_landscape",
      start: "template",
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    script.boardId = boardIdOf(created.body);

    await sendListingMessage(
      "app_mention",
      "EvLook",
      ROOT_TS,
      "<@U0PANTRY> Put the morning bake photo on the Window menu, and tell guests when we bake.",
    );
    await expect
      .poll(delivered.bind(null, journey.slack), { timeout: 60_000 })
      .toContain("LK_READY");

    const [before, after] = script.looks;
    if (before === undefined || after === undefined)
      throw new Error("Sous Chef did not look two times");
    await keep("before.jpg", new Uint8Array(before.picture));
    await keep("after.jpg", new Uint8Array(after.picture));

    // Both pictures have the shape of the TV, and the first one has the two
    // faults of the notice.
    for (const look of script.looks)
      expect(jpegSize(look.picture)).toEqual(
        MENU_BOARD_SCREENSHOT_WINDOW.landscape,
      );
    expect(before.answer.faults).toEqual([
      expect.objectContaining({
        kind: "text_covered",
        elementId: script.drinksId,
        coveredBy: script.noticeId,
      }),
      expect.objectContaining({
        kind: "text_cut_off",
        elementId: script.noticeId,
        texts: [`${NOTICE.slice(0, 60)}…`],
      }),
    ]);
    // The photo is in the picture, and the notice has its room.
    expect(after.answer.faults).toEqual([]);
    expect(after.answer.documentRevision).toBeGreaterThan(
      Number(before.answer.documentRevision),
    );

    // The board is a draft, so no TV and no guest can load its photo.
    const publicPhoto = await exports.default.fetch(
      `${ORIGIN}/v1/screens/media/${encodeURIComponent(ORGANISATION_ID)}/${script.mediaId}`,
    );
    expect(publicPhoto.status).toBe(404);

    // The owner takes the right to read the menu draft away.
    await revokeGrant(
      ORGANISATION_ID,
      journey.owner,
      "commerce.menu_draft.read",
      "organisation_role",
    );
    await sendListingMessage(
      "message",
      "EvLookRefused",
      "1710000400.000100",
      "How does the Window menu look now?",
      ROOT_TS,
    );
    await expect
      .poll(delivered.bind(null, journey.slack), { timeout: 60_000 })
      .toContain("LK_NOT_SEEN");
    expect(script.refused?.answer).toContain("is not available");
    expect(script.refused?.pictures).toBe(script.picturesBefore);

    await keep(
      "journey.json",
      JSON.stringify({
        substituted: [
          "model provider (deterministic OpenRouter transport)",
          "Slack (signed events)",
          "Browser Run (a local Chrome with no network)",
        ],
        real: [
          "Pantry Worker, the board room and the media library",
          "the Portal's build of the screenshot page",
          "Commerce fixture Worker",
        ],
        looks: script.looks.map((look, index) => ({
          picture: index === 0 ? "before.jpg" : "after.jpg",
          answer: JSON.parse(redactIds(JSON.stringify(look.answer))),
        })),
        publicPhoto: publicPhoto.status,
        withoutTheRight: script.refused,
      }),
    );
  },
);

/** The owner's menu: two sections with their items, open to guests. */
async function publishMenu({ owner, products }: BoardJourney): Promise<void> {
  await addDraftSections(owner, ["Drinks", "Pastries"]);
  await changeDraft(owner, "add-items", (draft) => {
    const added = Object.entries(MENU).flatMap(([sectionId, titles]) =>
      titles.map((title, order) => {
        const productId = products.get(title);
        if (productId === undefined) throw new Error(`No product ${title}`);
        return draft.addItem({
          id: `item_${productId}`,
          productId,
          displayName: title,
          description: "Made in the shop every morning.",
          placement: { sectionId, order },
        });
      }),
    );
    const failed = added.find((result) => !result.ok) ?? added[0];
    if (failed === undefined) throw new Error("No item to add");
    return failed;
  });
  const published = await send(
    `${BASE}/commerce/menu-publication`,
    owner,
    "POST",
    { documentRevision: await menuRevision(owner) },
  );
  expect(published.status, JSON.stringify(published.body)).toBe(200);
}

/** A photo that a browser can draw, in the shop's library. */
async function addPhoto({ owner }: BoardJourney): Promise<string> {
  const png = decodeBase64(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  );
  if (png === null) throw new Error("The photo is not base64");
  const form = new FormData();
  form.set("altText", PHOTO_ALT);
  form.set(
    "photo",
    new File([new Uint8Array(png)], "photo", { type: "image/png" }),
  );
  const added = await exports.default.fetch(`${BASE}/commerce/media/add`, {
    method: "POST",
    headers: { ...readHeaders(owner), "idempotency-key": crypto.randomUUID() },
    body: form,
  });
  expect(added.status, await added.clone().text()).toBe(200);
  const listed = await send(`${BASE}/commerce/media`, owner, "GET");
  const photo = recordsOf(listed.body, "images").find(
    (image) => image.altText === PHOTO_ALT,
  );
  return String(photo?.mediaId);
}

async function keep(name: string, body: BodyInit): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `https://artifacts.test/menu-board-screenshot/${name}`,
    { method: "PUT", body },
  );
  expect(written.status, await written.text()).toBe(200);
}

function respond(script: Script, body: Record<string, unknown>): Response {
  script.steps += 1;
  const last = toolOutput(body);
  const pictures = picturesOf(body);
  switch (script.steps) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        {
          query: "menu_board_screenshot menu_board_read menu_board_edit",
          limit: 8,
        },
        "lk_discover",
      );
    case 2:
      return openRouterToolCall(
        "menu_board_read",
        { boardId: script.boardId },
        "lk_read",
      );
    case 3: {
      const [board] = recordsOf(JSON.parse(last), "boards");
      const drinks = recordsOf(board, "elements").find(
        (element) => element.sectionId === "section_drinks",
      );
      script.drinksId = String(drinks?.id);
      return editBoard(script, "lk_photo", {
        kind: "add_image",
        itemId: script.mediaId,
        text: PHOTO_ALT,
        ...PHOTO_PLACE,
      });
    }
    case 4:
      return editBoard(script, "lk_notice", {
        kind: "add_text",
        frameId: "canvas",
        text: NOTICE,
        ...BAD_PLACE,
      });
    case 5: {
      const edited: unknown = JSON.parse(last);
      const change = isRecord(edited) ? edited.change : null;
      script.noticeId = isRecord(change) ? String(change.elementId) : "";
      return lookAtBoard(script, "lk_look");
    }
    case 6:
      script.looks.push(lookOf(last, pictures));
      return editBoard(script, "lk_move", {
        kind: "place_on_canvas",
        elementId: script.noticeId,
        ...GOOD_PLACE,
      });
    case 7:
      return lookAtBoard(script, "lk_look_again");
    case 8:
      script.looks.push(lookOf(last, pictures));
      return openRouterText("LK_READY", "lk_ready");
    case 9:
      script.picturesBefore = pictures.length;
      return lookAtBoard(script, "lk_no_right");
    case 10:
      script.refused = { answer: last, pictures: pictures.length };
      return openRouterText("LK_NOT_SEEN", "lk_not_seen");
    default:
      throw new Error(`Unexpected look model request ${String(script.steps)}`);
  }
}

function lookAtBoard(script: Script, callId: string): Response {
  return openRouterToolCall(
    "menu_board_screenshot",
    { boardId: script.boardId, languages: [] },
    callId,
  );
}

function lookOf(answer: string, pictures: readonly Uint8Array[]): Look {
  const value: unknown = JSON.parse(answer);
  const picture = pictures.at(-1);
  if (!isRecord(value) || picture === undefined)
    throw new Error(`The model got no picture: ${answer}`);
  return { answer: value, picture };
}

function editBoard(
  script: Script,
  callId: string,
  fields: Readonly<Record<string, unknown>>,
): Response {
  return openRouterToolCall(
    "menu_board_edit",
    {
      boardId: script.boardId,
      elementId: null,
      prop: null,
      before: null,
      text: null,
      title: null,
      itemId: null,
      frameId: null,
      order: null,
      ...fields,
    },
    callId,
  );
}

/** The pictures that a model request carries, from the first to the last. */
function picturesOf(body: Record<string, unknown>): readonly Uint8Array[] {
  return recordsOf(body, "messages").flatMap((message) =>
    recordsOf(message, "content").flatMap((part) => {
      const url = isRecord(part.image_url) ? String(part.image_url.url) : "";
      const bytes = decodeBase64(url.replace("data:image/jpeg;base64,", ""));
      return url === "" || bytes === null ? [] : [bytes];
    }),
  );
}

/** The records of a list in a JSON answer; none when there is no list. */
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
