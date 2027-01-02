import { NOSHI_WORDS } from "@kiji-kinetics/commerce-client";
import type { OrderGiftView } from "@kiji-kinetics/control-api";
import {
  parseHandBakeInput,
  type BakeHandRecordView,
  type BakeProposalView,
  type InventoryProductionRequest,
} from "@kiji-kinetics/kitchen-control-api";

import { itemBy, LOCATIONS, STOCKED, type DemoItem } from "./catalogue";
import { DAY, HOUR, MINUTE, iso, startOfLocalDay } from "./clock";
import { amountOf, pickupCode, salesOfDay, type Sale } from "./generate/orders";
import { localText } from "./language";

export type OpenOrder = {
  readonly sale: Sale;
  stage: "preparing" | "ready" | "finished";
  started: boolean;
  since: number;
  readonly expectedBy: number;
  readonly pickupChosen?: true;
};

export type UnpaidCheckout = Readonly<{
  paymentAttemptId: string;
  item: DemoItem;
  quantity: number;
  payBy: number;
}>;

const SERVED_AFTER = 11;

const GIFTS: readonly OrderGiftView[] = [
  {
    message: localText(
      "Thank you for all your help this year.\nPlease enjoy these with your family.",
      "今年も大変お世話になりました。\nご家族の皆様でお召し上がりください。",
    ),
    noshi: {
      words: NOSHI_WORDS.orei.ja,
      meaning: NOSHI_WORDS.orei.en,
      name: localText("Tanaka", "田中"),
      placement: "outside",
    },
  },
  {
    message: localText(
      "Happy birthday, Mio!\nSee you on Sunday.",
      "みおさん、お誕生日おめでとう！\n日曜日に会いましょう。",
    ),
    noshi: null,
  },
];

export class DemoShop {
  readonly added: Sale[] = [];
  readonly productionRequests = productionRequests();
  readonly open: OpenOrder[] = [];
  readonly gifts = new Map<string, OrderGiftView>();
  readonly unpaid: UnpaidCheckout[] = [];
  readonly soldOut = new Map<string, number>();
  readonly sellOutAsks = new Map<string, readonly string[]>();
  readonly planDecisions = new Map<string, "accepted" | "kept">();
  readonly proposals: BakeProposalView[] = [];
  readonly handRecords: BakeHandRecordView[] = [];
  readonly runStarts = new Map<string, number>();
  readonly #counter = new Map<string, number>();
  readonly dayStart = startOfLocalDay(Date.now());

  constructor() {
    for (const item of STOCKED)
      this.#counter.set(item.inventoryItemId, item.counter);
    this.#seedOpenOrders();
    const hotcake = itemBy("slug", "hotcake_financier");
    if (hotcake !== undefined)
      this.unpaid.push({
        paymentAttemptId: "attempt_demo_konbini",
        item: hotcake,
        quantity: 6,
        payBy: Date.now() + 2 * DAY,
      });
    this.#seedBakes();
  }

  counter(item: DemoItem): number {
    return this.#counter.get(item.inventoryItemId) ?? 0;
  }

  toBake(item: DemoItem): number {
    const tray = trayOf(item);
    return (
      Math.ceil(Math.max(0, (item.level ?? 0) - this.counter(item)) / tray) *
      tray
    );
  }

