import {
  previewCheckoutMutation,
  previewCheckoutProfiles,
} from "./checkout-preview-store";
import React from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import "@kiji-kinetics/surface-portal/ui/styles.css";
import { PortalFrame } from "@kiji-kinetics/surface-portal/ui/shell";
import { WorkspacePageHeading } from "@kiji-kinetics/surface-portal/ui/workspace-navigation";
import type { WorkspaceDetailPage } from "@kiji-kinetics/ui/route";
// The pages come through page-code, as the Portal loads them.
import {
  CheckoutBuilder,
  MenuDraftRoute,
  OrderQueueRoute,
  RegisterRoute,
  TerminalOperationsPanel,
} from "@kiji-kinetics/surface-portal/ui/page-code";
import { CAFE_MENU, PREVIEW_MENU, previewPhoto } from "./cafe-preview-menus";
import {
  installPreviewRooms,
  previewBoardPicture,
  savedMenu,
} from "./cafe-preview-rooms";
import {
  terminalPreviewMutation,
  terminalPreviewRead,
} from "./cafe-preview-terminals";
import { shopPhoto } from "../demo/shop-photo";

/*
 * The Café pages with example data, in the Portal frame. The page answers
 * every control read itself and runs the shared rooms of the menu and the
 * boards, so no Worker is needed. Choices:
 *   ?page=menus            the board canvas (the default)
 *   ?page=menus&scenario=start   a shop with no board: the start screen
 *   ?page=menus&tab=all-menus   the gallery of every board, over the canvas
 *   ?page=menus&tab=items  or &tab=screens: a sheet over the canvas
 *   ?page=menus&menu=toast  a demo menu (see cafe-preview-menus.ts), with
 *                          &photos=<address>/ for its photos and
 *                          &design=leaflet for the first board's design;
 *                          &layout=canvas_portrait or canvas_tablet
 *   ?page=order-queue
 *   ?page=register         &sale=card or &sale=cash: a paid sale;
 *                          &pay=none: cash off and no terminal;
 *                          &tax=added: the tax goes on top of the prices
 *   ?page=terminals        &counterSale=card: one counter sale below;
 *                          &scenario=… (see cafe-preview-terminals.ts)
 */
const root = document.getElementById("root");
if (root === null || !import.meta.env.DEV)
  throw new Error("Café preview is development-only.");

const query = new URLSearchParams(window.location.search);
const PAGES = ["menus", "order-queue", "register", "terminals"] as const;
type CafePage = (typeof PAGES)[number];
const page: CafePage =
  PAGES.find((candidate) => candidate === query.get("page")) ?? "menus";
const noBoards = query.get("scenario") === "start";
const noPayment = query.get("pay") === "none";
const taxAdded = query.get("tax") === "added";
const ORGANISATION = "organisation_cafe_preview";
const NOW = Date.now();
const minutesAgo = (minutes: number): string =>
  new Date(NOW - minutes * 60_000).toISOString();

type PreviewBoard = Readonly<{
  boardId: string;
  title: string;
  layout: string;
  documentRevision: number;
  release: Readonly<{
    releaseRevision: number;
    documentRevision: number;
    publishedAt: number;
  }> | null;
  screens: number;
}>;
type PreviewArchivedBoard = Readonly<{
  boardId: string;
  title: string;
  archivedAt: number;
}>;

// The gallery deletes and restores a board in the page's own lists.
let BOARDS: PreviewBoard[] = noBoards
  ? []
  : [
      {
        boardId: "board_morning",
        title: "Morning menu",
        layout: "canvas_landscape",
        documentRevision: 4,
        release: {
          releaseRevision: 3,
          documentRevision: 4,
          publishedAt: NOW - 3_600_000,
        },
        screens: 2,
      },
      {
        boardId: "board_pickup",
        title: "Pickup codes",
        layout: "canvas_landscape",
        documentRevision: 4,
        release: {
          releaseRevision: 1,
          documentRevision: 2,
          publishedAt: NOW - 86_400_000,
        },
        screens: 1,
      },
      {
        boardId: "board_weekend",
        title: "Weekend bakes",
        layout: "canvas_landscape",
        documentRevision: 4,
        release: null,
        screens: 0,
      },
    ];

