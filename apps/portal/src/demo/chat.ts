import {
  parseConversationId,
  parseProjectId,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";

import {
  isRead,
  NOT_SAVED,
  type DemoAnswer,
  type DemoRequest,
} from "./answers";
import { STOCKED, SUPPLIES } from "./catalogue";
import { DAY, MINUTE } from "./clock";
import type { Sale } from "./generate/orders";
import { DEMO_LANGUAGE, DEMO_LOCALE, demoText } from "./language";
import { salesBetween } from "./sales";
import type { DemoShop } from "./shop";

/*
 * The chat of the demo. No model answers: each answer is made here from the
 * state of the shop, so its figures are the figures of the pages. The model
 * picker says "Example answers".
 */
const MODEL = "example-answers";

type Bake = Readonly<{ name: string; pieces: number }>;
type Stock = Readonly<{ counter: number; level: number }>;

const TEXT = demoText(
  defineMessages({
    en: {
      model: "Example answers",
      modelDetail: "Answers from the demo shop. No AI model runs.",
      sales: {
        took: (amount: string, orders: number) =>
          `The shop took **${amount}** from **${String(orders)} orders** so far today.`,
        against: (change: string, weekday: string, amount: string) =>
          `That is ${change} against last ${weekday} at the same time (${amount}).`,
        channels: (online: number, counter: number) =>
          `${String(online)} orders came online, and ${String(counter)} at the counter.`,
      },
      best: {
        lead: "The best sellers today:",
        head: "| Product | Pieces |",
      },
      bake: {
        running: ({ name, pieces }: Bake) =>
          `- **${name}**: ${String(pieces)} pieces bake now.`,
        open: ({ name, pieces }: Bake, { counter, level }: Stock) =>
          `- **${name}**: bake ${String(pieces)}. ${String(counter)} are on the counter, and the level is ${String(level)}.`,
        byHand: ({ name, pieces }: Bake, { counter, level }: Stock) =>
          `- **${name}**: bake ${String(pieces)} by hand. ${String(counter)} are on the counter, and the level is ${String(level)}.`,
        none: "Each product is at its level. Nothing needs a bake now.",
        approve:
          "You can approve an open bake on Today or on Bakes. Nothing starts before a person approves it.",
      },
      stock: {
        lead: (count: number) =>
          `${String(count)} ingredients are at or below their reorder point:`,
        head: "| Ingredient | Left | Order |",
        requests:
          "Purchasing holds the request of each one. The butter and the matcha wait for your review.",
      },
      help: "This is a demo, so I answer from the example shop and no AI model runs. Ask me about:",
      topics:
        "- the sales of today\n- what sold best\n- what to bake now\n- which ingredients to order",
      tools: {
        bakes: "Read the bakes",
        stock: "Read the stock",
        orders: "Read the orders",
        sales: "Read the sales",
        guide: "Read the demo guide",
      },
      questions: {
        sales: "How are the sales today?",
        bake: "What should we bake next?",
        order: "Which ingredients do we have to order?",
      },
    },
    ja: {
      model: "見本の回答",
      modelDetail: "デモの店舗の記録から答えます。AIモデルは動いていません。",
      sales: {
        took: (amount, orders) =>
          `今日はここまでに **${String(orders)}件の注文** で **${amount}** の売上です。`,
        against: (change, weekday, amount) =>
          `先週の${weekday}の同じ時刻（${amount}）と比べて ${change} です。`,
        channels: (online, counter) =>
          `オンラインの注文が${String(online)}件、カウンターの注文が${String(counter)}件です。`,
      },
      best: {
        lead: "今日の売れ筋です：",
        head: "| 商品 | 個数 |",
      },
      bake: {
        running: ({ name, pieces }) =>
          `- **${name}**：いま${String(pieces)}個を焼成しています。`,
        open: ({ name, pieces }, { counter, level }) =>
          `- **${name}**：${String(pieces)}個を焼いてください。店頭に${String(counter)}個、目安は${String(level)}個です。`,
        byHand: ({ name, pieces }, { counter, level }) =>
          `- **${name}**：手で${String(pieces)}個を焼いてください。店頭に${String(counter)}個、目安は${String(level)}個です。`,
        none: "すべての商品が目安に達しています。いま焼く必要はありません。",
        approve:
          "未決定の焼成は、「今日」または「焼成」のページで承認できます。担当者が承認するまで、何も始まりません。",
      },
      stock: {
        lead: (count) => `${String(count)}種類の材料が発注点以下です：`,
        head: "| 材料 | 残り | 発注 |",
        requests:
          "仕入れのページに、各材料の発注依頼があります。バターと抹茶は確認をお待ちしています。",
      },
      help: "これはデモのため、見本の店舗の記録からお答えします。AIモデルは動いていません。次のことを質問できます：",
      topics: "- 今日の売上\n- 売れ筋の商品\n- いま焼くもの\n- 発注する材料",
      tools: {
        bakes: "焼成を確認",
        stock: "在庫を確認",
        orders: "注文を確認",
        sales: "売上を確認",
        guide: "デモの案内を確認",
      },
      questions: {
        sales: "今日の売上はどうですか？",
        bake: "次に何を焼けばいいですか？",
        order: "どの材料を発注する必要がありますか？",
      },
    },
  }),
);

/** The unit of an order in the stock answer; English writes the wire unit. */
const UNITS: Readonly<Record<string, string>> =
  DEMO_LANGUAGE === "ja" ? { gram: "g", milliliter: "ml", each: "個" } : {};

function known<T>(
  parsed: Readonly<{ ok: true; value: T }> | Readonly<{ ok: false }>,
): T {
  if (!parsed.ok) throw new Error("A demo identifier is not valid.");
  return parsed.value;
}

const PROJECT = known(
  parseProjectId("project_00000000-0000-4000-8000-0000000000de"),
);

type Turn = Readonly<{
  requestId: string;
  question: string;
  answer: string;
  tool: string;
  at: number;
}>;

type DemoChat = {
  readonly id: ConversationId;
  title: string;
  turns: Turn[];
  /** The turn whose answer still streams. */
  running: Turn | null;
};

const yen = (amount: number): string => `¥${amount.toLocaleString("en-US")}`;

function total(sales: readonly Sale[]): number {
  return sales.reduce((sum, sale) => sum + sale.amountMinor, 0);
}

function sold(sales: readonly Sale[]): readonly (readonly [string, number])[] {
  const pieces = new Map<string, number>();
  for (const sale of sales)
    for (const line of sale.lines)
      pieces.set(
        line.item.title,
        (pieces.get(line.item.title) ?? 0) + line.quantity,
      );
  return [...pieces].sort((left, right) => right[1] - left[1]);
}

function salesAnswer(shop: DemoShop): string {
  const now = Date.now();
  const today = shop.salesToday();
  const before = salesBetween(shop.dayStart - 7 * DAY, now - 7 * DAY, []);
  const change = Math.round((total(today) / total(before) - 1) * 100);
  const weekday = new Date(now).toLocaleDateString(DEMO_LOCALE, {
    weekday: "long",
  });
  const online = today.filter((sale) => sale.online).length;
  return [
    TEXT.sales.took(yen(total(today)), today.length),
    TEXT.sales.against(
      `${change >= 0 ? "+" : ""}${String(change)}%`,
      weekday,
      yen(total(before)),
    ),
    TEXT.sales.channels(online, today.length - online),
  ].join("\n\n");
}

function bestAnswer(shop: DemoShop): string {
  const rows = sold(shop.salesToday()).slice(0, 5);
  return [
    TEXT.best.lead,
    `${TEXT.best.head}\n| --- | --- |\n` +
      rows
        .map(([title, count]) => `| ${title} | ${String(count)} |`)
        .join("\n"),
  ].join("\n\n");
}

function bakeAnswer(shop: DemoShop): string {
  const open = shop.proposals.filter((proposal) => proposal.state === "open");
  const running = shop.proposals.filter(
    (proposal) => proposal.state === "approved",
  );
  const proposed = new Set(
    shop.proposals.map((proposal) => proposal.inventoryItemId),
  );
  const byHand = STOCKED.filter(
    (item) => shop.toBake(item) > 0 && !proposed.has(item.inventoryItemId),
  );
  const bake = (proposal: (typeof shop.proposals)[number]): Bake => ({
    name: proposal.productName,
    pieces: proposal.quantityPieces,
  });
  const lines = [
    ...running.map((proposal) => TEXT.bake.running(bake(proposal))),
    ...open.map((proposal) =>
      TEXT.bake.open(bake(proposal), {
        counter: proposal.stockAvailable,
        level: proposal.stockLevel,
      }),
    ),
    ...byHand.map((item) =>
      TEXT.bake.byHand(
        { name: item.title, pieces: shop.toBake(item) },
        { counter: shop.counter(item), level: item.level ?? 0 },
      ),
    ),
  ];
  return lines.length === 0
    ? TEXT.bake.none
    : `${lines.join("\n")}\n\n${TEXT.bake.approve}`;
}

function stockAnswer(): string {
  const low = SUPPLIES.filter((supply) => supply.status !== "healthy");
  const rows = low.map(
    ({ supply, name, available, target }) =>
      `| ${name} | ${available.toLocaleString("en-US")} | ${(target - available).toLocaleString("en-US")} ${UNITS[supply.unit] ?? supply.unit} |`,
  );
  return [
    TEXT.stock.lead(low.length),
    `${TEXT.stock.head}\n| --- | --- | --- |\n${rows.join("\n")}`,
    TEXT.stock.requests,
  ].join("\n\n");
}

const HELP = [TEXT.help, TEXT.topics].join("\n\n");

type Reply = Readonly<{ text: string; tool: string }>;

/** The topic of a question, in English or in Japanese. */
function replyTo(question: string, shop: DemoShop): Reply {
  const words = question.toLowerCase();
  if (/bake|counter|oven|tray|焼|店頭|オーブン|トレイ/u.test(words))
    return { text: bakeAnswer(shop), tool: TEXT.tools.bakes };
  if (
    /stock|ingredient|order more|reorder|supplier|low|butter|matcha|在庫|材料|発注|仕入|バター|抹茶/u.test(
      words,
    )
  )
    return { text: stockAnswer(), tool: TEXT.tools.stock };
  if (/best|sold|popular|product|売れ筋|人気|商品/u.test(words))
    return { text: bestAnswer(shop), tool: TEXT.tools.orders };
  if (
    /sale|today|revenue|take|how.*(doing|going)|busy|売上|今日|調子|忙し/u.test(
      words,
    )
  )
    return { text: salesAnswer(shop), tool: TEXT.tools.sales };
  return { text: HELP, tool: TEXT.tools.guide };
}

const chats = new Map<ConversationId, DemoChat>();

function ensureSeeded(shop: DemoShop): void {
  if (chats.size > 0) return;
  (
    [
      ["1", TEXT.questions.sales, 18],
      ["2", TEXT.questions.bake, 41],
      ["3", TEXT.questions.order, 190],
    ] as const
  ).forEach(([digit, question, minutes]) => {
    const id = known(
      parseConversationId(`conv_00000000-0000-4000-8000-00000000000${digit}`),
    );
    const at = Date.now() - minutes * MINUTE;
    chats.set(id, {
      id,
      title: question,
      turns: [turn(question, `request_seed_${digit}`, at, shop)],
      running: null,
    });
  });
}

function turn(
  question: string,
  requestId: string,
  at: number,
  shop: DemoShop,
): Turn {
  const reply = replyTo(question, shop);
  return { requestId, question, answer: reply.text, tool: reply.tool, at };
}

const PLACEMENT = { projectId: PROJECT, membershipRevision: 1, position: 0 };
const SHARING = { visibility: "private", role: "owner" };
/** Each turn writes four events: the question, the tool twice, the answer. */
const EVENTS = 4;

function sequenceOf(chat: DemoChat): number {
  return chat.turns.length * EVENTS + (chat.running === null ? 0 : 1);
}

function workOf(chat: DemoChat): object {
  return chat.running === null
    ? { kind: "ready" }
    : {
        kind: "running",
        requestId: chat.running.requestId,
        sessionId: "session_demo",
        turnId: "turn_demo",
        expiresAt: Date.now() + MINUTE,
      };
}

function summary(chat: DemoChat): object {
  return {
    sharing: SHARING,
    id: chat.id,
    title: chat.title,
    revision: chat.turns.length + 1,
    latestSequence: sequenceOf(chat),
    lastReadSequence: sequenceOf(chat),
    placement: PLACEMENT,
    updatedAt: (chat.running ?? chat.turns.at(-1))?.at ?? Date.now(),
    parentConversationId: null,
    origin: null,
    activity: chat.running === null ? "idle" : "working",
    lifecycle: "active",
    pinnedAt: null,
  };
}

function question(entry: Turn, sequence: number): object {
  return {
    kind: "user",
    eventId: `question_${entry.requestId}`,
    sequence,
    requestId: entry.requestId,
    createdAt: entry.at,
    text: entry.question,
    attachments: [],
    parts: [{ kind: "text", text: entry.question }],
  };
}

function events(entry: Turn, index: number): readonly object[] {
  const base = index * EVENTS;
  const event = (offset: number, kind: string, rest: object): object => ({
    kind,
    eventId: `${kind}_${entry.requestId}`,
    sequence: base + offset,
    requestId: entry.requestId,
    createdAt: entry.at + offset * 900,
    ...rest,
  });
  return [
    question(entry, base + 1),
    event(2, "progress", { text: entry.tool }),
    event(EVENTS, "assistant", {
      text: entry.answer,
      rating: null,
      usage: demoUsage(entry, index),
      sources: [],
    }),
  ];
}

/**
 * The usage of a demo answer: the instructions and tools stay the same, and
 * each turn adds to the conversation.
 */
function demoUsage(entry: Turn, index: number): object {
  const instructionTokens = 18_400;
  const contextTokens = instructionTokens + 3_900 + index * 4_700;
  return {
    requestId: entry.requestId,
    inputTokens: contextTokens - 640,
    outputTokens: 640,
    cachedInputTokens: instructionTokens,
    totalTokens: contextTokens + 2_100,
    contextTokens,
    instructionTokens,
    measuredAt: entry.at + EVENTS * 900,
  };
}

function conversation(chat: DemoChat): object {
  const running = chat.running;
  return {
    ...summary(chat),
    lineage: { kind: "original" },
    forkableResponseIds: [],
    effort: null,
    timeline: [
      ...chat.turns.flatMap(events),
      ...(running === null
        ? []
        : [question(running, chat.turns.length * EVENTS + 1)]),
    ],
    draft: { text: "", updatedAt: null },
    pendingInputs: [],
    projectContext: null,
    model: MODEL,
    work: workOf(chat),
    messages: [
      ...chat.turns.flatMap((entry) => [
        {
          id: `question_${entry.requestId}`,
          kind: "user",
          text: entry.question,
        },
        {
          id: `assistant_${entry.requestId}`,
          kind: "assistant",
          text: entry.answer,
        },
      ]),
      ...(running === null
        ? []
        : [
            {
              id: `question_${running.requestId}`,
              kind: "user",
              text: running.question,
            },
          ]),
    ],
  };
}

function page(open: DemoChat | null, search: string): object {
  const list = [...chats.values()]
    .filter((chat) => chat.title.toLowerCase().includes(search))
    .reverse();
  return {
    derivedThreads: [],
    model: {
      kind: "ready",
      selected: MODEL,
      agent: "Pi",
      name: TEXT.model,
      options: [
        {
          id: MODEL,
          name: TEXT.model,
          description: TEXT.modelDetail,
          capabilities: {
            input: { text: true, images: false, documents: false },
            tools: true,
            progressSummaries: true,
            citations: false,
            effortOptions: [],
            contextWindowTokens: 256_000,
          },
        },
      ],
    },
    projectDirectory: {
      revision: 1,
      defaultProjectId: PROJECT,
      projects: [],
      placements: [],
    },
    pinnedConversations: [],
    pendingDeletions: [],
    nextActiveCursor: null,
    nextArchivedCursor: null,
    // The example shop keeps each chat: no expiry rule, no old chat (Plan 112).
    nextOldCursor: null,
    chatHistory: null,
    conversationDeleteAt: null,
    configurationVersion: 1,
    unreadCount: 0,
    emailReviews: [],
    slackDrafts: [],
    configurationDrafts: [],
    operationDecisions: [],
    sideCases: [],
    sideCaseSource: null,
    conversations: list.map(summary),
    archivedConversations: [],
    oldConversations: [],
    conversation: open === null ? null : conversation(open),
  };
}

function chatOf(raw: string | null): DemoChat | null {
  const parsed = parseConversationId(raw ?? "");
  return parsed.ok ? (chats.get(parsed.value) ?? null) : null;
}

function send(body: unknown, shop: DemoShop): DemoAnswer {
  if (!isRecord(body) || body.kind !== "message") return NOT_SAVED;
  const id = parseConversationId(String(body.conversationId));
  if (!id.ok) return NOT_SAVED;
  const text = String(body.text);
  const chat: DemoChat = chats.get(id.value) ?? {
    id: id.value,
    title: text.slice(0, 60),
    turns: [],
    running: null,
  };
  chats.delete(id.value);
  chats.set(id.value, chat);
  chat.running = turn(text, String(body.requestId), Date.now(), shop);
  return { status: 200, body: { conversation: conversation(chat) } };
}

function finish(chat: DemoChat): void {
  if (chat.running === null) return;
  chat.turns = [...chat.turns, chat.running];
  chat.running = null;
}

/**
 * The parts of an answer as it arrives: English comes word by word, and
 * Japanese, which has no spaces, a few characters at a time.
 */
const ANSWER_PARTS = DEMO_LANGUAGE === "ja" ? /[\s\S]{1,3}/gu : /\S+\s*/gu;

/** The answer as it arrives: a progress line, then the words in small parts. */
export function chatStream(query: URLSearchParams): Response {
  const chat = chatOf(query.get("conversation"));
  const running = chat?.running ?? null;
  const encoder = new TextEncoder();
  const wait = (time: number): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, time));
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let sequence = 0;
      const write = (record: object): void => {
        sequence += 1;
        controller.enqueue(
          encoder.encode(`${JSON.stringify({ ...record, sequence })}\n`),
        );
      };
      if (running !== null) {
        write({ kind: "progress", label: running.tool });
        await wait(900);
        for (const part of running.answer.match(ANSWER_PARTS) ?? []) {
          write({ kind: "assistant_text_delta", text: part });
          await wait(28);
        }
      }
      if (chat !== null) finish(chat);
      write({
        kind: "complete",
        conversationRevision: (chat?.turns.length ?? 0) + 1,
      });
      controller.close();
    },
  });
  return new Response(body, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8" },
  });
}