  changeCounter(item: DemoItem, pieces: number): void {
    this.#counter.set(
      item.inventoryItemId,
      Math.max(0, this.counter(item) + pieces),
    );
  }

  salesToday(): readonly Sale[] {
    const now = Date.now();
    return [
      ...salesOfDay(this.dayStart).filter((sale) => sale.at <= now),
      ...this.added,
    ];
  }

  stageOf(sale: Sale): Readonly<{
    stage: "preparing" | "ready" | "finished";
    at: number | null;
  }> {
    const open = this.open.find((order) => order.sale.orderId === sale.orderId);
    if (open !== undefined)
      return {
        stage: open.stage,
        at: open.stage === "preparing" ? null : open.since,
      };
    const minutes = 4 + (sale.amountMinor % SERVED_AFTER);
    return { stage: "finished", at: sale.at + minutes * MINUTE };
  }

  addSale(lines: Sale["lines"], method: Sale["method"]): Sale {
    const now = Date.now();
    const index = this.salesToday().length;
    const sale: Sale = {
      orderId: `order_demo_register_${String(this.added.length + 1)}`,
      code: pickupCode(index),
      at: now,
      online: false,
      method,
      lines,
      amountMinor: amountOf(lines),
    };
    this.added.push(sale);
    for (const line of lines)
      if (line.item.stocked) this.changeCounter(line.item, -line.quantity);
    this.open.push({
      sale,
      stage: "preparing",
      started: false,
      since: now,
      expectedBy: now + 8 * MINUTE,
    });
    return sale;
  }

  order(fulfillmentId: string): OpenOrder | undefined {
    return this.open.find(
      (order) =>
        fulfillmentOf(order.sale) === fulfillmentId ||
        order.sale.orderId === fulfillmentId,
    );
  }

  advance(order: OpenOrder, action: "start" | "ready" | "hand_over"): void {
    if (action === "start") order.started = true;
    else {
      order.stage = action === "ready" ? "ready" : "finished";
      order.since = Date.now();
    }
  }

  decideBake(proposalId: string, decision: unknown): boolean {
    const index = this.proposals.findIndex(
      (proposal) => proposal.proposalId === proposalId,
    );
    const proposal = this.proposals[index];
    if (proposal === undefined || proposal.state !== "open") return false;
    const approved = decision === "approve";
    const at = Date.now();
    this.proposals[index] = {
      ...proposal,
      state: approved ? "approved" : "rejected",
      decision: {
        by: DEMO_PERSON.userId,
        role: "owner",
        via: "portal",
        at,
        reason: approved ? null : localText("Not now.", "今回は見送ります。"),
      },
    };
    if (approved) this.runStarts.set(proposalId, at);
    return true;
  }

  handBake(recordId: string, body: unknown): BakeHandRecordView | null {
    const input = parseHandBakeInput(body);
    if (input === null) return null;
    const index = this.handRecords.findIndex(
      (record) => record.recordId === recordId,
    );
    const known = this.handRecords[index];
    const at = Date.now();
    if (input.action === "record") {
      const item = itemBy("inventoryItemId", input.inventoryItemId);
      if (known !== undefined) return known;
      if (item === undefined) return null;
      const record = handRecord(
        recordId,
        item,
        input.plannedPieces,
        input.goodPieces,
        at,
      );
      this.handRecords.unshift(record);
      this.changeCounter(item, input.goodPieces);
      return record;
    }
    if (known === undefined || known.revision !== input.revision) return null;
    const good = input.action === "undo" ? 0 : input.goodPieces;
    const item = itemBy("inventoryItemId", known.inventoryItemId);
    if (item !== undefined) this.changeCounter(item, good - known.goodPieces);
    const next: BakeHandRecordView = {
      ...known,
      state: input.action === "undo" ? "undone" : "recorded",
      goodPieces: good,
      targetPieces: good,
      revision: known.revision + 1,
      changedAt: at,
      undone: input.action === "undo" ? { by: DEMO_PERSON.userId, at } : null,
    };
    this.handRecords[index] = next;
    return next;
  }

  #seedOpenOrders(): void {
    const recent = this.salesToday().slice(-6);
    const now = Date.now();
    const ahead = [...recent]
      .reverse()
      .find(
        (sale) => sale.online && sale.lines.some((line) => line.item.stocked),
      );
    recent.forEach((sale, index) => {
      if (sale === ahead) {
        this.open.push({
          sale,
          stage: "preparing",
          started: false,
          since: sale.at,
          expectedBy: this.dayStart + DAY + 10 * HOUR,
          pickupChosen: true,
        });
        return;
      }
      const fromEnd = recent.length - 1 - index;
      const ready = fromEnd >= 4;
      this.open.push({
        sale,
        stage: ready ? "ready" : "preparing",
        started: fromEnd >= 2,
        since: ready ? now - (2 + fromEnd - 4) * MINUTE : sale.at,
        expectedBy: sale.at + (sale.online ? 20 : 10) * MINUTE,
      });
    });
    const boxes = [...this.open]
      .reverse()
      .filter((order) => order.sale.lines.some((line) => line.item.stocked))
      .sort(
        (left, right) => Number(right.sale.online) - Number(left.sale.online),
      );
    GIFTS.forEach((gift, index) => {
      const order = boxes[index];
      if (order !== undefined) this.gifts.set(order.sale.orderId, gift);
    });
  }

  #seedBakes(): void {
    const at = this.dayStart;
    const morning: readonly (readonly [string, number, number, number])[] = [
      ["financier_houjicha", 48, 47, 6.4],
      ["financier_maple", 48, 48, 6.8],
      ["financier_hazelnut", 36, 36, 7.2],
      ["financier_black_sesame", 36, 35, 7.5],
      ["pastry_pear", 24, 24, 7.9],
      ["pastry_apple", 24, 23, 8.3],
      ["financier_matcha", 24, 24, 9.1],
      ["pie_taiwanese_beef", 12, 12, 9.7],
      ["pie_curry_chicken", 12, 12, 10.2],
      ["financier_houjicha", 24, 24, 11.5],
    ];
    morning.forEach(([slug, planned, good, hour], index) => {
      const item = itemBy("slug", slug);
      if (item === undefined) return;
      this.handRecords.unshift(
        handRecord(
          hexId("hand", index + 1),
          item,
          planned,
          good,
          at + hour * HOUR,
        ),
      );
    });
    ["financier_houjicha", "financier_matcha"].forEach((slug, index) => {
      const item = itemBy("slug", slug);
      if (item === undefined) return;
      this.proposals.push(
        openProposal(
          hexId("bake", index + 1),
          item,
          this.counter(item),
          this.toBake(item),
          Date.now() - (34 - index * 11) * MINUTE,
        ),
      );
    });
    const [first] = this.proposals;
    if (first !== undefined) {
      this.decideBake(first.proposalId, "approve");
      this.runStarts.set(first.proposalId, Date.now() - 6 * MINUTE);
    }
  }
}

