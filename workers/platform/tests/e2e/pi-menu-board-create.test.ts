// Plan 40B, the start screen: a new board starts from a layout's template,
// a blank free canvas or a designed menu. The owner makes a blank canvas,
// a Night market board, a Price list and a Leaflet through the Portal's
// operation; a viewer is refused, and a design on a fixed layout is refused. Sous Chef makes a Gallery
// board for a portrait TV with menu_board_create: a wrong start comes back
// in words that it can act on, the board waits on one card for the owner who
// asked, and the board that the allow makes has the Gallery
// style, its photo row, and one band of the same size for each section,
// which together fill the board's width. People open the board in its room
// and see what Sous Chef made.
import { expect, it, type TestContext } from "vitest";
import {
  MENU_BOARD_STYLE_PRESETS,
  type MenuBoardSnapshot,
} from "@kiji-kinetics/menu-board-crdt";
import { isRecord } from "@kiji-kinetics/std";
import { closeSocket } from "./hibernatable-socket-support";
import {
  BASE,
  BoardPeer,
  boardIdOf,
  delivered,
  addDraftSections,
  installBoardJourney,
  redactIds,
  send,
  toolOutput,
  createBoard,
  BOARD_SHOP,
} from "./menu-board-journey-support";
import { decideOperation, waitingOperations } from "./operation-support";
import {
  LISTING_OUTCOME_REPLY,
  sendListingMessage,
} from "./pi-sdk-effect-support";
import {
  ROOT_TS,
  openRouterText,
  openRouterToolCall,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    menuBoardCreate?: Record<string, unknown>;
  }
}

type Script = { outputs: string[]; steps: number; boardId: string };

it(
  "makes boards from a blank canvas, a designed menu and Urk's menu_board_create, and refuses a viewer",
  { timeout: 300_000 },
  async ({ task }: TestContext): Promise<void> => {
    const script: Script = { outputs: [], steps: 0, boardId: "" };
    const journey = await installBoardJourney("create", (body) => respond(script, body));

    // A viewer cannot make a board; a design needs a free canvas layout.
    const viewer = await createBoard(BASE, journey.viewer, {
      title: "Viewer board",
      layout: "canvas_landscape",
      start: "blank",
    });
    expect(viewer.status).toBe(404);
    const fixed = await createBoard(BASE, journey.owner, {
      title: "Wrong",
      layout: "three_columns",
      start: "gallery",
    });
    expect([fixed.status, fixed.body]).toMatchObject([
      422,
      { ok: false, error: "menu_board_start_unfit" },
    ]);

    // The menu gets two more sections, so that a design has three bands.
    await addDraftSections(journey.owner, ["Coffee", "Pastries"]);

    // The owner makes a blank canvas and a Night market board.
    const blank = await made(journey.owner, { title: "Blank", layout: "canvas_tablet", start: "blank" });
    const night = await made(journey.owner, { title: "Pickup", layout: "canvas_landscape", start: "night_market" });
    // The template of the same shape lists the menu's sections, as a design does.
    const template = await made(journey.owner, { title: "Template", layout: "canvas_portrait", start: "template" });
    const templateKinds = template.elements.map((element) => element.kind);
    expect(blank.elements).toEqual([]);
    expect(blank.layout).toBe("canvas_tablet");
    expect(night.style).toMatchObject(MENU_BOARD_STYLE_PRESETS.night_market.style);
    expect(night.elements.map((element) => element.kind)).toEqual([
      "heading",
      "pickup_codes",
      "pickup_codes",
      "order_qr",
    ]);
    expect(night.elements.every((element) => element.placement.frameId === "canvas")).toBe(true);

    // The Price list sets the three sections side by side in three columns.
    const prices = await made(journey.owner, { title: "Prices", layout: "canvas_landscape", start: "price_list" });
    expect(prices.style).toMatchObject({ ...MENU_BOARD_STYLE_PRESETS.newsprint.style, itemRow: "thumbnail" });
    const priceColumns = sectionsOf(prices);
    expect(priceColumns).toHaveLength(3);
    expect(new Set(priceColumns.map((section) => section.rect.x)).size).toBe(3);
    // The Leaflet shows two bands of round photos, and the third section as a
    // short list in a column at their right.
    const leaflet = await made(journey.owner, { title: "Leaflet", layout: "canvas_landscape", start: "leaflet" });
    expect(leaflet.style).toMatchObject({ ...MENU_BOARD_STYLE_PRESETS.white.style, itemRow: "round" });
    const leafletSections = sectionsOf(leaflet);
    expect(leafletSections.map((section) => section.row)).toEqual(["board", "board", "compact"]);
    const [firstBand, , list] = leafletSections;
    expect(list !== undefined && firstBand !== undefined && list.rect.x >= firstBand.rect.x + firstBand.rect.width).toBe(true);

    // Sous Chef makes a Gallery board for the window TV.
    await sendListingMessage(
      "app_mention",
      "EvCreateUrk",
      ROOT_TS,
      "<@U0PANTRY> Make a Gallery menu board for the portrait TV in the window. Call it Window.",
    );
    // A new board waits on one card for the owner, who asked. The card shows
    // the name, the layout and the start, and no board exists before the yes.
    await expect
      .poll(delivered.bind(null, journey.slack), { timeout: 45_000 })
      .toContain("CR_WAITS");
    const before = await send(`${BASE}/menu-boards`, journey.owner, "GET");
    expect(boardsOf(before.body).map((board) => board.title)).not.toContain("Window");
    const owner = { session: journey.owner };
    const [card, ...others] = await waitingOperations(BOARD_SHOP, owner);
    expect(others).toEqual([]);
    expect(card).toMatchObject({
      operation: "menu_board.create",
      level: 2,
      facts: [
        { label: { en: "Menu board" }, after: "Window", written: true },
        { label: { en: "Layout" }, after: "canvas_portrait" },
        { label: { en: "Starts from" }, after: "gallery" },
      ],
    });
    if (card === undefined) throw new Error("No card waits");
    const allowed = await decideOperation(BOARD_SHOP, owner, card, "allow");
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    await expect
      .poll(delivered.bind(null, journey.slack), { timeout: 45_000 })
      .toContain(LISTING_OUTCOME_REPLY);
    const listed = await send(`${BASE}/menu-boards`, journey.owner, "GET");
    const window = boardsOf(listed.body).find((board) => board.title === "Window");
    expect(window).toBeDefined();
    // The answer of the allow names the board that the list shows.
    expect(allowed.body).toMatchObject({ outcome: { boardId: window?.boardId } });
    script.boardId = window?.boardId ?? "";
    const peer = await BoardPeer.open(`${BASE}/menu-boards/${script.boardId}/socket`, journey.staff);
    try {
      const board = peer.read();
      expect(board.layout).toBe("canvas_portrait");
      expect(board.style).toMatchObject({ ...MENU_BOARD_STYLE_PRESETS.gallery.style, itemRow: "gallery" });
      // The design shows each section of the template as one band, with no
      // featured item, and the QR code beside the heading.
      const sections = templateKinds.filter((kind) => kind === "section").length;
      // A new draft starts with one section; the journey added two.
      expect(sections).toBe(3);
      expect(board.elements.map((element) => element.kind)).toEqual([
        "heading",
        ...Array.from({ length: sections }, () => "section"),
        "order_qr",
      ]);
      const bands = board.elements.flatMap((element) =>
        element.kind === "section" && element.placement.frameId === "canvas" ? [element.placement.rect] : []);
      // No band lies on another one, and the bands span the board from margin
      // to margin.
      const covered = bands.filter((rect, index) => bands.slice(index + 1).some((other) =>
        rect.x < other.x + other.width && other.x < rect.x + rect.width &&
        rect.y < other.y + other.height && other.y < rect.y + rect.height));
      expect(covered).toEqual([]);
      expect(Math.min(...bands.map((rect) => rect.x))).toBe(48);
      expect(Math.max(...bands.map((rect) => rect.x + rect.width))).toBeGreaterThanOrEqual(720 - 48 - 1);
      task.meta.menuBoardCreate = {
        substituted: [
          "model provider (deterministic OpenRouter transport)",
          "Slack (signed events)",
        ],
        real: ["Pantry Worker, the board store and its room", "Commerce fixture Worker"],
        refused: { viewer: viewer.status, designOnFixedLayout: fixed.status },
        blank: { layout: blank.layout, elements: blank.elements.length },
        nightMarket: night.elements.map((element) => element.kind),
        priceList: priceColumns.map((section) => section.rect),
        leaflet: leafletSections,
        urk: {
          bands,
          layout: board.layout,
          itemRow: board.style.itemRow,
          background: board.style.background,
          kinds: board.elements.map((element) => element.kind),
        },
        toolOutputs: script.outputs.map(redactIds),
      };
    } finally {
      await closeSocket(peer.socket);
    }
  },
);

