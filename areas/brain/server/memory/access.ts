import {
  organisationAccessOfOneRead,
  type AuthorizedConversationScope,
} from "@kiji-kinetics/tenancy/organisation-access/access";
import { parseMemoryCommand } from "@kiji-kinetics/control-api";
import type {
  MemoryCommand,
  MemoryCommandErrorCode,
  MemoryCommandReceipt,
  MemoryEvidence,
  MemoryRevisionView,
  MemoryValidity,
  MemoryView,
} from "@kiji-kinetics/control-api";
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import {
  assertNever,
  canonicalJson,
  mapInGroups,
  parseJsonOrNull,
} from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";

import {
  requireActiveOrganisationActorAtPlacement,
  requireActiveOrganisationActorAtScope,
  resolveActiveCaseActorAtPlacement,
  resolveActiveConnectorActorAtPlacement,
  type ActorResolutionError,
} from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  authorizeCapabilityUse,
  compileTurnAuthority,
  CONTEXT_CASE_READ_CAPABILITY,
} from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import { readChatControlAuthority } from "@kiji-kinetics/conversation/chat/information-flow";
import type {
  TurnMemoryCandidate,
  TurnMemoryRead,
  TurnMemoryReader,
  TurnMemoryReadRequest,
} from "@kiji-kinetics/agent/context/assembly/index";
import { gmailConnectorId } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { CaseActorStub } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import type {
  BrainOrganisationActor,
  BrainOrganisationStub,
} from "../actors/organisation-brain-rpc";
import {
  parseCaseId,
  parseIntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { readCurrentOrganisationPolicySnapshot } from "@kiji-kinetics/authority/policy-snapshot";
import {
  canonicalFlowLabel,
  createCurrentSourceFlowLabel,
  digestCanonical,
  FlowBinding,
  FlowLabel,
  joinFlowLabels,
} from "@kiji-kinetics/authority/policy/information-flow/index";
import type { Result } from "@kiji-kinetics/kernel/result";
import { memberMaySee } from "@kiji-kinetics/conversation/chat/member-view";
import {
  readNoTurnMemory,
  type ShownMemoryRevision,
} from "@kiji-kinetics/area-brain-contract/server/memory/turn-memory";
import {
  entityRefOrNull,
  memoryApplicabilityKey,
  restoreAcceptedMemory,
  restoreSerializedMemory,
  type AcceptedMemoryCursor,
  type Memory,
  type MemoryRevision,
  type SerializedAcceptedMemory,
} from "./store";
import type {
  EvalTurnMemoryReaderInput,
  MemoryAccessError,
  MemoryCorrectionProposal,
  MemoryCorrectionProposalResult,
  RecordScope,
  TurnMemoryReaderInput,
} from "@kiji-kinetics/area-brain-contract/server/memory/memory-service";

export type { MemoryAccessError } from "@kiji-kinetics/area-brain-contract/server/memory/memory-service";

export type MemoryViewer = RecordScope &
  Readonly<{
    scope: AuthorizedConversationScope;
    authority: Variant<RequestAuthority, "control">;
  }>;

type CitedRecord = Readonly<{
  label: FlowLabel;
  contentKind: string;
  authorPersonId: string | null;
}>;

type CitedRecordError = Readonly<{
  code: "invalid" | "missing" | "unreadable" | "unsupported";
}>;

export const TURN_MEMORY_PAGE = 32;

export async function readMemoryViews(
  env: Env,
  scope: AuthorizedConversationScope,
  execution?: OrganisationExecutionScope,
): Promise<Result<readonly MemoryView[], MemoryAccessError>> {
  const viewer = await resolveMemoryViewer(env, scope, execution);
  return viewer === null
    ? failure("memory_unavailable")
    : memoryViewsOf(viewer);
}

export async function memoryViewsOf(
  viewer: MemoryViewer,
): Promise<Result<readonly MemoryView[], MemoryAccessError>> {
  const { organisationId } = viewer.scope;
  const organisation = await organisationActor(viewer);
  const stored = await organisation.readMemories({ organisationId });
  if (!stored.ok) return failure("memory_unavailable");
  const review = createReviewMemo();
  const views = await reviewTogether(stored.value, async (serialized) => {
    const memory = await restoreSerializedMemory(organisationId, serialized);
    return memory !== null && (await viewerMayInspect(viewer, memory, review))
      ? memoryView(memory)
      : null;
  });
  return { ok: true, value: views };
}

export async function countMemoriesToReview(
  viewer: MemoryViewer,
  organisation: BrainOrganisationStub,
  review: ReviewMemo,
): Promise<number | null> {
  const stored = await organisation.readMemories({
    organisationId: viewer.scope.organisationId,
  });
  if (!stored.ok) return null;
  const waiting = await reviewTogether(stored.value, async (serialized) => {
    const memory = await restoreSerializedMemory(
      viewer.scope.organisationId,
      serialized,
    );
    return memory !== null &&
      memory.revisions.at(-1)?.kind === "candidate" &&
      (await viewerMayInspect(viewer, memory, review))
      ? memory.memoryId
      : null;
  });
  return waiting.length;
}

export type ReviewMemo = Readonly<{
  labels: Map<string, Promise<boolean>>;
  records: Map<string, ReturnType<typeof citedRecord>>;
  caseActors: Map<string, Promise<Result<CaseActorStub, ActorResolutionError>>>;
}>;

export function createReviewMemo(): ReviewMemo {
  return {
    labels: new Map(),
    records: new Map(),
    caseActors: new Map(),
  };
}

function askOnce<Answer>(
  answers: Map<string, Answer>,
  question: string,
  ask: () => Answer,
): Answer {
  const known = answers.get(question);
  if (known !== undefined) return known;
  const answer = ask();
  answers.set(question, answer);
  return answer;
}

const REVIEW_GROUP = 8;

export async function reviewTogether<Stored, View>(
  stored: readonly Stored[],
  review: (record: Stored) => Promise<View | null>,
): Promise<readonly View[]> {
  const views: View[] = [];
  for (const view of await mapInGroups(stored, REVIEW_GROUP, review))
    if (view !== null) views.push(view);
  return views;
}

export function createTurnMemoryReader(
  input: TurnMemoryReaderInput,
): TurnMemoryReader {
  return { read: readTurnMemory.bind(null, input) };
}

async function readTurnMemory(
  input: Parameters<typeof createTurnMemoryReader>[0],
  request: TurnMemoryReadRequest,
): Promise<TurnMemoryRead> {
  const applicabilityKeys = [
    ...new Set(input.subjects.applicability.map(memoryApplicabilityKey)),
  ];
  if (applicabilityKeys.length === 0) return readNoTurnMemory();
  const organisation = await placedOrganisationActor(input);
  const candidates: TurnMemoryCandidate[] = [];
  const decided: TurnMemoryDecisions = {
    labels: new Map(),
    records: new Map(),
  };
  let after: AcceptedMemoryCursor | null = null;
  for (;;) {
    const page: Awaited<ReturnType<typeof organisation.readAcceptedMemories>> =
      await organisation.readAcceptedMemories({
        organisationId: input.organisationId,
        applicabilityKeys,
        after,
        limit: TURN_MEMORY_PAGE,
      });
    if (!page.ok)
      return page.error.code === "memory_persisted_state_invalid"
        ? { kind: "invalid_state" }
        : { kind: "unavailable" };
    for (const serialized of page.value.accepted) {
      const offered = await offerRevision(input, request, decided, serialized);
      switch (offered.kind) {
        case "excluded":
          continue;
        case "unavailable":
        case "invalid_state":
          return { kind: offered.kind };
        case "offered":
          if (candidates.length >= request.limit)
            return { kind: "read", candidates, more: true };
          candidates.push(offered.candidate);
          continue;
        default:
          return assertNever(offered);
      }
    }
    if (page.value.next === null)
      return { kind: "read", candidates, more: false };
    after = page.value.next;
  }
}

type OfferedRevision =
  | Readonly<{ kind: "offered"; candidate: TurnMemoryCandidate }>
  | Readonly<{ kind: "excluded"; candidate?: never }>
  | Readonly<{ kind: "unavailable"; candidate?: never }>
  | Readonly<{ kind: "invalid_state"; candidate?: never }>;

type TurnMemoryDecisions = Readonly<{
  labels: Map<string, "offer" | "excluded" | "unavailable">;
  records: Map<string, "resolved" | "excluded" | "unavailable">;
}>;

async function offerRevision(
  input: Parameters<typeof createTurnMemoryReader>[0],
  request: TurnMemoryReadRequest,
  decided: TurnMemoryDecisions,
  serialized: SerializedAcceptedMemory,
): Promise<OfferedRevision> {
  const accepted = await restoreAcceptedMemory(serialized);
  if (accepted === null || accepted.revision.kind !== "accepted")
    return { kind: "invalid_state" };
  return offerStoredRevision(
    input,
    request,
    decided,
    accepted.memoryId,
    accepted.revision,
    accepted.revision.acceptance.decidedAt,
  );
}

async function offerStoredRevision(
  input: Parameters<typeof createTurnMemoryReader>[0],
  request: TurnMemoryReadRequest,
  decided: TurnMemoryDecisions,
  memoryId: string,
  revision: MemoryRevision,
  decidedAt: number,
): Promise<OfferedRevision> {
  if (!validityHolds(revision.validity, input.now)) return { kind: "excluded" };
  let label = decided.labels.get(revision.flowLabel.digest);
  if (label === undefined) {
    const destination = await input.destinationMayReceive(revision.flowLabel);
    label =
      destination === "unavailable"
        ? "unavailable"
        : destination === "allow" && (await request.admits(revision.flowLabel))
          ? "offer"
          : "excluded";
    decided.labels.set(revision.flowLabel.digest, label);
  }
  if (label !== "offer") return { kind: label };
  for (const dependency of revision.validity.dependsOn) {
    const key = canonicalJson(dependency);
    let record = decided.records.get(key);
    if (record === undefined) {
      const cited = await citedRecord(input, dependency);
      record = cited.ok
        ? "resolved"
        : cited.error.code === "unreadable"
          ? "unavailable"
          : "excluded";
      decided.records.set(key, record);
    }
    if (record !== "resolved") return { kind: record };
  }
  return {
    kind: "offered",
    candidate: {
      organisationId: input.organisationId,
      memoryId,
      revision: revision.revision,
      boundedExcerpt: memoryExcerpt(revision.statement, revision.validity),
      contentDigest: await digestCanonical({
        statement: revision.statement,
        applicability: revision.applicability,
        validity: revision.validity,
      }),
      inputLabel: canonicalFlowLabel(revision.flowLabel),
      acceptedAt: decidedAt,
    },
  };
}

export function createEvalTurnMemoryReader(
  input: EvalTurnMemoryReaderInput,
): TurnMemoryReader {
  return { read: readEvalTurnMemory.bind(null, input) };
}

async function readEvalTurnMemory(
  input: Parameters<typeof createEvalTurnMemoryReader>[0],
  request: TurnMemoryReadRequest,
): Promise<TurnMemoryRead> {
  const accepted = await readTurnMemory(input, request);
  const named = input.candidate;
  if (named === null || accepted.kind !== "read") return accepted;
  const organisation = await placedOrganisationActor(input);
  const stored = await organisation.readMemory({
    organisationId: input.organisationId,
    memoryId: named.memoryId,
  });
  if (!stored.ok) return { kind: "unavailable" };
  const memory =
    stored.value === null
      ? null
      : await restoreSerializedMemory(input.organisationId, stored.value);
  const revision = memory?.revisions.find(
    (entry) => entry.revision === named.revision,
  );
  if (revision === undefined || revision.kind !== "candidate")
    return { kind: "unavailable" };
  const others = accepted.candidates.filter(
    (entry) => entry.memoryId !== named.memoryId,
  );
  const scope = memoryApplicabilityKey(revision.applicability);
  if (
    !input.subjects.applicability.some(
      (subject) => memoryApplicabilityKey(subject) === scope,
    )
  )
    return { ...accepted, candidates: others };
  const offered = await offerStoredRevision(
    input,
    request,
    { labels: new Map(), records: new Map() },
    named.memoryId,
    revision,
    revision.proposedAt,
  );
  switch (offered.kind) {
    case "excluded":
      input.onCandidateDecided?.(false);
      return { kind: "unavailable" };
    case "unavailable":
    case "invalid_state":
      return { kind: offered.kind };
    case "offered":
      input.onCandidateDecided?.(true);
      return { ...accepted, candidates: [offered.candidate, ...others] };
    default:
      return assertNever(offered);
  }
}

export async function readShownMemoryStanding(
  input: RecordScope &
    Readonly<{ revisions: readonly ShownMemoryRevision[]; now: number }>,
): Promise<"in_force" | "changed" | "unavailable"> {
  if (input.revisions.length === 0) return "in_force";
  let read;
  try {
    const organisation = await placedOrganisationActor(input);
    read = await organisation.readAcceptedMemoryRevisions({
      organisationId: input.organisationId,
      memoryIds: [...new Set(input.revisions.map((shown) => shown.memoryId))],
    });
  } catch {
    return "unavailable";
  }
  if (!read.ok) return "unavailable";
  const accepted = new Map<string, MemoryRevision>();
  for (const serialized of read.value) {
    const restored = await restoreAcceptedMemory(serialized);
    if (restored === null) return "unavailable";
    accepted.set(restored.memoryId, restored.revision);
  }
  for (const shown of input.revisions) {
    const current = accepted.get(shown.memoryId);
    if (
      current === undefined ||
      current.kind !== "accepted" ||
      current.revision !== shown.revision ||
      !validityHolds(current.validity, input.now)
    )
      return "changed";
    for (const dependency of current.validity.dependsOn) {
      const cited = await citedRecord(input, dependency);
      if (!cited.ok)
        return cited.error.code === "unreadable" ? "unavailable" : "changed";
    }
  }
  return "in_force";
}

function validityHolds(validity: MemoryValidity, now: number): boolean {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: validity.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now));
  return (
    today >= validity.effectiveFrom &&
    (validity.effectiveUntil === null || today <= validity.effectiveUntil)
  );
}