export const DEMO_PERSON = {
  userId: "user_00000000-0000-4000-8000-0000000000de",
  email: "owner@demo.example",
  displayName: localText("Demo owner", "デモオーナー"),
} as const;

export const DEMO_BAKER = {
  userId: "user_demo_baker",
  email: "baker@demo.example",
  displayName: localText("Demo baker", "デモパティシエ"),
} as const;

export const KITCHEN = localText("Shop kitchen", "店舗の厨房");

export const DECK_OVEN = {
  deviceId: "device_oven_1",
  name: localText("Deck oven 1", "デッキオーブン 1"),
} as const;

export function trayOf(item: DemoItem): number {
  return item.item.supply.kind === "stocked"
    ? Math.min(12, item.item.supply.batchYield)
    : 1;
}

export function fulfillmentOf(sale: Sale): string {
  return `fulfillment_${sale.orderId}`;
}

function hexId(prefix: "bake" | "hand", index: number): string {
  return `${prefix}_${index.toString(16).padStart(24, "0")}`;
}

export function bakedByRobot(item: DemoItem): boolean {
  return item.slug.startsWith("financier_");
}

function handRecord(
  recordId: string,
  item: DemoItem,
  planned: number,
  good: number,
  at: number,
): BakeHandRecordView {
  return {
    recordId,
    inventoryItemId: item.inventoryItemId,
    productName: item.title,
    state: "recorded",
    plannedPieces: planned,
    goodPieces: good,
    targetPieces: good,
    revision: 1,
    recordedBy: DEMO_PERSON.userId,
    recordedRole: "owner",
    recordedAt: at,
    changedBy: DEMO_PERSON.userId,
    changedAt: at,
    stockReceiptId: `receipt_${recordId}`,
    undone: null,
  };
}

function openProposal(
  proposalId: string,
  item: DemoItem,
  available: number,
  pieces: number,
  at: number,
): BakeProposalView {
  const tray = trayOf(item);
  return {
    proposalId,
    inventoryItemId: item.inventoryItemId,
    productName: item.title,
    state: "open",
    origin: "stock",
    caseId: `case_${proposalId}`,
    workflowId: "financier-bake",
    workflowRevision: 3,
    workflowDigest: "a".repeat(64),
    quantityPieces: pieces,
    mouldGroups: pieces / tray,
    piecesPerGroup: tray,
    kitchenLocation: KITCHEN,
    oven: DECK_OVEN,
    stockLocationId: "location_cafe",
    stockAvailable: available,
    stockLevel: item.level ?? 1,
    proposedBy: "Sous Chef",
    proposedAt: at,
    openedAt: at,
    announcedAt: at,
    decision: null,
    endedAt: null,
    endReason: null,
  };
}

function productionRequests(): InventoryProductionRequest[] {
  return (
    [
      ["hotcake_financier", 12, "requested"],
      ["pie_steak_pepper", 24, "accepted"],
      ["financier_maple", 96, "scheduled"],
    ] as const
  ).flatMap(([slug, pieces, status]) => {
    const item = STOCKED.find((found) => found.slug === slug);
    return item === undefined
      ? []
      : [
          {
            id: `production_request_${slug}`,
            revision: 1,
            itemId: item.inventoryItemId,
            name: item.title,
            locationId: LOCATIONS.shop.id,
            locationName: LOCATIONS.shop.name,
            recipeId: item.recipeId,
            recipeRevision: 1,
            quantity: { amount: pieces, scale: 0, unit: "each" },
            neededBy: iso(Date.now() + DAY),
            status,
            batches: [],
          },
        ];
  });
}
