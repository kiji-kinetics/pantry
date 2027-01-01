import { TodayAiBalance } from "@kiji-kinetics/area-billing/ui/features/billing/ai-balance";
import {
  ProductPhotosIndexProvider,
  type ProductPhotoIndex,
} from "@kiji-kinetics/ui/product-photos";
import type {
  NeedsMeView,
  NeedsMeWaiting,
} from "@kiji-kinetics/control-api/portal/needs-me";
import type { PendingOperation } from "@kiji-kinetics/control-api";
import type { SellOutBoard } from "@kiji-kinetics/kitchen-control-api";
import React from "react";
import {
  HomePage,
  TodayBakeBoard,
  TodayBakeFacts,
  TodayBakes,
  TodayBusyHours,
  TodayCounter,
  TodayCounterTile,
  TodayInventory,
  TodayKitchen,
  TodayMoney,
  TodayOpenOrders,
  TodayOrders,
  TodayPackTile,
  TodayProductMix,
  TodaySales,
  TodaySalesRead,
  TodaySalesTile,
  TodayStock,
  TodayStockCard,
  TodayStockTile,
} from "@kiji-kinetics/surface-portal/ui/page-code";
import { HOUR, startOfLocalDay } from "../demo/clock";
import { salesTimeline } from "../demo/sales";
import { costsOverview, oneLevel } from "./kitchen-preview-data";
import { voicePreviewAnswer } from "./today-preview-voice";
import { shopPhoto } from "../demo/shop-photo";

type TodayScenario = "quiet" | "late" | "shadow" | "hand" | "empty";

const state: { scenario: TodayScenario } = { scenario: "quiet" };

function busy(): boolean {
  return state.scenario !== "quiet" && state.scenario !== "empty";
}

export function todayScenario(search: string): TodayScenario {
  const value = new URLSearchParams(search).get("scenario");
  return value === "late" ||
    value === "shadow" ||
    value === "hand" ||
    value === "empty"
    ? value
    : "quiet";
}

export function installTodayPreviewFetch(chosen: TodayScenario): void {
  state.scenario = chosen;
  document.cookie = `pantry_csrf=preview; path=${window.location.pathname}; SameSite=Strict`;
  window.fetch = previewFetch;
}

const OBSERVED_AT = "2026-11-23T03:00:00.000Z";

function homeResponse(): unknown {
  return {
    ok: true,
    schemaVersion: "pantry.home.v1",
    generatedAt: Date.parse(OBSERVED_AT),
    home: {
      workspace: {
        organisationId: "organisation_preview",
        name: "Cafe operations",
        lifecycle: "active",
        environment: "development",
      },
      attention: busy()
        ? [
            {
              kind: "governed_action",
              urgency: "high",
              status: "awaiting_review",
              title: "Refund for order #1042",
              reason: "The refund is above the automatic limit.",
              resource: { kind: "customer_order", label: "Order #1042" },
              observedAt: OBSERVED_AT,
              assignee: { kind: "unassigned" },
              nextAction: {
                kind: "review_operations",
                label: "Review",
                destination: { kind: "orders" },
              },
            },
          ]
        : [],
      today: [],
      blockers: [],
      permissions: {
        role: "owner",
        canApproveCommerceActions: true,
        canConfigureIntegrations: true,
        canManageWorkspace: true,
      },
      availableActions: [],
      sourceObservations: [
        {
          kind: "commerce",
          status: busy() ? "delayed" : "current",
          observedAt: OBSERVED_AT,
        },
        { kind: "governed_work", status: "current", observedAt: null },
        {
          kind: "workspace_readiness",
          status: "current",
          observedAt: OBSERVED_AT,
        },
      ],
    },
  };
}

function graphAnswer(
  entities: readonly unknown[],
  aggregations: readonly unknown[],
): unknown {
  return {
    ok: true,
    result: {
      merchantRevision: 174,
      entities,
      relationships: [],
      listEntries: [],
      aggregations,
      nextCursor: null,
      provenance: [],
      freshness: [],
    },
  };
}

function count(value: string): unknown {
  return graphAnswer([], [{ kind: "count", value }]);
}

function orderAttribute(attributeId: string, value: unknown): unknown {
  return {
    attributeId,
    scope: { kind: "system", entityTypeId: "order", schemaRevision: 1 },
    definitionRevision: 1,
    sensitivity: "internal",
    value,
  };
}