function memoryExcerpt(statement: string, validity: MemoryValidity): string {
  const until =
    validity.effectiveUntil === null ? "" : ` until ${validity.effectiveUntil}`;
  return `${statement} (holds from ${validity.effectiveFrom}${until}, ${validity.timezone})`;
}

export async function commandMemoryAsOperator(
  env: Env,
  scope: AuthorizedConversationScope,
  body: unknown,
): Promise<Result<MemoryCommandReceipt, MemoryAccessError>> {
  const command = parseMemoryCommand(body, entityRefOrNull);
  if (command === null) return failure("memory_invalid");
  const viewer = await resolveMemoryViewer(env, scope);
  if (viewer === null) return failure("memory_unavailable");
  const organisation = await organisationActor(viewer);
  let memory: Memory | null = null;
  if (command.memoryId !== null) {
    memory = await inspectableMemory(viewer, organisation, command.memoryId);
    if (memory === null) return failure("memory_unavailable");
  }
  let flowLabel: FlowLabel | null = null;
  if (command.kind === "propose") {
    const joined = await proposalLabel(viewer, command, memory);
    if (!joined.ok) return joined;
    flowLabel = joined.value;
  }
  const result = await organisation.commandMemory({
    organisationId: scope.organisationId,
    principal: {
      kind: "operator",
      personId: viewer.authority.requesterPersonId,
    },
    body: command,
    flowLabel: flowLabel === null ? null : canonicalFlowLabel(flowLabel),
  });
  if (result.ok) return result;
  return failure(
    isMemoryCommandErrorCode(result.error.code)
      ? result.error.code
      : "memory_unavailable",
  );
}

