import type {
  OperationWords,
  PendingOperation,
} from "@kiji-kinetics/control-api";
import {
  isDecisionLevel,
  parseWords,
} from "@kiji-kinetics/control-api/portal/operation-decisions";
import { isRecord } from "@kiji-kinetics/std";
import { controlMutation, controlRefusal } from "./control-client";
import { controlPath } from "./control-paths";

/**
 * The key of each change whose outcome this page does not know. The person
 * presses again after such an answer, and the same change then has its first
 * key, so the server makes no second change.
 */
const openKeys = new Map<string, string>();

/**
 * Runs one operation for the person on the page (FND-12). Every change of a
 * page that is an operation goes through this function: the operation checks
 * the input, the role and a repeated key. It returns the facts after the
 * change. A refusal is the error of `controlMutation`, with the code of the
 * operation.
 */
export async function requestOperation(
  organisationId: string,
  operation: string,
  input: unknown,
  idempotencyKey: string,
  /** Ends the wait. The outcome is then not known, so the key stays. */
  signal?: AbortSignal,
): Promise<Readonly<Record<string, unknown>>> {
  const end = await requestOperationOrAsk(
    organisationId,
    operation,
    input,
    idempotencyKey,
    signal,
  );
  if (end.kind !== "done")
    throw new Error("The answer of the operation is not valid.");
  return end.outcome;
}

/** How a request of a page ended. */
export type OperationRequestEnd =
  | Readonly<{ kind: "done"; outcome: Readonly<Record<string, unknown>> }>
  /**
   * The role of the person may ask for the step and may not decide it: a
   * card waits now for a person with the role that decides. Nothing changed.
   */
  | Readonly<{ kind: "asked" }>;

/**
 * Runs one operation that has a decide role (FND-12). The press of a person
 * with that role is the decision, and the answer is the outcome. The press of
 * a person below it asks: the answer is `asked`, and each person with the
 * role gets the card.
 */
export async function requestOperationOrAsk(
  organisationId: string,
  operation: string,
  input: unknown,
  idempotencyKey: string,
  /** Ends the wait. The outcome is then not known, so the key stays. */
  signal?: AbortSignal,
): Promise<OperationRequestEnd> {
  const change = JSON.stringify([organisationId, operation, input]);
  const key = openKeys.get(change) ?? idempotencyKey;
  openKeys.set(change, key);
  let answer: unknown;
  try {
    answer = await controlMutation(
      controlPath(organisationId, `operations/${operation}`),
      "POST",
      { input },
      undefined,
      { kind: "prepared", idempotencyKey: key },
      signal,
    );
  } catch (error) {
    const refusal = controlRefusal(error);
    // A refusal is certain: nothing changed.
    if (refusal !== null && refusal.status < 500) openKeys.delete(change);
    throw error;
  }
  openKeys.delete(change);
  if (isRecord(answer) && isRecord(answer.outcome))
    return { kind: "done", outcome: answer.outcome };
  if (isRecord(answer) && isRecord(answer.decision)) return { kind: "asked" };
  throw new Error("The answer of the operation is not valid.");
}

/**
 * The words of an operation that refused the change, in both languages. Null
 * when the answer has none: no answer came, or the gate refused the request.
 */
export function operationRefusalWords(error: unknown): OperationWords | null {
  const body = controlRefusal(error)?.body;
  return isRecord(body) && isRecord(body.words) ? parseWords(body.words) : null;
}

/** The end of an answer, and the sentence that tells it. Null: no sentence. */
export type OperationAnswerEnd = Readonly<{
  ok: boolean;
  words: OperationWords | null;
}>;

/**
 * Sends the answer of the person to one card. The digest names the values
 * that the card showed: the server runs no other values. `spoken` is true
 * when the person confirmed the card with its phrase.
 */
export async function answerOperationCard(
  organisationId: string,
  card: Pick<PendingOperation, "id" | "digest">,
  answer: "allow" | "refuse",
  spoken: boolean,
): Promise<OperationAnswerEnd> {
  try {
    const raw = await controlMutation(
      controlPath(organisationId, `operation-decisions/${card.id}/${answer}`),
      "POST",
      { digest: card.digest, ...(spoken ? { phrase: true } : {}) },
      undefined,
      { kind: "prepared", idempotencyKey: `${card.id}:${answer}` },
    );
    return {
      ok: true,
      words: isRecord(raw) && isRecord(raw.said) ? parseWords(raw.said) : null,
    };
  } catch (error) {
    const body = controlRefusal(error)?.body;
    if (isRecord(body) && isRecord(body.words))
      return { ok: false, words: parseWords(body.words) };
    throw error;
  }
}

/** What Pantry makes of a sentence that a person said. */
export type SpokenOperationAnswer =
  /** No operation has these words: the sentence is a message for the agent. */
  | Readonly<{ kind: "not_heard" }>
  | Readonly<{ kind: "said"; words: OperationWords }>
  /** The step waits for a phrase or a press. */
  | Readonly<{
      kind: "asks";
      words: OperationWords;
      card: Pick<PendingOperation, "id" | "digest" | "level" | "expiresAt">;
    }>;

/** Sends one sentence of voice control. It throws when there are no words to say. */
export async function sendSpokenOperation(
  organisationId: string,
  text: string,
): Promise<SpokenOperationAnswer> {
  const words = (raw: unknown): SpokenOperationAnswer => ({
    kind: "said",
    words: parseWords(raw),
  });
  try {
    const raw = await controlMutation(
      controlPath(organisationId, "spoken-operations"),
      "POST",
      { text },
      undefined,
      {
        kind: "prepared",
        idempotencyKey: `spoken-${crypto.randomUUID()}`,
      },
    );
    if (isRecord(raw) && raw.heard === false) return { kind: "not_heard" };
    if (isRecord(raw) && isRecord(raw.said)) return words(raw.said);
    const decision = isRecord(raw) ? raw.decision : null;
    if (
      !isRecord(raw) ||
      !isRecord(decision) ||
      typeof decision.decisionId !== "string" ||
      typeof decision.digest !== "string" ||
      typeof decision.expiresAt !== "number" ||
      !isDecisionLevel(decision.level)
    )
      throw new Error("The answer of the operation is not valid.");
    return {
      kind: "asks",
      words: parseWords(raw.asked),
      card: {
        id: decision.decisionId,
        digest: decision.digest,
        level: decision.level,
        expiresAt: decision.expiresAt,
      },
    };
  } catch (error) {
    const body = controlRefusal(error)?.body;
    if (isRecord(body) && isRecord(body.words)) return words(body.words);
    throw error;
  }
}