function order(
  entityId: string,
  displayName: string,
  lifecycle: string,
  placedAt: string,
  totalYen: number,
): unknown {
  return {
    reference: { origin: "system", typeId: "order", entityId },
    revision: 3,
    displayName,
    attributes: [
      orderAttribute("placed_at", { kind: "timestamp", value: placedAt }),
      orderAttribute("total", {
        kind: "money",
        value: { amountMinor: totalYen, currency: "JPY" },
      }),
      orderAttribute("lifecycle", { kind: "status", value: lifecycle }),
    ],
    provenance: {
      organisationId: "organisation_preview",
      integrationAccountId: "intacc_commerce",
      source: "commerce",
      resourceType: "commerce_order",
      resourceId: entityId,
      revision: 4,
      occurredAt: placedAt,
      observedAt: OBSERVED_AT,
    },
    freshness: { state: "current", observedAt: OBSERVED_AT },
  };
}

function openOrders(): readonly unknown[] {
  return busy()
    ? [
        order(
          "ord_1051",
          "Order #1051",
          "fulfillment_pending",
          "2026-11-23T01:15:00.000Z",
          2520,
        ),
        order(
          "ord_1048",
          "Order #1048",
          "fulfillment_pending",
          "2026-11-22T23:40:00.000Z",
          5040,
        ),
      ]
    : [];
}

function supply(
  id: string,
  name: string,
  stock: Readonly<{
    available: string;
    reorderPoint: string;
    target: string;
    status: "out" | "low" | "healthy";
  }>,
): unknown {
  return {
    id,
    inventoryItemId: `item_${id}`,
    positionId: `position_${id}`,
    recipeCount: 1,
    locationId: "location_shop",
    name,
    location: "Shop",
    onHand: stock.available,
    allocated: "0",
    ...stock,
    kind: "supply",
    category: "ingredient",
    product: null,
    lots: [],
    movements: [],
    reservations: [],
  };
}

const HOUR_ORDERS = [2, 6, 8, 7, 6, 10, 9, 7, 6, 5, 6, 4, 2];
const AMOUNTS = [680, 1140, 760, 1520, 420, 980, 1900, 640];
const SOLD = [
  "Houjicha financier",
  "Maple financier",
  "Caffè latte",
  "Matcha financier",
  "Pear pastry",
  "Hazelnut financier",
  "Pour over",
  "Apple pastry",
  "Houjicha latte",
];

type PreviewOrder = Readonly<{
  at: number;
  amountMinor: number;
  online: boolean;
  lines: readonly Readonly<{ title: string; quantity: number }>[];
}>;

function dayOrders(dayStart: number, until: number): readonly PreviewOrder[] {
  const today = dayStart === startOfLocalDay(Date.now());
  const weekend = [0, 6].includes(new Date(dayStart).getDay());
  const orders: PreviewOrder[] = [];
  HOUR_ORDERS.forEach((base, index) => {
    const hour = 7 + index;
    const count = !weekend
      ? base
      : hour < 11
        ? Math.ceil(base / 2)
        : hour >= 14 && hour <= 16
          ? base * 2
          : base;
    const scale = !today ? 1 : hour < 11 ? 0.78 : 1.32;
    for (let order = 0; order < count; order += 1) {
      const at = dayStart + (hour + (order + 0.5) / count) * HOUR;
      if (at > until) return;
      const amount = AMOUNTS[(hour * 7 + order * 3) % AMOUNTS.length] ?? 680;
      const pick = (seed: number): string =>
        SOLD[Math.floor(((seed % 10) / 10) ** 1.5 * SOLD.length)] ??
        "Pour over";
      orders.push({
        at,
        amountMinor: Math.round((amount * scale) / 10) * 10,
        online: order % 4 === 0,
        lines: [
          { title: pick(hour * 3 + order * 7), quantity: 1 + (order % 3) },
          ...(order % 2 === 0
            ? [{ title: pick(hour + order * 5 + 4), quantity: 1 }]
            : []),
        ],
      });
    }
  });
  return orders;
}

