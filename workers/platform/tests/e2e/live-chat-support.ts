// One Portal chat for each request, with the real model. A person asks while
// a page is on their screen. The owner allows what the agent asks for, as the
// Portal prompt does, and the journey notes each call of the model.
import { http, type HttpResponseResolver } from "msw";
import { expect } from "vitest";
import {
  newConversationId,
  type ConversationId,
  type PortalPage,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  currentRequest,
  pausedRequest,
  resumeChat,
  sendMessage,
} from "./chat-permission-support";
import {
  askLiveModel,
  OPENROUTER_CHAT,
  type LiveModelCall,
} from "./live-model-support";
import {
  createConversation,
  storedConversation,
  workKind,
  type Member,
  type MemoryFixture,
} from "./memory-support";
import { network } from "./network";
import { allowAsPortal } from "./permission-request-support";
import { pageOnScreen } from "./read-journey-support";

/** The most Allow prompts of one request. */
const MOST_PROMPTS = 6;
/** The time that a person waits before they ask again after a provider fault. */
const PROVIDER_PAUSE_MS = 15_000;

export type LiveRequest = Readonly<{
  /** The name of the request in the artifact, such as `orders.2`. */
  id: string;
  /** What the person writes. Each text of a run is different. */
  text: string;
  /** The page on the screen of the person. */
  from: PortalPage;
  /**
   * The person who asks. The owner allows what the agent asks for in a chat of
   * the owner. Another person gets no Allow: their chat then rests on the
   * request, as it does until an owner or an admin answers it.
   */
  person?: Member;
}>;

export type LiveTurn = Readonly<{
  conversationId: ConversationId;
  /** The last answer of the chat, or why its turn failed. */
  answer: string;
  /** True when the last answer is a question to the person. */
  asksBack: boolean;
  /**
   * How the chat rests: `ready`, `failed` or `awaiting_permission`.
   * `refused`: the chat did not take the message of this person.
   */
  rest: string;
  /** What the owner allowed. */
  allowed: readonly string[];
  calls: readonly LiveModelCall[];
  /**
   * The status of each model request that the provider refused, such as 429
   * for its rate limit. Pantry then ends the turn and tells the person to try
   * again, and the journey asks one more time.
   */
  providerFaults: readonly number[];
  seconds: number;
}>;

/** What the calls of one request add up to. */
export function liveUse(calls: readonly LiveModelCall[]) {
  return {
    called: calls.flatMap(({ called }) => called),
    modelCalls: calls.length,
    tokens: {
      input: sum(calls.map(({ tokens }) => tokens.input)),
      cached: sum(calls.map(({ tokens }) => tokens.cached)),
      output: sum(calls.map(({ tokens }) => tokens.output)),
    },
    costUsd: sum(calls.map(({ costUsd }) => costUsd)),
  };
}

export class LiveChats {
  readonly #fixture: MemoryFixture;
  readonly #calls = new Map<string, LiveModelCall[]>();
  readonly #faults = new Map<string, number[]>();
  readonly #turns = new Turns();
  /** What OpenRouter said when it refused a request. The run then ends. */
  #refused: string | null = null;

  constructor(fixture: MemoryFixture) {
    this.#fixture = fixture;
    network.use(http.post(OPENROUTER_CHAT, this.#forward.bind(this)));
  }

  async ask(request: LiveRequest): Promise<LiveTurn> {
    const calls: LiveModelCall[] = [];
    const providerFaults: number[] = [];
    this.#calls.set(request.text, calls);
    this.#faults.set(request.text, providerFaults);
    let turn = await this.#once(request);
    if (turn.rest === "failed" && providerFaults.length > 0) {
      await scheduler.wait(PROVIDER_PAUSE_MS);
      turn = await this.#once(request);
    }
    return { ...turn, calls, providerFaults };
  }

  /** One chat for the request, to its rest. */
  async #once({
    id,
    text,
    from,
    person,
  }: LiveRequest): Promise<Omit<LiveTurn, "calls" | "providerFaults">> {
    const { author: owner, paths, route } = this.#fixture;
    const asker = person ?? owner;
    await this.#turns.start();
    const started = Date.now();
    const conversationId = newConversationId();
    await createConversation(asker, conversationId, route);
    const taken = await sendMessage(
      asker,
      paths.chat,
      conversationId,
      route.model,
      text,
      `live_${id.replace(/\W/gu, "_")}`,
      pageOnScreen(from, null, `browser-${id}`),
    );
    // The chat is not for each role. The owner always has it.
    if (taken.status !== 200 && asker !== owner) {
      this.#turns.end();
      return {
        conversationId,
        answer: `The chat refused the message: ${await taken.text()}`,
        asksBack: false,
        rest: "refused",
        allowed: [],
        seconds: 0,
      };
    }
    expect(taken.status, await taken.clone().text()).toBe(200);
    const allowed = await this.#allowUntilDone(
      asker,
      conversationId,
      asker === owner,
    );
    this.#turns.end();
    if (this.#refused !== null) throw new Error(this.#refused);
    const conversation = (await storedConversation(asker, conversationId))
      ?.conversation;
    const work = conversation?.work;
    const last = conversation?.timeline.findLast(
      (event) => event.kind === "assistant",
    );
    const question = last?.kind === "assistant" ? last.question : undefined;
    return {
      conversationId,
      answer:
        work?.kind === "failed"
          ? `The turn failed: ${work.error}`
          : last?.kind !== "assistant"
            ? ""
            : last.text !== "" || question === undefined
              ? last.text
              : JSON.stringify(question),
      asksBack: question !== undefined,
      rest: work?.kind ?? "",
      allowed,
      seconds: Math.round((Date.now() - started) / 1_000),
    };
  }

