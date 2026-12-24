import { isRecord } from "@kiji-kinetics/std";
import { controlQuery } from "./control-client";
import { organisationRecordPath } from "./control-paths";

/**
 * One read of FND-12 for a page: the same question and the same answer as the
 * agent gets. `parse` checks the view of the read.
 */
export async function readOnPage<View>(
  organisationId: string,
  question: Readonly<{ id: string; input: Readonly<Record<string, unknown>> }>,
  parse: (view: unknown) => View,
  signal?: AbortSignal,
): Promise<View> {
  const raw = await controlQuery(
    `${organisationRecordPath(organisationId)}/reads/${question.id}`,
    question.input,
    signal,
  );
  return parse(isRecord(raw) ? raw.view : null);
}
