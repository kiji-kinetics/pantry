import {
  parseConversationId,
  parseProjectId,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  isRead,
  NOT_SAVED,
  type DemoAnswer,
  type DemoRequest,
} from "./answers";
import { STOCKED, SUPPLIES } from "./catalogue";
import { DAY, MINUTE } from "./clock";
import type { Sale } from "./generate/orders";
import { salesBetween } from "./sales";
import type { DemoShop } from "./shop";

/*
 * The chat of the demo. No model answers: each answer is made here from the
 * state of the shop, so its figures are the figures of the pages. The model
 * picker says "Example answers".
 */
const MODEL = "example-answers";
const MODEL_NAME = "Example answers";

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
  const weekday = new Date(now).toLocaleDateString("en-US", {
    weekday: "long",
  });
  const online = today.filter((sale) => sale.online).length;
  return [
    `The shop took **${yen(total(today))}** from **${String(today.length)} orders** so far today.`,
    `That is ${change >= 0 ? "+" : ""}${String(change)}% against last ${weekday} at the same time (${yen(total(before))}).`,
    `${String(online)} orders came online, and ${String(today.length - online)} at the counter.`,
  ].join("\n\n");
}

function bestAnswer(shop: DemoShop): string {
  const rows = sold(shop.salesToday()).slice(0, 5);
  return [
    "The best sellers today:",
    "| Product | Pieces |\n| --- | --- |\n" +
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
  const lines = [
    ...running.map(
      (proposal) =>
        `- **${proposal.productName}**: ${String(proposal.quantityPieces)} pieces bake now.`,
    ),
    ...open.map(
      (proposal) =>
        `- **${proposal.productName}**: bake ${String(proposal.quantityPieces)}. ${String(proposal.stockAvailable)} are on the counter, and the level is ${String(proposal.stockLevel)}.`,
    ),
    ...byHand.map(
      (item) =>
        `- **${item.title}**: bake ${String(shop.toBake(item))} by hand. ${String(shop.counter(item))} are on the counter, and the level is ${String(item.level ?? 0)}.`,
    ),
  ];
  return lines.length === 0
    ? "Each product is at its level. Nothing needs a bake now."
    : `${lines.join("\n")}\n\nYou can approve an open bake on Today or on Bakes. Nothing starts before a person approves it.`;
}

function stockAnswer(): string {
  const low = SUPPLIES.filter((supply) => supply.status !== "healthy");
  const rows = low.map(
    ({ supply, available, target }) =>
      `| ${supply.name} | ${available.toLocaleString("en-US")} | ${(target - available).toLocaleString("en-US")} ${supply.unit} |`,
  );
  return [
    `${String(low.length)} ingredients are at or below their reorder point:`,
    `| Ingredient | Left | Order |\n| --- | --- | --- |\n${rows.join("\n")}`,
    "Purchasing holds the request of each one. The butter and the matcha wait for your review.",
  ].join("\n\n");
}

const HELP = [
  "This is a demo, so I answer from the example shop and no AI model runs. Ask me about:",
  "- the sales of today\n- what sold best\n- what to bake now\n- which ingredients to order",
].join("\n\n");

type Reply = Readonly<{ text: string; tool: string }>;

function replyTo(question: string, shop: DemoShop): Reply {
  const words = question.toLowerCase();
  if (/bake|counter|oven|tray/u.test(words))
    return { text: bakeAnswer(shop), tool: "Read the bakes" };
  if (
    /stock|ingredient|order more|reorder|supplier|low|butter|matcha/u.test(
      words,
    )
  )
    return { text: stockAnswer(), tool: "Read the stock" };
  if (/best|sold|popular|product/u.test(words))
    return { text: bestAnswer(shop), tool: "Read the orders" };
  if (/sale|today|revenue|take|how.*(doing|going)|busy/u.test(words))
    return { text: salesAnswer(shop), tool: "Read the sales" };
  return { text: HELP, tool: "Read the demo guide" };
}

const chats = new Map<ConversationId, DemoChat>();

function ensureSeeded(shop: DemoShop): void {
  if (chats.size > 0) return;
  (
    [
      ["1", "How are the sales today?", 18],
      ["2", "What should we bake next?", 41],
      ["3", "Which ingredients do we have to order?", 190],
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
      usage: null,
      sources: [],
    }),
  ];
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
      name: MODEL_NAME,
      options: [
        {
          id: MODEL,
          name: MODEL_NAME,
          description: "Answers from the demo shop. No AI model runs.",
          capabilities: {
            input: { text: true, images: false, documents: false },
            tools: true,
            progressSummaries: true,
            citations: false,
            effortOptions: [],
            contextWindowTokens: null,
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
    configurationVersion: 1,
    unreadCount: 0,
    emailReviews: [],
    slackDrafts: [],
    configurationDrafts: [],
    sideCases: [],
    sideCaseSource: null,
    conversations: list.map(summary),
    archivedConversations: [],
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
        for (const part of running.answer.match(/\S+\s*/gu) ?? []) {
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