function orderTimesResponse(dayStart: number, until: number): unknown {
  return {
    ok: true,
    truncated: false,
    orders: (state.scenario === "empty" ? [] : dayOrders(dayStart, until)).map(
      (order, index) => ({
        orderId: `ord_${dayStart}_${index}`,
        code: String(100 + index),
        channel: order.online ? "online" : "counter",
        amount: { amountMinor: order.amountMinor, currency: "JPY" },
        placedAt: new Date(order.at).toISOString(),
        expectedBy: null,
        stage: "finished",
        stageAt: null,
        lines: order.lines.map((line) => ({ ...line, image: null })),
      }),
    ),
  };
}

function salesTimelineResponse(from: number, to: number): unknown {
  const orders: PreviewOrder[] = [];
  for (
    let day = startOfLocalDay(from);
    state.scenario !== "empty" && day < to;
    day = startOfLocalDay(day + 36 * HOUR)
  )
    orders.push(...dayOrders(day, Date.now()));
  return {
    ok: true,
    ...salesTimeline(
      orders.filter((order) => order.at >= from && order.at < to),
    ),
  };
}

function payout(id: string, days: number, amountMinor: number): unknown {
  const sentAt = new Date().toISOString();
  return {
    provider: "square",
    payoutId: `payout_${id}`,
    amount: { amountMinor, currency: "JPY" },
    status: "on_its_way",
    arrivalDate: new Date(
      startOfLocalDay(Date.now()) + days * 24 * HOUR,
    ).toLocaleDateString("en-CA"),
    sentAt,
    sales: null,
  };
}

function bankPayoutsResponse(): unknown {
  return {
    ok: true,
    sources: [{ provider: "square", state: "read" }],
    truncated: false,
    payouts: [payout("square_1", 2, 212_400), payout("square_2", 4, 38_900)],
  };
}

function inventoryResponse(): unknown {
  if (state.scenario === "empty")
    return {
      ok: true,
      rows: ["Butter", "Almond flour", "Cane sugar", "Cake flour", "Eggs"].map(
        (name) =>
          supply(name.toLowerCase(), name, {
            available: "0",
            reorderPoint: "2",
            target: "5",
            status: "out",
          }),
      ),
      untrackedProducts: [],
      archivedProducts: [],
    };
  return {
    ok: true,
    rows: [
      supply("butter", "Fermented butter sheets (kg)", {
        available: busy() ? "1" : "6",
        reorderPoint: "2",
        target: "5",
        status: busy() ? "low" : "healthy",
      }),
      supply("almond", "Almond flour (kg)", {
        available: busy() ? "0" : "8",
        reorderPoint: "3",
        target: "5",
        status: busy() ? "out" : "healthy",
      }),
      supply("sugar", "Cane sugar (kg)", {
        available: "6",
        reorderPoint: "4",
        target: "10",
        status: "healthy",
      }),
      supply("flour", "Cake flour (kg)", {
        available: "12",
        reorderPoint: "5",
        target: "15",
        status: "healthy",
      }),
      supply("eggs", "Eggs", {
        available: "90",
        reorderPoint: "40",
        target: "120",
        status: "healthy",
      }),
    ],
    untrackedProducts: [],
    archivedProducts: [],
  };
}

const BAKE_TIME = Date.parse(OBSERVED_AT);

function bakeLevel(
  inventoryItemId: string,
  productName: string,
  levelPieces: number,
  counterPieces: number,
): unknown {
  const byHand = state.scenario === "hand";
  return {
    inventoryItemId,
    productName,
    ...oneLevel(levelPieces),
    piecesPerGroup: 12,
    workflowId: byHand ? null : "financier-bake",
    kitchenLocation: byHand ? null : "Shop kitchen",
    revision: 1,
    setBy: "Shop owner",
    setAt: BAKE_TIME,
    counterPieces,
    toBakePieces: Math.ceil(Math.max(0, levelPieces - counterPieces) / 12) * 12,
    recipe: byHand
      ? null
      : { title: "Financier bake", revision: 3, bakeMinutes: 11 },
  };
}

function bakeProposal(
  suffix: string,
  inventoryItemId: string,
  productName: string,
  quantityPieces: number,
  stockAvailable: number,
  stockLevel: number,
): unknown {
  return {
    proposalId: `bake_${suffix.repeat(24)}`,
    inventoryItemId,
    productName,
    state: "open",
    origin: "stock",
    caseId: `case_${suffix}`,
    workflowId: "financier-bake",
    workflowRevision: 3,
    workflowDigest: "a".repeat(64),
    quantityPieces,
    mouldGroups: quantityPieces / 12,
    piecesPerGroup: 12,
    kitchenLocation: "Shop kitchen",
    oven: { deviceId: "device_oven_1", name: "Oven 1" },
    stockLocationId: "location_shop",
    stockAvailable,
    stockLevel,
    proposedBy: "Kiji Pantry",
    proposedAt: BAKE_TIME,
    openedAt: BAKE_TIME,
    announcedAt: null,
    decision: null,
    endedAt: null,
    endReason: null,
  };
}

