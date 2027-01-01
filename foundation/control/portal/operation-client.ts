import type {
  OperationWords,
  PendingOperation,
} from "@kiji-kinetics/control-api";
import {
  isDecisionLevel,
  parseWords,
} from "@kiji-kinetics/control-api/portal/operation-decisions";
import { isRecord } from "@kiji-kinetics/std";
import {
  controlErrorTexts,
  controlMutation,
  controlRefusal,
} from "./control-client";
import { controlPath } from "./control-paths";
import { confirmIdentity } from "./strong-sign-in";

const openKeys = new Map<string, string>();

export async function requestOperation(
  organisationId: string,
  operation: string,
  input: unknown,
  idempotencyKey: string,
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

export type OperationRequestEnd =
  | Readonly<{ kind: "done"; outcome: Readonly<Record<string, unknown>> }>
  | Readonly<{ kind: "asked" }>;

export async function requestOperationOrAsk(
  organisationId: string,
  operation: string,
  input: unknown,
  idempotencyKey: string,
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
    if (refusal !== null && refusal.status < 500) openKeys.delete(change);
    throw error;
  }
  openKeys.delete(change);
  if (isRecord(answer) && isRecord(answer.outcome))
    return { kind: "done", outcome: answer.outcome };
  if (!isRecord(answer) || !isRecord(answer.decision))
    throw new Error("The answer of the operation is not valid.");
  const { needsSignIn, decisionId, digest } = answer.decision;
  if (needsSignIn !== true) return { kind: "asked" };
  return {
    kind: "done",
    outcome: await signInAndAllow(organisationId, {
      id: String(decisionId),
      digest: String(digest),
    }),
  };
}

type CardId = Pick<PendingOperation, "id" | "digest">;

async function signInAndAllow(
  organisationId: string,
  card: CardId,
): Promise<Readonly<Record<string, unknown>>> {
  const proof = await confirmIdentity(organisationId, card.id);
  if (proof === null) {
    await sendAnswer(organisationId, card, "refuse", {}).catch(() => undefined);
    throw new Error(controlErrorTexts().signInCancelled);
  }
  const answer = await sendAnswer(organisationId, card, "allow", proof);
  if (isRecord(answer) && isRecord(answer.outcome)) return answer.outcome;
  throw new Error("The answer of the operation is not valid.");
}

function sendAnswer(
  organisationId: string,
  card: CardId,
  answer: "allow" | "refuse",
  proof: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  return sendCardStep(organisationId, card.id, answer, {
    digest: card.digest,
    ...proof,
  });
}

function sendCardStep(
  organisationId: string,
  cardId: string,
  step: "allow" | "refuse" | "undo",
  body: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  return controlMutation(
    controlPath(organisationId, `operation-decisions/${cardId}/${step}`),
    "POST",
    body,
    undefined,
    { kind: "prepared", idempotencyKey: `${cardId}:${step}` },
  );
}

export function operationRefusalWords(error: unknown): OperationWords | null {
  const body = controlRefusal(error)?.body;
  return isRecord(body) && isRecord(body.words) ? parseWords(body.words) : null;
}

export type OperationAnswerEnd = Readonly<{
  ok: boolean;
  words: OperationWords | null;
  undo: boolean;
}>;

export async function answerOperationCard(
  organisationId: string,
  card: Pick<PendingOperation, "id" | "digest" | "level">,
  answer: "allow" | "refuse",
  spoken: boolean,
): Promise<OperationAnswerEnd> {
  const proof =
    answer === "allow" && card.level === 4
      ? await confirmIdentity(organisationId, card.id)
      : spoken
        ? { phrase: true }
        : {};
  if (proof === null) throw new Error(controlErrorTexts().signInCancelled);
  return cardEnd(sendAnswer(organisationId, card, answer, proof));
}

export function undoOperationCard(
  organisationId: string,
  cardId: string,
): Promise<OperationAnswerEnd> {
  return cardEnd(sendCardStep(organisationId, cardId, "undo", {}));
}

async function cardEnd(sent: Promise<unknown>): Promise<OperationAnswerEnd> {
  try {
    const raw = await sent;
    return {
      ok: true,
      words: isRecord(raw) && isRecord(raw.said) ? parseWords(raw.said) : null,
      undo: isRecord(raw) && raw.undo === true,
    };
  } catch (error) {
    const body = controlRefusal(error)?.body;
    if (isRecord(body) && isRecord(body.words))
      return { ok: false, words: parseWords(body.words), undo: false };
    throw error;
  }
}

export type SpokenOperationAnswer =
  | Readonly<{ kind: "not_heard" }>
  | Readonly<{ kind: "said"; words: OperationWords }>
  | Readonly<{
      kind: "asks";
      words: OperationWords;
      card: Pick<PendingOperation, "id" | "digest" | "level" | "expiresAt">;
    }>;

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
