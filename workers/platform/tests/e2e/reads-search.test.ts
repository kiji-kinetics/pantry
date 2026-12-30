import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { rankTools } from "@kiji-kinetics/agent-tools/catalog/tool-search";

import { TOOLS } from "../../src/agent-tools/registry";
import { READS } from "../../src/reads";
import { ACTIVITY_QUESTIONS, READ_QUESTIONS } from "./read-questions/index";
import { STATEMENTS } from "./read-questions/statements";

const ANSWERED = 8;

it("finds each read from three plain questions in English and three in Japanese", async (): Promise<void> => {
  const tools = TOOLS.map((tool) => ({
    name: String(tool.name),
    description: tool.description,
    search: [tool.search, tool.words]
      .flatMap((words) => (words === undefined ? [] : Object.values(words)))
      .join(" "),
  }));
  const sets = [
    { id: "activity.read", questions: ACTIVITY_QUESTIONS },
    ...READS.map(({ id }) => ({ id, questions: READ_QUESTIONS[id] })),
  ];
  const asked = sets.flatMap(({ id, questions }) =>
    (["en", "ja"] as const).flatMap((language) =>
      questions[language].map((question) => {
        const names = rankTools(question, tools, tools.length).map(
          ({ name }) => name,
        );
        const place = names.indexOf(id.replace(".", "_")) + 1;
        return { id, language, question, place, before: names.slice(0, 3) };
      }),
    ),
  );
  const lost = asked.filter(({ place }) => place === 0 || place > ANSWERED);
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-200/reads-search.json",
    {
      method: "PUT",
      body: JSON.stringify({
        reads: READS.length,
        tools: tools.length,
        questions: asked.length,
        first: asked.filter(({ place }) => place === 1).length,
        firstThree: asked.filter(({ place }) => place > 0 && place <= 3).length,
        lost,
        asked,
      }),
    },
  );
  expect(written.status).toBe(200);
  expect(lost).toEqual([]);
});

it("finds the step that records what staff say happened, from the statement in English and in Japanese", async (): Promise<void> => {
  const tools = TOOLS.map((tool) => ({
    name: String(tool.name),
    description: tool.description,
    search: [tool.search, tool.words]
      .flatMap((words) => (words === undefined ? [] : Object.values(words)))
      .join(" "),
  }));
  const said = Object.entries(STATEMENTS).flatMap(([tool, statements]) =>
    (["en", "ja"] as const).flatMap((language) =>
      statements[language].map((statement) => {
        const names = rankTools(statement, tools, tools.length).map(
          ({ name }) => name,
        );
        return {
          tool,
          language,
          statement,
          place: names.indexOf(tool) + 1,
          before: names.slice(0, 3),
        };
      }),
    ),
  );
  const lost = said.filter(({ place }) => place === 0 || place > ANSWERED);
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/plan-200/statements-search.json",
    {
      method: "PUT",
      body: JSON.stringify({
        statements: said.length,
        first: said.filter(({ place }) => place === 1).length,
        lost,
        said,
      }),
    },
  );
  expect(written.status).toBe(200);
  expect(lost).toEqual([]);
});
