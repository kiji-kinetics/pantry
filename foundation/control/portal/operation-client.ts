import type {
  OperationWords,
  PendingOperation,
} from "@kiji-kinetics/control-api";
import { parseWords } from "@kiji-kinetics/control-api/portal/operation-decisions";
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
): Promise<Readonly<Record<string, unknown>>> {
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
    );
  } catch (error) {
    const refusal = controlRefusal(error);
    // A refusal is certain: nothing changed.
    if (refusal !== null && refusal.status < 500) openKeys.delete(change);
    throw error;
  }
  openKeys.delete(change);
  if (!isRecord(answer) || !isRecord(answer.outcome))
    throw new Error("The answer of the operation is not valid.");
  return answer.outcome;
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
