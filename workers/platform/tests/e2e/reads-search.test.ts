// An agent finds each read with the words of a person (FND-12). A turn does
// not carry the reads in its first request, so the search is the only way to
// one. For each read, three plain questions in English and three in Japanese
// go through the search over the whole tool list, and the read must be in the
// answer that the agent gets. The artifact has the place of each one.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { rankTools } from "@kiji-kinetics/agent-tools/catalog/tool-search";

import { TOOLS } from "../../src/agent-tools/registry";
import { READS } from "../../src/reads";
import { ACTIVITY_QUESTIONS, READ_QUESTIONS } from "./read-questions/index";

/** The matches that `tool_search` gives when the agent names no limit. */
const ANSWERED = 8;

it("finds each read from three plain questions in English and three in Japanese", async (): Promise<void> => {
  const tools = TOOLS.map((tool) => ({
    name: String(tool.name),
    description: tool.description,
    search:
      tool.search === undefined ? null : Object.values(tool.search).join(" "),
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
