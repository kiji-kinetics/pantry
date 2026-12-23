// The parts that the journeys of the agent's action record share (FND-09):
// the readers of the lines that the model got.
import { isRecord } from "@kiji-kinetics/std";

export type ActionView = Readonly<Record<string, unknown>>;

/** The arguments of `activity_read` with no filter. */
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

/** The first words of the action record in the prompt of a chat step. */
export const RECORD_HEADING = "Your own earlier actions in this chat";

/** The lines of the activity in the read that the model got. */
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

/**
 * The lines of the action record in a model request. The prompt is text
 * inside the JSON of the request, so its quotes are escaped.
 */
export function recordLines(request: string): readonly ActionView[] {
  const plain = request.replaceAll("\\", "");
  const start = plain.indexOf("[{", plain.indexOf(RECORD_HEADING));
  if (start < 0) throw new Error("The request has no action record");
  const end = plain.indexOf("}]", start);
  const lines: unknown = JSON.parse(plain.slice(start, end + 2));
  if (!Array.isArray(lines)) throw new Error("The action record is no list");
  return lines.filter(isRecord);
}