function isMemoryCommandErrorCode(
  code: string,
): code is MemoryCommandErrorCode {
  return (
    code === "memory_invalid" ||
    code === "memory_unavailable" ||
    code === "memory_conflict" ||
    code === "memory_command_conflict" ||
    code === "memory_reviewer_required" ||
    code === "memory_capacity_exceeded"
  );
}

export async function resolveMemoryViewer(
  env: Env,
  scope: AuthorizedConversationScope,
  execution?: OrganisationExecutionScope,
): Promise<MemoryViewer | null> {
  const resolved =
    execution === undefined || execution.organisationId !== scope.organisationId
      ? await OrganisationExecutionScope.resolve(env, scope.organisationId)
      : ({ ok: true, value: execution } as const);
  if (!resolved.ok) return null;
  const db = resolved.value.database;
  const [authority, policy] = await Promise.all([
    readChatControlAuthority(db, scope),
    readCurrentOrganisationPolicySnapshot(db, scope.organisationId),
  ]);
  if (authority === null || !policy.ok) return null;
  const accountAccess = organisationAccessOfOneRead(
    resolved.value.accountAccess,
  );
  const compiled = await compileTurnAuthority({
    db,
    accountAccess,
    userAuthority: scope.accountAuthority,
    action: "disclose",
    organisationId: scope.organisationId,
    requestAuthority: authority,
    policy: policy.value,
  });
  if (!compiled.ok) return null;
  const capability = await authorizeCapabilityUse({
    db,
    accountAccess,
    userAuthority: scope.accountAuthority,
    action: "disclose",
    organisationId: scope.organisationId,
    authority,
    authorityPartition: compiled.value.authorityPartition,
    request: {
      capabilities: [
        {
          kind: "platform_capability",
          capabilityId: CONTEXT_CASE_READ_CAPABILITY,
          capabilityVersion: 1,
        },
      ],
    },
  });
  return capability.ok
    ? {
        env,
        organisationId: scope.organisationId,
        scope,
        execution: resolved.value,
        authority,
      }
    : null;
}

