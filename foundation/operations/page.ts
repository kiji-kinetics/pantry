import { assertNever } from "@kiji-kinetics/std";
import type {
  OperationDecisionView,
  PendingOperation,
} from "@kiji-kinetics/control-api";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
  type MemberReader,
} from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import type {
  PendingDecisionAnswer,
  PendingDecisionProof,
} from "@kiji-kinetics/control/worker/decide-pending-decision";
import type { Env } from "@kiji-kinetics/kernel/env";
import { personReaderKey } from "./activity";
import { answerOperation, mayDecide, operationDecider } from "./answer";
import { listOperationDecisions, type OperationDecision } from "./decisions";
import {
  roleReaches,
  runOperation,
  type AllowAnswer,
  type AllowRefusal,
  type GateAnswer,
  type GateCall,
} from "./gate";
import type {
  Operation,
  OperationMember,
  PersonActor,
  Words,
} from "./operation";
import type { OperationRegistry } from "./registry";
import { matchSpokenOperation, spokenQuestion } from "./spoken";

/**
 * The gate for a person (FND-12). One route runs every operation:
 *
 *   POST …/organisations/:id/operations/:operation   { input }
 */
type OperationControlRoute = Readonly<{
  kind: "operation";
  organisationIdRaw: string;
  operationId: string;
}>;

/** `POST …/organisations/:id/spoken-operations` { text }: a spoken command. */
type SpokenOperationControlRoute = Readonly<{
  kind: "spokenOperation";
  organisationIdRaw: string;
}>;

const SPOKEN_PATH =
  /^\/v1\/control\/organisations\/([^/]+)\/spoken-operations$/u;

export function matchSpokenOperationControlRoute(
  pathname: string,
): SpokenOperationControlRoute | null {
  const match = SPOKEN_PATH.exec(pathname);
  return match?.[1] === undefined
    ? null
    : {
        kind: "spokenOperation",
        organisationIdRaw: decodeURIComponent(match[1]),
      };
}

const OPERATION_PATH =
  /^\/v1\/control\/organisations\/([^/]+)\/operations\/([a-z][a-z_.]{0,99})$/u;

export function matchOperationControlRoute(
  pathname: string,
): OperationControlRoute | null {
  const match = OPERATION_PATH.exec(pathname);
  return match?.[1] === undefined || match[2] === undefined
    ? null
    : {
        kind: "operation",
        organisationIdRaw: decodeURIComponent(match[1]),
        operationId: match[2],
      };
}

export async function handleOperationControlRoute<Bindings extends Env>(
  registry: OperationRegistry<Bindings>,
  request: Request,
  env: Bindings,
  route: OperationControlRoute,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const operation = registry.find(route.operationId);
  if (operation === null) return controlError("operation_not_found", 404);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    operation.authority.role,
    true,
    // A viewer changes nothing of the shop: only a thing of their own.
    operation.authority.role === "viewer" ? "disclose" : "execute",
  );
  if (!authorized.ok) return authorized.response;
  const context = personContext(request, env, authorized);
  if (context === null) return controlError("idempotency_key_invalid", 422);
  const body = await readJsonRecord(request);
  if (!body.ok || !("input" in body.value))
    return controlError("operation_input_invalid", 422);
  const answer = await runForPerson(
    operation,
    body.value.input,
    { kind: "person", member: memberOf(authorized), through: "page" },
    context,
  );
  return operationResponse(operation, answer);
}

const MAX_SENTENCE_CHARS = 500;

/**
 * A sentence of voice control. `heard: false` when no operation has these
 * words: the sentence is then a message for the agent. A press is a decision,
 * and a sentence that a microphone heard is not: a step above level 1 waits
 * for a phrase or a press.
 */
export async function handleSpokenOperationControlRoute<Bindings extends Env>(
  registry: OperationRegistry<Bindings>,
  request: Request,
  env: Bindings,
  route: SpokenOperationControlRoute,
): Promise<Response> {
  if (request.method !== "POST") return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    route.organisationIdRaw,
    "operator",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const context = personContext(request, env, authorized);
  if (context === null) return controlError("idempotency_key_invalid", 422);
  const body = await readJsonRecord(request);
  if (
    !body.ok ||
    typeof body.value.text !== "string" ||
    body.value.text.length > MAX_SENTENCE_CHARS
  )
    return controlError("operation_input_invalid", 422);
  const match = matchSpokenOperation(registry.list, body.value.text);
  const spoken = match?.operation.spoken ?? null;
  if (match === null || spoken === null)
    return controlJson({ ok: true, heard: false });
  const { operation, heard } = match;
  const actor: PersonActor = {
    kind: "person",
    member: memberOf(authorized),
    through: "voice",
  };
  // Before the read: the answer to the words can name a record.
  if (!roleReaches(actor.member.role, operation.authority.role))
    return controlError("organisation_role_insufficient", 403);
  const asked = await spoken.read({ ...context, actor }, heard);
  return operationResponse(
    operation,
    asked.kind === "refused"
      ? asked
      : await runForPerson(operation, asked.input, actor, context),
  );
}