const startedBakes = new Set<string>();

function bakesResponse(): unknown {
  const proposals =
    state.scenario === "late" || state.scenario === "shadow"
      ? [
          bakeProposal(
            "a",
            "item_brown_butter",
            "Brown butter financier",
            48,
            6,
            48,
          ),
          bakeProposal("b", "item_oolong", "Oolong financier", 24, 4, 24),
        ]
      : [];
  return {
    ok: true,
    readAt: BAKE_TIME,
    handRecords: [],
    levels:
      state.scenario === "empty"
        ? []
        : [
            bakeLevel(
              "item_brown_butter",
              "Brown butter financier",
              48,
              busy() ? 6 : 50,
            ),
            bakeLevel("item_oolong", "Oolong financier", 24, busy() ? 4 : 30),
            bakeLevel("item_pineapple", "Pineapple financier", 24, 30),
            bakeLevel("item_matcha", "Matcha financier", 24, 24),
            bakeLevel("item_apple", "Apple cinnamon financier", 24, 26),
            bakeLevel("item_pear", "Pear pastry", 12, 12),
            bakeLevel("item_sesame", "Sesame financier", 24, busy() ? 2 : 30),
          ],
    proposals: proposals.map((proposal) => {
      const record = proposal as { proposalId: string };
      return startedBakes.has(record.proposalId)
        ? { ...record, state: "approved" }
        : record;
    }),
    runs: [...startedBakes].map((proposalId) => ({
      runId: `run_${proposalId}`,
      proposalId,
      mode: state.scenario === "shadow" ? "shadow" : "approval",
      state: "running",
      problem: null,
      holdCode: null,
      startedAt: BAKE_TIME,
      endedAt: null,
      goodPieces: null,
    })),
    products: [],
    workflows: [],
    kitchenLocations: state.scenario === "hand" ? [] : ["Shop kitchen"],
    authority: [
      {
        kitchenLocation: "Shop kitchen",
        mode: state.scenario === "shadow" ? "shadow" : "approval",
        revision: 1,
        setBy: "Shop owner",
        setAt: BAKE_TIME,
      },
    ],
    access: { mayEditLevels: true, mayDecide: true },
  };
}

function sellOutsResponse(): SellOutBoard {
  const yesterday = new Date(Date.now() - 86_400_000);
  yesterday.setHours(11, 40, 0, 0);
  const day = new Date(
    yesterday.getTime() - yesterday.getTimezoneOffset() * 60_000,
  );
  return {
    ok: true,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    start: new Date(Date.now() - 7 * 86_400_000).toISOString(),
    end: new Date().toISOString(),
    truncated: false,
    currency: null,
    totals: {
      sellOuts: 1,
      asks: 0,
      lostPieces: 12,
      wastePieces: 0,
      lostProfitMinor: null,
      wasteMinor: null,
    },
    products: [
      {
        variantId: "variant_brown_butter",
        productId: "product_brown_butter",
        title: "Brown butter financier",
        inventoryItemId: "item_brown_butter",
        soldPieces: 310,
        sellOuts: [
          {
            localDate: day.toISOString().slice(0, 10),
            at: yesterday.toISOString(),
            backAt: null,
            source: "stock",
          },
        ],
        asks: 0,
        lostPieces: 12,
        wastePieces: 0,
        money: null,
      },
    ],
  };
}

