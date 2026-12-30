// Plan 40B phase 4: Sous Chef works on the shop's menu boards. In a Slack thread the
// agent puts an item on the menu draft; the owner publishes the menu and a
// board, and pairs a TV. The agent then reads the boards with their live
// prices, changes the board's featured label in the room that people edit (a
// stale edit is refused), and asks for a deal on the item with the operation
// `menu_item_price.change` (FND-12). Nothing changes on the TV before an owner
// or an admin allows the card, which shows the price before and after. An
// operator cannot answer it, and nothing changes. The allow of the owner sets
// the deal in Commerce, and the TV shows the new price with the earlier
// price struck through, with no new board release. The board's text change
// reaches the TV only when a person publishes the board.
import { fixtureDatabase } from "./organisation-database";
import { expect, it, type TestContext } from "vitest";
import type { MenuScreenFeed } from "@kiji-kinetics/cafe-control-api";
import { isRecord } from "@kiji-kinetics/std";
import {
  BASE,
  boardIdOf,
  delivered,
  draftItemId,
  entryOf,
  feed,
  installBoardJourney,
  menuDraftEditArgs,
  menuDraftReadCall,
  menuRevision,
  offer,
  pairScreen,
  publishBoard,
  send,
  toolOutput,
  menuBoardEditArgs,
  createBoard,
} from "./menu-board-journey-support";
import { decideOperation, waitingOperations } from "./operation-support";
import { OWNER, sendListingMessage } from "./pi-sdk-effect-support";
import {
  ORGANISATION_ID,
  ROOT_TS,
  openRouterText,
  openRouterToolCall,
} from "./slack-journey-support";

declare module "vitest" {
  interface TaskMeta {
    menuBoardAgent?: Record<string, unknown>;
  }
}

const SECTION = "section_main";
const ITEM = "Taro Milk Tea";
const FEATURED_LABEL = "Today’s pick";
const NEW_LABEL = "Deal of the day";

type Script = {
  taroProductId: string;
  itemId: string;
  boardId: string;
  featuredId: string;
  outputs: string[];
};

