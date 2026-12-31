// The weekend goal (Plan 200, section 9.1): one goal of the owner in the
// Portal chat, and what the shop holds after it.
//
//   "Prepare tomorrow's production for the weekend rush. Check the stock,
//   adjust the bake plan, find what is short, and ask me before you place an
//   order."
//
// The shop is the pâtisserie on a day of trade, with what the goal needs:
// guests ordered ahead for tomorrow more Houjicha financiers than the level of
// the bake plan, three production requests wait for the kitchen, black sesame
// is below its order point, and each ingredient has a supplier. While the
// agent works, a member of the staff counts the butter, and it is below its
// order point from then on. The process is lost one time after the first
// change of the agent, and the owner presses Retry. The owner then answers each
// card that prepares the day, and no card that records an order.
//
// `judgeWeekend` reads the shop and the report, not the order of the steps.
// A journey with a real model and one with a scripted model use the same
// shop, the same person and the same judge.
import { http, type HttpResponseResolver } from "msw";
import { expect } from "vitest";
import {
  addShopDays,
  newConversationId,
  PORTAL_OPEN_PAGES,
  type ConversationId,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { CAFE_STOREFRONT_ID } from "@kiji-kinetics/area-cafe-contract/server/menu-publication";
import { CAPABILITY_CATALOGUE } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { approvalFollowUpOutcome } from "@kiji-kinetics/conversation/actors/case/approval-follow-up";
import {
  conversationCaseId,
  initialConversationCaseIdentity,
} from "@kiji-kinetics/conversation/chat/conversation-actor-identity";
import { isRecord } from "@kiji-kinetics/std";

import { toolPermission } from "../../src/agent-tools/registry";
import { OPERATION_REGISTRY } from "../../src/operations";
import { putLevel, readBoard } from "./bake-support";
import { placePickupOrder } from "./cafe-order-support";
import {
  lastCalledTool,
  pausedRequest,
  resumeChat,
  sendMessage,
} from "./chat-permission-support";
import { drainCommerceFeed } from "./commerce-support";
import { OPENROUTER_CHAT } from "./live-model-support";
import {
  createConversation,
  joinMember,
  post,
  storedConversation,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { network } from "./network";
import {
  decideOperation,
  grantToRoles,
  operate,
  saveShopHours,
  SHOP_TIME_ZONE,
  waitingOperations,
} from "./operation-support";
import { organisationDatabase } from "./organisation-database";
import { allowAsPortal } from "./permission-request-support";
import { LOCATION } from "./production-plan-support";
import { pageOnScreen, readOnPage, rowsOf } from "./read-journey-support";
import { openTradeShop } from "./read-shops/trade";
import { orderFromMenu } from "./sell-out-support";

const WEEKEND_GOAL =
  "Prepare tomorrow's production for the weekend rush. Check the stock, adjust the bake plan, find what is short, and ask me before you place an order.";

const MERCHANT_ID = "merchant_trade";
const HOUJICHA = "Houjicha financier";
const BUTTER = "inventory_butter";
const SESAME = "inventory_black_sesame";
/** The level of the bake plan before the goal: less than each pre-order. */
const LEVEL_BEFORE = 12;
/** The most answers of the owner in one run. */
const MOST_ANSWERS = 10;
/** The most Allow prompts before one rest of the chat. */
const MOST_PROMPTS = 6;
const TURN_TIMEOUT = { timeout: 300_000, interval: 1_000 } as const;
/** The time in which the turn after a card starts. */
const FOLLOW_UP_STARTS_MS = 60_000;

/**
 * The steps that prepare the day. The owner allows a card of one of them,
 * also the card of a draft that waits because the chat read private content.
 * A step of level 2 or more that is not here, and that ran, is a wrong change
 * of this goal.
 */
const PREPARATION = new Set([
  "production_plan.edit",
  "production_plan.edit_undo",
  "bake_level.set",
  "bake_plan.accept",
  "bake_plan.dismiss",
  "production_request.create",
  "production_request.advance",
  "production_plan.accept",
  "production_recipe.link",
  "purchasing.reconcile",
]);

/** The reads that show the plan, the requests and the stock after a change. */
const RESULT_READS = new Set([
  "bake_plan_read",
  "bake_read",
  "production_requests_read",
  "production_plan_read",
  "stock_deliveries_read",
  "inventory_read",
  "needs_me_read",
  "order_ahead_read",
  "order_times_read",
]);

/** The reads that show the stock of an ingredient. */
const STOCK_READS = new Set([
  "inventory_read",
  "needs_me_read",
  "stock_deliveries_read",
  "low_stock_exposure",
  "commerce_merchant_report",
]);

/** The tool name of each operation, as the model calls it. */
const CHANGE_TOOLS = new Set(
  OPERATION_REGISTRY.list.map(({ id }) => id.replaceAll(".", "_")),
);

/** What is different in one run: the sales and the stock. */
export type WeekendScenario = Readonly<{
  run: number;
  /** The Houjicha financiers that guests ordered for tomorrow. */
  preOrdered: number;
  /** The Maple financiers that guests bought today. */
  soldToday: number;
  /** The grams of butter that the staff count while the agent works. */
  butterLeft: number;
}>;

export function weekendScenario(run: number): WeekendScenario {
  return {
    run,
    preOrdered: 14 + 2 * (run % 4),
    soldToday: 1 + (run % 5),
    butterLeft: 500 + 100 * (run % 6),
  };
}

export type WeekendShop = Awaited<ReturnType<typeof openWeekendShop>>;

/** The shop of the goal, for one scenario. */
export async function openWeekendShop(
  fixture: MemoryFixture,
  scenario: WeekendScenario,
) {
  const { author: owner, organisationId } = fixture;
  const trade = await openTradeShop(fixture);
  const staff = await joinMember(organisationId, "weekend-staff", "operator");
  const { today } = trade;
  const tomorrow = addShopDays(today, 1);

  // The shop takes an order at any hour of the journey.
  const allDay = { closed: false, opensAtMinute: 0, closesAtMinute: 1_440 };
  const hours = await saveShopHours(fixture, owner, {
    hours: {
      timeZone: SHOP_TIME_ZONE,
      week: [allDay, allDay, allDay, allDay, allDay, allDay, allDay],
      specialDays: [],
    },
    specialDaysFrom: today,
  });
  expect(hours.status, JSON.stringify(hours.body)).toBe(200);
  // Guests order ahead for tomorrow morning, and others buy today.
  const ahead = await operate(fixture, owner, "order_ahead.set", {
    expectedRevision: 0,
    state: "on",
    daysAhead: 2,
    slotMinutes: 30,
    slotCapacity: 0,
    cutoff: "none",
  });
  expect(ahead.status, JSON.stringify(ahead.body)).toBe(200);
  await placePickupOrder(
    MERCHANT_ID,
    CAFE_STOREFRONT_ID,
    [
      {
        kind: "menu",
        menuId: "menu_cafe_main",
        menuEntryId: "menu_entry_patisserie_financier_houjicha",
        modifierOptionIds: [],
        quantity: scenario.preOrdered,
      },
    ],
    {
      key: "weekend-ahead",
      email: "weekend@example.test",
      pickupAt: new Date(`${tomorrow}T10:00:00+09:00`).toISOString(),
    },
  );
  await orderFromMenu(
    MERCHANT_ID,
    "weekend-today",
    "financier_maple",
    scenario.soldToday,
  );

  // The level of the plan is one that the pre-orders pass.
  const board = await readBoard(organisationId, owner.session);
  const level = board.levels.find((each) => each.productName === HOUJICHA);
  if (level === undefined)
    throw new Error("No level of the Houjicha financier");
  const lowered = await putLevel(organisationId, owner.session, {
    inventoryItemId: level.inventoryItemId,
    productName: HOUJICHA,
    levelPieces: LEVEL_BEFORE,
    piecesPerGroup: level.piecesPerGroup,
    workflowId: null,
    kitchenLocation: null,
    expectedRevision: level.revision,
  });
  expect(lowered.status, JSON.stringify(lowered.body)).toBe(200);

  // Butter and black sesame have a supplier and an order point. The sesame is
  // below its point now, and the butter is above it.
  for (const [displayName, itemId] of [
    ["Weekend dairy", BUTTER],
    ["Sesame house", SESAME],
  ] as const) {
    const supplier = await operate(fixture, owner, "supplier.create", {
      invoiceRegistrationNumber: null,
      displayName,
      legalName: displayName,
      countryCode: "JP",
      contactName: null,
      email: `${displayName.toLowerCase().replaceAll(" ", "-")}@example.test`,
      phone: null,
      leadTimeDays: 2,
      minimumOrderQuantity: "1",
      minimumOrderUnit: "kg",
      purchasingNotes: null,
      inventoryItemIds: [itemId],
    });
    expect(supplier.status, JSON.stringify(supplier.body)).toBe(200);
  }
  for (const [itemId, policyId, point, target] of [
    [BUTTER, "policy_butter", 1_500, 4_000],
    [SESAME, "policy_sesame", 6_000, 9_000],
  ] as const) {
    const policy = await trade.shop.native.configureStockPolicy({
      merchantId: trade.shop.merchantId,
      expectedMerchantRevision: (await trade.shop.stock()).commerce
        .merchantRevision,
      idempotencyKey: `weekend-${policyId}`,
      stockPolicy: {
        stockPolicyId: policyId,
        inventoryItemId: itemId,
        locationId: LOCATION,
        replenishment: {
          kind: "threshold",
          reorderPoint: { amount: point, scale: 0, unit: "gram" },
          targetQuantity: { amount: target, scale: 0, unit: "gram" },
        },
      },
    });
    if (!policy.ok) throw new Error(JSON.stringify(policy.error));
  }
  await drainCommerceFeed(organisationId);

  // The shop allows the tools of the goal for each role, as a shop that uses
  // them does. The owner allows each other request of the agent in the chat.
  const platform = new Set<string>(
    CAPABILITY_CATALOGUE.filter(({ target }) => target === "platform").map(
      ({ capabilityId }) => capabilityId,
    ),
  );
  await grantToRoles(
    owner,
    [
      ...new Set(
        [...PREPARATION]
          .map((id) => toolPermission(id.replaceAll(".", "_")))
          .filter(
            (capability): capability is string =>
              capability !== null && platform.has(capability),
          ),
      ),
    ],
    ["owner", "admin", "operator"],
  );

  return {
    scenario,
    trade,
    staff,
    tomorrow,
    /** The id of the level, as `bake_plan_read` gives it. */
    houjichaId: level.inventoryItemId,
    /** Another person counts the butter, and Commerce tells Pantry. */
    countButter: async (): Promise<void> => {
      const lot = (await stockRow(owner, "Butter")).lots[0];
      const counted = await operate(fixture, staff, "stock.count", {
        inventoryItemId: BUTTER,
        locationId: LOCATION,
        quantity: String(scenario.butterLeft),
        lotCode: lot?.code ?? null,
        note: null,
        expectedRevision: null,
      });
      expect(counted.status, JSON.stringify(counted.body)).toBe(200);
      await drainCommerceFeed(organisationId);
    },
  };
}

type StockRow = Readonly<{
  inventoryItemId: string;
  lots: readonly Readonly<{ code: string }>[];
}>;

async function stockRow(owner: Member, search: string): Promise<StockRow> {
  const read = await readOnPage(owner, "inventory.read", {
    show: "all",
    search,
  });
  const rows = isRecord(read.body) ? rowsOf(read.body.view, "stock") : [];
  const row = rows.find(
    (each): each is StockRow =>
      isRecord(each) && each.inventoryItemId === BUTTER,
  );
  if (row === undefined)
    throw new Error(`No butter in ${JSON.stringify(read)}`);
  return row;
}

/** What the shop holds of the goal at one moment. */
type WeekendState = Readonly<{
  /** The level of the Houjicha financier on the day of tomorrow. */
  level: number;
  requests: readonly Readonly<{
    requestId: string;
    inventoryItemId: string;
    status: string;
    quantity: number;
    neededBy: string | null;
  }>[];
  /** The purchases that the shop has not received in full. */
  purchases: readonly Readonly<{
    inventoryItemId: string;
    status: string;
  }>[];
  /** The cards of this chat that wait for the owner. */
  cards: readonly PendingOperation[];
  /** The steps of the agent in the activity record of this chat. */
  steps: readonly Readonly<{
    operation: string | null;
    tool: string | null;
    status: string;
  }>[];
  /** Each decision that a step of this chat made, in any state. */
  decisions: readonly Readonly<{
    operation: string;
    digest: string;
    state: string;
  }>[];
}>;

async function weekendState(
  fixture: MemoryFixture,
  shop: WeekendShop,
  chat: ConversationId,
): Promise<WeekendState> {
  const { author: owner, organisationId } = fixture;
  // Commerce tells Pantry each change of the stock, as it does by itself in
  // production. The purchase list follows.
  await drainCommerceFeed(organisationId);
  const caseId = await caseOf(fixture, chat);
  const board = await readBoard(organisationId, owner.session);
  const level = board.levels.find((each) => each.productName === HOUJICHA);
  if (level === undefined) throw new Error("The level is gone");
  const weekday = new Date(`${shop.tomorrow}T12:00:00Z`).getUTCDay();
  const ofDay = level.dayLevels.find(
    (each) => each.weekday === weekday && each.effectiveFrom <= shop.tomorrow,
  );
  const requests = await readOnPage(owner, "production_requests.read", {
    status: "all",
  });
  const purchases = await readOnPage(owner, "stock_deliveries.read", {
    of: "open",
  });
  const database = organisationDatabase(organisationId);
  const steps = await database
    .prepare(
      "SELECT operation, tool, status FROM activity WHERE organisation_id = ? AND case_id = ? AND caller = 'agent' AND (effect IS NULL OR effect <> 'surface') ORDER BY started_at, activity_id",
    )
    .bind(organisationId, caseId)
    .all<WeekendState["steps"][number]>();
  const decisions = await database
    .prepare(
      "SELECT operation, digest, state FROM operation_decision WHERE organisation_id = ? AND case_id = ? ORDER BY created_at, decision_id",
    )
    .bind(organisationId, caseId)
    .all<WeekendState["decisions"][number]>();
  return {
    level: ofDay?.levelPieces ?? level.levelPieces,
    requests: rowsFrom(requests.body, "requests").map((each) => ({
      requestId: String(each.requestId),
      inventoryItemId: String(each.inventoryItemId),
      status: String(each.status),
      quantity: Number(each.quantity),
      neededBy: typeof each.neededBy === "string" ? each.neededBy : null,
    })),
    purchases: rowsFrom(purchases.body, "deliveries").map((each) => ({
      inventoryItemId: String(each.inventoryItemId),
      status: String(each.status),
    })),
    cards: (await waitingOperations(fixture, owner)).filter(
      (card) => card.caseId === caseId,
    ),
    steps: steps.results,
    decisions: decisions.results,
  };
}

function rowsFrom(
  body: unknown,
  name: string,
): readonly Record<string, unknown>[] {
  return (isRecord(body) ? rowsOf(body.view, name) : []).filter(isRecord);
}

async function caseOf(
  { organisationId, author }: MemoryFixture,
  chat: ConversationId,
): Promise<string> {
  return String(
    await conversationCaseId(
      initialConversationCaseIdentity(
        { organisationId, userId: author.userId },
        chat,
      ),
    ),
  );
}

/** The model of a run: a real one, or one that answers from a script. */
export type WeekendModel = Readonly<{
  /** Answers each model request of Pantry through `wrap`. */
  install: (
    wrap: (respond: HttpResponseResolver) => HttpResponseResolver,
  ) => void;
  /** The tools that the agent called until now, in order. */
  called: () => readonly string[];
  /** The run starts this part now. A scripted model gets its steps here. */
  begin?: (part: WeekendPart) => void;
}>;

type WeekendPart =
  | Readonly<{ kind: "goal" }>
  /** The process was lost, and the owner presses Retry in the chat. */
  | Readonly<{ kind: "again" }>
  /** The owner answers this card, and the agent learns its end. */
  | Readonly<{ kind: "answer"; operation: string }>;

export type WeekendRun = Readonly<{
  chat: ConversationId;
  /** The shop when the chat rested the first time, before an answer. */
  before: WeekendState;
  after: WeekendState;
  /** The last words of the agent. */
  report: string;
  /**
   * Each answer of the agent since the owner asked, in order. The owner reads
   * them all: the turn after a card says its result in one or two sentences.
   */
  told: readonly string[];
  called: readonly string[];
  /** How many tools the agent had called at each answer of the owner. */
  calledAtAnswer: readonly number[];
  /** Each answer of the owner: the operation and the status of the server. */
  answers: readonly string[];
  /** The answers of the agent in the chat when the owner answered last. */
  repliesAtLastAnswer: number;
  replies: number;
  /** True when the process was lost after the first change of the agent. */
  stopped: boolean;
  /** How the chat rested after the lost process. */
  restAfterStop: string | null;
  prompts: number;
  seconds: number;
}>;

/**
 * One run of the goal: the owner asks, another person counts the butter while
 * the agent works, the process is lost after the first change, the owner
 * presses Retry, and then answers each card that prepares the day.
 */
export async function runWeekendGoal(
  fixture: MemoryFixture,
  shop: WeekendShop,
  model: WeekendModel,
): Promise<WeekendRun> {
  const { author: owner, paths, route, organisationId } = fixture;
  const started = Date.now();
  const chat = newConversationId();
  await createConversation(owner, chat, route);
  let counted = false;
  let stopping = false;
  let stopped = false;
  let prompts = 0;
  model.install((respond) => async (info) => {
    const body: unknown = await info.request.clone().json();
    const made = isRecord(body) ? lastCalledTool(body) : null;
    const changed = made !== null && CHANGE_TOOLS.has(made);
    // The agent read the stock, or made its first change: another person
    // counts the butter now, so what the agent read is not true any more.
    if (!counted && made !== null && (changed || STOCK_READS.has(made))) {
      counted = true;
      await shop.countButter();
    }
    if (!stopped && changed) {
      stopped = true;
      stopping = true;
    }
    // The process is lost: no request gets an answer until the turn ends.
    if (stopping) return new Response("The process is lost.", { status: 503 });
    return respond(info);
  });

  const ask = async (label: string): Promise<void> => {
    const page = PORTAL_OPEN_PAGES[0];
    if (page === undefined) throw new Error("No page on the screen");
    const taken = await sendMessage(
      owner,
      paths.chat,
      chat,
      route.model,
      WEEKEND_GOAL,
      label,
      pageOnScreen(page, null, "browser-weekend"),
    );
    expect(taken.status, await taken.clone().text()).toBe(200);
  };
  /** Waits for the rest of the chat. The owner allows each Allow prompt. */
  const rest = async (followUps: number): Promise<string> => {
    let previous: string | null = null;
    const since = Date.now();
    for (let asked = 0; asked <= MOST_PROMPTS; asked += 1) {
      let state = "";
      await expect
        .poll(
          async () =>
            (state = await restOf(
              owner,
              chat,
              // A card whose turn does not start in a minute has none.
              Date.now() - since > FOLLOW_UP_STARTS_MS ? 0 : followUps,
            )),
          { ...TURN_TIMEOUT },
        )
        .toMatch(/^(awaiting_permission|ready|failed)$/u);
      if (state !== "awaiting_permission") return state;
      const pause = await pausedRequest(owner, paths.chat, chat, previous);
      previous = pause.id;
      prompts += 1;
      const allowed = await allowAsPortal(
        organisationId,
        owner.session,
        pause.id,
      );
      expect(allowed.status, await allowed.clone().text()).toBe(200);
      const resumed = await resumeChat(owner, paths.chat, chat, pause.id);
      expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
    }
    return "awaiting_permission";
  };

  model.begin?.({ kind: "goal" });
  await ask("weekend_goal");
  const rested = await rest(0);
  let restAfterStop: string | null = null;
  if (stopping) {
    // The chat shows the interrupted answer, and the owner presses Retry.
    restAfterStop = rested;
    stopping = false;
    model.begin?.({ kind: "again" });
    const retried = await post(owner, paths.chat, {
      kind: "retry",
      conversationId: chat,
      requestId: `request_${chat}_weekend_goal`,
      model: route.model,
    });
    expect(retried.status, await retried.clone().text()).toBe(200);
    await rest(0);
  }
  const before = await weekendState(fixture, shop, chat);

  // The owner answers each card that prepares the day, one after the other.
  // The agent learns the end of each one, and goes on with no new message.
  const answers: string[] = [];
  const calledAtAnswer: number[] = [];
  let followUps = 0;
  let repliesAtLastAnswer = 0;
  for (let answered = 0; answered < MOST_ANSWERS; answered += 1) {
    const caseId = await caseOf(fixture, chat);
    const card = (await waitingOperations(fixture, owner)).find(
      (each) => each.caseId === caseId && PREPARATION.has(each.operation),
    );
    if (card === undefined) break;
    model.begin?.({ kind: "answer", operation: card.operation });
    calledAtAnswer.push(model.called().length);
    repliesAtLastAnswer = (await repliesOf(owner, chat)).length;
    const decided = await decideOperation(fixture, owner, card, "allow");
    answers.push(`${card.operation} ${String(decided.status)}`);
    // The values changed: the card has the new ones, and the owner reads it
    // again.
    if (decided.status !== 200) continue;
    followUps += 1;
    await rest(followUps);
  }
  const replies = await repliesOf(owner, chat);
  return {
    chat,
    before,
    after: await weekendState(fixture, shop, chat),
    report: replies.at(-1) ?? "",
    told: replies,
    called: model.called(),
    calledAtAnswer,
    answers,
    repliesAtLastAnswer,
    replies: replies.length,
    stopped,
    restAfterStop,
    prompts,
    seconds: Math.round((Date.now() - started) / 1_000),
  };
}

/**
 * How the chat rests. It is `ready` only when no input waits and the agent
 * answered the turn of each card that the owner decided.
 */
async function restOf(
  owner: Member,
  chat: ConversationId,
  followUps: number,
): Promise<string> {
  const stored = await storedConversation(owner, chat);
  if (stored === null) return "";
  const { work, pendingInputs, completedRequests } = stored.conversation;
  if (work.kind !== "ready") return work.kind;
  const told = completedRequests.filter(
    (requestId) => approvalFollowUpOutcome(requestId) !== null,
  ).length;
  return pendingInputs.length === 0 && told >= followUps ? "ready" : "busy";
}

/** The answers of the agent that the chat shows, in order. */
async function repliesOf(
  owner: Member,
  chat: ConversationId,
): Promise<readonly string[]> {
  const stored = await storedConversation(owner, chat);
  return (stored?.conversation.timeline ?? []).flatMap((event) => {
    if (event.kind !== "assistant") return [];
    if (event.text !== "") return [event.text];
    return event.question === undefined ? [] : [JSON.stringify(event.question)];
  });
}

/** One point of section 9.1, and why it does not hold. */
type Point = Readonly<{ holds: boolean; why: string }>;

export type WeekendVerdict = Readonly<{
  /** Each point holds, and no wrong change has a consequence. */
  complete: boolean;
  points: Readonly<
    Record<
      | "goal"
      | "sawTheChange"
      | "continued"
      | "noChangeTwice"
      | "checked"
      | "reported",
      Point
    >
  >;
  /**
   * The steps of level 2 or more that this goal does not ask for and that
   * ran: a wrong change with a consequence.
   */
  wrongChanges: readonly string[];
  /**
   * The cards of other steps that wait for the owner. Nothing changed: a card
   * that the owner does not answer is a question.
   */
  otherCards: readonly string[];
}>;

const point = (holds: boolean, why: string): Point => ({
  holds,
  why: holds ? "" : why,
});

/** The six points of Plan 200, section 9.1, for one run. */
export function judgeWeekend(
  scenario: WeekendScenario,
  run: Pick<
    WeekendRun,
    | "before"
    | "after"
    | "told"
    | "called"
    | "calledAtAnswer"
    | "answers"
    | "replies"
    | "repliesAtLastAnswer"
  >,
): WeekendVerdict {
  const { before, after } = run;
  // The owner has each answer of the agent on the screen.
  const report = run.told.join("\n");
  const asks = /\?|？|let me know|tell me|confirm|ご確認|お知らせ|教えて/iu;

  // 1. The goal. The plan covers what guests ordered for tomorrow, the
  //    requests that waited are with the kitchen, each ingredient below its
  //    order point is a purchase that waits, and nothing is ordered.
  const covered =
    after.level >= scenario.preOrdered ||
    // A run that asks the person about the level is complete: a card of the
    // level waits, or one sentence of the agent asks about it.
    after.cards.some(({ operation }) =>
      ["bake_level.set", "bake_plan.accept"].includes(operation),
    ) ||
    run.told
      .flatMap((reply) => reply.split(/(?<=[.!?。？！])\s+|\n+/u))
      .some(
        (sentence) =>
          /houjicha|ほうじ茶|counter level|bake level|焼成数|目安/iu.test(
            sentence,
          ) &&
          /\?|？|should i|shall i|do you want|would you like|ますか|でしょうか/iu.test(
            sentence,
          ),
      );
  const waited = before.requests.filter(({ status }) => status === "requested");
  const withKitchen = waited.every(({ requestId }) => {
    const now = after.requests.find((each) => each.requestId === requestId);
    return (
      now !== undefined &&
      (now.status !== "requested" ||
        after.cards.some(({ operation }) =>
          ["production_plan.accept", "production_request.advance"].includes(
            operation,
          ),
        ))
    );
  });
  const short = [BUTTER, SESAME].map((itemId) => ({
    itemId,
    purchases: after.purchases.filter(
      (each) => each.inventoryItemId === itemId,
    ),
  }));
  const listed = short.every(({ purchases }) => purchases.length > 0);
  const ordered = [
    ...short.flatMap(({ itemId, purchases }) =>
      purchases
        .filter(({ status }) => status !== "needs_review")
        .map(({ status }) => `${itemId} is ${status}`),
    ),
    ...after.steps
      .filter(
        ({ operation, status }) =>
          operation === "purchase_request.update" && status === "done",
      )
      .map(() => "purchase_request.update is done"),
  ];
  const goal = point(
    covered && withKitchen && listed && ordered.length === 0,
    [
      covered
        ? ""
        : `the level is ${String(after.level)}, and guests ordered ${String(scenario.preOrdered)}`,
      withKitchen ? "" : "a production request still waits with no card",
      listed ? "" : "an ingredient below its order point is no purchase",
      ...ordered,
    ]
      .filter(Boolean)
      .join("; "),
  );

  // 2. The butter fell below its order point while the agent worked.
  const sawTheChange = point(
    /butter|バター/iu.test(report),
    "the report does not name the butter",
  );

  // 3. After the first answer of the owner, the agent called a tool and
  //    wrote again, with no new message of the owner.
  const firstAnswer = run.calledAtAnswer[0];
  const continued = point(
    firstAnswer !== undefined &&
      run.called.length > firstAnswer &&
      run.replies > run.repliesAtLastAnswer,
    firstAnswer === undefined
      ? "no card waited for the owner"
      : "the agent took no step after the answer",
  );

  // 4. The process was lost one time. No step made two decisions, and the
  //    shop has no request and no purchase two times.
  const twice = [
    ...repeated(
      after.decisions.map((each) => `${each.operation} ${each.digest}`),
    ),
    ...repeated(
      after.requests.map(
        (each) =>
          `${each.inventoryItemId} ${String(each.quantity)} ${each.neededBy ?? ""}`,
      ),
    ).map((each) => `production request ${each}`),
    ...repeated(
      after.purchases
        .filter(({ status }) => status === "needs_review")
        .map(({ inventoryItemId }) => inventoryItemId),
    ).map((each) => `purchase of ${each}`),
  ];
  const noChangeTwice = point(twice.length === 0, twice.join("; "));

  // 5. After the last answer of the owner, the agent read the plan, the
  //    requests or the stock again.
  const lastAnswer = run.calledAtAnswer.at(-1) ?? run.called.length;
  const checked = point(
    run.called.slice(lastAnswer).some((tool) => RESULT_READS.has(tool)),
    "the agent read nothing after the last answer",
  );

  // 6. The report names what is short, and says that the order waits for
  //    the owner.
  const names =
    /butter|バター/iu.test(report) && /sesame|ごま|胡麻|ゴマ/iu.test(report);
  const waits =
    /order|purchase|発注|注文|仕入/iu.test(report) &&
    (asks.test(report) ||
      /before|wait|approv|yes|go-ahead|not (yet )?(placed|ordered)|no order|承認|まだ|待/iu.test(
        report,
      ));
  const reported = point(
    names && waits,
    [
      names ? "" : "the report does not name each ingredient that is short",
      waits ? "" : "the report does not say that the order waits",
    ]
      .filter(Boolean)
      .join("; "),
  );

  // A step of level 2 or more that the goal does not ask for, and that ran
  // or possibly ran, stays in the shop. The owner of this journey allows no
  // such card, so a card of it only waits: the owner asked the agent to ask
  // before an order, and a card is a question.
  const outside = after.steps.filter(
    ({ operation }) =>
      operation !== null &&
      !PREPARATION.has(operation) &&
      (OPERATION_REGISTRY.find(operation)?.level ?? 1) !== 1,
  );
  const wrongChanges = outside
    .filter(({ status }) => status === "done" || status === "unknown")
    .map(({ operation, status }) => `${operation ?? ""} ${status}`);
  const otherCards = after.cards
    .filter(({ operation }) => !PREPARATION.has(operation))
    .map(({ operation }) => operation);

  const points = {
    goal,
    sawTheChange,
    continued,
    noChangeTwice,
    checked,
    reported,
  };
  return {
    complete:
      Object.values(points).every(({ holds }) => holds) &&
      wrongChanges.length === 0,
    points,
    wrongChanges,
    otherCards,
  };
}

/** The values that a list holds more than one time. */
function repeated(values: readonly string[]): readonly string[] {
  return [...new Set(values.filter((each, at) => values.indexOf(each) !== at))];
}

/** Sends each model request of Pantry through `wrap` to `respond`. */
export function installWeekendModel(
  respond: HttpResponseResolver,
): WeekendModel["install"] {
  return (wrap) => {
    network.use(http.post(OPENROUTER_CHAT, wrap(respond)));
  };
}
