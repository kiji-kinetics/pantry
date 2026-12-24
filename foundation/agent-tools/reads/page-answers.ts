import type { PortalHomePage } from "@kiji-kinetics/control-api";
import {
  readsAt,
  type PageContent,
  type PagePlace,
} from "@kiji-kinetics/operations/page-content";
import type { Read } from "@kiji-kinetics/operations/read";
import { readToolName } from "./reads";

/** The answer of one read of a page: its view, or why it was not read. */
export type PageReadAnswer =
  Readonly<{ view: unknown }> | Readonly<{ notRead: string }>;

type ReadToolOfPage = Readonly<{ tool: string; shows: string }>;

/**
 * What a page shows at one place, for a model: the answer of each read of the
 * page, and the tools of its reads that need an input of their own. A read
 * that the person may not see says so in words, and the others still answer.
 */
export async function pageAnswers<Bindings>(
  content: Pick<PageContent<Bindings, string>, "reads">,
  page: PortalHomePage,
  place: PagePlace,
  answer: (read: Read<Bindings>, input: unknown) => Promise<PageReadAnswer>,
): Promise<
  Readonly<{
    answers: readonly (ReadToolOfPage & PageReadAnswer)[];
    more: readonly ReadToolOfPage[];
  }>
> {
  const answers: (ReadToolOfPage & PageReadAnswer)[] = [];
  // One read can stand for two tabs, so each name comes once.
  const more = new Map<string, ReadToolOfPage>();
  // One after the other: each record moves the label of the turn.
  for (const { read, input } of readsAt(content, page, place, Date.now())) {
    const shown = { tool: readToolName(read.id), shows: read.title.en };
    if (input === null) more.set(shown.tool, shown);
    else answers.push({ ...shown, ...(await answer(read, input)) });
  }
  for (const { tool } of answers) more.delete(tool);
  return { answers, more: [...more.values()] };
}