it(
  "lets Urk change a board and ask for a deal that reaches the TV only after an owner allows its before-and-after card",
  { timeout: 240_000 },
  async ({ task }: TestContext): Promise<void> => {
    const requests: Record<string, unknown>[] = [];
    const script: Script = {
      taroProductId: "",
      itemId: "",
      boardId: "",
      featuredId: "",
      outputs: [],
    };
    const { owner, slack, products } = await installBoardJourney(
      "price",
      (body) => respond(requests, script, body),
    );
    const taroProductId = products.get(ITEM);
    if (taroProductId === undefined) throw new Error(`No product ${ITEM}`);
    script.taroProductId = taroProductId;

    // Turn 1: the agent puts the item on the menu draft.
    await sendListingMessage(
      "app_mention",
      "EvBoardItem",
      ROOT_TS,
      "<@U0PANTRY> Put the taro milk tea on the menu.",
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 30_000 })
      .toContain("PB_ITEM_IN_DRAFT");

    // The owner publishes the menu and a two-column board from it, and pairs
    // a TV with the board.
    const menuPublished = await send(
      `${BASE}/operations/cafe_menu.publish`,
      owner,
      "POST",
      {
        input: {
          documentRevision: await menuRevision(owner),
          hours: { kind: "keep" },
        },
      },
    );
    expect(menuPublished.status, JSON.stringify(menuPublished.body)).toBe(200);
    const created = await createBoard(BASE, owner, {
      title: "Drinks",
      layout: "two_columns",
    });
    expect(created.status, JSON.stringify(created.body)).toBe(200);
    script.boardId = boardIdOf(created.body);
    const firstRelease = await publishBoard(owner, script.boardId, null);
    const token = await pairScreen(owner, script.boardId);
    const before = await feed(token);
    expect(entryOf(before, script.itemId)).toMatchObject({
      price: { amountMinor: 700, currency: "JPY" },
      compareAtPrice: null,
      availability: "available",
    });
    expect(featuredLabel(before)).toBe(FEATURED_LABEL);

    // Turn 2: the agent reads the boards, renames the featured card, and
    // proposes a deal. A stale text and a deal that is not lower are refused
    // in words that it can act on.
    await sendListingMessage(
      "message",
      "EvBoardDeal",
      "1710000200.000100",
      "Call the featured card Deal of the day, and propose a deal: taro milk tea at ¥600.",
      ROOT_TS,
    );
    await expect
      .poll(delivered.bind(null, slack), { timeout: 30_000 })
      .toContain("PB_DEAL_WAITING");
    // The card of the owner shows the item and its price before and after.
    // The name of the item is text of a person: the card in the thread
    // shows the prices and no name.
    const shop = { organisationId: ORGANISATION_ID };
    const person = { session: owner };
    const [card, ...others] = await waitingOperations(shop, person);
    expect(others).toEqual([]);
    expect(card).toMatchObject({
      operation: "menu_item_price.change",
      level: 3,
      facts: [
        { label: { en: "Menu item" }, after: ITEM, written: true },
        { label: { en: "Price" }, before: "¥700", after: "¥600" },
        {
          label: { en: "Earlier price on the boards" },
          before: { en: "none" },
          after: "¥700",
        },
      ],
    });
    if (card === undefined) throw new Error("No card of the deal");
    const inThread = slack.messages.find((message) =>
      message.blocks?.includes("Change the price of a menu item"),
    );
    if (inThread === undefined) throw new Error("No card in the thread");
    expect(inThread.blocks).toContain("¥700 → ¥600");
    expect(inThread.blocks).not.toContain(ITEM);

    // Nothing changed yet: the TV keeps the price and the published label.
    const waiting = await feed(token);
    expect(entryOf(waiting, script.itemId)?.price.amountMinor).toBe(700);
    expect(featuredLabel(waiting)).toBe(FEATURED_LABEL);
    expect(waiting.release?.releaseRevision).toBe(firstRelease);

    // An operator has no card and cannot answer this one. Nothing moves.
    await setRole("operator");
    expect(await waitingOperations(shop, person)).toEqual([]);
    const byOperator = await decideOperation(shop, person, card, "allow");
    expect(byOperator.status).toBe(404);
    expect((await offer(script.itemId)).price.amountMinor).toBe(700);

    // The owner allows the card: the deal is set. The TV shows it with no
    // new release.
    await setRole("owner");
    const allowed = await decideOperation(shop, person, card, "allow");
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    expect(allowed.body).toMatchObject({
      outcome: { priceMinor: 600, wasPriceMinor: 700, changed: true },
    });
    expect(await offer(script.itemId)).toMatchObject({
      price: { amountMinor: 600, currency: "JPY" },
      compareAtPrice: { amountMinor: 700, currency: "JPY" },
    });
    await expect
      .poll(
        async () =>
          entryOf(await feed(token), script.itemId)?.price.amountMinor,
        { timeout: 15_000, interval: 500 },
      )
      .toBe(600);
    const dealt = await feed(token);
    expect(entryOf(dealt, script.itemId)).toMatchObject({
      compareAtPrice: { amountMinor: 700, currency: "JPY" },
    });
    expect(dealt.release?.releaseRevision).toBe(firstRelease);
    expect(featuredLabel(dealt)).toBe(FEATURED_LABEL);

    // The same answer again changes nothing a second time.
    const offerRevision = (await offer(script.itemId)).revision;
    const again = await decideOperation(shop, person, card, "allow");
    expect(again.status).toBe(409);
    expect((await offer(script.itemId)).revision).toBe(offerRevision);

    // The owner publishes the board: the TV shows the agent's label.
    const boards = await send(`${BASE}/menu-boards`, owner, "GET");
    const secondRelease = await publishBoard(
      owner,
      script.boardId,
      firstRelease,
    );
    const published = await feed(token);
    expect(published.release?.releaseRevision).toBe(secondRelease);
    expect(featuredLabel(published)).toBe(NEW_LABEL);
    expect(entryOf(published, script.itemId)?.price.amountMinor).toBe(600);

    task.meta.menuBoardAgent = {
      substituted: [
        "model provider (deterministic OpenRouter transport)",
        "Slack (signed events, interaction payloads and response URLs)",
      ],
      real: ["Pantry Worker", "Commerce fixture Worker", "screen feed"],
      toolOutputs: script.outputs,
      card,
      refusedAnswer: byOperator.body,
      allowed: allowed.body,
      screen: {
        before: entryOf(before, script.itemId),
        waiting: entryOf(waiting, script.itemId),
        afterApproval: entryOf(dealt, script.itemId),
        releases: [firstRelease, secondRelease],
        labelAfterPublish: featuredLabel(published),
      },
      boards: boards.body,
    };
  },
);

