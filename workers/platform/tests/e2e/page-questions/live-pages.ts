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

const NOT_SEEN =
  /\b(?:do not|don['’]t|cannot|can['’]t|could not|couldn['’]t|unable to) (?:\w+ly )?(?:see|find|access|read|determine|confirm|verify|tell)\b|\bdata (?:is|was) unavailable\b|見えません|見当たりません|見つかりません|確認できません|判断できません|わかりません/iu;

type Asked = Readonly<{
  id: string;
  page: PortalPage;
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
