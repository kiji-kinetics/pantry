import { expect, it, type TestContext } from "vitest";
import type {
  MenuBoardElement,
  MenuBoardSnapshot,
} from "@kiji-kinetics/menu-board-crdt";
import { isRecord } from "@kiji-kinetics/std";
import { closeSocket } from "./hibernatable-socket-support";
import {
  BASE,
  boardIdOf,
  BoardPeer,
  delivered,
  draftItemId,
  feed,
  installBoardJourney,
  menuDraftEditArgs,
  menuDraftReadCall,
  menuRevision,
  pairScreen,
  publishBoard,
  rawFeed,
  redactIds,
  send,
  toolOutput,
  menuBoardEditArgs,
  createBoard,
} from "./menu-board-journey-support";
import { sendListingMessage } from "./pi-sdk-effect-support";
import {
  ROOT_TS,
  openRouterText,
  openRouterToolCall,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    menuBoardRows?: Record<string, unknown>;
  }
}

const DRINKS = "section_drinks";
const PASTRIES = "section_pastries";
const TARO = "Taro Milk Tea";
const FINANCIER = "Sesame Financier";

type Script = {
  products: ReadonlyMap<string, string>;
  boardId: string;
  pastriesElementId: string;
  outputs: string[];
  steps: number;
};

it(
  "lets the owner and Sous Chef choose item rows on one board, and carries the rows to the TV in the next release",
  { timeout: 300_000 },
  async ({ task }: TestContext): Promise<void> => {
    const script: Script = {
      products: new Map(),
      boardId: "",
      pastriesElementId: "",
      outputs: [],
      steps: 0,
    };
    const journey = await installBoardJourney("rows", (body) =>
      respond(script, body),
    );
    script.products = journey.products;

    await sendListingMessage(
      "app_mention",
      "EvRowsMenu",
      ROOT_TS,
      "<@U0PANTRY> Put the taro milk tea under Drinks and the sesame financier under Pastries.",
    );
    await expect
      .poll(delivered.bind(null, journey.slack), { timeout: 45_000 })
      .toContain("RW_MENU_READY");
    const published = await send(
      `${BASE}/operations/cafe_menu.publish`,
      journey.owner,
      "POST",
      { input: { documentRevision: await menuRevision(journey.owner), hours: { kind: "keep" } } },
    );
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    const created = await createBoard(BASE, journey.owner, {
      title: "All day",
      layout: "three_columns",
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    script.boardId = boardIdOf(created.body);
    const token = await pairScreen(journey.owner, script.boardId);
    const first = await publishBoard(journey.owner, script.boardId, null);

    const socket = `${BASE}/menu-boards/${script.boardId}/socket`;
    const ownerPeer = await BoardPeer.open(socket, journey.owner);
    try {
      const drinks = sectionOf(ownerPeer.read(), DRINKS);
      script.pastriesElementId = sectionOf(ownerPeer.read(), PASTRIES).id;
      expect(drinks.kind === "section" && drinks.row).toBeUndefined();

      await ownerPeer.submit(
        "owner-default",
        ownerPeer.doc.setStyle({ itemRow: "leader" }),
      );
      await ownerPeer.submit(
        "owner-drinks",
        ownerPeer.doc.updateElement(drinks.id, { row: "stacked" }),
      );

      await sendListingMessage(
        "message",
        "EvRowsPastries",
        "1710000400.000100",
        "Show the pastries with the price first.",
        ROOT_TS,
      );
      await expect
        .poll(delivered.bind(null, journey.slack), { timeout: 45_000 })
        .toContain("RW_ROW_SET");
      await expect
        .poll(() => rowOf(ownerPeer.read(), PASTRIES), { timeout: 15_000 })
        .toBe("price_first");
      const merged = ownerPeer.read();
      expect(merged.style.itemRow).toBe("leader");
      expect(rowOf(merged, DRINKS)).toBe("stacked");
      expect(rowOf(merged, PASTRIES)).toBe("price_first");

      expect((await feed(token)).release?.releaseRevision).toBe(first);
      const second = await publishBoard(journey.owner, script.boardId, first);
      const shown = await feed(token);
      expect(shown.release?.releaseRevision).toBe(second);
      expect(shown.release?.style?.itemRow).toBe("leader");
      expect(shown.release?.elements).toEqual(merged.elements);
      const raw = await rawFeed(token);
      const rawSections =
        isRecord(raw.release) && Array.isArray(raw.release.elements)
          ? raw.release.elements.filter(
              (element: unknown) =>
                isRecord(element) && element.kind === "section",
            )
          : [];
      expect(
        rawSections
          .map((section: Record<string, unknown>) =>
            Object.hasOwn(section, "row") ? section.row : "no row key",
          )
          .sort(),
      ).toEqual(["no row key", "price_first", "stacked"]);

      task.meta.menuBoardRows = {
        substituted: [
          "model provider (deterministic OpenRouter transport)",
          "Slack (signed events)",
        ],
        real: [
          "Pantry Worker and the board room",
          "Commerce fixture Worker",
          "screen feed",
        ],
        boardDefault: merged.style.itemRow,
        sections: merged.elements
          .filter((element) => element.kind === "section")
          .map((element) =>
            element.kind === "section"
              ? { sectionId: redactIds(element.sectionId), row: element.row ?? null }
              : null,
          ),
        toolOutputs: script.outputs.map(sortDraftItems).map(redactIds),
        releases: { first, second },
      };
    } finally {
      await closeSocket(ownerPeer.socket);
    }
  },
);

function respond(script: Script, body: Record<string, unknown>): Response {
  script.steps += 1;
  const last = toolOutput(body);
  if (last.length > 0) script.outputs.push(last);
  switch (script.steps) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: "menu_draft_edit menu_draft_read", limit: 2 },
        "rw_discover_draft",
      );
    case 2:
      return openRouterToolCall(
        "menu_draft_edit",
        menuDraftEditArgs({ kind: "add_section", title: "Drinks" }),
        "rw_drinks",
      );
    case 3:
      return openRouterToolCall(
        "menu_draft_edit",
        menuDraftEditArgs({ kind: "add_section", title: "Pastries" }),
        "rw_pastries",
      );
    case 4:
      return menuDraftReadCall("rw_sections");
    case 5:
      sectionIdOf(last, "Pastries");
      return openRouterToolCall(
        "menu_draft_edit",
        menuDraftEditArgs({
          kind: "add_item",
          sectionId: sectionIdOf(last, "Drinks"),
          productId: script.products.get(TARO),
          title: TARO,
          description: "Nutty taro and Assam tea.",
        }),
        "rw_taro",
      );
    case 6:
      expect(JSON.parse(last)).toMatchObject({
        kind: "operation_done",
        outcome: { changed: true },
      });
      return openRouterToolCall(
        "menu_draft_edit",
        menuDraftEditArgs({
          kind: "add_item",
          sectionId: SECTION_IDS.pastries,
          productId: script.products.get(FINANCIER),
          title: FINANCIER,
          description: "Brown butter and toasted sesame.",
        }),
        "rw_financier",
      );
    case 7:
      return menuDraftReadCall("rw_items");
    case 8:
      draftItemId(last, TARO);
      draftItemId(last, FINANCIER);
      return openRouterText("RW_MENU_READY", "rw_menu_done");
    case 9:
      return openRouterToolCall(
        "tool_search",
        {
          query: "menu_board_read menu_board_edit menu_item_price_change",
          limit: 3,
        },
        "rw_discover_boards",
      );
    case 10:
      return openRouterToolCall(
        "menu_board_read",
        { boardId: null },
        "rw_read",
      );
    case 11: {
      const read: unknown = JSON.parse(last);
      const board =
        isRecord(read) && Array.isArray(read.boards) ? read.boards[0] : null;
      expect(board).toMatchObject({ style: { itemRow: "leader" } });
      expect(JSON.stringify(board)).toContain('"row":"stacked"');
      return openRouterToolCall(
        "menu_board_edit",
        rowEdit(script, "list"),
        "rw_bad_row",
      );
    }
    case 12:
      expect(last).toContain("price_first");
      return openRouterToolCall(
        "menu_board_edit",
        rowEdit(script, "price_first"),
        "rw_row",
      );
    case 13:
      expect(JSON.parse(last)).toMatchObject({
        kind: "operation_done",
        outcome: { changed: true, elements: [script.pastriesElementId] },
      });
      return openRouterText("RW_ROW_SET", "rw_done");
    default:
      throw new Error(`Unexpected rows model request ${script.steps}`);
  }
}

