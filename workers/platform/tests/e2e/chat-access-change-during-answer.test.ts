// A change of the access settings while chats answer (FND-06). Three people of
// one shop ask their Portal chats at the same time. The owner's agent asks for
// a permission, and the owner allows it on the prompt, as the Portal does. The
// admin's answer was in progress then: it starts again one time with the
// admin's current rights, and the admin reads the full answer. A second admin
// loses the admin role while their answer is in progress: that person gets no
// answer, and reads that their access changed when they can open the chat
// again. Then the owner turns the page reads off while the admin's next answer
// is in progress: the answer starts again without the read, and the read does
// not run. Two changes during one answer end it, and the admin reads why. Only
// the model answers from a script, and it holds an answer until the journey
// lets it go.
// The artifact is `output/access/chat-access-change-during-answer.json`.
import { env } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import type { ConversationId } from "@kiji-kinetics/control-api";
import { CHAT_TEXTS } from "@kiji-kinetics/control-api/texts/chat";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRecord } from "@kiji-kinetics/std";

import { enableCapability } from "./access-route-support";
import { finished, messageWord, startChat } from "./chat-journey-support";
import {
  answers,
  lastCalledTool,
  pausedRequest,
  resumeChat,
} from "./chat-permission-support";
import {
  installMemoryFixture,
  joinMember,
  post,
  postJson,
  storedConversation,
  workKind,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { foundTools } from "./model-request-support";
import { network } from "./network";
import { memberMutation } from "./organisation-fixture";
import { organisationDatabase } from "./organisation-database";
import { allowAsPortal } from "./permission-request-support";
import {
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
} from "./slack-journey-support";
import { toolAnswer } from "./tool-answer-support";

const READ = "needs_me_read";
/** The word of each message. The model finds its script by it. */
const OWNER_ASKS = "GETREADY";
const ADMIN_ASKS = "WAITING";
const LEAVER_ASKS = "LEAVING";
const ADMIN_ASKS_AGAIN = "ONCEMORE";
const ADMIN_ASKS_LAST = "FINALLY";
const ANSWER = "Nothing waits for you today.";
const NO_READ = "I cannot read what waits for you.";
const RESTARTED =
  "The settings of this workspace changed while the AI was working. The response started again with the current settings.";
const ACCESS_CHANGED =
  "Your access changed while the AI was working. Sign in with workspace admin access, then retry.";
const SETTINGS_CHANGED =
  "The settings of this workspace changed while the AI was working. Retry to get the response.";

/** An answer of the model that waits until the journey lets it go. */
type Held = {
  readonly reached: PromiseWithResolvers<void>;
  readonly release: PromiseWithResolvers<void>;
  held: boolean;
};

type Script = {
  /** How many times the model got each question with no tool result yet. */
  readonly starts: Record<string, number>;
  /** How many requests the model got for each question. */
  readonly requests: Record<string, number>;
  /** What the read gave the agent, for each question. */
  readonly reads: Record<string, unknown[]>;
  /** The answers that the model holds for each question, in order. */
  readonly hold: Record<string, readonly Held[]>;
};

it(
  "starts an answer in progress again with the person's current rights after an access change, and gives no answer to a person who lost the right",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const leaver = await joinMember(organisationId, "access-leaver", "admin");
    const script: Script = {
      starts: {},
      requests: {},
      reads: {},
      hold: {
        [ADMIN_ASKS]: [newHold(), newHold()],
        [LEAVER_ASKS]: [newHold()],
        [ADMIN_ASKS_AGAIN]: [newHold()],
        [ADMIN_ASKS_LAST]: [newHold(), newHold()],
      },
    };
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        replyToModel.bind(null, script),
      ),
    );

    // 1. The two admins ask. Each agent found its read, and the model now
    //    writes the next step of each answer.
    const adminChat = await startChat(fixture, admin, ADMIN_ASKS);
    const leaverChat = await startChat(fixture, leaver, LEAVER_ASKS);
    await inProgress(script, ADMIN_ASKS);
    await inProgress(script, LEAVER_ASKS);
    const versionAtStart = await configurationVersion(fixture);

    // 2. The owner's agent asks for a permission, and the owner allows it on
    //    the prompt. The owner's chat goes on and answers.
    const ownerChat = await startChat(fixture, owner, OWNER_ASKS);
    const pause = await pausedRequest(owner, fixture.paths.chat, ownerChat);
    const allowed = await allowAsPortal(
      organisationId,
      owner.session,
      pause.id,
    );
    expect(allowed.status, await allowed.clone().text()).toBe(200);
    const resumed = await resumeChat(
      owner,
      fixture.paths.chat,
      ownerChat,
      pause.id,
    );
    expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
    await finished(owner, ownerChat);
    expect(await answers(owner, ownerChat)).toEqual(["Ready."]);
    const versionAfterAllow = await configurationVersion(fixture);
    expect(versionAfterAllow).toBeGreaterThan(versionAtStart);

    // 3. The admin's answer was in progress during the Allow. The admin still
    //    has each right, so the answer starts again one time and ends. The
    //    admin's page follows the answer: its stream ends with the first step,
    //    and the next stream gives a new step and the full answer.
    const firstStream = await followAnswer(
      fixture,
      admin,
      adminChat,
      ADMIN_ASKS,
      -1,
    );
    letGo(script, ADMIN_ASKS);
    const firstStep = await firstStream.ended;
    await inProgress(script, ADMIN_ASKS, 1);
    const nextStream = await followAnswer(
      fixture,
      admin,
      adminChat,
      ADMIN_ASKS,
      Math.max(-1, ...firstStep.map(sequenceOf)),
    );
    letGo(script, ADMIN_ASKS, 1);
    const secondStep = await nextStream.ended;
    expect(firstStep.map(kindOf)).not.toContain("complete");
    expect(secondStep[0]).toMatchObject({ kind: "run_state", run: "running" });
    expect(secondStep.map(textOf).join("")).toBe(ANSWER);
    expect(secondStep.at(-1)).toMatchObject({ kind: "complete" });
    //    The admin reads one answer, and one note that says why it started
    //    again.
    await ended(admin, adminChat);
    expect(await chatWork(fixture, admin, adminChat)).toMatchObject({
      status: 200,
      work: { kind: "ready" },
    });
    expect(await answers(admin, adminChat)).toEqual([ANSWER]);
    expect(await notes(admin, adminChat, RESTARTED)).toBe(1);
    expect(script.starts[ADMIN_ASKS]).toBe(2);
    // The read ran for the answer that the admin got, and for no other.
    expect(script.reads[ADMIN_ASKS]).toHaveLength(1);
    expect(CHAT_TEXTS.in("ja", RESTARTED)).not.toBe(RESTARTED);

    // 4. The owner makes the second admin an operator while that answer is
    //    in progress. The answer ends there: the read does not run, and the
    //    model is not asked again. An operator cannot open this chat.
    const demoted = await memberMutation(
      organisationId,
      owner,
      leaver,
      "PATCH",
      { role: "operator" },
    );
    expect(demoted.status, await demoted.clone().text()).toBe(200);
    const requestsBeforeTheEnd = script.requests[LEAVER_ASKS];
    letGo(script, LEAVER_ASKS);
    await ended(leaver, leaverChat);
    expect(script.reads[LEAVER_ASKS]).toBeUndefined();
    expect(script.requests[LEAVER_ASKS]).toBe(requestsBeforeTheEnd);
    expect(script.starts[LEAVER_ASKS]).toBe(1);
    const asOperator = await chatWork(fixture, leaver, leaverChat);
    expect(asOperator).toMatchObject({
      status: 404,
      error: "organisation_role_insufficient",
    });
    //    The owner gives the role back. The person opens the chat and reads
    //    that their access changed. The chat has no answer.
    const restored = await memberMutation(
      organisationId,
      owner,
      leaver,
      "PATCH",
      { role: "admin" },
    );
    expect(restored.status, await restored.clone().text()).toBe(200);
    const asAdminAgain = await chatWork(fixture, leaver, leaverChat);
    expect(asAdminAgain).toMatchObject({
      status: 200,
      work: { kind: "failed", error: ACCESS_CHANGED },
    });
    expect(await answers(leaver, leaverChat)).toEqual([]);
    expect(await notes(leaver, leaverChat, RESTARTED)).toBe(0);
    expect(script.requests[LEAVER_ASKS]).toBe(requestsBeforeTheEnd);
    expect(CHAT_TEXTS.in("ja", ACCESS_CHANGED)).not.toBe(ACCESS_CHANGED);

    // 5. The admin asks again. While the answer is in progress, the owner
    //    turns the page reads off on the Access page. The admin keeps the
    //    role, so the answer starts again, with the rights of now: the agent
    //    finds no read, the read does not run, and the answer says so.
    const secondChat = await startChat(fixture, admin, ADMIN_ASKS_AGAIN);
    await inProgress(script, ADMIN_ASKS_AGAIN);
    await pageReads(fixture, "disabled");
    letGo(script, ADMIN_ASKS_AGAIN);
    await ended(admin, secondChat);
    expect(await answers(admin, secondChat)).toEqual([NO_READ]);
    expect(await notes(admin, secondChat, RESTARTED)).toBe(1);
    expect(script.starts[ADMIN_ASKS_AGAIN]).toBe(2);
    expect(script.reads[ADMIN_ASKS_AGAIN]).toBeUndefined();

    // 6. The admin asks once more, and the owner changes the page reads two
    //    times while that answer is in progress. The answer starts again
    //    after the first change. The second change ends the request: the
    //    admin gets no answer, and reads that the settings changed.
    const lastChat = await startChat(fixture, admin, ADMIN_ASKS_LAST);
    await inProgress(script, ADMIN_ASKS_LAST);
    await pageReads(fixture, "enabled");
    letGo(script, ADMIN_ASKS_LAST);
    await inProgress(script, ADMIN_ASKS_LAST, 1);
    await pageReads(fixture, "disabled");
    letGo(script, ADMIN_ASKS_LAST, 1);
    await ended(admin, lastChat);
    const afterTwoChanges = await chatWork(fixture, admin, lastChat);
    expect(afterTwoChanges).toMatchObject({
      status: 200,
      work: { kind: "failed", error: SETTINGS_CHANGED },
    });
    expect(await answers(admin, lastChat)).toEqual([]);
    expect(await notes(admin, lastChat, RESTARTED)).toBe(1);
    expect(script.starts[ADMIN_ASKS_LAST]).toBe(2);
    expect(script.reads[ADMIN_ASKS_LAST]).toBeUndefined();
    expect(CHAT_TEXTS.in("ja", SETTINGS_CHANGED)).not.toBe(SETTINGS_CHANGED);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/access/chat-access-change-during-answer.json",
      {
        method: "PUT",
        body: JSON.stringify(
          {
            status: "passed",
            configurationVersion: {
              whenTheAdminsAsked: versionAtStart,
              afterTheAllow: versionAfterAllow,
              atTheEnd: await configurationVersion(fixture),
            },
            adminWhoKeptEachRight: {
              answers: await answers(admin, adminChat),
              note: RESTARTED,
              noteInJapanese: CHAT_TEXTS.in("ja", RESTARTED),
              timesTheAnswerStarted: script.starts[ADMIN_ASKS],
              read: script.reads[ADMIN_ASKS],
              streamOfTheFirstStep: firstStep.map(kindOf),
              streamOfTheNextStep: secondStep.map(kindOf),
              answerInTheNextStream: secondStep.map(textOf).join(""),
            },
            adminWhoLostTheRole: {
              asOperator,
              asAdminAgain,
              errorInJapanese: CHAT_TEXTS.in("ja", ACCESS_CHANGED),
              answers: await answers(leaver, leaverChat),
              timesTheAnswerStarted: script.starts[LEAVER_ASKS],
              modelRequests: script.requests[LEAVER_ASKS],
            },
            adminWhoLostThePageReads: {
              answers: await answers(admin, secondChat),
              timesTheAnswerStarted: script.starts[ADMIN_ASKS_AGAIN],
              readsThatRan: script.reads[ADMIN_ASKS_AGAIN]?.length ?? 0,
            },
            twoChangesDuringOneAnswer: {
              ...afterTwoChanges,
              errorInJapanese: CHAT_TEXTS.in("ja", SETTINGS_CHANGED),
              answers: await answers(admin, lastChat),
              timesTheAnswerStarted: script.starts[ADMIN_ASKS_LAST],
              readsThatRan: script.reads[ADMIN_ASKS_LAST]?.length ?? 0,
            },
          },
          null,
          2,
        ),
      },
    );
    expect(written.status).toBe(200);
  },
);