function placedOrganisationActor(
  input: Readonly<{
    env: Env;
    organisationId: OrganisationId;
    execution: OrganisationExecutionScope;
  }>,
): Promise<BrainOrganisationStub> {
  return requireActiveOrganisationActorAtPlacement<BrainOrganisationActor>({
    env: input.env,
    organisationId: input.organisationId,
    placement: input.execution.placement,
    now: Date.now(),
  });
}

export function organisationActor(
  viewer: MemoryViewer,
): Promise<BrainOrganisationStub> {
  return requireActiveOrganisationActorAtScope<BrainOrganisationActor>({
    env: viewer.env,
    scope: viewer.execution,
    now: Date.now(),
  });
}

export async function inspectableMemory(
  viewer: MemoryViewer,
  organisation: BrainOrganisationStub,
  memoryId: string,
): Promise<Memory | null> {
  const stored = await organisation.readMemories({
    organisationId: viewer.scope.organisationId,
  });
  if (!stored.ok) return null;
  const serialized = stored.value.find(
    (candidate) => candidate.memoryId === memoryId,
  );
  if (serialized === undefined) return null;
  const memory = await restoreSerializedMemory(
    viewer.scope.organisationId,
    serialized,
  );
  return memory !== null && (await viewerMayInspect(viewer, memory))
    ? memory
    : null;
}

