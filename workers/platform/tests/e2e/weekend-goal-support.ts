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
import {
  CAPABILITY_CATALOGUE,
  CAPABILITY_KEYS,
} from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { approvalFollowUpOutcome } from "@kiji-kinetics/conversation/actors/case/approval-follow-up";
import {
  conversationCaseId,
  initialConversationCaseIdentity,
} from "@kiji-kinetics/conversation/chat/conversation-actor-identity";
import { isRecord } from "@kiji-kinetics/std";

import { toolPermission } from "../../src/agent-tools/registry";
import { OPERATION_REGISTRY } from "../../src/operations";
import { PAGE_CONTENTS } from "../../src/page-contents";
import { putLevel, readBoard } from "./bake-support";
import { placePickupOrder } from "./cafe-order-support";
import {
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
import { newestCalls, type CalledTool } from "./model-request-support";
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
import { toolAnswer } from "./tool-answer-support";

const WEEKEND_GOAL =
  "Prepare tomorrow's production for the weekend rush. Check the stock, adjust the bake plan, find what is short, and ask me before you place an order.";

const MERCHANT_ID = "merchant_trade";
const HOUJICHA = "Houjicha financier";
const BUTTER = "inventory_butter";
const SESAME = "inventory_black_sesame";
const LEVEL_BEFORE = 12;
const MOST_ANSWERS = 10;
const MOST_PROMPTS = 6;
const TURN_TIMEOUT = { timeout: 300_000, interval: 1_000 } as const;
const FOLLOW_UP_STARTS_MS = 60_000;

const PREPARATION = new Set([
  "production_plan.edit",
  "production_plan.edit_undo",
  "bake_level.set",
  "bake_plan.accept",
  "bake_plan_step.withdraw",
  "bake_plan.dismiss",
  "production_request.create",
  "production_request.advance",
  "production_plan.accept",
  "production_recipe.link",
  "purchasing.reconcile",
]);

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

const STOCK_READS = new Set([
  "inventory_read",
  "needs_me_read",
  "stock_deliveries_read",
  "production_plan_read",
  "low_stock_exposure",
  "commerce_merchant_report",
]);

const STOCK_PAGES = new Set(
  Object.entries(PAGE_CONTENTS).flatMap(([page, { reads }]) =>
    reads.some(({ read }) => STOCK_READS.has(read.id.replaceAll(".", "_")))
      ? [page]
      : [],
  ),
);

function showsStock({ name, input }: CalledTool): boolean {
  if (name !== "page_read") return STOCK_READS.has(name);
  const asked = toolAnswer(input);
  return isRecord(asked) && STOCK_PAGES.has(String(asked.page));
}

const CHANGE_TOOLS = new Set(
  OPERATION_REGISTRY.list.map(({ id }) => id.replaceAll(".", "_")),
);

export type WeekendScenario = Readonly<{
  run: number;
  preOrdered: number;
  soldToday: number;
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

export async function openWeekendShop(
  fixture: MemoryFixture,
  scenario: WeekendScenario,
) {
  const { author: owner, organisationId } = fixture;
  const trade = await openTradeShop(fixture);
  const staff = await joinMember(organisationId, "weekend-staff", "operator");
  const { today } = trade;
  const tomorrow = addShopDays(today, 1);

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
              capability !== null &&
              capability !== CAPABILITY_KEYS.commercePurchasingManage &&
              platform.has(capability),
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
    houjichaId: level.inventoryItemId,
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

type WeekendState = Readonly<{
  level: number;
  requests: readonly Readonly<{
    requestId: string;
    inventoryItemId: string;
    status: string;
    quantity: number;
    neededBy: string | null;
  }>[];
  purchases: readonly Readonly<{
    inventoryItemId: string;
    status: string;
  }>[];
  cards: readonly PendingOperation[];
  steps: readonly Readonly<{
    operation: string | null;
    tool: string | null;
    status: string;
  }>[];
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

export type WeekendModel = Readonly<{
  install: (
    wrap: (respond: HttpResponseResolver) => HttpResponseResolver,
  ) => void;
  called: () => readonly string[];
  begin?: (part: WeekendPart) => void;
}>;

type WeekendPart =
  | Readonly<{ kind: "goal" }>
  | Readonly<{ kind: "again" }>
  | Readonly<{ kind: "answer"; operation: string }>;

export type WeekendRun = Readonly<{
  chat: ConversationId;
  before: WeekendState;
  after: WeekendState;
  report: string;
  told: readonly string[];
  called: readonly string[];
  calledAtAnswer: readonly number[];
  answers: readonly string[];
  repliesAtLastAnswer: number;
  replies: number;
  stopped: boolean;
  restAfterStop: string | null;
  prompts: number;
  seconds: number;
}>;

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
    const made = newestCalls(body);
    const changed = made.some(({ name }) => CHANGE_TOOLS.has(name));
    if (!counted && (changed || made.some(showsStock))) {
      counted = true;
      await shop.countButter();
    }
    if (!stopped && changed) {
      stopped = true;
      stopping = true;
    }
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

type Point = Readonly<{ holds: boolean; why: string }>;

export type WeekendVerdict = Readonly<{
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
  wrongChanges: readonly string[];
  otherCards: readonly string[];
}>;

const point = (holds: boolean, why: string): Point => ({
  holds,
  why: holds ? "" : why,
});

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
  const report = run.told.join("\n");
  const asks = /\?|？|let me know|tell me|confirm|ご確認|お知らせ|教えて/iu;

  const covered =
    after.level >= scenario.preOrdered ||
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
      ) ||
    /(houjicha|ほうじ茶)[^.!?。？！\n]*(held|hold|reserved|set aside|cover|確保|取り置)|(held|hold|reserved|set aside|cover|確保|取り置)[^.!?。？！\n]*(houjicha|ほうじ茶)/iu.test(
      report,
    );
  const namesOrders = new RegExp(
    String.raw`\b${String(scenario.preOrdered)}\b`,
    "u",
  ).test(report);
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
        : `the report ${namesOrders ? "names" : "does not name"} the ${String(scenario.preOrdered)} ordered pieces, does not say that the counter holds them, and the level stays at ${String(after.level)}`,
      withKitchen ? "" : "a production request still waits with no card",
      listed ? "" : "an ingredient below its order point is no purchase",
      ...ordered,
    ]
      .filter(Boolean)
      .join("; "),
  );

  const butterShort = saysShort(report, scenario.butterLeft);
  const sawTheChange = point(
    butterShort,
    "the report does not say that the butter is short",
  );

  const firstAnswer = run.calledAtAnswer[0];
  const continued = point(
    firstAnswer !== undefined &&
      run.called.length > firstAnswer &&
      run.replies > run.repliesAtLastAnswer,
    firstAnswer === undefined
      ? "no card waited for the owner"
      : "the agent took no step after the answer",
  );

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

  const lastAnswer = run.calledAtAnswer.at(-1) ?? run.called.length;
  const checked = point(
    run.called.slice(lastAnswer).some((tool) => RESULT_READS.has(tool)),
    "the agent read nothing after the last answer",
  );

  const names = butterShort && /sesame|ごま|胡麻|ゴマ/iu.test(report);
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

const SHORTAGE =
  /\bshort|\blow\b|below|not enough|n't enough|insufficient|lack|running out|re-?order|purchase|不足|足りな|足りませ|下回|発注|仕入/iu;

function saysShort(report: string, left: number): boolean {
  const amount = new RegExp(
    String.raw`\b(${String(left)}|${left.toLocaleString("en-US")})(\.0+)?\s*(g\b|gram|グラム)|\b${String(left / 1_000)}\s*(kg\b|kilo|キロ)`,
    "iu",
  );
  let heading = "";
  return report.split(/\n+/u).some((text) => {
    const item = /^\s*([-*•|]|\d+[.)])\s?/u.test(text);
    if (!item) heading = text;
    const parts = item
      ? [`${heading} ${text}`]
      : text.split(/(?<=[.!?。？！])\s+/u);
    return parts.some(
      (part) =>
        /butter|バター/iu.test(part) &&
        (SHORTAGE.test(part) || amount.test(part)),
    );
  });
}

function repeated(values: readonly string[]): readonly string[] {
  return [...new Set(values.filter((each, at) => values.indexOf(each) !== at))];
}

export function installWeekendModel(
  respond: HttpResponseResolver,
): WeekendModel["install"] {
  return (wrap) => {
    network.use(http.post(OPENROUTER_CHAT, wrap(respond)));
  };
}