type PersonContext<Bindings> = GateCall<Bindings>["context"];

/** Null when the request has no key for its one change. */
function personContext<Bindings extends Env>(
  request: Request,
  env: Bindings,
  authorized: AuthorizedOrganisationRequest,
): PersonContext<Bindings> | null {
  const key = request.headers.get("idempotency-key");
  if (key === null || !/^[\w:.-]{1,200}$/u.test(key)) return null;
  return {
    env,
    scope: authorized.executionScope,
    key: `${authorized.authenticated.session.userId}:${key}`,
    now: Date.now(),
    guard: (call) => call,
  };
}

function runForPerson<Bindings>(
  operation: Operation<Bindings>,
  value: unknown,
  actor: PersonActor,
  context: PersonContext<Bindings>,
): Promise<GateAnswer> {
  return runOperation({
    operation,
    value,
    actor,
    context,
    readerKey: personReaderKey(actor.member.personId),
    turn: null,
    flow: null,
  });
}

/**
 * The answer of a person to an operation that waits: the `operation` kind of
 * the one decide call (FND-06). The body holds the digest of what the person
 * saw, and `phrase: true` after a spoken phrase. An allow runs the frozen
 * input here, on the server.
 */
export async function decideOperation(
  env: Env,
  proof: PendingDecisionProof,
  call: Readonly<{ id: string; answer: PendingDecisionAnswer }>,
): Promise<Response> {
  const authorized = await authorizeOrganisationRequest(
    proof.request,
    env,
    proof.organisationIdRaw,
    "operator",
    true,
  );
  if (!authorized.ok) return authorized.response;
  const body = await readJsonRecord(proof.request);
  if (!body.ok || typeof body.value.digest !== "string")
    return controlError("operation_decision_invalid", 422);
  const answered = await answerOperation(env, {
    scope: authorized.executionScope,
    organisationId: authorized.organisationId,
    member: memberOf(authorized),
    card: { decisionId: call.id, digest: body.value.digest },
    answer: call.answer,
    factor: body.value.phrase === true ? "phrase" : "card",
    now: Date.now(),
  });
  switch (answered.kind) {
    case "not_found":
      return controlError("operation_decision_not_found", 404);
    case "role":
      return controlError("organisation_role_insufficient", 403);
    case "phrase_refused":
      return controlError("operation_phrase_refused", 409);
    case "denied":
      return controlJson({ ok: true, state: "denied" });
    case "answered":
      return operationResponse(answered.operation, answered.answer);
    default:
      return assertNever(answered);
  }
}

/**
 *   POST …/organisations/:id/operation-decisions/:decision/(allow|refuse)
 *   { digest }
 */
type OperationDecisionControlRoute = Readonly<{
  kind: "operationDecision";
  organisationIdRaw: string;
  decisionId: string;
  answer: PendingDecisionAnswer;
}>;

const DECISION_PATH =
  /^\/v1\/control\/organisations\/([^/]+)\/operation-decisions\/(dec_[0-9a-f]{32})\/(allow|refuse)$/u;

export function matchOperationDecisionControlRoute(
  pathname: string,
): OperationDecisionControlRoute | null {
  const match = DECISION_PATH.exec(pathname);
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return {
    kind: "operationDecision",
    organisationIdRaw: decodeURIComponent(match[1]),
    decisionId: match[2],
    answer: match[3] === "allow" ? "allow" : "refuse",
  };
}

/** The most decisions that one read gives. */
const DECISION_READ_LIMIT = 50;

/** The operations that wait for this reader: a part of the one read (FND-06). */
export async function pendingOperations(
  reader: MemberReader,
): Promise<readonly PendingOperation[]> {
  const { registry } = operationDecider.use();
  const waiting = await listOperationDecisions({
    db: reader.executionScope.database,
    organisationId: reader.organisationId,
    caseId: null,
    now: Date.now(),
    limit: DECISION_READ_LIMIT,
  });
  return waiting.flatMap((decision) => {
    const operation = registry.find(decision.operation);
    return operation === null || !mayDecide(decision, reader.membership)
      ? []
      : [pendingOperation(operation, decision)];
  });
}

/** The operations that the agent asked for in one chat: its cards. */
export async function chatOperations(
  reader: Pick<MemberReader, "executionScope" | "organisationId"> &
    Readonly<{ membership: Pick<OperationMember, "personId" | "role"> }>,
  caseId: string,
): Promise<readonly OperationDecisionView[]> {
  const { registry } = operationDecider.use();
  const decisions = await listOperationDecisions({
    db: reader.executionScope.database,
    organisationId: reader.organisationId,
    caseId,
    now: Date.now(),
    limit: DECISION_READ_LIMIT,
  });
  return decisions.flatMap((decision) => {
    const operation = registry.find(decision.operation);
    if (operation === null) return [];
    const { role } = reader.membership;
    return [
      {
        ...pendingOperation(operation, decision),
        // A chat can have a reader who may not read the record. The card
        // of a send shows content of one account: only its person reads it.
        facts: (
          operation.destination === null
            ? roleReaches(role, operation.authority.readRole)
            : mayDecide(decision, reader.membership)
        )
          ? decision.facts
          : [],
        state: decision.state,
        mayDecide:
          mayDecide(decision, reader.membership) &&
          roleReaches(role, operation.authority.role),
        refusal:
          decision.state === "refused"
            ? refusalWords(operation, decision.refusalCode)
            : null,
      },
    ];
  });
}

