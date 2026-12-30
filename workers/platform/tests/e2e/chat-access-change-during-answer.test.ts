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

type Held = {
  readonly reached: PromiseWithResolvers<void>;
  readonly release: PromiseWithResolvers<void>;
  held: boolean;
};

type Script = {
  readonly starts: Record<string, number>;
  readonly requests: Record<string, number>;
  readonly reads: Record<string, unknown[]>;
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

    const adminChat = await startChat(fixture, admin, ADMIN_ASKS);
    const leaverChat = await startChat(fixture, leaver, LEAVER_ASKS);
    await inProgress(script, ADMIN_ASKS);
    await inProgress(script, LEAVER_ASKS);
    const versionAtStart = await configurationVersion(fixture);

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
    await ended(admin, adminChat);
    expect(await chatWork(fixture, admin, adminChat)).toMatchObject({
      status: 200,
      work: { kind: "ready" },
    });
    expect(await answers(admin, adminChat)).toEqual([ANSWER]);
    expect(await notes(admin, adminChat, RESTARTED)).toBe(1);
    expect(script.starts[ADMIN_ASKS]).toBe(2);
    expect(script.reads[ADMIN_ASKS]).toHaveLength(1);
    expect(CHAT_TEXTS.in("ja", RESTARTED)).not.toBe(RESTARTED);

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

    const secondChat = await startChat(fixture, admin, ADMIN_ASKS_AGAIN);
    await inProgress(script, ADMIN_ASKS_AGAIN);
    await pageReads(fixture, "disabled");
    letGo(script, ADMIN_ASKS_AGAIN);
    await ended(admin, secondChat);
    expect(await answers(admin, secondChat)).toEqual([NO_READ]);
    expect(await notes(admin, secondChat, RESTARTED)).toBe(1);
    expect(script.starts[ADMIN_ASKS_AGAIN]).toBe(2);
    expect(script.reads[ADMIN_ASKS_AGAIN]).toBeUndefined();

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

function inProgress(script: Script, word: string, nth = 0): Promise<void> {
  return requireHold(script, word, nth).reached.promise;
}

function letGo(script: Script, word: string, nth = 0): void {
  requireHold(script, word, nth).release.resolve();
}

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

function ended(person: Member, conversationId: ConversationId): Promise<void> {
  return expect
    .poll(workKind.bind(null, person, conversationId), { timeout: 60_000 })
    .toMatch(/^(ready|failed)$/u);
}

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

function textOf(record: StreamRecord): string {
  return record.kind === "assistant_text_delta" &&
    typeof record.text === "string"
    ? record.text
    : "";
}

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