let ARCHIVED: PreviewArchivedBoard[] = [
  {
    boardId: "board_autumn",
    title: "Autumn specials",
    archivedAt: NOW - 20 * 86_400_000,
  },
];

function menuBoards(): unknown {
  return { ok: true, boards: BOARDS, archivedBoards: ARCHIVED };
}

function boardTitle(boardId: string): string {
  return (
    BOARDS.find((board) => board.boardId === boardId)?.title ??
    ARCHIVED.find((board) => board.boardId === boardId)?.title ??
    "Board"
  );
}

/** The gallery's Delete (an archive) or Restore, as the Worker answers it. */
function setBoardArchived(body: unknown): Promise<Response> {
  const text = typeof body === "string" ? body : "";
  const archived = text.includes('"archived":true');
  const boardId = /"boardId":"([^"]+)"/u.exec(text)?.[1] ?? "";
  const board = BOARDS.find((candidate) => candidate.boardId === boardId);
  const gone = ARCHIVED.find((candidate) => candidate.boardId === boardId);
  if (archived && board !== undefined) {
    if (board.screens > 0)
      return json({ ok: false, error: "menu_board_on_screen" }, 409);
    BOARDS = BOARDS.filter((candidate) => candidate !== board);
    ARCHIVED = [
      { boardId, title: board.title, archivedAt: Date.now() },
      ...ARCHIVED,
    ];
  } else if (!archived && gone !== undefined) {
    ARCHIVED = ARCHIVED.filter((candidate) => candidate !== gone);
    BOARDS = [
      ...BOARDS,
      {
        boardId,
        title: gone.title,
        layout: "canvas_landscape",
        documentRevision: 4,
        release: null,
        screens: 0,
      },
    ];
  }
  return json({
    ok: true,
    outcome: { boardId, archived, changed: true, boards: BOARDS.length },
  });
}

function facts(): unknown {
  return {
    ok: true,
    facts: {
      observedAt: NOW,
      entries: PREVIEW_MENU.items.map((item) => ({
        menuEntryId: item.id,
        price: { amountMinor: item.price, currency: "JPY" },
        availability: item.soldOut ? "unavailable" : "available",
        image: previewPhoto(item),
      })),
      orderUrl: "https://kissa-kiji.order.kiji.sh/",
    },
  };
}

function menuPublication(): unknown {
  return {
    ok: true,
    products: [
      ...PREVIEW_MENU.items.map((item) => ({
        productId: item.productId,
        title: item.displayName,
        image: null,
      })),
      { productId: "product_espresso", title: "Espresso", image: null },
      { productId: "product_scone", title: "Earl Grey scone", image: null },
    ],
    published: { revision: 5, entries: 8 },
    // Plan 108 phase 3: the stock items that an option's stock change names.
    stockItems: [
      { id: "item_whole_milk", name: "Whole milk", unit: "milliliter" },
      { id: "item_oat_milk", name: "Oat milk", unit: "milliliter" },
      { id: "item_soy_milk", name: "Soy milk", unit: "milliliter" },
      { id: "item_espresso_beans", name: "Espresso beans", unit: "gram" },
    ],
    hours: null,
    // `?shop=<address>` names a local storefront for the checkout preview.
    shopUrl:
      new URLSearchParams(window.location.search).get("shop") ??
      "https://kissa-kiji.order.kiji.sh/",
    shopName: {
      name: "kissa-kiji",
      prefix: "https://",
      suffix: ".order.kiji.sh",
    },
  };
}

function screens(): unknown {
  return {
    ok: true,
    screens: [
      {
        screenId: "screen_counter",
        name: "Counter TV",
        boardId: "board_morning",
        pairedAt: NOW - 30 * 86_400_000,
        lastSeenAt: NOW,
        connected: true,
      },
      {
        screenId: "screen_window",
        name: "Window TV",
        boardId: "board_morning",
        pairedAt: NOW - 30 * 86_400_000,
        lastSeenAt: NOW - 5_400_000,
        connected: false,
      },
      {
        screenId: "screen_pickup",
        name: "Pickup screen",
        boardId: "board_pickup",
        pairedAt: NOW - 9 * 86_400_000,
        lastSeenAt: NOW,
        connected: true,
      },
    ],
  };
}

