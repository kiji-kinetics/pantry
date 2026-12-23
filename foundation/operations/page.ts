import { assertNever } from "@kiji-kinetics/std";
import type { PendingOperation } from "@kiji-kinetics/control-api";
import {
  authorizeOrganisationRequest,
  type AuthorizedOrganisationRequest,
  type OrganisationReader,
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
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { personReaderKey, settleActivity } from "./activity";
import {
  answerOperationDecision,
  listOperationDecisions,
  readOperationDecision,
  type OperationDecision,
} from "./decisions";
import {
  allowOperation,
  roleReaches,
  runOperation,
  type AllowAnswer,
  type AllowRefusal,
  type FlowAnswer,
} from "./gate";
import type {
  Operation,
  OperationMember,
  PersonActor,
  Words,
} from "./operation";
import type { OperationRegistry } from "./registry";

/**
 * The gate for a person (FND-12). One route runs every operation:
 *
 *   POST …/organisations/:id/operations/:operation   { input, through? }
 *
 * `through` is `voice` for a spoken command. It changes only who decides: a
 * press is a decision, and a sentence that a microphone heard is not.
 */
export type OperationControlRoute = Readonly<{
  kind: "operation";
  organisationIdRaw: string;
  operationId: string;
}>;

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
  );
  if (!authorized.ok) return authorized.response;
  const key = request.headers.get("idempotency-key");
  if (key === null || !/^[\w:.-]{1,200}$/u.test(key))
    return controlError("idempotency_key_invalid", 422);
  const body = await readJsonRecord(request);
  if (!body.ok || !("input" in body.value))
    return controlError("operation_input_invalid", 422);
  const { input, through = "page" } = body.value;
  if (through !== "page" && through !== "voice")
    return controlError("operation_input_invalid", 422);
  const actor: PersonActor = {
    kind: "person",
    member: memberOf(authorized),
    through,
  };
  const answer = await runOperation({
    operation,
    value: input,
    actor,
    context: {
      env,
      scope: authorized.executionScope,
      key: `${actor.member.userId}:${key}`,
      now: Date.now(),
      guard: (call) => call,
    },
    readerKey: personReaderKey(actor.member.personId),
    turn: null,
    flow: null,
  });
  return operationResponse(operation, answer);
}

/** What the decide call needs of the Worker. */
export type OperationDecider<Bindings> = Readonly<{
  registry: OperationRegistry<Bindings>;
  /** The exit check of a turn again, from the context that a decision keeps. */
  flow: (
    scope: OrganisationExecutionScope,
    operation: Operation<Bindings>,
    stored: string,
  ) => Promise<FlowAnswer>;
}>;

/**
 * The answer of a person to an operation that waits: the `operation` kind of
 * the one decide call (FND-06). The body holds the digest of what the person
 * saw. An allow runs the frozen input here, on the server.
 */
export async function decideOperation<Bindings extends Env>(
  { registry, flow }: OperationDecider<Bindings>,
  env: Bindings,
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
  const scope = authorized.executionScope;
  const now = Date.now();
  const decision = await readOperationDecision(
    scope.database,
    authorized.organisationId,
    call.id,
    now,
  );
  const member = memberOf(authorized);
  // To a person who may not decide it, another person's question does not exist.
  if (decision === null || !mayDecide(decision, member))
    return controlError("operation_decision_not_found", 404);
  const operation = registry.find(decision.operation);
  if (operation === null) return controlError("operation_not_found", 404);
  if (!roleReaches(member.role, operation.authority.role))
    return controlError("organisation_role_insufficient", 403);
  const body = await readJsonRecord(proof.request);
  if (!body.ok || typeof body.value.digest !== "string")
    return controlError("operation_decision_invalid", 422);
  const { digest } = body.value;
  if (call.answer === "allow")
    return operationResponse(
      operation,
      await allowOperation(operation, decision, {
        context: {
          env,
          scope,
          actor: { kind: "person", member, through: "page" },
          now,
          guard: (outbound) => outbound,
        },
        digest,
        factor: "card",
        flow: (stored) => flow(scope, operation, stored),
      }),
    );
  const refused = await answerOperationDecision(scope, {
    decisionId: decision.decisionId,
    digest,
    allow: false,
    userId: member.userId,
    factor: "card",
    now,
  });
  if (refused === null)
    return controlError("operation_decision_not_waiting", 409);
  await settleActivity(
    scope,
    decision.activityId,
    { status: "failed", reference: null },
    now,
  );
  return controlJson({ ok: true, state: "denied" });
}

/**
 *   POST …/organisations/:id/operation-decisions/:decision/(allow|refuse)
 *   { digest }
 */
export type OperationDecisionControlRoute = Readonly<{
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
export async function pendingOperations<Bindings>(
  registry: OperationRegistry<Bindings>,
  reader: OrganisationReader,
): Promise<readonly PendingOperation[]> {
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
    digest: decision.digest,
    caseId: decision.caseId,
    createdAt: decision.createdAt,
    expiresAt: decision.expiresAt,
  };
}

/** Whether the question is for this member (FND-06). */
export function mayDecide(
  decision: Pick<OperationDecision, "askerPersonId" | "role">,
  member: Pick<OperationMember, "personId" | "role">,
): boolean {
  return decision.askerPersonId === null
    ? roleReaches(member.role, decision.role)
    : decision.askerPersonId === member.personId;
}

const VALUES_CHANGED: Words = {
  en: "The values changed after this card was made. Nothing changed. Look at the new values.",
  ja: "カードの作成後に値が変わったため、まだ実行していません。新しい値を確認してください。",
};

const STOPPED: Readonly<Record<AllowRefusal, Words>> = {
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
  answer: AllowAnswer,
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
            expiresAt: answer.expiresAt,
          },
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
      return controlError("operation_unavailable", 503);
    case "not_waiting":
      return controlError("operation_decision_not_waiting", 409);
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