function refusalWords(
  operation: Pick<Operation, "refusals">,
  code: string,
): Words | null {
  return (
    operation.refusals[code]?.words ??
    Object.entries(STOPPED).find(([because]) => because === code)?.[1] ??
    null
  );
}

function pendingOperation<Bindings>(
  { title }: Operation<Bindings>,
  decision: OperationDecision,
): PendingOperation {
  return {
    kind: "operation",
    id: decision.decisionId,
    operation: decision.operation,
    title,
    facts: decision.facts,
    level: decision.level,
    digest: decision.digest,
    caseId: decision.caseId,
    createdAt: decision.createdAt,
    expiresAt: decision.expiresAt,
  };
}

export const VALUES_CHANGED: Words = {
  en: "The values changed after this card was made. Nothing changed. Look at the new values.",
  ja: "カードの作成後に値が変わったため、まだ実行していません。新しい値を確認してください。",
};

/** What the person who asked reads after the allow of a step with a decide role. */
export const PASSED_ON: Words = {
  en: "You allowed the content of this chat for the step. An owner or an admin decides the step now. Nothing changed yet.",
  ja: "このチャットの内容の利用を許可しました。この操作はオーナーまたは管理者が決定します。まだ何も変更していません。",
};

export const STOPPED: Readonly<Record<AllowRefusal, Words>> = {
  asker_role_lost: {
    en: "The person who asked for this has no right to it now. Nothing changed.",
    ja: "依頼した人の権限がなくなったため、実行しませんでした。",
  },
  flow_refused: {
    en: "The rules for the content of that chat do not allow this step now. Nothing changed.",
    ja: "チャットの内容に関するルールにより、この操作は実行できません。",
  },
};

function memberOf(authorized: AuthorizedOrganisationRequest): OperationMember {
  return {
    personId: authorized.membership.personId,
    userId: authorized.authenticated.session.userId,
    role: authorized.membership.role,
  };
}

function operationResponse<Bindings>(
  operation: Operation<Bindings>,
  answer: GateAnswer | AllowAnswer,
): Response {
  switch (answer.kind) {
    case "done":
      return controlJson({
        ok: true,
        outcome: answer.outcome,
        activityId: answer.activityId,
        said: {
          en: operation.say.en(answer.outcome, answer.input),
          ja: operation.say.ja(answer.outcome, answer.input),
        },
      });
    case "staged":
      return controlJson(
        {
          ok: true,
          decision: {
            decisionId: answer.decisionId,
            digest: answer.digest,
            title: operation.title,
            facts: answer.facts,
            level: answer.level,
            expiresAt: answer.expiresAt,
          },
          // What voice control asks before the person says the phrase.
          asked: spokenQuestion(operation, answer.facts),
        },
        202,
      );
    case "refused": {
      const refusal = operation.refusals[answer.code];
      if (refusal === undefined)
        throw new Error(`${operation.id} has no words for ${answer.code}`);
      return controlJson(
        {
          ok: false,
          error: answer.code,
          words: refusal.words,
          ...(answer.detail === undefined ? {} : { detail: answer.detail }),
        },
        refusal.status,
      );
    }
    case "invalid":
      return controlJson(
        { ok: false, error: "operation_input_invalid", detail: answer.detail },
        422,
      );
    case "forbidden":
      return controlError(
        answer.because === "role"
          ? "organisation_role_insufficient"
          : "operation_forbidden",
        403,
      );
    case "conflict":
      return controlError("idempotency_key_conflict", 409);
    case "unavailable":
    case "not_checked":
      return controlError("operation_unavailable", 503);
    case "not_waiting":
      return controlError("operation_decision_not_waiting", 409);
    case "passed_on":
      return controlJson(
        {
          ok: true,
          decision: pendingOperation(operation, answer.decision),
          said: PASSED_ON,
        },
        202,
      );
    case "values_changed":
      return controlJson(
        {
          ok: false,
          error: "operation_values_changed",
          words: VALUES_CHANGED,
          decision: pendingOperation(operation, answer.decision),
        },
        409,
      );
    case "stopped":
      return controlJson(
        {
          ok: false,
          error: `operation_${answer.because}`,
          words: STOPPED[answer.because],
        },
        409,
      );
    case "unknown":
      // Not a 503: a page reads that as "nothing changed".
      return controlJson(
        {
          ok: false,
          error: "operation_outcome_unknown",
          activityId: answer.activityId,
        },
        500,
      );
    default:
      return assertNever(answer);
  }
}