function newHold(): Held {
  return {
    reached: Promise.withResolvers<void>(),
    release: Promise.withResolvers<void>(),
    held: false,
  };
}

function requireHold(script: Script, word: string, nth: number): Held {
  const hold = script.hold[word]?.[nth];
  if (hold === undefined) throw new Error(`No held answer for ${word}`);
  return hold;
}

/** Waits until the model holds its answer to this question. */
function inProgress(script: Script, word: string, nth = 0): Promise<void> {
  return requireHold(script, word, nth).reached.promise;
}

/** The model gives the answer that it held. */
function letGo(script: Script, word: string, nth = 0): void {
  requireHold(script, word, nth).release.resolve();
}

/** The owner turns the reads of the pages on or off, on the Access page. */
function pageReads(
  fixture: MemoryFixture,
  mode: "enabled" | "disabled",
): Promise<void> {
  return enableCapability(
    fixture.organisationId,
    fixture.author.session,
    CAPABILITY_KEYS.portalPagesRead,
    mode,
  );
}

/**
 * The model's answer to one request. The owner's agent asks for the commerce
 * context. Each other agent searches for the read, calls it when the search
 * found it, and answers. When such an agent has its search result, the model
 * holds its answer until the journey lets it go, one time for each hold of
 * the question.
 */