function sectionIdOf(toolText: string, title: string): string {
  const parsed: unknown = JSON.parse(toolText);
  const sections =
    isRecord(parsed) &&
    isRecord(parsed.draft) &&
    Array.isArray(parsed.draft.sections)
      ? parsed.draft.sections
      : [];
  for (const section of sections)
    if (
      isRecord(section) &&
      section.title === title &&
      typeof section.id === "string"
    ) {
      if (title === "Drinks") SECTION_IDS.drinks = section.id;
      if (title === "Pastries") SECTION_IDS.pastries = section.id;
      return section.id;
    }
  throw new Error(`No section ${title} in ${toolText}`);
}

const SECTION_IDS: { drinks: string; pastries: string } = {
  drinks: "",
  pastries: "",
};

function rowEdit(script: Script, row: string): Record<string, unknown> {
  return menuBoardEditArgs(script.boardId, {
    kind: "set_row",
    elementId: script.pastriesElementId,
    text: row,
  });
}

function sectionOf(
  board: MenuBoardSnapshot,
  key: typeof DRINKS | typeof PASTRIES,
): MenuBoardElement {
  const sectionId = key === DRINKS ? SECTION_IDS.drinks : SECTION_IDS.pastries;
  const element = board.elements.find(
    (candidate) =>
      candidate.kind === "section" && candidate.sectionId === sectionId,
  );
  if (element === undefined) throw new Error(`No section element for ${key}`);
  return element;
}

function rowOf(
  board: MenuBoardSnapshot,
  key: typeof DRINKS | typeof PASTRIES,
): string | null {
  const element = sectionOf(board, key);
  return element.kind === "section" ? (element.row ?? null) : null;
}

function sortDraftItems(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (!isRecord(parsed)) return text;
  const byName = (items: readonly unknown[]): unknown[] =>
    [...items].sort((first, second) => nameOf(first).localeCompare(nameOf(second)));
  const draft = isRecord(parsed.draft) && Array.isArray(parsed.draft.items)
    ? { draft: { ...parsed.draft, items: byName(parsed.draft.items) } }
    : {};
  const items = Array.isArray(parsed.items) ? { items: byName(parsed.items) } : {};
  return JSON.stringify({ ...parsed, ...draft, ...items });
}

function nameOf(item: unknown): string {
  if (!isRecord(item)) return "";
  return String(item.displayName ?? item.name ?? "");
}