function viewerMayInspect(
  viewer: MemoryViewer,
  memory: Memory,
  review?: ReviewMemo,
): Promise<boolean> {
  return viewerMayInspectRevisions(
    viewer,
    memory.revisions.map((revision) => ({
      flowLabel: revision.flowLabel,
      evidence: revision.evidence,
      dependsOn: revision.validity.dependsOn,
    })),
    review,
  );
}

type ReviewedRevision = Readonly<{
  flowLabel: FlowLabel;
  evidence: readonly MemoryEvidence[];
  dependsOn: readonly MemoryEvidence[];
}>;

export async function viewerMayInspectRevisions(
  viewer: MemoryViewer,
  revisions: readonly ReviewedRevision[],
  memo: ReviewMemo = createReviewMemo(),
): Promise<boolean> {
  const checks = await Promise.all(
    revisions.flatMap((revision) => [
      mayReadOnce(viewer, memo, revision.flowLabel),
      ...revision.evidence.map(citedRecordIsReadable.bind(null, viewer, memo)),
    ]),
  );
  return checks.every(Boolean);
}

async function citedRecordIsReadable(
  viewer: MemoryViewer,
  memo: ReviewMemo,
  evidence: MemoryEvidence,
): Promise<boolean> {
  const cited = await askOnce(
    memo.records,
    canonicalJson(evidence),
    citedRecord.bind(null, viewer, evidence, memo.caseActors),
  );
  return cited.ok && mayReadOnce(viewer, memo, cited.value.label);
}

