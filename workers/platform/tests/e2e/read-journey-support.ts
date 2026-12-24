// A person asks an agent in a chat, and the agent answers from a read
// (FND-12). Only the model answers from a script: it searches for a tool with
// the person's own words, calls the read, and answers with what it got.
import { exports } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect } from "vitest";
import {
  newConversationId,
  PORTAL_PAGE_LABELS,
  type ConversationId,
  type PortalPage,
  type SurfaceObservationV2,
  type SurfaceRecord,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { publishCafeMenu } from "./cafe-order-support";
import { ask, currentRequest, lastCalledTool } from "./chat-permission-support";
import { connectCommerceFixture } from "./commerce-support";
import {
  createConversation,
  postJson,
  workKind,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { network } from "./network";
import { PlanJourney } from "./production-plan-support";
import {
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
  signedSlackRequest,
  slackEnvelopeFor,
  USER_ID,
  WORKSPACE_ID,
} from "./slack-journey-support";
import { toolAnswer } from "./tool-answer-support";

/** The direct message of the Slack person with Pantry. */
export const DM_CHANNEL_ID = "D0E2EACTOR";

export type AskedRead = Readonly<{
  /** The words of the person. The agent searches with the same words. */
  question: string;
  /** The words of the search, for a turn that Pantry starts. */
  search?: string;
  tool: string;
  input?: Record<string, unknown>;
  /**
   * The page that the agent reads before it searches, as its instructions
   * say. It then searches for the tool with the name that the page gives.
   */
  page?: Readonly<{ page: PortalPage; tab?: string }>;
  /** The page on the person's screen when they ask. */
  onScreen?: SurfaceObservationV2;
}>;

type ReadOutcome = Readonly<{
  /** The first request of the turn, as the model got it. */
  request: string;
  /** What `page_read` gave, when the agent read a page first. */
  page: unknown;
  /** The tools that the agent had before it searched. */
  offeredFirst: readonly string[];
  /** The tools that the search named, best first. */
  found: readonly string[];
  /** What the agent got: the view, or the words of a refusal. */
  answer: unknown;
  /** All of it as text, to prove what is not in it. */
  text: string;
}>;

type ChatReadOutcome = ReadOutcome &
  Readonly<{ conversationId: ConversationId }>;

/** One turn of the scripted model, for each question that a chat asks. */
class ReadScript {
  request = "";
  page: unknown = null;
  offeredFirst: readonly string[] = [];
  found: readonly string[] = [];
  output: string | null = null;

  constructor(readonly read: AskedRead) {}

  reply(body: Record<string, unknown>, id: string): Response {
    switch (lastCalledTool(body)) {
      case null:
        this.request = JSON.stringify(body);
        this.offeredFirst = offeredToolNames(body);
        return this.read.page === undefined
          ? this.#search(this.read.search ?? this.read.question, id)
          : openRouterToolCall(
              "page_read",
              { record: null, tab: null, filter: null, ...this.read.page },
              `page_${id}`,
            );
      case this.read.tool:
        return this.#finish(body, id);
      case "page_read":
        this.page = toolAnswer(requireLastToolOutput(body));
        return this.#search(this.read.tool, id);
      case "tool_search":
        this.found = foundTools(requireLastToolOutput(body));
        return openRouterToolCall(
          this.read.tool,
          this.read.input ?? {},
          `read_${id}`,
        );
      default:
        return this.#finish(body, id);
    }
  }

  #search(query: string, id: string): Response {
    return openRouterToolCall(
      "tool_search",
      { query, limit: 5 },
      `search_${id}`,
    );
  }

  #finish(body: Record<string, unknown>, id: string): Response {
    this.output = requireLastToolOutput(body);
    return openRouterText("Here is what I read.", `answer_${id}`);
  }

  /** What the agent got. The question must have its answer. */
  outcome(): ReadOutcome {
    if (this.output === null)
      throw new Error(`${this.read.question}: the agent got no answer`);
    return {
      request: this.request,
      page: this.page,
      offeredFirst: this.offeredFirst,
      found: this.found,
      answer: toolAnswer(this.output),
      text: this.output,
    };
  }
}

/** The scripted model of a journey, in a Portal chat and in Slack. */
export class ReadAgent {
  readonly #scripts: ReadScript[] = [];
  #replies = 0;

