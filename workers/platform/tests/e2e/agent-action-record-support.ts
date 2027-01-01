import { isRecord } from "@kiji-kinetics/std";

import { organisationDatabase } from "./organisation-database";

export type ActionView = Readonly<Record<string, unknown>>;

export const NO_FILTER = {
  scope: null,
  status: null,
  id: null,
  subjectType: null,
  subjectId: null,
  personId: null,
  since: null,
  until: null,
  limit: null,
};

export const RECORD_HEADING = "Your own earlier actions in this chat";

export function linesIn(output: string): readonly ActionView[] {
  const found = findList(parseOrText(output), "lines");
  if (found === null) throw new Error(`No lines in ${output.slice(0, 400)}`);
  return found.filter(isRecord);
}

function findList(value: unknown, key: string): readonly unknown[] | null {
  if (typeof value === "string") {
    const parsed = parseOrText(value);
    return typeof parsed === "string" ? null : findList(parsed, key);
  }
  if (!isRecord(value)) return null;
  if (Array.isArray(value[key])) return value[key];
  for (const nested of Object.values(value)) {
    const found = findList(nested, key);
    if (found !== null) return found;
  }
  return null;
}

function parseOrText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function recordLines(request: string): readonly ActionView[] {
  const plain = request.replaceAll("\\", "");
  const start = plain.indexOf("[{", plain.indexOf(RECORD_HEADING));
  if (start < 0) throw new Error("The request has no action record");
  const end = plain.indexOf("}]", start);
  const lines: unknown = JSON.parse(plain.slice(start, end + 2));
  if (!Array.isArray(lines)) throw new Error("The action record is no list");
  return lines.filter(isRecord);
}

export async function linesBecomeOlder(
  organisationId: string,
  ms: number,
): Promise<void> {
  await organisationDatabase(organisationId)
    .prepare(
      `UPDATE activity SET started_at = started_at - ?1,
              settled_at = settled_at - ?1 WHERE organisation_id = ?2`,
    )
    .bind(ms, organisationId)
    .run();
}
