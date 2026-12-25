import {
  pageAnswers,
  type PageReadAnswer,
} from "@kiji-kinetics/agent-tools/reads/page-answers";
import {
  PAGE_READ_TOOL_NAME,
  pagePlaceFields,
} from "@kiji-kinetics/agent-tools/reads/page-read";
import {
  readToolDescription,
  readToolName,
} from "@kiji-kinetics/agent-tools/reads/reads";
import {
  PORTAL_PAGE_LABELS,
  type PortalHomePage,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { PageContents } from "@kiji-kinetics/operations/page-content";
import {
  oneOf,
  runRead,
  type Read,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { readRefusal } from "@kiji-kinetics/operations/read-refusal";
import type { ReadRegistry } from "@kiji-kinetics/operations/read-registry";
import type { Language } from "@kiji-kinetics/std/language";
import { roleReaches } from "@kiji-kinetics/tenancy/data/control-plane";
import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";

/**
 * The tools that an outside app gets (MCP-01). Each one is a read that the
 * pages and Sous Chef use too. A read is here when its definition says that it
 * may leave Pantry, and the gate checks the same word at each call.
 */
export type OutsideAppTool = Readonly<{
  name: string;
  title: Read["title"];
  description: string;
  input: TSchema;
  /** A member with this role or a higher one sees the tool. */
  role: Read["role"];
  run: (reader: ReadContext<Env>, input: unknown) => Promise<PageReadAnswer>;
}>;

/** The name of `page_read` for a person. */
export const PAGE_TOOL_TITLE = {
  en: "Pages of Pantry",
  ja: "Pantryのページ",
} as const satisfies Read["title"];

const CLOSED =
  "This content does not leave Kiji Pantry. Nothing was read. Tell the person to open it in Kiji Pantry.";

async function answerOf(
  read: Read<Env>,
  reader: ReadContext<Env>,
  input: unknown,
): Promise<PageReadAnswer> {
  const answer = await runRead(read, input, {
    context: reader,
    flow: "outside_app",
  });
  return answer.kind === "found"
    ? { view: answer.view }
    : { notRead: readRefusal(read, answer, CLOSED) };
}

export function outsideAppTools(
  registry: ReadRegistry<Env>,
  pages: PageContents<Env>,
): readonly OutsideAppTool[] {
  return [
    pageTool(pages),
    ...registry.list
      .filter(({ mayLeave }) => mayLeave)
      .map((read): OutsideAppTool => ({
        name: readToolName(read.id),
        title: read.title,
        description: readToolDescription(read),
        input: read.input,
        role: read.role,
        run: (reader, input) => answerOf(read, reader, input),
      })),
  ];
}

/** The tools of a member with this role. */
export function toolsOfRole(
  tools: readonly OutsideAppTool[],
  role: Read["role"],
): readonly OutsideAppTool[] {
  return tools.filter((tool) => roleReaches(role, tool.role));
}

/** What a role reads, by name. `page_read` gives only these, so it stays out. */
export function readNamesOfRole(
  tools: readonly OutsideAppTool[],
  role: Read["role"],
  language: Language,
): readonly string[] {
  return toolsOfRole(tools, role)
    .filter(({ name }) => name !== PAGE_READ_TOOL_NAME)
    .map(({ title }) => title[language]);
}

function pageTool(pages: PageContents<Env>): OutsideAppTool {
  // A page with nothing that may leave is no choice of the tool.
  const open = (Object.keys(pages) as PortalHomePage[]).filter((page) =>
    pages[page].reads.some(({ read }) => read.mayLeave),
  );
  const input = Type.Object(
    { page: oneOf(open), ...pagePlaceFields },
    { additionalProperties: false },
  );
  return {
    name: PAGE_READ_TOOL_NAME,
    title: PAGE_TOOL_TITLE,
    description:
      "Read what one page of Kiji Pantry shows to the person who asks: overview is the Today page, with the sales, the payouts, the bake plan and the roster of today. " +
      "record, tab and filter are null when there is none. answers holds the content of the page, and notRead says why one of them is missing. tools names the tools that read more of the page with an input of your own. " +
      "leftOut says that the page shows more in Kiji Pantry: tell the person, and do not guess what it is. It reads only.",
    input,
    role: "viewer",
    run: async (reader, value) => {
      if (!Value.Check(input, value))
        return {
          notRead:
            "The input has a wrong shape: give page, record, tab and filter. Nothing was read. Correct the input and call the tool again.",
        };
      const { page, ...place } = value as Static<typeof input>;
      const { reads, tools } = pages[page];
      const mayLeave = reads.filter(({ read }) => read.mayLeave);
      const { answers, more } = await pageAnswers(
        { reads: mayLeave },
        page,
        place,
        (read, readInput) => answerOf(read, reader, readInput),
      );
      return {
        view: {
          page,
          title: PORTAL_PAGE_LABELS[page],
          ...place,
          answers,
          tools: more,
          leftOut:
            mayLeave.length < reads.length || tools.length > 0
              ? "The page shows more in Kiji Pantry. That content is not available in this app."
              : null,
        },
      };
    },
  };
}
