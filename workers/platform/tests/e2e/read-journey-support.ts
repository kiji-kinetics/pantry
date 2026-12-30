import { env, exports } from "cloudflare:workers";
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
import { foundTools } from "./model-request-support";

export const DM_CHANNEL_ID = "D0E2EACTOR";

export type AskedRead = Readonly<{
  question: string;
  search?: string;
  tool: string;
  input?: Record<string, unknown>;
  page?: Readonly<{ page: PortalPage; tab?: string; filter?: string }>;
  onScreen?: SurfaceObservationV2;
}>;

type ReadOutcome = Readonly<{
  request: string;
  page: unknown;
  offeredFirst: readonly string[];
  found: readonly string[];
  answer: unknown;
  text: string;
}>;

type ChatReadOutcome = ReadOutcome &
  Readonly<{ conversationId: ConversationId }>;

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

export class ReadAgent {
  readonly #scripts: ReadScript[] = [];
  #replies = 0;

  listen(): void {
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        this.#answer.bind(this),
      ),
    );
  }

  expectQuestion(read: AskedRead): ReadScript {
    const script = new ReadScript(read);
    this.#scripts.push(script);
    return script;
  }

  async ask(
    fixture: MemoryFixture,
    person: Member,
    read: AskedRead,
  ): Promise<ChatReadOutcome> {
    const conversationId = newConversationId();
    await createConversation(person, conversationId, fixture.route);
    return this.askIn(fixture, person, conversationId, read);
  }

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

export function rowsOf(view: unknown, name: string): readonly unknown[] {
  const rows = isRecord(view) ? view[name] : null;
  if (!Array.isArray(rows))
    throw new Error(`No ${name} in ${JSON.stringify(view)}`);
  return rows;
}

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

export async function keepAnswers(
  name: string,
  answers: object,
): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/plan-200/${name}.json`,
    { method: "PUT", body: JSON.stringify(answers) },
  );
  expect(written.status).toBe(200);
}
