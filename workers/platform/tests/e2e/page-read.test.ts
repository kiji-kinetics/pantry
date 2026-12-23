// The agent reads each page of the Portal (FND-12). The message names the page
// on the screen of the person, with no content. The agent has `page_read` from
// its first request, calls it with the place that the message gave, and gets
// what the page shows, from the server. It finds each other tool that the page
// names with one search. Staff ask the same in Slack, with no open page: they
// get what their role may see, and the answer names the role for the rest.
import { env } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import {
  newConversationId,
  PORTAL_PAGE_LABELS,
  portalPageHome,
  type ConversationId,
  type PortalPage,
  type SurfaceObservationV2,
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
  foundTools,
  openReadShop,
  ReadAgent,
  rowsOf,
  toolAnswer,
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

type Place = Readonly<{
  page: PortalPage;
  tab: string | null;
  filter: string | null;
}>;

const PAGES = Object.keys(PORTAL_PAGE_LABELS) as PortalPage[];
/** Each page as it opens, and the tabs that show something else. */
const PLACES: readonly Place[] = [
  ...PAGES.map((page) => ({ page, tab: null, filter: null })),
  { page: "agents", tab: "schedules", filter: null },
  { page: "books", tab: "close", filter: "2026-12" },
  { page: "knowledge", tab: "knowledge", filter: "review" },
  { page: "suppliers", tab: "payouts", filter: null },
  { page: "access", tab: "capabilities", filter: "payout" },
];
/** The words of a page in the model's hands, for a tab it does not have. */
const NO_SUCH_TAB: Place = { page: "orders", tab: "archive", filter: null };
const CHATS = 4;
/** The most that one page may put into a turn. */
const PAGE_BYTES = 64 * 1024;

/** What this shop does not have: a permission, and books. */
const CLOSED: Readonly<Record<string, readonly string[]>> = {
  "suppliers/payouts": [
    "does not hold the permission commerce.supplier_payout.read",
  ],
  "books/close": ["The shop has no books yet"],
};

/** The pages with a tool whose permission only an administrator gives. */
const GIVEN_ON_ACCESS: ReadonlySet<PortalPage> = new Set([
  "inbox",
  "workflow-simulator",
]);

type Look = {
  offeredFirst: readonly string[];
  /** What the agent may ask a person for, in this turn. */
  permissions: string;
  /** The input that the model made from the words of the request. */
  input: unknown;
  view: unknown;
  /** The words of the tool when it read nothing. */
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
        onScreen(place, conversationId),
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
      // The agent has the read of a page before any search, on each page.
      expect(offeredFirst, name).toContain("page_read");
      expect(input, name).toMatchObject(place);
      // An old address answers as the page that opens for it.
      const { page, tab } = portalPageHome(place.page);
      expect(view, name).toMatchObject({
        page,
        title: PORTAL_PAGE_LABELS[page],
        tab: place.tab ?? tab,
      });
      // The owner may see each page. A part with no content says why.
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
      // What the page did not answer itself has a tool. The agent finds it by
      // its name. Else it knows the permission, and asks for it, or names it.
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
    // A search on the Access page gives the permissions that it finds.
    expect(
      JSON.stringify(
        lookAt(looks, { page: "access", tab: "capabilities", filter: null })
          .view,
      ),
    ).toContain("commerce.supplier_payout.read");
    // A tab that the page does not have: the agent hears which tabs it has.
    expect(lookAt(looks, NO_SUCH_TAB).refusal).toContain(
      "orders has no tab archive. Its tabs: list, timeline, review.",
    );
    // The open chat is the record of the Chat page.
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
    // Staff see the alarms of the devices, and the chats need an administrator.
    expect(await read("devices", "1787500200.000001")).not.toContain("notRead");
    const chats = await read("chat", "1787500300.000001");
    expect(chats).toContain("needs the admin role or higher");
  },
);

/** The page on the screen, as the browser sends it: a place, no content. */
function onScreen(
  { page, tab, filter }: Place,
  conversationId: ConversationId,
): SurfaceObservationV2 {
  return {
    kind: "surface-observation",
    schemaVersion: 2,
    surface: page,
    area: "commerce",
    instance: {
      browserInstanceId: "browser-page-read",
      surfaceSessionId: `page-${page}`,
      epoch: 0,
    },
    title: PORTAL_PAGE_LABELS[page],
    path: `/portal/nuki/shop/${page}`,
    record:
      page === "chat"
        ? { kind: "chat", id: conversationId, label: "This chat" }
        : null,
    place: { tab, filter, selected: [], unsaved: false },
    capturedAt: Date.now(),
    view: [],
    state: null,
    commands: [],
    sources: [],
  };
}

function lookAt(looks: ReadonlyMap<string, Look>, place: Place): Look {
  const look = looks.get(nameOf(place));
  if (look === undefined) throw new Error(`Nobody read ${nameOf(place)}`);
  return look;
}

/** The model: it reads the page, finds the tools that it names, answers. */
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

/** The words of `request_permission`: it names each missing capability. */
function permissionsToAsk(body: Record<string, unknown>): string {
  const tool = rowsOf(body, "tools").find((offered) =>
    JSON.stringify(offered).includes('"request_permission"'),
  );
  return JSON.stringify(tool) ?? "";
}

/** The input of `page_read` that the request states for the open page. */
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
