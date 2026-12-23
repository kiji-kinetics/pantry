// The parts that the journeys of the agent's action record share (FND-09):
// a model that answers from a queue of steps, and the readers of what the
// model got.
import type { HttpResponseResolver } from "msw";
import { isRecord } from "@kiji-kinetics/std";

/** One answer of the scripted model, from the request that it got. */
export type Step = (body: Record<string, unknown>) => Response;
export type ActionView = Readonly<Record<string, unknown>>;

/** The arguments of `activity_read` with no filter. */
export const NO_FILTER = {
  scope: null,
  status: null,
  id: null,
  subjectType: null,
  subjectId: null,
  since: null,
  until: null,
  limit: null,
};

/** The first words of the action record in the prompt of a chat step. */
export const RECORD_HEADING = "Your own earlier actions in this chat";

export async function nextStep(
  steps: Step[],
  requests: string[],
  { request }: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  requests.push(JSON.stringify(body));
  const step = steps.shift();
  if (step === undefined) throw new Error("Unexpected model request");
  return step(body);
}

/** The text of the latest tool message that the model got. */
export function lastToolText(body: Record<string, unknown>): string {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message: unknown = messages[index];
    if (!isRecord(message) || message.role !== "tool") continue;
    if (typeof message.content === "string") return message.content;
    if (Array.isArray(message.content))
      return message.content
        .map((part: unknown) =>
          isRecord(part) && typeof part.text === "string" ? part.text : "",
        )
        .join("");
  }
  throw new Error("No tool message");
}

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