function needsMeView(): NeedsMeView {
  const waiting = (
    kind: NeedsMeWaiting["kind"],
    page: NeedsMeWaiting["page"],
    count: number,
    rest: Partial<NeedsMeWaiting> = {},
  ): NeedsMeWaiting => ({
    kind,
    page,
    youMayAct: true,
    count,
    atLeast: false,
    ...rest,
  });
  return {
    waiting: busy()
      ? [
          waiting("held_step", "access", 1),
          waiting("permission_request", "access", 2),
          waiting("card_draft", "chat", 1),
          waiting("device_fault", "devices", 2),
          waiting("whatsapp_chat", "inbox", 20, { atLeast: true }),
          waiting("email_reply", "inbox", 3),
          waiting("books_draft", "books", 14),
        ]
      : [],
    notRead: [],
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function requestBody(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): Promise<string> {
  if (typeof init?.body === "string") return init.body;
  return input instanceof Request ? await input.clone().text() : "";
}

const answeredDecisions = new Set<string>();
const OPENED_AT = Date.now();

type PreviewDecision = PendingOperation &
  Readonly<{
    said: PendingOperation["title"];
    undone: PendingOperation["title"] | null;
  }>;

function allPreviewDecisions(): readonly PreviewDecision[] {
  const words = (en: string, ja: string) => ({ en, ja });
  const decision = (
    order: number,
    operation: string,
    level: PendingOperation["level"],
    title: PendingOperation["title"],
    facts: PendingOperation["facts"],
    said: PendingOperation["title"],
    more: Partial<Pick<PreviewDecision, "subject" | "undone">> = {},
  ): PreviewDecision => ({
    kind: "operation",
    id: `dec_${String(order).padStart(32, "0")}`,
    operation,
    title,
    facts,
    level,
    spokenYes: level < 3 ? "shop" : null,
    heardBy: "shop",
    digest: `digest_${String(order)}`,
    caseId: `case_preview_${String(order)}`,
    createdAt: OPENED_AT - order * 60_000,
    expiresAt: OPENED_AT + (order + 1) * 10 * 60_000,
    said,
    undone: null,
    ...more,
  });
  return [
    decision(
      0,
      "bake_level.set",
      2,
      words("Set a counter stock level", "店頭の目安を設定"),
      [
        {
          label: words("Product", "商品"),
          before: "Brown butter financier",
          after: "Brown butter financier",
          written: true,
        },
        {
          label: words("Counter level", "店頭の目安"),
          before: words("48 pieces", "48個"),
          after: words("60 pieces", "60個"),
        },
      ],
      words(
        "The counter level is 60 pieces now.",
        "店頭の目安を60個にしました。",
      ),
      {
        subject: { type: "bake_level", id: "item_brown_butter" },
        undone: words(
          "The counter level is 48 pieces now.",
          "店頭の目安を48個にしました。",
        ),
      },
    ),
    decision(
      1,
      "sold_out.mark",
      1,
      words("Mark an item as sold out", "商品を売り切れにする"),
      [
        {
          label: words("Item", "商品"),
          before: null,
          after: "Chicken pie",
        },
        {
          label: words("On the counter", "店頭の数"),
          before: null,
          after: "0",
        },
      ],
      words(
        "Chicken pie shows as sold out.",
        "チキンパイを売り切れにしました。",
      ),
      {
        undone: words(
          "Chicken pie is on sale again.",
          "チキンパイの販売を再開しました。",
        ),
      },
    ),
    decision(
      2,
      "discount.create",
      2,
      words("Create a discount", "割引を作成"),
      [
        { label: words("Code", "コード"), before: null, after: "MATCHA20" },
        {
          label: words("Offer", "内容"),
          before: null,
          after: words("20% off matcha financiers", "抹茶フィナンシェ 20%引き"),
        },
        {
          label: words("Starts", "開始"),
          before: null,
          after: words("Today at 3:00 PM", "今日 15:00"),
        },
      ],
      words("The discount works now.", "割引を開始しました。"),
      { undone: words("The discount is off.", "割引を停止しました。") },
    ),
    decision(
      3,
      "menu_board.publish",
      2,
      words("Publish a menu board", "メニューボードを公開"),
      [
        {
          label: words("Board", "ボード"),
          before: null,
          after: "Winter counter",
          written: true,
        },
      ],
      words("The board is on the screens.", "ボードを画面に表示しました。"),
    ),
    decision(
      4,
      "discount.turn_off",
      3,
      words("Stop a discount", "割引を停止"),
      [{ label: words("Code", "コード"), before: "SPRING10", after: null }],
      words("The discount is off.", "割引を停止しました。"),
    ),
  ];
}

function previewDecisions(): readonly PreviewDecision[] {
  return busy()
    ? allPreviewDecisions().filter(({ id }) => !answeredDecisions.has(id))
    : [];
}

function previewAnswer(cardId: string, answer: string): Response {
  const card = allPreviewDecisions().find(({ id }) => id === cardId);
  answeredDecisions.add(cardId);
  if (card === undefined || answer === "refuse")
    return json({ ok: true, state: "denied" });
  return json(
    answer === "undo"
      ? { ok: true, said: card.undone }
      : { ok: true, said: card.said, undo: card.undone !== null },
  );
}

async function previewFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (url.endsWith("/decisions"))
    return json({
      decisions: previewDecisions().map(
        ({ said: _said, undone: _undone, ...card }) => card,
      ),
    });
  const answered = /\/operation-decisions\/([^/]+)\/(allow|refuse|undo)$/.exec(
    url,
  );
  if (answered !== null)
    return previewAnswer(answered[1] ?? "", answered[2] ?? "");
  if (url.endsWith("/home")) return json(homeResponse());
  if (url.endsWith("/bakes")) return json(bakesResponse());
  if (url.includes("/bakes/sell-outs")) return json(sellOutsResponse());
  if (url.endsWith("/reads/ai_balance.read"))
    return json({
      ok: true,
      view: {
        balance: {
          state: busy() ? "low" : "ready",
          currency: "JPY",
          leftMinor: busy() ? 80 : 420,
          totalMinor: 500,
          amounts: [{ kind: "trial", leftMinor: 80, endsAt: null }],
          more: false,
        },
      },
    });
  if (url.endsWith("/reads/needs_me.read"))
    return json({ ok: true, view: needsMeView() });
  const decision = /\/bakes\/proposals\/([^/]+)\/decision$/.exec(url);
  if (decision !== null) {
    const sent = await requestBody(input, init);
    if (sent.includes('"decision":"approve"'))
      startedBakes.add(decodeURIComponent(decision[1] ?? ""));
    return json({ ok: true });
  }
  if (url.endsWith("/commerce/inventory")) return json(inventoryResponse());
  if (url.endsWith("/commerce/order-queue")) return json(orderQueueResponse());
  if (url.includes("/commerce/order-times")) {
    const from = Number(
      new URL(url, window.location.href).searchParams.get("from"),
    );
    return json(orderTimesResponse(from, Date.now()));
  }
  if (url.includes("/commerce/sales-timeline")) {
    const query = new URL(url, window.location.href).searchParams;
    return json(
      salesTimelineResponse(Number(query.get("from")), Number(query.get("to"))),
    );
  }
  if (url.endsWith("/commerce/costs")) return json(costsOverview());
  if (url.includes("/commerce/bank-payouts"))
    return json(bankPayoutsResponse());
  if (url.endsWith("/commerce/graph")) {
    const body = await requestBody(input, init);
    return body.includes('"kind":"aggregation"')
      ? json(count("0"))
      : json(graphAnswer(openOrders(), []));
  }
  if (url.includes("/commerce/failed-payments"))
    return json(failedPaymentsResponse());
  return (
    (await voicePreviewAnswer(url, init)) ??
    json({ ok: false, error: "not_in_preview" }, 404)
  );
}

function orderQueueResponse(): unknown {
  const pickup = (
    code: string,
    stage: "preparing" | "ready",
    minutes: number,
  ): unknown => {
    const at = new Date(Date.now() - minutes * 60_000).toISOString();
    return {
      fulfillmentId: `pickup_${code}`,
      orderId: `order_${code}`,
      code,
      channel: "counter",
      stage,
      since: at,
      placedAt: at,
      expectedBy: null,
      pickupChosen: false,
      preparation: stage === "ready" ? "completed" : "preparing",
      lines: [{ title: "Café latte", quantity: 1, modifiers: [], image: null }],
      gift: null,
    };
  };
  return {
    ok: true,
    entries: busy()
      ? [
          pickup("A10", "preparing", 14),
          pickup("A11", "preparing", 4),
          pickup("A12", "preparing", 1),
          pickup("A09", "ready", 3),
        ]
      : [],
  };
}

function failedPaymentsResponse(): unknown {
  const declined = (paymentAttemptId: string, title: string): unknown => ({
    paymentAttemptId,
    follows: null,
    channel: "online",
    amount: { amountMinor: 1520, currency: "JPY" },
    at: OBSERVED_AT,
    state: "declined",
    method: "card",
    reasonCode: "insufficient_funds",
    orderCode: null,
    lines: [{ title, quantity: 2 }],
  });
  return {
    ok: true,
    truncated: false,
    steps: busy()
      ? [
          declined("attempt_1", "Matcha financier"),
          declined("attempt_2", "Maple financier"),
        ]
      : [],
  };
}

type TodayPage =
  | "bakes"
  | "suppliers"
  | "products"
  | "orders"
  | "order-queue"
  | "inventory"
  | "billing"
  | "costs";

export function TodayPreviewPage(props: {
  readonly organisationHandle: string;
  readonly workspaceHandle: string;
  readonly pageHref: (page: TodayPage) => string;
}): React.ReactNode {
  const organisationId = "organisation_preview";
  const { pageHref } = props;
  return (
    <React.Suspense fallback={null}>
      <HomePage
        organisationId={organisationId}
        organisationHandle={props.organisationHandle}
        workspaceHandle={props.workspaceHandle}
        operationsOnPage={true}
        memberName="Mei"
        refreshKey=""
        onWorkChange={noSection}
        blocks={{
          frame: (content) => (
            <ProductPhotosIndexProvider value={PREVIEW_PHOTOS}>
              <TodayBakeBoard organisationId={organisationId}>
                <TodayInventory organisationId={organisationId}>
                  <TodayOpenOrders organisationId={organisationId}>
                    <TodaySalesRead organisationId={organisationId}>
                      {content}
                    </TodaySalesRead>
                  </TodayOpenOrders>
                </TodayInventory>
              </TodayBakeBoard>
            </ProductPhotosIndexProvider>
          ),
          now: {
            kitchen: (
              <TodayKitchen
                organisationId={organisationId}
                queueHref={pageHref("order-queue")}
              />
            ),
            pack: <TodayPackTile ordersHref={pageHref("orders")} />,
            counter: <TodayCounterTile bakesHref={pageHref("bakes")} />,
            stock: <TodayStockTile stockHref={pageHref("inventory")} />,
            sales: <TodaySalesTile salesHref={pageHref("orders")} />,
          },
          aiBalance: (
            <TodayAiBalance
              organisationId={organisationId}
              billingHref={pageHref("billing")}
            />
          ),
          bake: <TodayBakes bakesHref={pageHref("bakes")} />,
          order: (
            <TodayStock
              stockHref={pageHref("inventory")}
              productsHref={pageHref("products")}
            />
          ),
          pack: (
            <TodayOrders
              ordersHref={pageHref("orders")}
              orderHref={(orderId) => `${pageHref("orders")}/${orderId}`}
            />
          ),
          sales: <TodaySales />,
          mix: <TodayProductMix organisationId={organisationId} />,
          hours: <TodayBusyHours />,
          counter: <TodayCounter bakesHref={pageHref("bakes")} />,
          bakeFacts: (inventoryItemId) => (
            <TodayBakeFacts
              organisationId={organisationId}
              inventoryItemId={inventoryItemId}
            />
          ),
          stock: <TodayStockCard stockHref={pageHref("inventory")} />,
          money: (
            <TodayMoney
              organisationId={organisationId}
              costsHref={pageHref("costs")}
            />
          ),
        }}
      />
    </React.Suspense>
  );
}

function noSection(): void {}

const PREVIEW_PRODUCTS: readonly (readonly [string, string, string])[] = [
  ["item_brown_butter", "Brown butter financier", "financier_hazelnut"],
  ["item_oolong", "Oolong financier", "financier_houjicha"],
  ["item_pineapple", "Pineapple financier", "financier_maple"],
  ["item_sesame", "Sesame financier", "financier_black_sesame"],
  ["item_matcha", "Matcha financier", "financier_matcha"],
  ["item_apple", "Apple cinnamon financier", "financier_apple_cinnamon"],
  ["item_pear", "Pear pastry", "pastry_pear"],
  ["item_financier", "Financier", "financier_hazelnut"],
  ["item_canele", "Canelé", "pastry_pear"],
];

const PREVIEW_PHOTOS: ProductPhotoIndex = {
  byRecord: new Map(
    PREVIEW_PRODUCTS.map(([inventoryItemId, name, photo]) => [
      inventoryItemId,
      { name, photo: shopPhoto(photo), inventoryItemId },
    ]),
  ),
  byName: new Map(),
};