async function replyToModel(
  script: Script,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  const word = messageWord(body, Object.keys(script.hold).concat(OWNER_ASKS));
  script.requests[word] = (script.requests[word] ?? 0) + 1;
  const id = `${word}_${String(script.requests[word])}`;
  const reply = (text: string): Response =>
    openRouterText(JSON.stringify({ kind: "reply", text }), id);
  const called = lastCalledTool(body);
  if (called === null) script.starts[word] = (script.starts[word] ?? 0) + 1;
  if (word === OWNER_ASKS)
    return called === null
      ? openRouterToolCall(
          "request_permission",
          {
            capabilityIds: ["commerce.entity_plane.context"],
            entityTypeReads: [],
          },
          `call_${id}`,
        )
      : reply("Ready.");
  switch (called) {
    case null:
      return openRouterToolCall(
        "tool_search",
        { query: READ, limit: 1 },
        `call_${id}`,
      );
    case "tool_search": {
      const found = foundTools(requireLastToolOutput(body)).includes(READ);
      const hold = script.hold[word]?.find((next) => !next.held);
      if (hold !== undefined) {
        hold.held = true;
        hold.reached.resolve();
        await hold.release.promise;
      }
      return found
        ? openRouterToolCall(READ, {}, `call_${id}`)
        : reply(NO_READ);
    }
    case READ:
      (script.reads[word] ??= []).push(toolAnswer(requireLastToolOutput(body)));
      return reply(ANSWER);
    default:
      throw new Error(`Unexpected tool ${called} for ${word}`);
  }
}

