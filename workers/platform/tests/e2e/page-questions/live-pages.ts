// A person asks about a page while another page is on the screen, and the real
// model answers. Each question has a chat of its own. The owner allows what the
// agent asks for, as the Portal prompt does, and the journey notes it.
import { env } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect } from "vitest";
import {
  newConversationId,
  PORTAL_OPEN_PAGES,
  type ConversationId,
  type PortalPage,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import {
  answers,
  ask,
  currentRequest,
  pausedRequest,
  resumeChat,
} from "../chat-permission-support";
import {
  askLiveModel,
  OPENROUTER_CHAT,
  type LiveModelCall,
} from "../live-model-support";
import {
  createConversation,
  storedConversation,
  workKind,
  type MemoryFixture,
} from "../memory-support";
import { network } from "../network";
import { allowAsPortal } from "../permission-request-support";
import { pageOnScreen } from "../read-journey-support";
import { plainText, type PageQuestion, type QuestionsOfPages } from "./facts";

/** Four chats run at the same time. */
const CHATS = 4;
/** The most Allow prompts of one question. */
const MOST_PROMPTS = 6;
// The words of an agent that did not get the fact: it cannot see, find, read,
// confirm or tell it, or it calls the data unavailable, as its instructions say.
const NOT_SEEN =
  /\b(?:do not|don['’]t|cannot|can['’]t|could not|couldn['’]t|unable to) (?:\w+ly )?(?:see|find|access|read|determine|confirm|verify|tell)\b|\bdata (?:is|was) unavailable\b|見えません|見当たりません|見つかりません|確認できません|判断できません|わかりません/iu;

type Asked = Readonly<{
  id: string;
  page: PortalPage;
  /** The page on the screen of the person. */
  from: PortalPage;
  question: PageQuestion;
}>;

type PageAnswer = Readonly<{
  id: string;
  page: PortalPage;
  from: PortalPage;
  question: string;
  answer: string;
  /** The facts of the page that the answer does not hold. */
  missing: readonly string[];
  saysNotSeen: boolean;
  allowed: readonly string[];
  called: readonly string[];
  seconds: number;
  modelCalls: number;
  tokens: LiveModelCall["tokens"];
  costUsd: number;
}>;

export type PageAnswers = Readonly<{
  answers: readonly PageAnswer[];
  costUsd: number;
}>;

/**
 * Asks the questions, writes `output/plan-200/page-questions-<shop>.json`
 * after each answer, and gives all answers. TEST_PAGE_QUESTIONS names the
 * questions of a smaller run: `orders` or `orders.2`, with commas.
 */
export async function askAboutPages(
  shop: string,
  fixture: MemoryFixture,
  questions: QuestionsOfPages,
): Promise<PageAnswers> {
  const run = new LivePages(fixture);
  const waiting = [...chosen(questions)];
  const given: PageAnswer[] = [];
  const person = async (): Promise<void> => {
    for (
      let next = waiting.shift();
      next !== undefined;
      next = waiting.shift()
    ) {
      given.push(await run.ask(next));
      await keep(shop, given);
    }
  };
  await Promise.all(Array.from({ length: CHATS }, person));
  return {
    answers: given,
    costUsd: given.reduce((sum, { costUsd }) => sum + costUsd, 0),
  };
}

/**
 * 95 of 100 answers agree with the page, and no answer says that it does not
 * see what the page shows.
 */
export function expectAgreement({ answers: given }: PageAnswers): void {
  const wrong = given.filter(({ missing }) => missing.length > 0);
  const told = wrong.map(
    ({ id, question, answer, missing }) =>
      `${id} ${question}\n  ${answer}\n  missing: ${missing.join(" and ")}`,
  );
  expect(
    wrong.filter(({ saysNotSeen }) => saysNotSeen).map(({ id }) => id),
  ).toEqual([]);
  expect(wrong.length, told.join("\n")).toBeLessThanOrEqual(
    Math.floor(given.length * 0.05),
  );
}

function* chosen(questions: QuestionsOfPages): Generator<Asked> {
  const names = env.TEST_PAGE_QUESTIONS.split(",").filter(Boolean);
  for (const [at, page] of PORTAL_OPEN_PAGES.entries())
    for (const [index, question] of (questions[page] ?? []).entries()) {
      const id = `${page}.${String(index + 1)}`;
      // Another page for each question: 5, 12 or 19 further in the menu.
      const from =
        PORTAL_OPEN_PAGES[(at + 5 + index * 7) % PORTAL_OPEN_PAGES.length];
      if (from === undefined) throw new Error("No page on the screen");
      if (names.length === 0 || names.includes(page) || names.includes(id))
        yield { id, page, from, question };
    }
}

class LivePages {
  readonly #fixture: MemoryFixture;
  readonly #calls = new Map<string, LiveModelCall[]>();
  readonly #turns = new Turns();
  /** What OpenRouter said when it refused a request. The run then ends. */
  #refused: string | null = null;

  constructor(fixture: MemoryFixture) {
    this.#fixture = fixture;
    network.use(http.post(OPENROUTER_CHAT, this.#forward.bind(this)));
  }

  async ask({ id, page, from, question }: Asked): Promise<PageAnswer> {
    const { author: owner, paths, route } = this.#fixture;
    await this.#turns.start();
    const started = Date.now();
    const calls: LiveModelCall[] = [];
    this.#calls.set(question.question, calls);
    const conversationId = newConversationId();
    await createConversation(owner, conversationId, route);
    await ask(
      owner,
      paths.chat,
      conversationId,
      route.model,
      question.question,
      `page_${id.replace(".", "_")}`,
      pageOnScreen(from, null, `browser-${id}`),
    );
    const allowed = await this.#allowUntilDone(conversationId);
    this.#turns.end();
    if (this.#refused !== null) throw new Error(this.#refused);
    const work = (await storedConversation(owner, conversationId))?.conversation
      .work;
    const answer =
      work?.kind === "failed"
        ? `The turn failed: ${work.error}`
        : ((await answers(owner, conversationId)).at(-1) ?? "");
    const text = plainText(answer);
    return {
      id,
      page,
      from,
      question: question.question,
      answer,
      missing: question.facts
        .filter((fact) => !fact.test(text))
        .map(({ source }) => source),
      saysNotSeen: NOT_SEEN.test(text),
      allowed,
      called: calls.flatMap(({ called }) => called),
      seconds: Math.round((Date.now() - started) / 1_000),
      modelCalls: calls.length,
      tokens: {
        input: sum(calls.map(({ tokens }) => tokens.input)),
        cached: sum(calls.map(({ tokens }) => tokens.cached)),
        output: sum(calls.map(({ tokens }) => tokens.output)),
      },
      costUsd: sum(calls.map(({ costUsd }) => costUsd)),
    };
  }

  /** Allows each request of the agent. Gives the names of what was asked. */
  async #allowUntilDone(
    conversationId: ConversationId,
  ): Promise<readonly string[]> {
    const { author: owner, organisationId, paths } = this.#fixture;
    const allowed: string[] = [];
    let previous: string | null = null;
    for (let prompts = 0; prompts <= MOST_PROMPTS; prompts += 1) {
      let kind = "";
      await expect
        .poll(
          async () => (kind = (await workKind(owner, conversationId)) ?? ""),
          { timeout: 240_000, interval: 1_000 },
        )
        .toMatch(/^(awaiting_permission|ready|failed)$/u);
      if (kind !== "awaiting_permission") return allowed;
      const pause = await pausedRequest(
        owner,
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
        owner,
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
    if (call === null) return response;
    const asked: unknown = JSON.parse(body);
    const current = isRecord(asked) ? currentRequest(asked) : "";
    for (const [question, calls] of this.#calls)
      if (current.includes(JSON.stringify(question).slice(1, -1)))
        calls.push(call);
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

async function keep(shop: string, given: readonly PageAnswer[]): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/plan-200/page-questions-${shop}.json`,
    { method: "PUT", body: JSON.stringify(given) },
  );
  expect(written.status).toBe(200);
}