function orderQueue(): unknown {
  const line = (title: string, quantity = 1, modifiers: string[] = []) => ({
    title,
    quantity,
    modifiers,
    image:
      Object.values(REGISTER_PHOTOS).find((photo) => photo.altText === title) ??
      null,
  });
  const placed = (minutes: number) => ({
    since: minutesAgo(minutes),
    placedAt: minutesAgo(minutes),
    expectedBy: minutesAgo(minutes - 8),
    pickupChosen: false,
  });
  return {
    ok: true,
    entries: [
      {
        fulfillmentId: "pickup_1",
        orderId: "order_1",
        code: "A12",
        channel: "online",
        stage: "preparing",
        ...placed(6),
        preparation: "preparing",
        lines: [line("Café latte", 2, ["Oat milk"]), line("Butter croissant")],
      },
      {
        fulfillmentId: "pickup_2",
        orderId: "order_2",
        code: "A13",
        channel: "counter",
        stage: "preparing",
        ...placed(3),
        preparation: "not_started",
        lines: [line("Matcha latte", 1, ["Less sweet"])],
      },
      {
        fulfillmentId: "pickup_3",
        orderId: "order_3",
        code: "A14",
        channel: "online",
        stage: "preparing",
        ...placed(0),
        preparation: "not_needed",
        lines: [line("Brown butter financier", 3)],
      },
      {
        fulfillmentId: "pickup_4",
        orderId: "order_4",
        code: "A10",
        channel: "online",
        stage: "ready",
        ...placed(2),
        preparation: "completed",
        lines: [line("Cappuccino"), line("Pain au chocolat", 2)],
      },
    ],
  };
}

function soldOut(): unknown {
  return {
    ok: true,
    items: [
      {
        variantId: "variant_latte",
        title: "Café latte",
        soldOutUntil: null,
        outOfStock: false,
      },
      {
        variantId: "variant_matcha",
        title: "Matcha latte",
        soldOutUntil: null,
        outOfStock: true,
      },
      {
        variantId: "variant_hojicha",
        title: "Hojicha latte",
        soldOutUntil: new Date(NOW + 6 * 3_600_000).toISOString(),
        outOfStock: false,
      },
    ],
  };
}

/** A shop photo of the storefront's own files, for a Register key. */
function registerPhoto(file: string, altText: string) {
  return {
    url: shopPhoto(file),
    altText,
  };
}

/** Some keys have a photo and some have none, as in a real shop. */
const REGISTER_PHOTOS: Readonly<
  Record<string, ReturnType<typeof registerPhoto>>
> = {
  item_latte: registerPhoto("drink_caffe_latte", "Café latte"),
  item_matcha: registerPhoto("drink_matcha_latte", "Matcha latte"),
  item_hojicha: registerPhoto("drink_houjicha_latte", "Hojicha latte"),
  item_financier: registerPhoto("financier_hazelnut", "Brown butter financier"),
  item_apple: registerPhoto(
    "financier_apple_cinnamon",
    "Apple cinnamon hotcake financier",
  ),
};

/** A counter with no terminal, as `?pay=none` shows it. */
const NO_TERMINAL = {
  assigned: false,
  provider: null,
  assignmentRevision: null,
  targetKind: null,
  deviceId: null,
  gatewayId: null,
  deviceSourceKey: null,
  ready: false,
  blockedReason: null,
  supportedMethods: [],
} as const;

