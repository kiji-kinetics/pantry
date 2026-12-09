import {
  CostsSheetDoc,
  productCogsCellKey,
  productDailyCellKey,
  productPriceCellKey,
} from "@kiji-kinetics/costs-sheet-crdt";
import {
  encodeCostsSheetServerMessage,
  parseCostsSheetClientMessage,
} from "@kiji-kinetics/costs-sheet-crdt/protocol";
import {
  MENU_HOUR_DAYS,
  shopLocalTime,
  specialDaysOfShop,
  weekOfShopHours,
  type GoogleProfileDifference,
  type GoogleProfilePage,
  type GoogleProfileWeekHours,
} from "@kiji-kinetics/control-api";
import { MenuBoardDoc } from "@kiji-kinetics/menu-board-crdt";
import {
  menuBoardStartStyle,
  type MenuBoardDesign,
  type MenuBoardElement,
} from "@kiji-kinetics/menu-board-crdt/board";
import {
  encodeMenuBoardServerMessage,
  parseMenuBoardClientMessage,
} from "@kiji-kinetics/menu-board-crdt/protocol";
import { templateElements } from "@kiji-kinetics/menu-board-crdt/templates";
import { MenuDraftDoc } from "@kiji-kinetics/menu-draft-crdt";
import {
  encodeMenuDraftServerMessage,
  parseMenuDraftClientMessage,
} from "@kiji-kinetics/menu-draft-crdt/protocol";

import { AGENT_STEP_MS, agentsAt } from "./agent-cursors";
import { isRead, ok, refused, type DemoArea } from "./answers";
import { demoHours } from "./shop-hours";
import { ITEMS, MENU_NAME, MENU_SECTIONS } from "./catalogue";
import { DAY, HOUR } from "./clock";
import { localText } from "./language";
import { DEMO_MEDIA_BASE, demoMediaId } from "./media-id";
import { documentRoom, ROOM_SESSION, type Room } from "./rooms";
import { DEMO_PERSON } from "./shop";

/* The menu draft, the boards and the costs sheet: the shared documents. */

const LAYOUT = "canvas_landscape";
const ORDER_URL = "https://demo.example/";

const BOARDS: readonly Readonly<{
  boardId: string;
  title: string;
  design: MenuBoardDesign;
  /** The sections of the menu that the board shows. */
  sections: readonly string[];
  screens: number;
  published: boolean;
}>[] = [
  {
    boardId: "board_main",
    title: localText("Main menu", "メインメニュー"),
    design: "catalogue",
    sections: ["financiers", "drinks"],
    screens: 2,
    published: true,
  },
  {
    boardId: "board_evening",
    title: localText("Evening menu", "夜のメニュー"),
    design: "night_market",
    sections: ["pies", "drinks"],
    screens: 1,
    published: true,
  },
  {
    boardId: "board_gifts",
    title: localText("Gifts", "ギフト"),
    design: "gallery",
    sections: ["financiers", "hotcake"],
    screens: 0,
    published: false,
  },
];

function menuDocument(): MenuDraftDoc {
  const created = MenuDraftDoc.create(MENU_NAME);
  if (!created.ok) throw new Error("The demo menu could not be made.");
  MENU_SECTIONS.forEach((section, order) =>
    created.value.addSection({ id: section.id, title: section.name, order }),
  );
  for (const section of MENU_SECTIONS)
    ITEMS.filter((item) => item.item.section === section.id).forEach(
      (item, order) =>
        created.value.addItem({
          id: item.menuEntryId,
          productId: item.productId,
          displayName: item.title,
          description: item.description,
          placement: { sectionId: section.id, order },
        }),
    );
  return created.value;
}

/**
 * The fixed words of the board templates, in Japanese. The templates write
 * English and give the words no ID, so this list keys them by the English.
 */
const TEMPLATE_WORDS: Readonly<Record<string, string>> = {
  "Prices include tax": "価格はすべて税込です",
  "Scan to order": "スキャンしてご注文ください",
  "Order ahead": "事前注文",
  "Scan, pay, and collect at the counter with your pickup code.":
    "スキャンしてご注文とお支払いを済ませ、受け取り番号でカウンターにてお受け取りください。",
  Preparing: "準備中",
  Ready: "お渡しできます",
  "Today’s pick": "本日のおすすめ",
};

function word(text: string): string {
  return localText(text, TEMPLATE_WORDS[text]);
}

/** A template element with the shop's words in the demo person's language. */
function localElement(element: MenuBoardElement): MenuBoardElement {
  switch (element.kind) {
    case "heading":
      return { ...element, detail: word(element.detail) };
    case "order_qr":
      return {
        ...element,
        title: word(element.title),
        detail: word(element.detail),
      };
    case "pickup_codes":
      return { ...element, title: word(element.title) };
    case "featured":
      return { ...element, label: word(element.label) };
    default:
      return element;
  }
}

let menu: MenuDraftDoc | null = null;
function theMenu(): MenuDraftDoc {
  menu ??= menuDocument();
  return menu;
}