/** Waits until the chat's work is at rest: ready or failed. */
function ended(person: Member, conversationId: ConversationId): Promise<void> {
  return expect
    .poll(workKind.bind(null, person, conversationId), { timeout: 60_000 })
    .toMatch(/^(ready|failed)$/u);
}

/** What the Portal gets when this person reads the state of the chat. */
async function chatWork(
  fixture: MemoryFixture,
  person: Member,
  conversationId: ConversationId,
): Promise<Readonly<{ status: number; work: unknown; error: unknown }>> {
  const query = new URLSearchParams({
    conversation: conversationId,
    view: "state",
  });
  const state = await postJson(person, `${fixture.paths.chat}?${query}`, null);
  const body = isRecord(state.body) ? state.body : {};
  return {
    status: state.status,
    work: body.work ?? null,
    error: body.error ?? null,
  };
}

type StreamRecord = Record<string, unknown>;

/**
 * The page of this person follows the answer to a question from the sequence
 * `after`. It resolves when the stream gave its first record, so the stream
 * follows the step that runs now. `ended` has each record of the stream, when
 * Kiji Pantry ends it.
 */
async function followAnswer(
  fixture: MemoryFixture,
  person: Member,
  conversationId: ConversationId,
  word: string,
  after: number,
): Promise<Readonly<{ ended: Promise<StreamRecord[]> }>> {
  const query = new URLSearchParams({
    conversation: conversationId,
    request: `request_${conversationId}_${word}`,
    after: String(after),
  });
  const stream = await post(
    person,
    `${fixture.paths.chat}/stream?${query}`,
    null,
  );
  expect(stream.status).toBe(200);
  const reader = stream.body?.getReader();
  if (reader === undefined) throw new Error("The stream has no body");
  const decoder = new TextDecoder();
  let text = "";
  const readMore = async (): Promise<boolean> => {
    const chunk = await reader.read();
    text += decoder.decode(chunk.value, { stream: !chunk.done });
    return !chunk.done;
  };
  while (!text.includes("\n") && (await readMore()));
  const toTheEnd = async (): Promise<StreamRecord[]> => {
    while (await readMore());
    return text
      .split("\n")
      .filter((line) => line.length > 0)
      .map(streamRecord);
  };
  return { ended: toTheEnd() };
}

function streamRecord(line: string): StreamRecord {
  const record: unknown = JSON.parse(line);
  if (!isRecord(record)) throw new Error(`Stream record invalid: ${line}`);
  return record;
}

function kindOf(record: StreamRecord): unknown {
  return record.kind;
}

function sequenceOf(record: StreamRecord): number {
  return typeof record.sequence === "number" ? record.sequence : -1;
}

/** The answer text of a record, or nothing. */
function textOf(record: StreamRecord): string {
  return record.kind === "assistant_text_delta" &&
    typeof record.text === "string"
    ? record.text
    : "";
}

/** How many notes with this text the chat shows. */
async function notes(
  person: Member,
  conversationId: ConversationId,
  text: string,
): Promise<number> {
  const stored = await storedConversation(person, conversationId);
  return (stored?.conversation.timeline ?? []).filter(
    (event) => event.kind === "activity" && event.text === text,
  ).length;
}

async function configurationVersion(fixture: MemoryFixture): Promise<number> {
  const row = await organisationDatabase(fixture.organisationId)
    .prepare(
      "SELECT configuration_version AS version FROM organisation_onboarding WHERE organisation_id = ?",
    )
    .bind(fixture.organisationId)
    .first<{ version: number }>();
  if (row === null) throw new Error("The organisation has no onboarding row");
  return row.version;
}
