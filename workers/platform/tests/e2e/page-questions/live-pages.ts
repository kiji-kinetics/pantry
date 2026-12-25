// A person asks about a page while another page is on the screen, and the real
// model answers. Each question has a chat of its own. The owner allows what the
// agent asks for, as the Portal prompt does, and the journey notes it.
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { PORTAL_OPEN_PAGES, type PortalPage } from "@kiji-kinetics/control-api";

import {
  fourAtATime,
  LiveChats,
  liveUse,
  selected,
} from "../live-chat-support";
import type { MemoryFixture } from "../memory-support";
import { plainText, type PageQuestion, type QuestionsOfPages } from "./facts";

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

type PageAnswer = Readonly<
  {
    id: string;
    page: PortalPage;
    from: PortalPage;
    question: string;
    answer: string;
    /** The facts of the page that the answer does not hold. */
    missing: readonly string[];
    saysNotSeen: boolean;
    allowed: readonly string[];
    seconds: number;
  } & ReturnType<typeof liveUse>
>;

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
  const chats = new LiveChats(fixture);
  const given: PageAnswer[] = [];
  await fourAtATime(
    selected([...all(questions)], env.TEST_PAGE_QUESTIONS),
    async ({ id, page, from, question }) => {
      const turn = await chats.ask({ id, text: question.question, from });
      const text = plainText(turn.answer);
      given.push({
        id,
        page,
        from,
        question: question.question,
        answer: turn.answer,
        missing: question.facts
          .filter((fact) => !fact.test(text))
          .map(({ source }) => source),
        saysNotSeen: NOT_SEEN.test(text),
        allowed: turn.allowed,
        seconds: turn.seconds,
        ...liveUse(turn.calls),
      });
      await keep(shop, given);
    },
  );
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

function* all(questions: QuestionsOfPages): Generator<Asked> {
  for (const [at, page] of PORTAL_OPEN_PAGES.entries())
    for (const [index, question] of (questions[page] ?? []).entries()) {
      // Another page for each question: 5, 12 or 19 further in the menu.
      const from =
        PORTAL_OPEN_PAGES[(at + 5 + index * 7) % PORTAL_OPEN_PAGES.length];
      if (from === undefined) throw new Error("No page on the screen");
      yield { id: `${page}.${String(index + 1)}`, page, from, question };
    }
}

async function keep(shop: string, given: readonly PageAnswer[]): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/plan-200/page-questions-${shop}.json`,
    { method: "PUT", body: JSON.stringify(given) },
  );
  expect(written.status).toBe(200);
}