  /** The model answers from the scripts from now on. */
  listen(): void {
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        this.#answer.bind(this),
      ),
    );
  }

  /** The script of a question that a journey sends itself, as in Slack. */
  expectQuestion(read: AskedRead): ReadScript {
    const script = new ReadScript(read);
    this.#scripts.push(script);
    return script;
  }

  /** The person asks in a new private chat, and the agent answers. */
  async ask(
    fixture: MemoryFixture,
    person: Member,
    read: AskedRead,
  ): Promise<ChatReadOutcome> {
    const conversationId = newConversationId();
    await createConversation(person, conversationId, fixture.route);
    return this.askIn(fixture, person, conversationId, read);
  }

  /** The person asks one more time in a chat that is open. */
  async askIn(
    fixture: MemoryFixture,
    person: Member,
    conversationId: ConversationId,
    read: AskedRead,
  ): Promise<ChatReadOutcome> {
    const script = this.expectQuestion(read);
    await ask(
      person,
      fixture.paths.chat,
      conversationId,
      fixture.route.model,
      read.question,
      `read_${crypto.randomUUID()}`,
      read.onScreen,
    );
    await expect.poll(() => script.output, { timeout: 60_000 }).not.toBeNull();
    await expect
      .poll(workKind.bind(null, person, conversationId), { timeout: 60_000 })
      .toMatch(/^(ready|awaiting_permission)$/u);
    return { ...script.outcome(), conversationId };
  }

  async #answer({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Invalid model request");
    this.#replies += 1;
    const asked = currentRequest(body) || JSON.stringify(body.messages);
    const script = this.#scripts.findLast(({ read }) =>
      asked.includes(JSON.stringify(read.question).slice(1, -1)),
    );
    if (script === undefined)
      throw new Error(`No script for the request: ${asked.slice(-500)}`);
    return script.reply(body, String(this.#replies));
  }
}

/** The page on the screen, as the browser sends it: a place, no content. */
export function pageOnScreen(
  page: PortalPage,
  record: SurfaceRecord | null,
  browserInstanceId: string,
  place: Readonly<{ tab: string | null; filter: string | null }> = {
    tab: null,
    filter: null,
  },
): SurfaceObservationV2 {
  return {
    kind: "surface-observation",
    schemaVersion: 2,
    surface: page,
    area: "commerce",
    instance: { browserInstanceId, surfaceSessionId: `page-${page}`, epoch: 0 },
    title: PORTAL_PAGE_LABELS[page],
    path: `/portal/nuki/shop/${page}`,
    record,
    place: { ...place, selected: [], unsaved: false },
    capturedAt: Date.now(),
    view: [],
    state: null,
    commands: [],
    sources: [],
  };
}

/** The answer of the page route of a read, for this person. */
export function readOnPage(
  person: Pick<Member, "organisationId" | "session">,
  id: string,
  input: object,
): ReturnType<typeof postJson> {
  return postJson(
    person,
    `/v1/control/organisations/${person.organisationId}/reads/${id}`,
    input,
  );
}

/** The rows of one list of a view. */
export function rowsOf(view: unknown, name: string): readonly unknown[] {
  const rows = isRecord(view) ? view[name] : null;
  if (!Array.isArray(rows))
    throw new Error(`No ${name} in ${JSON.stringify(view)}`);
  return rows;
}

/** A café with Commerce, its demo stock and a published menu. */
export async function openReadShop(
  owner: Pick<Member, "organisationId" | "userId" | "session">,
): Promise<PlanJourney> {
  const merchantId = `merchant_reads_${crypto.randomUUID().replaceAll("-", "")}`;
  await connectCommerceFixture(owner.organisationId, owner.userId, merchantId);
  const shop = new PlanJourney(owner.organisationId, merchantId, owner.session);
  const provisioned = await shop.native.provisionDemo({
    schemaVersion: "commerce.provision-demo.v2",
    externalReference: owner.organisationId,
    merchantId,
    profile: "cafe_patisserie",
    createdAt: new Date().toISOString(),
  });
  expect(provisioned.ok, JSON.stringify(provisioned)).toBe(true);
  await publishCafeMenu(merchantId);
  return shop;
}

/** The operator writes to Pantry, as the Slack app delivers it. */
export async function askInSlack(
  eventId: string,
  channelId: string,
  ts: string,
  question: string,
): Promise<void> {
  const response = await exports.default.fetch(
    await signedSlackRequest(
      slackEnvelopeFor({
        workspaceId: WORKSPACE_ID,
        channelId,
        userId: USER_ID,
        eventType: "app_mention",
        eventId,
        messageTs: ts,
        threadTs: ts,
        text: `<@U0PANTRY> ${question}`,
      }),
    ),
  );
  expect(response.status).toBe(200);
}

/** The names in an answer of `tool_search`, best first. */
export function foundTools(raw: string): readonly string[] {
  const answer = toolAnswer(raw);
  const list = isRecord(answer)
    ? Object.values(answer).find(Array.isArray)
    : answer;
  if (!Array.isArray(list)) return [];
  return list.flatMap((tool: unknown) =>
    typeof tool === "string"
      ? [tool]
      : isRecord(tool) && typeof tool.name === "string"
        ? [tool.name]
        : [],
  );
}