function mayReadOnce(
  viewer: MemoryViewer,
  memo: ReviewMemo,
  label: FlowLabel,
): Promise<boolean> {
  return askOnce(
    memo.labels,
    canonicalJson(canonicalFlowLabel(label)),
    viewerMayRead.bind(null, viewer, label),
  );
}

export async function viewerMayRead(
  viewer: MemoryViewer,
  label: FlowLabel,
): Promise<boolean> {
  return memberMaySee(viewer, label);
}

async function proposalLabel(
  viewer: MemoryViewer,
  command: Variant<MemoryCommand, "propose">,
  memory: Memory | null,
): Promise<Result<FlowLabel, MemoryAccessError>> {
  let joined: FlowLabel;
  switch (command.submission) {
    case "own_input": {
      const author = await createCurrentSourceFlowLabel({
        kind: "ingress",
        db: viewer.execution.database,
        authority: viewer.authority,
      });
      if (!author.ok) return failure("memory_unavailable");
      joined = author.value;
      break;
    }
    case "shared_review": {
      const head = memory?.revisions.at(-1);
      if (head === undefined) return failure("memory_invalid");
      const inherited =
        head.kind === "candidate"
          ? head
          : memory?.revisions.find((revision) => revision.kind === "accepted");
      if (inherited === undefined) return failure("memory_conflict");
      joined = inherited.flowLabel;
      break;
    }
    default:
      return assertNever(command.submission);
  }
  return joinCitedEvidence(viewer, joined, command.content.evidence);
}

export async function joinCitedEvidence(
  viewer: MemoryViewer,
  base: FlowLabel,
  cites: readonly MemoryEvidence[],
): Promise<Result<FlowLabel, MemoryAccessError>> {
  let joined = base;
  for (const evidence of cites) {
    const cited = await citedRecord(viewer, evidence);
    if (!cited.ok) return failure(citedRecordFailure(cited.error));
    if (!(await viewerMayRead(viewer, cited.value.label)))
      return failure("memory_unavailable");
    if (
      evidence.kind === "operator_instruction" &&
      (cited.value.contentKind !== "user_message" ||
        cited.value.authorPersonId === null)
    )
      return failure("memory_invalid");
    const next = await joinFlowLabels(joined, cited.value.label);
    if (!next.ok) return failure("memory_invalid");
    joined = next.value;
  }
  return { ok: true, value: joined };
}

export async function citedRecord(
  scope: RecordScope,
  evidence: MemoryEvidence,
  caseActors: ReviewMemo["caseActors"] = new Map(),
): Promise<Result<CitedRecord, CitedRecordError>> {
  switch (evidence.kind) {
    case "case_observation":
    case "operator_instruction": {
      const caseId = parseCaseId(evidence.caseId);
      if (!caseId.ok) return citedFailure("invalid");
      const actor = await askOnce(caseActors, caseId.value, () =>
        resolveActiveCaseActorAtPlacement({
          env: scope.env,
          namespace: scope.env.CASE,
          organisationId: scope.organisationId,
          caseId: caseId.value,
          placement: scope.execution.placement,
          now: Date.now(),
        }),
      );
      if (!actor.ok) return citedFailure("unreadable");
      const source = await actor.value.readMetadata({
        organisationId: scope.organisationId,
        caseId: caseId.value,
        entryId: evidence.entryId,
      });
      if (!source.ok)
        return citedFailure(
          source.error.code === "source_missing" ? "missing" : "unreadable",
        );
      if (source.value.contentDigest !== evidence.digest)
        return citedFailure("missing");
      const label = await FlowLabel.restore(source.value.inputLabel);
      return label.ok
        ? {
            ok: true,
            value: {
              label: label.value,
              contentKind: source.value.contentKind,
              authorPersonId: source.value.authorPersonId,
            },
          }
        : citedFailure("unreadable");
    }
    case "proposal_correction":
      return citedCorrection(scope, evidence);
    case "case_context_collection":
      return citedFailure("unsupported");
    default:
      return assertNever(evidence);
  }
}