const documents = new Map<string, MenuBoardDoc>();
function boardDocument(boardId: string): MenuBoardDoc | null {
  const board = BOARDS.find((found) => found.boardId === boardId);
  if (board === undefined) return null;
  const known = documents.get(boardId);
  if (known !== undefined) return known;
  const created = MenuBoardDoc.create(board.title, LAYOUT);
  if (!created.ok) return null;
  const style = menuBoardStartStyle(board.design);
  if (style !== null) created.value.setStyle(style);
  const whole = theMenu().read();
  const shown = {
    ...whole,
    sections: whole.sections.filter(({ id }) => board.sections.includes(id)),
  };
  for (const element of templateElements(
    board.title,
    LAYOUT,
    shown,
    board.design,
  ))
    created.value.addElement(localElement(element));
  documents.set(boardId, created.value);
  return created.value;
}

/** The demo person, as each room of the demo names them. */
export function participant() {
  return {
    sessionId: ROOM_SESSION,
    userId: DEMO_PERSON.userId,
    displayName: DEMO_PERSON.displayName,
    state: "viewing" as const,
    selection: null,
    activeAt: Date.now(),
    pointer: null,
  };
}

function menuRoom(): Room {
  return documentRoom({
    document: theMenu(),
    revision: 7,
    parse: parseMenuDraftClientMessage,
    encode: encodeMenuDraftServerMessage,
    presence: () =>
      encodeMenuDraftServerMessage({
        kind: "presence_changed",
        participants: [participant()],
        agents: [],
      }),
  });
}

/**
 * The agents on a board: each works through its own share of the elements,
 * and styles or moves the one that it is at.
 */
function boardAgents(document: MenuBoardDoc) {
  const ids = document
    .read()
    .elements.filter((element) => element.kind !== "image")
    .map((element) => element.id);
  const share = (n: number) => ids.filter((_, index) => index % 3 === n);
  return agentsAt([share(0), share(1), share(2)], (target, agent) => ({
    kind: agent === 1 ? "style" : "move",
    elementIds: [target],
    rect: null,
    field: null,
    state: "pending",
  }));
}

function boardRoom(boardId: string): Room | null {
  const document = boardDocument(boardId);
  return document === null
    ? null
    : documentRoom({
        document,
        revision: 4,
        parse: parseMenuBoardClientMessage,
        encode: encodeMenuBoardServerMessage,
        presence: () =>
          encodeMenuBoardServerMessage({
            kind: "presence_changed",
            participants: [participant()],
            agents: boardAgents(document),
          }),
        presenceEveryMs: AGENT_STEP_MS,
      });
}

/**
 * The cells of the margins tab that each agent works through, in the first
 * rows: Sous Chef the units of a day, the menu agent the prices, and the
 * purchasing agent the cost of goods.
 */
const COSTS_TARGETS: readonly (readonly string[])[] = [
  ITEMS.slice(0, 5).map((item) => productDailyCellKey(item.productId)),
  ITEMS.slice(2, 7).map((item) => productPriceCellKey(item.productId)),
  ITEMS.slice(0, 6).map((item) => productCogsCellKey(item.productId)),
];

let costs: CostsSheetDoc | null = null;
function costsRoom(): Room {
  costs ??= CostsSheetDoc.create();
  return documentRoom({
    document: costs,
    revision: 3,
    parse: parseCostsSheetClientMessage,
    encode: (message) =>
      encodeCostsSheetServerMessage(
        message.kind === "sync_response"
          ? { ...message, generation: 1 }
          : message,
      ),
    presence: () =>
      encodeCostsSheetServerMessage({
        kind: "presence_changed",
        participants: [participant()],
        agents: agentsAt(COSTS_TARGETS),
      }),
    presenceEveryMs: AGENT_STEP_MS,
  });
}

/** The screens that show a board; the Devices page lists them too. */
export const MENU_SCREENS = [
  {
    screenId: "screen_counter",
    name: localText("Counter TV", "カウンターのテレビ"),
    boardId: "board_main",
  },
  {
    screenId: "screen_window",
    name: localText("Window TV", "窓際のテレビ"),
    boardId: "board_main",
  },
  {
    screenId: "screen_evening",
    name: localText("Bar screen", "バーの画面"),
    boardId: "board_evening",
  },
] as const;

/** The room behind a socket address of the demo, or none. */
export function demoRoom(path: string): Room | null {
  if (path.endsWith("/collaboration/menu-draft/socket")) return menuRoom();
  if (path.endsWith("/commerce/costs/sheet/socket")) return costsRoom();
  const board = /\/menu-boards\/([^/]+)\/socket$/u.exec(path)?.[1];
  return board === undefined ? null : boardRoom(decodeURIComponent(board));
}

function picture(boardId: string): object | null {
  const board = boardDocument(boardId)?.read();
  return board === undefined
    ? null
    : {
        boardId,
        documentRevision: 4,
        title: board.title,
        layout: board.layout,
        style: board.style,
        elements: board.elements,
      };
}