async function made(
  authority: Parameters<typeof send>[1],
  body: Parameters<typeof createBoard>[2],
): Promise<MenuBoardSnapshot> {
  const created = await createBoard(BASE, authority, body);
  expect(created.status, JSON.stringify(created.body)).toBe(200);
  const boardId = boardIdOf(created.body);
  const peer = await BoardPeer.open(`${BASE}/menu-boards/${boardId}/socket`, authority);
  try {
    return peer.read();
  } finally {
    await closeSocket(peer.socket);
  }
}

/** The sections of a canvas board in their order, with their row and rect. */
function sectionsOf(
  board: MenuBoardSnapshot,
): readonly Readonly<{ row: string; rect: Readonly<{ x: number; y: number; width: number; height: number }> }>[] {
  return board.elements.flatMap((element) =>
    element.kind === "section" && element.placement.frameId === "canvas"
      ? [{ row: element.row ?? "board", rect: element.placement.rect }]
      : []);
}

function boardsOf(body: unknown): readonly Readonly<{ boardId: string; title: string }>[] {
  if (!isRecord(body) || !Array.isArray(body.boards)) throw new Error(`No boards: ${JSON.stringify(body)}`);
  return body.boards as Readonly<{ boardId: string; title: string }>[];
}

function respond(script: Script, body: Record<string, unknown>): Response {
  script.steps += 1;
  const last = toolOutput(body);
  if (last.length > 0) script.outputs.push(last);
  switch (script.steps) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: "menu_board_create menu board new", limit: 8 },
        "cr_discover",
      );
    case 2:
      // A designed menu on a fixed layout: the tool says what fits.
      return openRouterToolCall(
        "menu_board_create",
        { title: "Window", layout: "portrait_list", start: "gallery" },
        "cr_wrong",
      );
    case 3:
      expect(last).toContain("need a canvas_* layout");
      return openRouterToolCall(
        "menu_board_create",
        { title: "Window", layout: "canvas_portrait", start: "gallery" },
        "cr_make",
      );
    case 4:
      // The board waits for the person who asked.
      expect(JSON.parse(last)).toMatchObject({ kind: "operation_staged" });
      return openRouterText("CR_WAITS", "cr_waits");
    default:
      throw new Error(`Unexpected create model request ${script.steps}`);
  }
}
