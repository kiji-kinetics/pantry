import { http, type HttpResponseResolver } from "msw";
import { expect } from "vitest";
import type {
  ConversationId,
  SurfaceObservationV2,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { ask } from "./chat-permission-support";
import { workKind, type Member, type MemoryFixture } from "./memory-support";
import { network } from "./network";
import {
  openRouterText,
  openRouterToolCall,
  openRouterToolCalls,
} from "./slack-journey-support";
import { toolValue } from "./tool-answer-support";

export type Step = (
  body: Record<string, unknown>,
) => Response | Promise<Response>;

type ScriptedStep = readonly [tool: string, args: Record<string, unknown>];

const MODEL_URL = "https://openrouter.ai/api/v1/chat/completions";
const TURN_TIMEOUT = { timeout: 90_000 } as const;

export class ChatSteps {
  readonly requests: string[] = [];
  readonly outputs: string[] = [];
  private readonly queue: Step[] = [];
  private made = 0;

  constructor(
    private readonly format: (text: string) => string = (text) =>
      JSON.stringify({ kind: "reply", text }),
  ) {}

  install(
    wrap: (respond: HttpResponseResolver) => HttpResponseResolver = (respond) =>
      respond,
  ): void {
    network.use(http.post(MODEL_URL, wrap(this.next.bind(this))));
  }

  add(...steps: readonly Step[]): void {
    this.queue.push(...steps);
  }

  left(): number {
    return this.queue.length;
  }

  lastOutput(): string {
    const output = this.outputs.at(-1);
    if (output === undefined) throw new Error("No step read a tool result");
    return output;
  }

  lastValue<Value>(): Value {
    return toolValue<Value>(this.lastOutput());
  }

  find(tools: string): Step {
    return () =>
      openRouterToolCall(
        "tool_search",
        { query: tools, limit: 4 },
        this.id("search"),
      );
  }

  call(tool: string, args: Record<string, unknown>): Step {
    return () => openRouterToolCall(tool, args, this.id(tool));
  }

  callTogether(...calls: readonly [ScriptedStep, ...ScriptedStep[]]): Step {
    const [first, ...others] = calls;
    const scripted = ([name, args]: ScriptedStep) => ({
      name,
      args,
      callId: this.id(name),
    });
    return () =>
      openRouterToolCalls([scripted(first), ...others.map(scripted)]);
  }

  reply(text: string): Step {
    const tell = this.tell(text);
    return (body) => {
      this.outputs.push(lastToolText(body));
      return tell(body);
    };
  }

  tell(text: string): Step {
    return () => openRouterText(this.format(text), this.id("reply"));
  }

  async turn(
    fixture: Pick<MemoryFixture, "paths" | "route">,
    person: Member,
    chat: ConversationId,
    text: string,
    steps: readonly Step[],
    observation?: SurfaceObservationV2,
  ): Promise<string> {
    const first = this.requests.length;
    this.add(...steps);
    await ask(
      person,
      fixture.paths.chat,
      chat,
      fixture.route.model,
      text,
      this.id("message"),
      observation,
    );
    await this.settled(person, chat);
    return this.requests[first] ?? "";
  }

  async settled(person: Member, chat: ConversationId): Promise<void> {
    await expect.poll(() => this.left(), TURN_TIMEOUT).toBe(0);
    await expect
      .poll(workKind.bind(null, person, chat), TURN_TIMEOUT)
      .toMatch(/^(?:ready|failed)$/u);
    expect(await workKind(person, chat)).toBe("ready");
  }

  private async next({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const body: unknown = await request.json();
    if (!isRecord(body)) throw new Error("Invalid model request");
    this.requests.push(JSON.stringify(body));
    const step = this.queue.shift();
    if (step === undefined) throw new Error("Unexpected model request");
    return step(body);
  }

  private id(name: string): string {
    this.made += 1;
    return `${name}_${String(this.made)}`;
  }
}

export function lastToolText(body: Record<string, unknown>): string {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message: unknown = messages[index];
    if (!isRecord(message) || message.role !== "tool") continue;
    if (typeof message.content === "string") return message.content;
    if (Array.isArray(message.content))
      return message.content
        .map((part: unknown) =>
          isRecord(part) && typeof part.text === "string" ? part.text : "",
        )
        .join("");
  }
  throw new Error("No tool message");
}

export function heard(words: string, next: Step): Step {
  return (body) => {
    expect(lastToolText(body)).toContain(words);
    return next(body);
  };
}