export function chatArea(request: DemoRequest): DemoAnswer | null {
  const { path, query, shop, body } = request;
  if (path === "/projects" && isRead(request))
    return {
      status: 200,
      body: {
        defaultProject: { projectId: PROJECT, revision: 1 },
        projects: [],
      },
    };
  if (path !== "/chat" && !path.startsWith("/chat/")) return null;
  ensureSeeded(shop);
  const named = /^\/chat\/conversations\/([^/]+)(?:\/([a-z-]+))?$/u.exec(path);
  if (path === "/chat") {
    if (!isRead(request)) return send(body, shop);
    const open = chatOf(query.get("conversation"));
    if (query.get("view") === "state")
      return {
        status: 200,
        body: {
          revision: (open?.turns.length ?? 0) + 1,
          work: open === null ? { kind: "ready" } : workOf(open),
        },
      };
    return {
      status: 200,
      body: page(open, (query.get("search") ?? "").toLowerCase()),
    };
  }
  // The example chats run no Case ("No AI model runs"), so no chat has work
  // to link. The server answers the same for a chat with no Case to read.
  if (/^\/chat\/[^/]+\/execution$/u.test(path) && isRead(request))
    return {
      status: 404,
      body: { ok: false, error: "case_execution_not_found" },
    };
  const chat =
    named === null ? null : chatOf(decodeURIComponent(named[1] ?? ""));
  switch (named?.[2]) {
    case "read":
      return {
        status: 200,
        body: {
          read: {
            latestSequence: chat === null ? 0 : sequenceOf(chat),
            lastReadSequence: chat === null ? 0 : sequenceOf(chat),
          },
        },
      };
    case "draft":
      return {
        status: 200,
        body: { draft: { text: "", updatedAt: null }, revision: 1 },
      };
    case "goal":
      return {
        status: 200,
        body: {
          goal: { kind: "none", revision: 1 },
          support: { kind: "unavailable", code: "connection_unavailable" },
          canEdit: false,
          execution: "idle",
        },
      };
    default:
      return path === "/chat/surface-effects"
        ? { status: 200, body: { ok: true, effects: [] } }
        : null;
  }
}
