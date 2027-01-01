import { assertNever } from "@kiji-kinetics/std";
import type {
  OperationDecisionView,
  PendingOperation,
} from "@kiji-kinetics/control-api";
import {
  authorizeOrganisationRequest,
  memberHasCapability,
  type AuthorizedOrganisationRequest,
  type AuthorizedSharedScreen,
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
import {
  proveStrongSignIn,
  type SignInSubject,
} from "@kiji-kinetics/control/worker/strong-sign-in";
import { roleReaches } from "@kiji-kinetics/tenancy/data/control-plane";
import type { Variant } from "@kiji-kinetics/type-utils";
import { personReaderKey } from "./activity";
import { answerOperation, mayDecide, operationDecider } from "./answer";
import {
  listOperationDecisions,
  readOperationDecision,
  type OperationDecision,
} from "./decisions";
import {
  runOperation,
  type AllowAnswer,
  type AllowRefusal,
  type GateAnswer,
  type GateCall,
} from "./gate";
import {
  onlyAskerDecides,
  requiredMemberGrant,
  type Operation,
  type OperationMember,
  type PersonActor,
  type Words,
} from "./operation";
import type { OperationRegistry } from "./registry";
import { answersOnSharedScreen } from "./shared-screen";
import { matchSpokenOperation, spokenQuestion } from "./spoken";
import { findUndo, undoAllowedOperation } from "./undo";

type OperationControlRoute = Readonly<{
  kind: "operation";
  organisationIdRaw: string;
  operationId: string;
}>;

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
  const { passkey, phrase, digest } = body.value;
  const now = Date.now();
  const answered = await answerOperation(env, {
    scope: authorized.executionScope,
    organisationId: authorized.organisationId,
    member: memberOf(authorized),
    card: { decisionId: call.id, digest },
    answer: call.answer,
    factor: phrase === true ? "phrase" : "card",
    signIn: (card) =>
      proveStrongSignIn({
        request: proof.request,
        env,
        session: authorized.authenticated.session,
        organisationId: authorized.organisationId,
        subject: { id: card.decisionId, digest: card.digest },
        passkey,
        now,
      }),
    now,
  });
  switch (answered.kind) {
    case "not_found":
      return controlError("operation_decision_not_found", 404);
    case "role":
      return controlError("organisation_role_insufficient", 403);
    case "grant_required":
      return controlError("operation_grant_required", 403);
    case "phrase_refused":
      return controlError("operation_phrase_refused", 409);
    case "sign_in_required":
      return controlError("approval_step_up_required", 401);
    case "denied":
      return controlJson({ ok: true, state: "denied" });
    case "answered": {
      const { operation, member, answer } = answered;
      if (answer.kind !== "done") return operationResponse(operation, answer);
      const undo = await findUndo(authorized.executionScope, member, {
        ...answer,
        operation,
      });
      return doneResponse(operation, answer, { undo: undo !== null });
    }
    default:
      return assertNever(answered);
  }
}

export async function operationSignInSubject(
  { executionScope, organisationId, membership }: AuthorizedOrganisationRequest,
  decisionId: string,
  now: number,
): Promise<SignInSubject | null> {
  const decision = await readOperationDecision(
    executionScope.database,
    organisationId,
    decisionId,
    now,
  );
  return decision !== null &&
    decision.state === "waiting" &&
    decision.level === 4 &&
    mayDecide(decision, membership)
    ? { id: decisionId, digest: decision.digest, expiresAt: decision.expiresAt }
    : null;
}

type OperationUndoControlRoute = Readonly<{
  kind: "operationUndo";
  organisationIdRaw: string;
  decisionId: string;
}>;

const UNDO_PATH =
  /^\/v1\/control\/organisations\/([^/]+)\/operation-decisions\/(dec_[0-9a-f]{32})\/undo$/u;

export function matchOperationUndoControlRoute(
  pathname: string,
): OperationUndoControlRoute | null {
  const match = UNDO_PATH.exec(pathname);
  return match?.[1] === undefined || match[2] === undefined
    ? null
    : {
        kind: "operationUndo",
        organisationIdRaw: decodeURIComponent(match[1]),
        decisionId: match[2],
      };
}

export async function handleOperationUndoControlRoute(
  request: Request,
  env: Env,
  route: OperationUndoControlRoute,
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
  const undone = await undoAllowedOperation(env, {
    scope: authorized.executionScope,
    organisationId: authorized.organisationId,
    member: memberOf(authorized),
    decisionId: route.decisionId,
    now: Date.now(),
  });
  return undone === null
    ? controlJson(
        { ok: false, error: "operation_undo_ended", words: UNDO_ENDED },
        409,
      )
    : operationResponse(undone.operation, undone.answer);
}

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

const DECISION_READ_LIMIT = 50;

type DecisionReader = Pick<
  MemberReader,
  "executionScope" | "organisationId" | "membership"
>;