function registerSnapshot(): unknown {
  const entry = (
    id: string,
    title: string,
    sectionId: string,
    modifiers = false,
  ) => ({
    menuEntryId: id,
    sectionId,
    offerId: `offer_${id}`,
    variantId: `variant_${id}`,
    title,
    description: null,
    image: REGISTER_PHOTOS[id] ?? null,
    unitPrice: {
      amountMinor: CAFE_MENU.items.find((item) => item.id === id)?.price ?? 500,
      currency: "JPY",
    },
    soldOutUntil:
      id === "item_canele" ? new Date(NOW + 3_600_000).toISOString() : null,
    available: id !== "item_canele",
    modifierGroups: modifiers
      ? [
          {
            modifierGroupId: "milk",
            revision: 1,
            name: "Milk",
            minimumSelections: 1,
            maximumSelections: 1,
            options: [
              {
                modifierOptionId: "milk_whole",
                name: "Whole milk",
                priceDeltaMinor: 0,
                currency: "JPY",
              },
              {
                modifierOptionId: "milk_oat",
                name: "Oat milk",
                priceDeltaMinor: 60,
                currency: "JPY",
              },
            ],
          },
        ]
      : [],
  });
  return {
    ok: true,
    register: {
      schemaVersion: "pantry.counter-register.v1",
      merchantId: "merchant_preview",
      pantryLocationId: "Front counter",
      currency: "JPY",
      policy: {
        revision: 2,
        currency: "JPY",
        cashEnabled: !noPayment,
        catalogScope: {
          kind: "published_menu",
          menuId: "menu_cafe_main",
          maxQuantityPerLine: 20,
        },
        tax: {
          kind: "percentage",
          basisPoints: 1000,
          inclusion: taxAdded ? "added" : "included",
        },
      },
      menu: {
        menuId: "menu_cafe_main",
        name: "Café menu",
        sections: [
          {
            sectionId: "coffee",
            name: "Coffee",
            position: 0,
            entries: [
              entry("item_latte", "Café latte", "coffee", true),
              entry("item_cappuccino", "Cappuccino", "coffee", true),
              entry("item_matcha", "Matcha latte", "coffee", true),
              entry("item_hojicha", "Hojicha latte", "coffee"),
            ],
          },
          {
            sectionId: "pastries",
            name: "Pastries",
            position: 1,
            entries: [
              entry("item_croissant", "Butter croissant", "pastries"),
              entry("item_pain", "Pain au chocolat", "pastries"),
              entry("item_financier", "Brown butter financier", "pastries"),
              entry("item_canele", "Canelé", "pastries"),
              entry(
                "item_apple",
                "Apple cinnamon hotcake financier",
                "pastries",
              ),
            ],
          },
        ],
      },
      terminal: noPayment
        ? NO_TERMINAL
        : {
            assigned: true,
            provider: "square_terminal",
            assignmentRevision: 1,
            targetKind: "paired_physical",
            deviceId: "device_front",
            gatewayId: null,
            deviceSourceKey: null,
            ready: true,
            blockedReason: null,
            supportedMethods: ["card", "felica", "qr_code"],
          },
      openQueueCount: noPayment ? 0 : 4,
      openOrders: [],
    },
  };
}

const SALES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  card: {
    paymentMethod: "felica",
    tenderBrand: "Suica",
    providerRefundable: false,
    manualTender: null,
  },
  cash: {
    paymentMethod: null,
    tenderBrand: null,
    providerRefundable: null,
    manualTender: {
      cashReceivedMinor: 2_000,
      changeDueMinor: 760,
      currency: "JPY",
    },
  },
};

function counterSale(kind: string): unknown {
  return {
    ok: true,
    counterSale: {
      schemaVersion: "pantry.counter-sale.v1",
      checkoutId: kind,
      pantryLocationId: "Front counter",
      revision: 4,
      state: "complete",
      collectable: false,
      recoverable: null,
      quote: {
        quoteDigest: `quote_${"b".repeat(64)}`,
        checkoutRevision: 4,
        lineCount: 2,
        amount: { amountMinor: 1_240, currency: "JPY" },
      },
      orderId: "order_counter_1042",
      capturedPaymentReference: "payment_counter_1042",
      pickupCode: "C07",
      afterSale: {
        order: { id: "order_counter_1042", revision: 1, state: "confirmed" },
        payment: { id: "payment_counter_1042", revision: 1, state: "captured" },
        fulfillment: {
          id: "pickup_counter_1042",
          revision: 1,
          state: "requested",
        },
        refundState: "none",
      },
      ...(SALES[kind] ?? SALES.card),
    },
  };
}

function json(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
}

