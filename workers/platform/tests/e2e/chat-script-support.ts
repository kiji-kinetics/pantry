// A Portal chat whose model answers from a script: for each message, one tool
// that the agent finds, asks for if its catalogue lacks it, and calls. The
// message GETREADY asks for the commerce context.
import type { HttpResponseResolver } from "msw";
import { expect } from "vitest";
import type { ConversationId } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { finished, messageWord, startChat } from "./chat-journey-support";
import {
  lastCalledTool,
  pausedRequest,
  resumeChat,
} from "./chat-permission-support";
import type { Member, MemoryFixture } from "./memory-support";
import { allowAsPortal } from "./permission-request-support";
import { approvalFollowUpInput } from "./pi-sdk-effect-support";
import {
  offeredToolNames,
  openRouterText,
  openRouterToolCall,
  requireLastToolOutput,
} from "./slack-journey-support";

/** What the model does for one chat message, found by a word in the message. */
export type ChatScript = Readonly<{
  tool: string;
  args: Record<string, unknown>;
  /** What the agent asks for when the tool is not in its catalogue. */
  ask?: Readonly<{
    capabilityIds: readonly string[];
    entityTypeReads: readonly string[];
  }>;
}>;

export type ScriptedChat = {
  /** The output of each message's tool, by the message's word. */
  readonly outputs: Record<string, string>;
  modelRequests: number;
  /** The input of each turn that told the agent the end of its card. */
  readonly followUps?: string[];
};

/**
 * One chat message that pauses on a request. The owner allows it in place, and
 * the same step runs again.
 */
export async function chatThrough(
  fixture: MemoryFixture,
  person: Member,
  word: string,
  action?: string,
): Promise<ConversationId> {
  const conversationId = await startChat(fixture, person, word);
  const pause = await pausedRequest(person, fixture.paths.chat, conversationId);
  if (action !== undefined) expect(pause.permission).toMatchObject({ action });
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
  await finished(person, conversationId);
  return conversationId;
}

/** The model's answer to one request, from the script of the message's word. */
export async function replyToModel(
  journey: ScriptedChat,
  scripts: Readonly<Record<string, ChatScript>>,
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  journey.modelRequests += 1;
  const id = `script_${String(journey.modelRequests)}`;
  const reply = (text: string): Response =>
    openRouterText(JSON.stringify({ kind: "reply", text }), id);
  const followUp = approvalFollowUpInput(body);
  if (followUp !== null) {
    journey.followUps?.push(followUp);
    return reply("I read the end of the card.");
  }
  const called = lastCalledTool(body);
  const word = messageWord(body, ["GETREADY", ...Object.keys(scripts)]);
  if (word === "GETREADY")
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
  const script = scripts[word];
  if (script === undefined) throw new Error(`No script for ${word}`);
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
  switch (called) {
    case "tool_search":
      if (offeredToolNames(body).includes(script.tool)) return callTool();
      if (script.ask === undefined)
        throw new Error(`${word} found no ${script.tool}: ${output}`);
      return openRouterToolCall("request_permission", script.ask, `call_${id}`);
    case "request_permission":
      expect(output).toContain("Allow prompt");
      return reply("I asked for permission.");
    case script.tool: {
      if (output.includes("Allow prompt")) {
        expect(output).not.toContain("access controls");
        return reply("I asked for permission.");
      }
      journey.outputs[word] = output;
      return reply(`Finished ${word}.`);
    }
    default:
      throw new Error(`Unexpected tool ${called} for ${word}`);
  }
}