export async function proposeMemoryFromCorrection(
  input: MemoryCorrectionProposal,
): Promise<MemoryCorrectionProposalResult> {
  const cited = await citedRecord(input, input.correction);
  if (!cited.ok)
    return {
      ok: false,
      error: {
        code:
          cited.error.code === "unreadable"
            ? "memory_unavailable"
            : "memory_evidence_unavailable",
      },
    };
  const label = await joinFlowLabels(input.turnLabel, cited.value.label);
  if (!label.ok) return { ok: false, error: { code: "memory_unavailable" } };
  const organisation = await placedOrganisationActor(input);
  const commandId = `memory_correction_${await digestCanonical({
    integrationAccountId: input.correction.integrationAccountId,
    proposalId: input.correction.proposalId,
    version: input.correction.version,
    digest: input.correction.digest,
  })}`;
  const proposed = await organisation.commandMemory({
    organisationId: input.organisationId,
    principal: { kind: "agent", ...input.agent },
    body: {
      commandId,
      expectedRevision: 0,
      kind: "propose",
      memoryId: null,
      submission: "own_input",
      content: {
        memoryKind: "lesson",
        statement: input.statement,
        applicability: input.applicability,
        validity: {
          timezone: "UTC",
          effectiveFrom: new Date(input.now).toISOString().slice(0, 10),
          effectiveUntil: null,
          dependsOn: [input.correction],
        },
        evidence: [input.correction],
        sourceCaseId: input.correction.caseId,
      },
    } satisfies MemoryCommand,
    flowLabel: canonicalFlowLabel(label.value),
  });
  if (proposed.ok)
    return {
      ok: true,
      value: {
        kind: "proposed",
        memoryId: proposed.value.memoryId,
        revision: proposed.value.revision,
      },
    };
  if (proposed.error.code !== "memory_command_conflict")
    return { ok: false, error: { code: "memory_unavailable" } };
  const first = await organisation.readMemoryCommandReceipt({
    organisationId: input.organisationId,
    commandId,
  });
  return first.ok && first.value !== null
    ? {
        ok: true,
        value: {
          kind: "already_proposed",
          memoryId: first.value.memoryId,
          revision: first.value.revision,
        },
      }
    : { ok: false, error: { code: "memory_unavailable" } };
}

type InstructionEvidence = Readonly<{
  kind: "operator_instruction";
  caseId: string;
  entryId: string;
  digest: string;
}>;

export async function proposeMemoryFromInstruction(
  input: Readonly<{
    env: Env;
    execution: OrganisationExecutionScope;
    organisationId: OrganisationId;
    agent: Readonly<{
      caseId: string;
      assignmentId: string;
      sessionId: string;
    }>;
    instruction: InstructionEvidence;
    turnLabel: FlowLabel;
    memoryKind: "fact" | "preference";
    statement: string;
    now: number;
  }>,
): Promise<
  Result<
    Readonly<{
      kind: "proposed" | "already_proposed";
      memoryId: string;
      revision: number;
    }>,
    Readonly<{
      code:
        | "memory_evidence_unavailable"
        | "memory_evidence_invalid"
        | "memory_invalid"
        | "memory_capacity_exceeded"
        | "memory_unavailable";
    }>
  >
