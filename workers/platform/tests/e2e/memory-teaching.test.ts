import { expect, it, type TestContext } from "vitest";
import { http, type HttpResponseResolver } from "msw";
import {
  newConversationId,
  newProjectId,
  type ConversationId,
  type MemoryView,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import {
  conversationCaseId,
  initialConversationCaseIdentity,
} from "@kiji-kinetics/conversation/chat/conversation-actor-identity";
import { openNodes, readCaseExecution } from "./case-execution-support";
import {
  brainSummary,
  caseEntry,
  command,
  createConversation,
  installMemoryFixture,
  list,
  post,
  postJson,
  storedConversation,
  workKind,
  type Member,
} from "./memory-support";
import { network } from "./network";
import {
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
} from "./slack-journey-support";
import { calledToolNames } from "./model-request-support";

const PRIVATE_FACT = "The shop closes at 18:00 on Sundays.";
const SHARED_FACT = "Wholesale orders need two days of notice.";
const VIEWER_FACT = "The viewer wants a rule that no one reviewed.";
const QUESTION = "When does the shop close this week?";
const TEACH = "Remember: ";

it(
  "lets a person teach the agent a rule in a Portal chat, and uses it in later chats only where each reader may read it",
  { timeout: 240_000 },
  memoryTeachingJourney,
);

type ModelRequest = Readonly<{
  current: string;
  text: string;
  offered: readonly string[];
  toolOutputs: readonly string[];
}>;

class TeachingModel {
  readonly requests: ModelRequest[] = [];

  async respond({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const body: unknown = await request.clone().json();
    if (!isRecord(body) || !Array.isArray(body.messages))
      throw new Error("model request is invalid");
    const text = JSON.stringify(body.messages);
    const from = text.lastIndexOf("Current user request");
    const current = from < 0 ? "" : text.slice(from);
    const offered = offeredToolNames(body);
    const toolOutputs = body.messages.flatMap((message) =>
      isRecord(message) && message.role === "tool"
        ? [JSON.stringify(message.content)]
        : [],
    );
    const calls = calledToolNames(body);
    this.requests.push({ current, text, offered, toolOutputs });
    const id = `teaching_${String(this.requests.length)}`;
    const taught = [PRIVATE_FACT, SHARED_FACT, VIEWER_FACT].find((fact) =>
      current.includes(`${TEACH}${fact}`),
    );
    if (taught === undefined)
      return openRouterText(
        JSON.stringify({ kind: "reply", text: "Answered." }),
        id,
      );
    const proposals = calls.filter((name) => name === "propose_memory").length;
    if (proposals >= 2)
      return openRouterText(
        JSON.stringify({ kind: "reply", text: "It waits for your review." }),
        id,
      );
    if (
      proposals === 0 &&
      !offered.includes("propose_memory") &&
      !calls.includes("tool_search")
    )
      return openRouterToolCall(
        "tool_search",
        { query: "propose_memory", limit: 1 },
        id,
      );
    return openRouterToolCall(
      "propose_memory",
      { statement: taught, kind: "fact" },
      id,
    );
  }
}

type Person = Member;

async function memoryTeachingJourney({ task }: TestContext): Promise<void> {
  const { organisationId, author, reviewer, viewer, route, paths } =
    await installMemoryFixture();
  const { chat: CHAT, projects: PROJECTS } = paths;
  const model = new TeachingModel();
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      model.respond.bind(model),
    ),
  );

  const message = (
    person: Person,
    conversationId: ConversationId,
    requestId: string,
    text: string,
    modelName: string = route.model,
  ): Promise<Response> =>
    post(person, CHAT, {
      kind: "message",
      conversationId,
      requestId,
      model: modelName,
      text,
      browserContext: { kind: "unavailable" },
    });
  const say = async (
    person: Person,
    conversationId: ConversationId,
    requestId: string,
    text: string,
  ): Promise<readonly ModelRequest[]> => {
    const before = model.requests.length;
    const started = await message(person, conversationId, requestId, text);
    expect(started.status, await started.clone().text()).toBe(200);
    try {
      await expect
        .poll(workKind.bind(null, person, conversationId), {
          timeout: 30_000,
        })
        .toBe("ready");
    } catch {
      const failed = await storedConversation(person, conversationId);
      throw new Error(
        JSON.stringify({
          requestId,
          work: failed?.conversation.work,
          lastEvent: failed?.conversation.timeline.at(-1),
          requests: model.requests.slice(before).map((entry) => ({
            offered: entry.offered,
            toolOutputs: entry.toolOutputs,
          })),
        }),
      );
    }
    return model.requests.slice(before);
  };
  const open = async (person: Person): Promise<ConversationId> => {
    const conversationId = newConversationId();
    await createConversation(person, conversationId, route);
    return conversationId;
  };
  const caseIdOf = (person: Person, conversationId: ConversationId) =>
    conversationCaseId(
      initialConversationCaseIdentity(
        { organisationId, userId: person.userId },
        conversationId,
      ),
    );
  const instructionEntry = async (
    person: Person,
    conversationId: ConversationId,
    text: string,
  ) =>
    (await caseEntry(person, conversationId, text, "operator_instruction"))
      .evidence;
  const turnMemory = async (person: Person, conversationId: ConversationId) => {
    const execution = await readCaseExecution(
      organisationId,
      person.session,
      await caseIdOf(person, conversationId),
      100,
    );
    return openNodes(execution, "turn").map((turn) => turn.memory);
  };
  const ask = async (
    person: Person,
    requestId: string,
    chat: ConversationId | null = null,
  ) => {
    for (let attempt = 0; ; attempt += 1) {
      const conversationId = chat ?? (await open(person));
      const requests = await say(
        person,
        conversationId,
        `${requestId}_${String(attempt)}`,
        QUESTION,
      );
      const memory = (await turnMemory(person, conversationId)).at(-1);
      if (memory === undefined) throw new Error("the turn has no record");
      if (memory.kind !== "unavailable" || attempt === 3)
        return { conversationId, requests, memory };
    }
  };
  const proposalOutputs = (requests: readonly ModelRequest[]) =>
    requests
      .at(-1)
      ?.toolOutputs.filter((output) => output.includes("memory_")) ?? [];
  const only = (memories: readonly MemoryView[]): MemoryView => {
    const [first] = memories;
    if (first === undefined || memories.length !== 1)
      throw new Error(`expected one memory: ${JSON.stringify(memories)}`);
    return first;
  };

  const emptySummary = (await brainSummary(author)).text;
  const taught = await open(author);
  const teaching = await say(
    author,
    taught,
    "teach_private",
    `${TEACH}${PRIVATE_FACT}`,
  );
  expect(proposalOutputs(teaching)).toHaveLength(2);
  for (const output of proposalOutputs(teaching)) {
    expect(output).toContain("memory_proposed");
    expect(output).toContain("waiting_for_review");
  }
  const candidate = only(await list(author));
  const instruction = await instructionEntry(author, taught, PRIVATE_FACT);
  expect(candidate.headRevision).toBe(1);
  expect(candidate.revisions[0]).toMatchObject({
    kind: "candidate",
    memoryKind: "fact",
    statement: PRIVATE_FACT,
    applicability: { kind: "portal_chat" },
    proposedBy: { kind: "agent", caseId: instruction.caseId },
    evidence: [instruction],
    validity: { dependsOn: [instruction] },
    sourceCaseId: instruction.caseId,
  });
  expect(instruction.entryId.startsWith("trigger:")).toBe(true);
  expect((await brainSummary(author)).summary.memoriesToReview).toBe(1);

  expect(await list(reviewer)).toHaveLength(0);
  expect((await brainSummary(reviewer)).text).toBe(emptySummary);
  const stolen = await command(reviewer, {
    commandId: "memory_teaching_other_accept",
    expectedRevision: 1,
    kind: "accept",
    memoryId: candidate.memoryId,
    revision: 1,
  });
  expect(stolen.status).not.toBe(200);

  const early = await ask(author, "ask_before");
  expect(
    early.requests.some((entry) => entry.text.includes(PRIVATE_FACT)),
  ).toBe(false);
  expect(early.memory).toEqual({ kind: "none" });

  expect(
    await command(author, {
      commandId: "memory_teaching_accept",
      expectedRevision: 1,
      kind: "accept",
      memoryId: candidate.memoryId,
      revision: 1,
    }),
  ).toMatchObject({ status: 200 });

  const later = await ask(author, "ask_after");
  expect(
    later.requests.every((entry) => entry.text.includes(PRIVATE_FACT)),
  ).toBe(true);
  expect(later.memory).toEqual({ kind: "admitted", revisions: 1 });

  const reviewerOwn = await ask(reviewer, "ask_reviewer");
  expect(
    reviewerOwn.requests.some((entry) => entry.text.includes(PRIVATE_FACT)),
  ).toBe(false);
  expect(reviewerOwn.memory).toEqual({ kind: "none" });

  const projectId = newProjectId();
  expect(
    await postJson(author, PROJECTS, {
      kind: "create_project",
      operationId: crypto.randomUUID(),
      projectId,
      content: {
        name: "Wholesale",
        brief: "Notes on wholesale orders.",
        references: [],
      },
    }),
  ).toMatchObject({ status: 200 });
  expect(
    await postJson(author, `${PROJECTS}/${projectId}/access`, {
      kind: "share_project",
      operationId: crypto.randomUUID(),
      expectedAccessRevision: 0,
      members: [{ userId: reviewer.userId, role: "editor" }],
    }),
  ).toMatchObject({ status: 200 });
  const shared = await open(author);
  const unshared = await storedConversation(author, shared);
  if (unshared === null) throw new Error("conversation missing");
  expect(
    await postJson(author, `${CHAT}/conversations/${shared}/access`, {
      kind: "share_conversation",
      operationId: crypto.randomUUID(),
      expectedRevision: unshared.revision,
      projectId,
      expectedProjectAccessRevision: 1,
    }),
  ).toMatchObject({ status: 200, body: { kind: "accepted" } });
  const sharedAsk = await ask(author, "ask_shared", shared);
  expect(
    sharedAsk.requests.some((entry) => entry.text.includes(PRIVATE_FACT)),
  ).toBe(false);
  expect(sharedAsk.memory).toEqual({ kind: "none" });

  const sharedTeaching = await say(
    author,
    shared,
    "teach_shared",
    `${TEACH}${SHARED_FACT}`,
  );
  expect(proposalOutputs(sharedTeaching)).toHaveLength(2);
  const forReviewer = only(await list(reviewer));
  expect(forReviewer.revisions[0]).toMatchObject({
    kind: "candidate",
    statement: SHARED_FACT,
    applicability: { kind: "portal_chat" },
  });
  expect(await list(author)).toHaveLength(2);
  expect((await brainSummary(reviewer)).summary.memoriesToReview).toBe(1);
  expect(
    await command(reviewer, {
      commandId: "memory_teaching_shared_accept",
      expectedRevision: 1,
      kind: "accept",
      memoryId: forReviewer.memoryId,
      revision: 1,
    }),
  ).toMatchObject({ status: 200 });

  const reviewerLater = await ask(reviewer, "ask_reviewer_after");
  expect(
    reviewerLater.requests.every((entry) => entry.text.includes(SHARED_FACT)),
  ).toBe(true);
  expect(
    reviewerLater.requests.some((entry) => entry.text.includes(PRIVATE_FACT)),
  ).toBe(false);
  expect(reviewerLater.memory).toEqual({ kind: "admitted", revisions: 1 });
  const authorLater = await ask(author, "ask_author_after");
  expect(
    authorLater.requests.every(
      (entry) =>
        entry.text.includes(PRIVATE_FACT) && entry.text.includes(SHARED_FACT),
    ),
  ).toBe(true);
  expect(authorLater.memory).toEqual({ kind: "admitted", revisions: 2 });

  const viewerChat = await open(viewer);
  const refused = await message(
    viewer,
    viewerChat,
    "teach_viewer",
    `${TEACH}${VIEWER_FACT}`,
  );
  expect(refused.status).toBe(404);
  expect(model.requests.some((entry) => entry.text.includes(VIEWER_FACT))).toBe(
    false,
  );
  expect(await list(author)).toHaveLength(2);
  expect(await list(reviewer)).toHaveLength(1);

  Object.assign(task.meta, {
    memoryTeaching: {
      privateMemory: {
        memoryId: candidate.memoryId,
        evidence: instruction,
        proposalOutputs: proposalOutputs(teaching),
      },
      sharedMemory: { memoryId: forReviewer.memoryId },
      offeredAtFirstRequest: teaching[0]?.offered,
      turnMemory: {
        authorBeforeAcceptance: early.memory,
        authorAfterAcceptance: later.memory,
        reviewerOwnChat: reviewerOwn.memory,
        sharedChat: sharedAsk.memory,
        reviewerAfterSharedRule: reviewerLater.memory,
        authorWithBothRules: authorLater.memory,
      },
      viewerChatStatus: refused.status,
    },
  });
}
