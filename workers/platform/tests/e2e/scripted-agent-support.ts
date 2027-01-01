import { http, type HttpResponseResolver } from "msw";
import { expect } from "vitest";
import {
  newConversationId,
  type ConversationId,
  type PendingOperation,
  type SurfaceObservationV2,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  ask,
  lastCalledTool,
  pausedRequest,
  resumeChat,
} from "./chat-permission-support";
import {
  createConversation,
  workKind,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { network } from "./network";
import {
  agentKnowsTheEnd,
  decideOperation,
  waitingOperations,
} from "./operation-support";
import { allowWithPasskey } from "./passkey-support";
import { allowAsPortal } from "./permission-request-support";
import { approvalFollowUpInput } from "./pi-sdk-effect-support";
import {
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
} from "./slack-journey-support";

type ScriptedTool = Readonly<{
  tool: string;
  args: Record<string, unknown>;
  ask: readonly string[];
  reads?: readonly string[];
}>;

export type ScriptedTools = Readonly<Record<string, ScriptedTool>>;

export type ScriptedJourney = {
  readonly scripts: ScriptedTools;
  readonly outputs: Record<string, string[]>;
  readonly offered: Set<string>;
  readonly followUps: string[];
};

export function installScriptedModel(scripts: ScriptedTools): ScriptedJourney {
  const journey: ScriptedJourney = {
    scripts,
    outputs: {},
    offered: new Set(),
    followUps: [],
  };
  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey),
    ),
  );
  return journey;
}

export function lastScriptedOutput(
  journey: ScriptedJourney,
  word: string,
): string {
  const output = journey.outputs[word]?.at(-1);
  if (output === undefined) throw new Error(`No output for ${word}`);
  return output;
}

export async function scriptedChat(
  fixture: MemoryFixture,
  person: Member,
  word: string,
  observation?: SurfaceObservationV2,
  conversation?: ConversationId,
): Promise<ConversationId> {
  const conversationId = conversation ?? newConversationId();
  if (conversation === undefined)
    await createConversation(person, conversationId, fixture.route);
  await ask(
    person,
    fixture.paths.chat,
    conversationId,
    fixture.route.model,
    `${word} now.`,
    word,
    observation,
  );
  await expect
    .poll(workKind.bind(null, person, conversationId), { timeout: 60_000 })
    .toMatch(/^(ready|awaiting_permission)$/u);
  if ((await workKind(person, conversationId)) === "awaiting_permission") {
    const pause = await pausedRequest(
      person,
      fixture.paths.chat,
      conversationId,
    );
    const allowed = await allowAsPortal(
      person.organisationId,
      person.session,
      pause.id,
    );
    expect(allowed.status, await allowed.clone().text()).toBe(200);
    const resumed = await resumeChat(
      person,
      fixture.paths.chat,
      conversationId,
      pause.id,
    );
    expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
    await expect
      .poll(workKind.bind(null, person, conversationId), { timeout: 60_000 })
      .toBe("ready");
  }
  return conversationId;
}

export async function allowAgentStep(
  fixture: MemoryFixture,
  person: Member,
  word: string,
): Promise<Readonly<{ card: PendingOperation; answer: unknown }>> {
  const chat = await scriptedChat(fixture, person, word);
  const [card, ...others] = await waitingOperations(person, person);
  expect(others).toEqual([]);
  if (card === undefined) throw new Error(`No card waits for ${word}`);
  const pressed = await decideOperation(person, person, card, "allow");
  if (card.level === 4) {
    expect(pressed).toMatchObject({
      status: 401,
      body: { error: "approval_step_up_required" },
    });
    expect(await waitingOperations(person, person)).toHaveLength(1);
  }
  const allowed =
    card.level === 4
      ? await allowWithPasskey(person.organisationId, person, card)
      : pressed;
  expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  await agentKnowsTheEnd(person, chat);
  return { card, answer: allowed.body };
}

function messageWord(
  scripts: ScriptedTools,
  body: Record<string, unknown>,
): string {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message: unknown = messages[index];
    if (!isRecord(message) || message.role !== "user") continue;
    const text = JSON.stringify(message.content);
    const word = Object.keys(scripts).find((candidate) =>
      text.includes(candidate),
    );
    if (word !== undefined) return word;
  }
  throw new Error("The model request has no scripted message");
}

let replies = 0;

async function replyToModel(
  journey: ScriptedJourney,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  replies += 1;
  const id = `scripted_${String(replies)}`;
  const reply = (text: string): Response =>
    openRouterText(JSON.stringify({ kind: "reply", text }), id);
  for (const name of offeredToolNames(body)) journey.offered.add(name);
  const followUp = approvalFollowUpInput(body);
  if (followUp !== null) {
    journey.followUps.push(followUp);
    return reply("I read the end of the card.");
  }
  const word = messageWord(journey.scripts, body);
  const script = journey.scripts[word];
  if (script === undefined) throw new Error(`No script for ${word}`);
  const called = lastCalledTool(body);
  const callTool = (): Response =>
    openRouterToolCall(script.tool, script.args, `call_${id}`);
  if (called === null)
    return offeredToolNames(body).includes(script.tool)
      ? callTool()
      : openRouterToolCall(
          "tool_search",
          { query: script.tool, limit: 1 },
          `call_${id}`,
        );
  const output = requireLastToolOutput(body);
  const finish = (): Response => {
    journey.outputs[word] = [...(journey.outputs[word] ?? []), output];
    return reply(`Finished ${word}.`);
  };
  switch (called) {
    case "tool_search":
      if (script.tool === "tool_search") return finish();
      if (offeredToolNames(body).includes(script.tool)) return callTool();
      return openRouterToolCall(
        "request_permission",
        { capabilityIds: script.ask, entityTypeReads: script.reads ?? [] },
        `call_${id}`,
      );
    case "request_permission":
      expect(output).toContain("Allow prompt");
      return reply("I asked for permission.");
    case script.tool:
      if (output.includes("Allow prompt"))
        return reply("I asked for permission.");
      return finish();
    default:
      throw new Error(`Unexpected tool ${called} for ${word}`);
  }
}