> {
  if (input.instruction.caseId !== input.agent.caseId)
    return { ok: false, error: { code: "memory_evidence_invalid" } };
  const cited = await citedRecord(input, input.instruction);
  if (!cited.ok)
    return {
      ok: false,
      error: {
        code:
          cited.error.code === "unreadable"
            ? "memory_unavailable"
            : "memory_evidence_unavailable",
      },
    };
  if (
    cited.value.contentKind !== "user_message" ||
    cited.value.authorPersonId === null
  )
    return { ok: false, error: { code: "memory_evidence_invalid" } };
  const label = await joinFlowLabels(input.turnLabel, cited.value.label);
  if (!label.ok) return { ok: false, error: { code: "memory_unavailable" } };
  const organisation = await placedOrganisationActor(input);
  const commandId = `memory_instruction_${await digestCanonical({
    caseId: input.instruction.caseId,
    entryId: input.instruction.entryId,
    digest: input.instruction.digest,
    statement: input.statement,
  })}`;
  const proposed = await organisation.commandMemory({
    organisationId: input.organisationId,
    principal: { kind: "agent", ...input.agent },
    body: {
      commandId,
      expectedRevision: 0,
      kind: "propose",
      memoryId: null,
      submission: "own_input",
      content: {
        memoryKind: input.memoryKind,
        statement: input.statement,
        applicability: { kind: "portal_chat" },
        validity: {
          timezone: "UTC",
          effectiveFrom: new Date(input.now).toISOString().slice(0, 10),
          effectiveUntil: null,
          dependsOn: [input.instruction],
        },
        evidence: [input.instruction],
        sourceCaseId: input.instruction.caseId,
      },
    } satisfies MemoryCommand,
    flowLabel: canonicalFlowLabel(label.value),
  });
  if (proposed.ok)
    return {
      ok: true,
      value: {
        kind: "proposed",
        memoryId: proposed.value.memoryId,
        revision: proposed.value.revision,
      },
    };
  switch (proposed.error.code) {
    case "memory_invalid":
    case "memory_capacity_exceeded":
      return { ok: false, error: { code: proposed.error.code } };
    case "memory_command_conflict": {
      const first = await organisation.readMemoryCommandReceipt({
        organisationId: input.organisationId,
        commandId,
      });
      return first.ok && first.value !== null
        ? {
            ok: true,
            value: {
              kind: "already_proposed",
              memoryId: first.value.memoryId,
              revision: first.value.revision,
            },
          }
        : { ok: false, error: { code: "memory_unavailable" } };
    }
    default:
      return { ok: false, error: { code: "memory_unavailable" } };
  }
}

async function citedCorrection(
  scope: RecordScope,
  evidence: Variant<MemoryEvidence, "proposal_correction">,
): Promise<Result<CitedRecord, CitedRecordError>> {
  const account = parseIntegrationAccountId(evidence.integrationAccountId);
  const connectorId = account.ok ? gmailConnectorId(account.value) : account;
  if (!connectorId.ok) return citedFailure("invalid");
  const connector = await resolveActiveConnectorActorAtPlacement({
    env: scope.env,
    namespace: scope.env.CONNECTOR,
    organisationId: scope.organisationId,
    connectorId: connectorId.value,
    placement: scope.execution.placement,
    now: Date.now(),
  });
  if (!connector.ok) return citedFailure("unreadable");
  const correction = await connector.value.readEmailReplyCorrection({
    identity: {
      organisationId: scope.organisationId,
      connectorId: connectorId.value,
    },
    proposalId: evidence.proposalId,
    version: evidence.version,
    now: Date.now(),
  });
  if (!correction.ok) return citedFailure("unreadable");
  if (
    correction.value === null ||
    correction.value.caseId !== evidence.caseId ||
    correction.value.bodyDigest !== evidence.digest
  )
    return citedFailure("missing");
  const binding = await FlowBinding.restore(
    parseJsonOrNull(correction.value.flowBindingJson),
  );
  return binding.ok && binding.value.organisationId === scope.organisationId
    ? {
        ok: true,
        value: {
          label: binding.value.flowLabel,
          contentKind: evidence.kind,
          authorPersonId: correction.value.editorPersonId,
        },
      }
    : citedFailure("unreadable");
}

function citedFailure(
  code: CitedRecordError["code"],
): Result<never, CitedRecordError> {
  return { ok: false, error: { code } };
}

function citedRecordFailure(
  error: CitedRecordError,
): MemoryAccessError["code"] {
  switch (error.code) {
    case "invalid":
      return "memory_invalid";
    case "missing":
    case "unreadable":
      return "memory_unavailable";
    case "unsupported":
      return "memory_evidence_unsupported";
    default:
      return assertNever(error.code);
  }
}

function memoryView(memory: Memory): MemoryView {
  return {
    memoryId: memory.memoryId,
    headRevision: memory.headRevision,
    revisions: memory.revisions.map(revisionView),
  };
}

function revisionView(revision: MemoryRevision): MemoryRevisionView {
  const { flowLabel: _flowLabel, ...view } = revision;
  return view;
}

function failure(
  code: MemoryAccessError["code"],
): Result<never, MemoryAccessError> {
  return { ok: false, error: { code } };
}