const ANSWERS: readonly (readonly [RegExp, () => unknown])[] = [
  [/\/menu-boards\/facts$/u, facts],
  [/\/menu-boards$/u, menuBoards],
  [/\/menu-boards\/[^/]+\/comments$/u, () => ({ ok: true, threads: [] })],
  [/\/menu-screens$/u, screens],
  [/\/collaboration\/menu-draft$/u, () => ({ ok: true, value: savedMenu() })],
  [/\/commerce\/menu-publication$/u, menuPublication],
  [/\/commerce\/checkout-profiles$/u, previewCheckoutProfiles],
  [
    /\/commerce\/media$/u,
    () => ({ ok: true, images: [], mediaBase: "/v1/screens/media/preview/" }),
  ],
  [/\/commerce\/order-queue$/u, orderQueue],
  [/\/commerce\/sold-out$/u, soldOut],
  [/\/commerce\/counter-register(\?.*)?$/u, registerSnapshot],
];

window.fetch = function previewFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
) {
  const url = new URL(
    String(input instanceof Request ? input.url : input),
    window.location.origin,
  );
  const path = `${url.pathname}${url.search}`;
  const sale = /\/commerce\/counter-sales\/([^/]+)$/u.exec(url.pathname)?.[1];
  if (sale !== undefined && (init?.method ?? "GET") === "GET")
    return json(counterSale(decodeURIComponent(sale)));
  const board = /\/menu-boards\/([^/]+)\/picture$/u.exec(url.pathname)?.[1];
  if (board !== undefined)
    return json({
      ok: true,
      picture: previewBoardPicture(board, boardTitle(board)),
    });
  // The gallery archives a board with the operation `menu_board.archive`.
  if (
    url.pathname.endsWith("/operations/menu_board.archive") &&
    init?.method === "POST"
  )
    return setBoardArchived(init.body);
  const terminals = terminalPreviewRead(url.pathname);
  if (terminals !== undefined && (init?.method ?? "GET") === "GET")
    return json(terminals);
  for (const [pattern, answer] of ANSWERS)
    if (pattern.test(path) && (init?.method ?? "GET") === "GET")
      return json(answer());
  return json({ ok: false, error: "not_in_preview" }, 404);
};

// A control write needs the session's token; this page answers the write.
document.cookie = "pantry_csrf=preview; path=/";

installPreviewRooms(
  new Map(
    [...BOARDS, ...ARCHIVED].map((board) => [board.boardId, board.title]),
  ),
);

function previewLogout(): Promise<void> {
  return Promise.resolve();
}
function ignore(): void {}

function CafePage(): React.ReactNode {
  return (
    <PortalFrame
      identity={{
        kind: "ready",
        displayName: "Owner",
        logout: previewLogout,
        permissionRequests: { open: ignore, count: null },
      }}
      organisation={{
        organisationHandle: "kissa",
        name: "Kissa Kiji",
        choices: [],
      }}
      workspace={{
        organisationHandle: "kissa",
        workspaceHandle: "cafe",
        name: "Café",
        choices: [],
      }}
      sidebar={{
        activePage: page satisfies WorkspaceDetailPage,
        chatOpen: false,
        footer: null,
      }}
    >
      <WorkspacePageHeading
        workspace={{ organisationHandle: "kissa", workspaceHandle: "cafe" }}
        page={page}
        resourceId={null}
        chatOpen={false}
      />
      <React.Suspense fallback={null}>
        {page === "menus" ? (
          <MenuDraftRoute
            organisationId={ORGANISATION}
            checkoutBuilder={(shopUrl) => (
              <CheckoutBuilder
                organisationId={ORGANISATION}
                canManage
                mutate={previewCheckoutMutation}
                shopUrl={shopUrl}
              />
            )}
          />
        ) : null}
        {page === "order-queue" ? (
          <OrderQueueRoute organisationId={ORGANISATION} />
        ) : null}
        {page === "register" ? (
          <RegisterRoute organisationId={ORGANISATION} />
        ) : null}
        {page === "terminals" ? (
          <TerminalOperationsPanel
            organisationId={ORGANISATION}
            canManage
            mutate={terminalPreviewMutation}
          />
        ) : null}
      </React.Suspense>
    </PortalFrame>
  );
}

const tab = query.get("tab");
const router = createMemoryRouter([{ path: "*", element: <CafePage /> }], {
  initialEntries: [
    `/portal/kissa/cafe/${page}${tab === null ? "" : `?tab=${encodeURIComponent(tab)}`}`,
  ],
});
createRoot(root).render(<RouterProvider router={router} />);