function googleProfile(): Omit<GoogleProfilePage, "ok"> {
  const open = [{ opens: "08:00", closes: "18:00" }];
  // The profile still has last year's hours: six days, no holiday.
  const onGoogle: GoogleProfileWeekHours = {
    mon: open,
    tue: open,
    wed: open,
    thu: open,
    fri: open,
    sat: open,
    sun: [],
  };
  const { hours } = demoHours(Date.now());
  const week = weekOfShopHours(hours);
  const specialDays = specialDaysOfShop(
    hours,
    shopLocalTime(hours.timeZone, Date.now()).date,
  );
  const differences: GoogleProfileDifference[] = [
    ...MENU_HOUR_DAYS.filter(
      (day) => JSON.stringify(week[day]) !== JSON.stringify(onGoogle[day]),
    ).map((day): GoogleProfileDifference => ({
      field: "hours",
      day,
      pantry: week[day],
      google: onGoogle[day],
    })),
    ...specialDays.map((day): GoogleProfileDifference => ({
      field: "special_day",
      date: day.date,
      pantry: day,
      google: null,
    })),
    { field: "order_link", pantry: ORDER_URL, google: [] },
  ];
  return {
    state: "connected",
    canManage: true,
    pantry: {
      name: "Demo Pâtisserie",
      hours: week,
      timeZone: hours.timeZone,
      specialDays: [...specialDays],
      orderPageUrl: ORDER_URL,
    },
    account: "Demo Pâtisserie",
    locations: [],
    profile: {
      location: "locations/demo",
      title: "Demo Pâtisserie",
      websiteUri: null,
      mapsUri: null,
      hours: onGoogle,
      orderLinks: [],
      specialDays: [],
    },
    differences,
    readAt: Date.now() - HOUR / 3,
    stale: false,
  };
}

export const menusArea: DemoArea = ({ path, ...request }) => {
  // Each image of the demo is the photo of a product, so the shop keeps it.
  if (path === "/commerce/media/delete" && request.method === "POST")
    return refused(
      "media_on_product",
      localText(
        "A product shows this image.",
        "この画像は商品に使われています。",
      ),
    );
  if (!isRead({ path, ...request })) return null;
  const { shop } = request;
  switch (path) {
    case "/menu-boards":
      return ok({
        boards: BOARDS.map((board) => ({
          boardId: board.boardId,
          title: board.title,
          layout: LAYOUT,
          documentRevision: 4,
          release: board.published
            ? {
                releaseRevision: 2,
                documentRevision: 4,
                publishedAt: Date.now() - 6 * HOUR,
              }
            : null,
          screens: board.screens,
        })),
        archivedBoards: [],
      });
    case "/menu-boards/facts":
      return ok({
        facts: {
          observedAt: Date.now(),
          entries: ITEMS.map((item) => ({
            menuEntryId: item.menuEntryId,
            price: { amountMinor: item.priceMinor, currency: "JPY" },
            availability:
              shop.soldOut.has(item.variantId) ||
              (item.stocked && shop.counter(item) === 0)
                ? "unavailable"
                : "available",
            image: item.image,
          })),
          orderUrl: ORDER_URL,
        },
      });
    case "/menu-screens":
      return ok({
        screens: MENU_SCREENS.map(({ screenId, name, boardId }) => ({
          screenId,
          name,
          boardId,
          pairedAt: Date.now() - 30 * DAY,
          lastSeenAt: Date.now(),
          connected: true,
          languages: [],
        })),
      });
    case "/collaboration/menu-draft":
      return ok({ value: { revision: 7, draft: theMenu().read() } });
    case "/commerce/media":
      // The library holds the photo of each product, as in a real shop.
      return ok({
        mediaBase: DEMO_MEDIA_BASE,
        images: ITEMS.map((item) => {
          const mediaId = demoMediaId(item.slug);
          return {
            mediaId,
            altText: item.title,
            url: `${DEMO_MEDIA_BASE}${mediaId}`,
          };
        }),
      });
    case "/commerce/menu-publication":
      return ok({
        products: ITEMS.map((item) => ({
          productId: item.productId,
          title: item.title,
          image: item.image,
        })),
        published: { revision: 5, entries: ITEMS.length },
        hours: null,
        shopUrl: ORDER_URL,
        shopName: { name: "demo", prefix: "https://", suffix: ".example" },
      });
    case "/commerce/order-ahead":
      return ok({
        revision: 1,
        policy: {
          state: "on",
          daysAhead: 2,
          slotMinutes: 15,
          slotCapacity: 6,
          cutoff: "18:00",
          pausedUntil: null,
        },
        timeZone: "Asia/Tokyo",
        paused: false,
      });
    case "/google-profile":
      // The Google Maps sheet (Plan 105): a connected profile whose hours
      // are set and whose order link is still missing.
      return ok(googleProfile());
    default: {
      const board = /^\/menu-boards\/([^/]+)\/(picture|comments)$/u.exec(path);
      if (board?.[2] === "comments") return ok({ threads: [] });
      const shown =
        board === null ? null : picture(decodeURIComponent(board[1] ?? ""));
      return shown === null ? null : ok({ picture: shown });
    }
  }
};