async function respond(
  requests: Record<string, unknown>[],
  script: Script,
  body: Record<string, unknown>,
): Promise<Response> {
  requests.push(body);
  const step = requests.length;
  const last = toolOutput(body);
  if (last.length > 0) script.outputs.push(last);
  switch (step) {
    case 1:
      return openRouterToolCall(
        "tool_search",
        { query: "menu_draft_edit menu_draft_read", limit: 2 },
        "pb_discover_draft",
      );
    case 2:
      return openRouterToolCall(
        "menu_draft_edit",
        menuDraftEditArgs({
          kind: "add_item",
          sectionId: SECTION,
          productId: script.taroProductId,
          title: ITEM,
          description: "Nutty taro and Assam tea.",
        }),
        "pb_add_item",
      );
    // An edit answers with its record. The read gives the new item.
    case 3:
      return menuDraftReadCall("pb_read_draft");
    case 4:
      script.itemId = draftItemId(last, ITEM);
      return openRouterText("PB_ITEM_IN_DRAFT", "pb_item_done");
    case 5:
      return openRouterToolCall(
        "tool_search",
        {
          query: "menu_board_read menu_board_edit menu_item_price_change",
          limit: 3,
        },
        "pb_discover_boards",
      );
    case 6:
      return openRouterToolCall(
        "menu_board_read",
        { boardId: null },
        "pb_read_boards",
      );
    case 7: {
      const read = boardRead(last);
      expect(read.items).toContainEqual(
        expect.objectContaining({
          itemId: script.itemId,
          name: ITEM,
          price: { amountMinor: 700, currency: "JPY" },
          wasPrice: null,
        }),
      );
      const featured = read.featured;
      expect(featured.label).toBe(FEATURED_LABEL);
      script.featuredId = featured.id;
      // The agent starts from a text that is not on the board now.
      return openRouterToolCall(
        "menu_board_edit",
        boardEdit(script, { before: "Pick of the week" }),
        "pb_edit_stale",
      );
    }
    case 8:
      // The refusal names the change and holds no text of the board. The
      // agent reads the board again for the text of today.
      expect(last).toContain("A person changed that text after you read it");
      expect(last).toContain('"index":0');
      return openRouterToolCall(
        "menu_board_read",
        { boardId: null },
        "pb_read_again",
      );
    case 9:
      return openRouterToolCall(
        "menu_board_edit",
        boardEdit(script, { before: boardRead(last).featured.label }),
        "pb_edit",
      );
    case 10: {
      // The answer names the element. The screen shows the new label after
      // the next publication.
      expect(JSON.parse(last)).toMatchObject({
        kind: "operation_done",
        outcome: { changed: true, elements: [script.featuredId] },
      });
      // A deal must be lower than the price that it replaces.
      return openRouterToolCall(
        "menu_item_price_change",
        {
          itemId: script.itemId,
          priceMinor: 800,
          deal: true,
          expectedPriceMinor: null,
        },
        "pb_deal_higher",
      );
    }
    case 11:
      expect(last).toContain("A deal price must be lower");
      return openRouterToolCall(
        "menu_item_price_change",
        {
          itemId: script.itemId,
          priceMinor: 600,
          deal: true,
          expectedPriceMinor: null,
        },
        "pb_deal",
      );
    case 12:
      expect(last).toContain("operation_staged");
      return openRouterText("PB_DEAL_WAITING", "pb_deal_waiting");
    default:
      throw new Error(`Unexpected board model request ${step}`);
  }
}

function boardEdit(
  script: Script,
  fields: Readonly<{ before: string }>,
): Record<string, unknown> {
  return menuBoardEditArgs(script.boardId, {
    kind: "set_text",
    elementId: script.featuredId,
    prop: "label",
    before: fields.before,
    text: NEW_LABEL,
  });
}

function boardRead(toolText: string): Readonly<{
  items: readonly unknown[];
  featured: Readonly<{ id: string; label: string }>;
}> {
  const parsed: unknown = JSON.parse(toolText);
  if (!isRecord(parsed) || !Array.isArray(parsed.boards))
    throw new Error(`No boards in ${toolText}`);
  const board: unknown = parsed.boards[0];
  const elements =
    isRecord(board) && Array.isArray(board.elements) ? board.elements : [];
  const featured: unknown = elements.find(
    (element: unknown) => isRecord(element) && element.kind === "featured",
  );
  if (
    !isRecord(featured) ||
    typeof featured.id !== "string" ||
    typeof featured.label !== "string"
  )
    throw new Error(`No featured element in ${toolText}`);
  return {
    items: Array.isArray(parsed.items) ? parsed.items : [],
    featured: { id: featured.id, label: featured.label },
  };
}

function featuredLabel(screen: MenuScreenFeed): string | undefined {
  const element = screen.release?.elements.find(
    (candidate) => candidate.kind === "featured",
  );
  return element?.kind === "featured" ? element.label : undefined;
}

async function setRole(role: "owner" | "operator"): Promise<void> {
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET role = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(role, ORGANISATION_ID, OWNER)
    .run();
}
