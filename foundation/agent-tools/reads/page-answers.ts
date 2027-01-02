import type { PortalHomePage } from "@kiji-kinetics/control-api";
import {
  readsAt,
  type PageContent,
  type PagePlace,
} from "@kiji-kinetics/operations/page-content";
import type { Read } from "@kiji-kinetics/operations/read";
import { readToolName } from "./reads";

export type PageReadAnswer =
  Readonly<{ about?: string; view: unknown }> | Readonly<{ notRead: string }>;

type ReadToolOfPage = Readonly<{ tool: string; shows: string }>;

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
  const more = new Map<string, ReadToolOfPage>();
  for (const { read, input } of readsAt(content, page, place, Date.now())) {
    const shown = { tool: readToolName(read.id), shows: read.title.en };
    if (input === null) more.set(shown.tool, shown);
    else answers.push({ ...shown, ...(await answer(read, input)) });
  }
  for (const { tool } of answers) more.delete(tool);
  return { answers, more: [...more.values()] };
}
