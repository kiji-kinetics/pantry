import { env } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import {
  newConversationId,
  PORTAL_PAGE_LABELS,
  portalPageHome,
  type ConversationId,
  type PortalPage,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { isRequestableCapability } from "@kiji-kinetics/authority/authorization/requestable-capabilities";
import { ask, currentRequest, lastCalledTool } from "./chat-permission-support";
import {
  createConversation,
  installMemoryFixture,
  workKind,
} from "./memory-support";
import { network } from "./network";
import {
  askInSlack,
  DM_CHANNEL_ID,
  openReadShop,
  pageOnScreen,
  ReadAgent,
  rowsOf,
} from "./read-journey-support";
import {
  discoverSlackChannel,
  installSlackActorFixture,
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
  slackSimulator,
} from "./slack-journey-support";
import { activateOrganisation } from "./kitchen-slack-support";
import { toolAnswer } from "./tool-answer-support";
import { foundTools } from "./model-request-support";

type Place = Readonly<{
  page: PortalPage;
  tab: string | null;
  filter: string | null;
}>;

const PAGES = Object.keys(PORTAL_PAGE_LABELS) as PortalPage[];
const PLACES: readonly Place[] = [
  ...PAGES.map((page) => ({ page, tab: null, filter: null })),
  { page: "agents", tab: "schedules", filter: null },
  { page: "books", tab: "close", filter: "2026-12" },
  { page: "knowledge", tab: "knowledge", filter: "review" },
  { page: "suppliers", tab: "payouts", filter: null },
  { page: "access", tab: "capabilities", filter: "payout" },
];
const NO_SUCH_TAB: Place = { page: "orders", tab: "archive", filter: null };
const CHATS = 4;
const PAGE_BYTES = 64 * 1024;

const CLOSED: Readonly<Record<string, readonly string[]>> = {
  "suppliers/payouts": [
    "does not hold the permission commerce.supplier_payout.read",
  ],
  "books/close": ["The shop has no books yet"],
};

const GIVEN_ON_ACCESS: ReadonlySet<PortalPage> = new Set([
  "inbox",
  "workflow-simulator",
]);

type Look = {
  offeredFirst: readonly string[];
  permissions: string;
  input: unknown;
  view: unknown;
  refusal: string;
  bytes: number;
  found: readonly string[];
  done: boolean;
};

const nameOf = ({ page, tab }: Place): string =>
  tab === null ? page : `${page}/${tab}`;

const question = (place: Place): string =>
  `What does the page ${PORTAL_PAGE_LABELS[place.page]} show me now (${nameOf(place)})?`;

const pageOf = (page: PortalPage): Place => ({ page, tab: null, filter: null });

it(
  "reads what each page of the Portal shows, from the place that the message names",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author, route, paths } = fixture;
    await openReadShop(author);
    const looks = new Map<string, Look>();
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        answerFrom.bind(null, looks),
      ),
    );
    const askFrom = async (
      conversationId: ConversationId,
      place: Place,
    ): Promise<void> => {
      await ask(
        author,
        paths.chat,
        conversationId,
        route.model,
        question(place),
        nameOf(place).replace("/", "-"),
        pageOnScreen(
          place.page,
          place.page === "chat"
            ? { kind: "chat", id: conversationId, label: "This chat" }
            : null,
          "browser-page-read",
          place,
        ),
      );
      await expect
        .poll(() => looks.get(nameOf(place))?.done, { timeout: 60_000 })
        .toBe(true);
      await expect
        .poll(workKind.bind(null, author, conversationId), { timeout: 60_000 })
        .toBe("ready");
    };
    await Promise.all(
      Array.from({ length: CHATS }, async (_, chat) => {
        const conversationId = newConversationId();
        await createConversation(author, conversationId, route);
        for (const place of [...PLACES, NO_SUCH_TAB].filter(
          (_place, at) => at % CHATS === chat,
        ))
          await askFrom(conversationId, place);
      }),
    );

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/page-read.json",
      {
        method: "PUT",
        body: JSON.stringify(
          PLACES.map((place) => {
            const { view, bytes, found, offeredFirst } = lookAt(looks, place);
            return {
              place: nameOf(place),
              bytes,
              offeredFirst: offeredFirst.length,
              reads: rowsOf(view, "answers"),
              tools: rowsOf(view, "tools"),
              found,
            };
          }),
        ),
      },
    );
    expect(written.status).toBe(200);
    for (const place of PLACES) {
      const name = nameOf(place);
      const { offeredFirst, permissions, input, view, bytes, found } = lookAt(
        looks,
        place,
      );
      expect(offeredFirst, name).toContain("page_read");
      expect(input, name).toMatchObject(place);
      const { page, tab } = portalPageHome(place.page);
      expect(view, name).toMatchObject({
        page,
        title: PORTAL_PAGE_LABELS[page],
        tab: place.tab ?? tab,
      });
      const reads = rowsOf(view, "answers");
      expect(
        reads.flatMap((read) =>
          isRecord(read) && "view" in read
            ? []
            : [isRecord(read) ? String(read.notRead) : "no answer"],
        ),
        name,
      ).toEqual(
        (CLOSED[name] ?? []).map((words) => expect.stringContaining(words)),
      );
      for (const read of reads)
        if (isRecord(read) && "view" in read)
          expect(read.about, name).toEqual(expect.stringMatching(/\w{3}/u));
      const tools = rowsOf(view, "tools");
      expect(reads.length + tools.length, name).toBeGreaterThan(0);
      expect(
        tools.filter(
          (tool) =>
            !isRecord(tool) ||
            !(
              found.includes(String(tool.tool)) ||
              (isRequestableCapability(tool.permission)
                ? permissions.includes(tool.permission)
                : GIVEN_ON_ACCESS.has(place.page) &&
                  typeof tool.permission === "string")
            ),
        ),
        name,
      ).toEqual([]);
      expect(bytes, name).toBeLessThan(PAGE_BYTES);
    }
    expect(
      JSON.stringify(
        lookAt(looks, { page: "access", tab: "capabilities", filter: null })
          .view,
      ),
    ).toContain("commerce.supplier_payout.read");
    expect(JSON.stringify(lookAt(looks, pageOf("bakes")).view)).toContain(
      "An order holds its pieces out of the counter stock",
    );
    expect(lookAt(looks, NO_SUCH_TAB).refusal).toContain(
      "orders has no tab archive. Its tabs: list, timeline, review.",
    );
    expect(JSON.stringify(lookAt(looks, pageOf("chat")).view)).toContain(
      question(pageOf("chat")),
    );
  },
);