async function decidableIds(
  reader: DecisionReader,
  decisions: readonly OperationDecision[],
): Promise<ReadonlySet<string>> {
  const { registry } = operationDecider.use();
  const ids = new Set<string>();
  const grants = new Map<string, boolean>();
  for (const decision of decisions) {
    if (!mayDecide(decision, reader.membership)) continue;
    const operation = registry.find(decision.operation);
    if (
      operation === null ||
      !roleReaches(reader.membership.role, operation.authority.role)
    )
      continue;
    const grant = requiredMemberGrant(operation, reader.membership.role);
    if (grant !== null) {
      const held =
        grants.get(grant) ?? (await memberHasCapability(reader, grant));
      grants.set(grant, held);
      if (!held) continue;
    }
    ids.add(decision.decisionId);
  }
  return ids;
}

export async function pendingOperations(
  reader: MemberReader,
): Promise<readonly PendingOperation[]> {
  const waiting = await waitingDecisions(reader);
  return pendingCards(waiting, await decidableIds(reader, waiting));
}

export async function sharedScreenOperations(
  reader: MemberReader,
  { pairedRole }: AuthorizedSharedScreen,
): Promise<
  Readonly<{ decisions: readonly PendingOperation[]; elsewhere: number }>
> {
  const { registry } = operationDecider.use();
  const waiting = await waitingDecisions(reader);
  const [asScreen, asPairer] = await Promise.all([
    decidableIds(reader, waiting),
    decidableIds(
      { ...reader, membership: { ...reader.membership, role: pairedRole } },
      waiting,
    ),
  ]);
  const shown = new Set<string>();
  for (const decision of waiting) {
    const operation = registry.find(decision.operation);
    if (operation === null || !answersOnSharedScreen(operation, decision))
      continue;
    const decidable =
      operation.authority.sharedScreen === "may_decide" ? asPairer : asScreen;
    if (decidable.has(decision.decisionId)) shown.add(decision.decisionId);
  }
  return {
    decisions: pendingCards(waiting, shown),
    elsewhere: [...asPairer].filter((id) => !shown.has(id)).length,
  };
}

function waitingDecisions(
  reader: MemberReader,
): Promise<readonly OperationDecision[]> {
  return listOperationDecisions({
    db: reader.executionScope.database,
    organisationId: reader.organisationId,
    caseId: null,
    now: Date.now(),
    limit: DECISION_READ_LIMIT,
  });
}

function pendingCards(
  waiting: readonly OperationDecision[],
  ids: ReadonlySet<string>,
): readonly PendingOperation[] {
  const { registry } = operationDecider.use();
  return waiting.flatMap((decision) => {
    const operation = registry.find(decision.operation);
    return operation === null || !ids.has(decision.decisionId)
      ? []
      : [pendingOperation(operation, decision)];
  });
}

export async function chatOperations(
  reader: DecisionReader,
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
  const decidable = await decidableIds(reader, decisions);
  return decisions.flatMap((decision) => {
    const operation = registry.find(decision.operation);
    if (operation === null) return [];
    const { readRole } = operation.authority;
    const readsFacts =
      onlyAskerDecides(operation) || readRole === "asker"
        ? mayDecide(decision, reader.membership)
        : roleReaches(reader.membership.role, readRole);
    const { subject, facts, ...card } = pendingOperation(operation, decision);
    return [
      {
        ...card,
        ...(readsFacts && subject !== undefined ? { subject } : {}),
        facts: readsFacts ? facts : [],
        state: decision.state,
        mayDecide: decidable.has(decision.decisionId),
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
  { title, subject }: Operation<Bindings>,
  decision: OperationDecision,
): PendingOperation {
  const { type, id } = subject(decision.input, null);
  return {
    kind: "operation",
    id: decision.decisionId,
    operation: decision.operation,
    title,
    ...(id === null ? {} : { subject: { type, id } }),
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

export const PASSED_ON: Words = {
  en: "You allowed the content of this chat for the step. An owner or an admin decides the step now. Nothing changed yet.",
  ja: "このチャットの内容の利用を許可しました。この操作はオーナーまたは管理者が決定します。まだ何も変更していません。",
};

const UNDO_ENDED: Words = {
  en: "This cannot be undone here now. Nothing changed. Use the page of the record.",
  ja: "ここでは元に戻せません。何も変更していません。対象のページで操作してください。",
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
    ...(authorized.sharedScreen === null
      ? {}
      : { screen: authorized.sharedScreen }),
  };
}

function doneResponse<Bindings>(
  { say }: Operation<Bindings>,
  { outcome, input, activityId }: Variant<GateAnswer, "done">,
  more: Readonly<{ undo?: boolean }> = {},
): Response {
  return controlJson({
    ok: true,
    outcome,
    activityId,
    said: { en: say.en(outcome, input), ja: say.ja(outcome, input) },
    ...more,
  });
}

function operationResponse<Bindings>(
  operation: Operation<Bindings>,
  answer: GateAnswer | AllowAnswer,
): Response {
  switch (answer.kind) {
    case "done":
      return doneResponse(operation, answer);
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
            needsSignIn: answer.level === 4 && answer.askerPersonId !== null,
          },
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
      if (answer.because === "grant")
        return controlError("operation_grant_required", 403);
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