  /**
   * Waits until the chat rests. With `allow`, the owner allows each request
   * of the agent. Gives the names of what the owner allowed.
   */
  async #allowUntilDone(
    asker: Member,
    conversationId: ConversationId,
    allow: boolean,
  ): Promise<readonly string[]> {
    const { author: owner, organisationId, paths } = this.#fixture;
    const allowed: string[] = [];
    let previous: string | null = null;
    for (let prompts = 0; prompts <= MOST_PROMPTS; prompts += 1) {
      let kind = "";
      await expect
        .poll(
          async () => (kind = (await workKind(asker, conversationId)) ?? ""),
          { timeout: 240_000, interval: 1_000 },
        )
        .toMatch(/^(awaiting_permission|ready|failed)$/u);
      if (kind !== "awaiting_permission" || !allow) return allowed;
      const pause = await pausedRequest(
        asker,
        paths.chat,
        conversationId,
        previous,
      );
      previous = pause.id;
      allowed.push(...namesOf(pause.permission));
      // An Allow changes the access policy, and that ends each turn that runs
      // under the old one. The owner clicks when no other chat runs.
      await this.#turns.alone(async () => {
        const decided = await allowAsPortal(
          organisationId,
          owner.session,
          pause.id,
        );
        expect(decided.status, await decided.clone().text()).toBe(200);
      });
      const resumed = await resumeChat(
        asker,
        paths.chat,
        conversationId,
        pause.id,
      );
      expect(resumed.status, JSON.stringify(resumed.body)).toBe(200);
    }
    return allowed;
  }

  async #forward({
    request,
  }: Parameters<HttpResponseResolver>[0]): Promise<Response> {
    const { body, response, call, refused } = await askLiveModel(request);
    if (refused !== null) this.#refused = refused;
    const asked: unknown = JSON.parse(body);
    const current = isRecord(asked) ? currentRequest(asked) : "";
    for (const text of this.#calls.keys()) {
      if (!current.includes(JSON.stringify(text).slice(1, -1))) continue;
      if (call === null) this.#faults.get(text)?.push(response.status);
      else this.#calls.get(text)?.push(call);
    }
    return response;
  }
}

/** The chats that run now. */
class Turns {
  #running = 0;
  #gate: Promise<unknown> = Promise.resolve();

  async start(): Promise<void> {
    for (let gate: unknown = null; gate !== this.#gate;) {
      gate = this.#gate;
      await gate;
    }
    this.#running += 1;
  }

  end(): void {
    this.#running -= 1;
  }

  /** The chat of the caller waits. `work` runs when no other chat runs. */
  async alone(work: () => Promise<void>): Promise<void> {
    this.end();
    const turn = this.#gate.then(async () => {
      while (this.#running > 0) await scheduler.wait(200);
      await work();
      this.#running += 1;
    });
    this.#gate = turn.catch(() => null);
    await turn;
  }
}

function namesOf(permission: Record<string, unknown>): readonly string[] {
  if (!Array.isArray(permission.items)) return [JSON.stringify(permission)];
  return permission.items.flatMap((item: unknown) =>
    isRecord(item) && typeof item.itemId === "string" ? [item.itemId] : [],
  );
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** The requests of a run: all, or those that a list of names selects. */
export function selected<Item extends Readonly<{ id: string }>>(
  items: readonly Item[],
  names: string,
): readonly Item[] {
  const chosen = names.split(",").filter(Boolean);
  return chosen.length === 0
    ? items
    : items.filter(
        ({ id }) => chosen.includes(id) || chosen.includes(groupOf(id)),
      );
}

/** `orders` of `orders.2`. */
function groupOf(id: string): string {
  return id.slice(0, id.lastIndexOf("."));
}

/** Runs the work of each item, four at the same time, in the order given. */
export async function fourAtATime<Item>(
  items: readonly Item[],
  work: (item: Item) => Promise<void>,
): Promise<void> {
  const waiting = [...items];
  const person = async (): Promise<void> => {
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift())
      await work(next);
  };
  await Promise.all(Array.from({ length: 4 }, person));
}