it(
  "reads a page for staff in Slack, and names the role that a page needs",
  { timeout: 240_000 },
  async (): Promise<void> => {
    await installSlackActorFixture();
    await activateOrganisation();
    await discoverSlackChannel("public_channel", Date.now() - 60_000);
    const slack = slackSimulator();
    const agent = new ReadAgent();
    agent.listen();
    network.use(slack.handler);
    const read = async (page: PortalPage, ts: string): Promise<string> => {
      const script = agent.expectQuestion({
        question: question(pageOf(page)),
        tool: "page_read",
        input: { page, record: null, tab: null, filter: null },
      });
      await askInSlack(
        `Ev_${ts.replace(".", "_")}`,
        DM_CHANNEL_ID,
        ts,
        question(pageOf(page)),
      );
      await expect
        .poll(() => script.output, { timeout: 20_000 })
        .not.toBeNull();
      const outcome = script.outcome();
      expect(outcome.offeredFirst).toContain("page_read");
      return outcome.text;
    };
    expect(await read("devices", "1787500200.000001")).not.toContain("notRead");
    const chats = await read("chat", "1787500300.000001");
    expect(chats).toContain("needs the admin role or higher");
  },
);

function lookAt(looks: ReadonlyMap<string, Look>, place: Place): Look {
  const look = looks.get(nameOf(place));
  if (look === undefined) throw new Error(`Nobody read ${nameOf(place)}`);
  return look;
}

async function answerFrom(
  looks: Map<string, Look>,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  const asked = currentRequest(body);
  const asks = (candidate: Place): boolean =>
    asked.includes(question(candidate));
  const place = [...PLACES, NO_SUCH_TAB].find(asks);
  if (place === undefined) throw new Error(`No page in ${asked.slice(0, 400)}`);
  const name = nameOf(place).replace("/", "_");
  switch (lastCalledTool(body)) {
    case null: {
      const input = placeOf(body);
      looks.set(nameOf(place), {
        offeredFirst: offeredToolNames(body),
        permissions: permissionsToAsk(body),
        input,
        view: null,
        refusal: "",
        bytes: 0,
        found: [],
        done: false,
      });
      return openRouterToolCall("page_read", input, `page_${name}`);
    }
    case "page_read": {
      const look = lookAt(looks, place);
      const output = requireLastToolOutput(body);
      if (place === NO_SUCH_TAB) {
        look.refusal = output;
        look.done = true;
        return openRouterText("The page has no such tab.", `answer_${name}`);
      }
      look.view = toolAnswer(output);
      look.bytes = new TextEncoder().encode(output).byteLength;
      const names = rowsOf(look.view, "tools").map((tool) =>
        isRecord(tool) ? String(tool.tool) : "",
      );
      return openRouterToolCall(
        "tool_search",
        { query: names.join(" ") || "page", limit: 20 },
        `tools_${name}`,
      );
    }
    default: {
      const look = lookAt(looks, place);
      look.found = foundTools(requireLastToolOutput(body));
      look.done = true;
      return openRouterText("Here is the page.", `answer_${name}`);
    }
  }
}

function permissionsToAsk(body: Record<string, unknown>): string {
  const tool = rowsOf(body, "tools").find((offered) =>
    JSON.stringify(offered).includes('"request_permission"'),
  );
  return JSON.stringify(tool) ?? "";
}

function placeOf(body: Record<string, unknown>): Record<string, unknown> {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const latest: unknown = messages.findLast(
    (message) => isRecord(message) && message.role === "user",
  );
  const text = isRecord(latest)
    ? typeof latest.content === "string"
      ? latest.content
      : rowsOf(latest, "content")
          .map((part) => (isRecord(part) ? String(part.text) : ""))
          .join("\n")
    : "";
  const [, place] =
    /as the input of page_read: (\{[^}]*\})\./u.exec(text) ?? [];
  const input: unknown = place === undefined ? null : JSON.parse(place);
  if (!isRecord(input)) throw new Error(`No place in ${text.slice(0, 400)}`);
  return input;
}
