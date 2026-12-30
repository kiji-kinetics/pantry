import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { normalizeUntrustedText } from "@kiji-kinetics/agent-tools/context/untrusted-text";
import { acceptedExecutionAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import { evaluateChatFlowLabelSink } from "@kiji-kinetics/conversation/chat/information-flow";
import { validateLiveRequestAuthority } from "@kiji-kinetics/authority/request-authority/index";
import {
  exitApprovalPassReady,
  passOrAskForExitApproval,
} from "../actors/harness-follow-up";
import type { HeldOutputReason } from "@kiji-kinetics/authority/data/held-output-request";
import type { EffectAction } from "@kiji-kinetics/agent-tools/effect-action";
import type {
  HarnessCapabilityName,
  StaffPageChange,
  StaffPageToolReceipt,
} from "@kiji-kinetics/agent-tools/catalog/types";
import { StaffPageRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { UncheckedEffect } from "@kiji-kinetics/agent-tools/tool-effect";
import {
  currentFlowSinkCheck,
  evaluateFlowLabelSink,
  emptyFlowLabel,
  FlowLabel as StoredFlowLabel,
  toolEffectAsksAfterOutsideText,
} from "@kiji-kinetics/authority/policy/information-flow/index";
import { buildControlAuthority } from "@kiji-kinetics/authority/request-authority/index";
import type {
  CaseAssignment,
  HarnessTurnLease,
} from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseCaseId,
  type CaseId,
  type IntegrationAccountId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import {
  SessionExecutionAdmission,
  requireSessionExecution,
} from "@kiji-kinetics/agent/actors/session-execution-admission";
import { preflightHarnessTurnLease } from "@kiji-kinetics/agent/actors/agent-session-harness-authority";
import { CODE_MODE_PILOT_BUDGET } from "@kiji-kinetics/agent/actors/code-mode-budget";
import { admittedExecutionDeadline } from "@kiji-kinetics/agent/actors/code-mode-admission";
import type { CatalogExecutionContext } from "@kiji-kinetics/agent-tools/catalog/execute";
import {
  readControlMutationReplay,
  recordOrganisationCommerceMutationReceipt,
} from "@kiji-kinetics/tenancy/data/control-mutation";
import type { CapabilityDefinition } from "@kiji-kinetics/authority/authorization/access-grants/capability-key";
import {
  readSessionInformationFlow,
  readSessionTurnFlowBinding as readPersistedSessionTurnFlowBinding,
} from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import {
  labelAllowsAudiences,
  type FlowLabel,
} from "@kiji-kinetics/authority/policy/index";
import { digestCanonical } from "@kiji-kinetics/authority/policy/index";
import type { AccessGrant } from "@kiji-kinetics/authority/authorization/access-grants/types";
import {
  listOrganisationMembers,
  readActiveOrganisationMembershipRevision,
  resolveUser,
  type OrganisationMember,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { heldEffectCoversRequest } from "@kiji-kinetics/authority/data/held-output-request";
import type { Variant } from "@kiji-kinetics/type-utils";
import { assertNever, isRecord } from "@kiji-kinetics/std";

export async function collaborationMember(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  lease: HarnessTurnLease,
  access: "read" | "edit",
): Promise<OrganisationMember> {
  const authority = lease.requestAuthority;
  if (
    (authority.kind !== "control" &&
      authority.kind !== "direct_conversation" &&
      authority.kind !== "shared_conversation") ||
    (access === "edit" && authority.role === "viewer")
  ) {
    throw new Error(
      "Shared workspace access requires a current organisation member with the requested access",
    );
  }
  const members = await listOrganisationMembers({ db, organisationId });
  for (const member of members) {
    if (
      member.personId === authority.requesterPersonId &&
      (authority.kind !== "control" || member.userId === authority.userId) &&
      member.role === authority.role
    ) {
      return member;
    }
  }
  throw new Error("Shared workspace membership changed");
}

export function collaborationEditDeadline(
  storage: DurableObjectStorage,
  lease: HarnessTurnLease,
  boundary: CatalogExecutionContext,
  startedAt: number,
): number {
  switch (boundary.kind) {
    case "direct":
      return Math.min(
        lease.expiresAt,
        startedAt + CODE_MODE_PILOT_BUDGET.maxDurationMs,
      );
    case "code_mode":
      return admittedExecutionDeadline(storage.sql, boundary.executionLease);
    default:
      return assertNever(boundary);
  }
}

export async function liveDeviceMember(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  lease: HarnessTurnLease,
): Promise<OrganisationMember | null> {
  const authority = lease.requestAuthority;
  if (
    authority.kind !== "control" &&
    authority.kind !== "direct_conversation" &&
    authority.kind !== "shared_conversation"
  ) {
    return null;
  }
  const members = await listOrganisationMembers({ db, organisationId });
  return (
    members.find(
      (member) =>
        member.personId === authority.requesterPersonId &&
        (authority.kind !== "control" || member.userId === authority.userId),
    ) ?? null
  );
}

export function untrustedDeviceText(value: string): string {
  return normalizeUntrustedText(value, "display_name").text;
}

type StaffPageMember = Readonly<{ member: OrganisationMember }>;

type StaffPageEffect = Readonly<{
  flowLabel: StoredFlowLabel;
  sink: import("@kiji-kinetics/authority/policy/information-flow/index").ToolEffectSink;
  route: string;
  operation: string;
  body: unknown;
  operationId: string;
  result: (changed: StaffPageChange) => string;
  exit?: (mode: "pass_or_ask", writerRule: "asked") => Promise<void>;
  run: (key: string) => Promise<StaffPageOutcome>;
  settled: () => Promise<void>;
}>;

type StaffPageOutcome =
  | Readonly<{ kind: "done"; changed: StaffPageChange }>
  | Readonly<{ kind: "refused"; message: string }>;

function staffPageReceipt(
  receiptId: string,
  effect: Pick<StaffPageEffect, "result">,
  changed: StaffPageChange,
): StaffPageToolReceipt {
  return { receiptId, result: effect.result(changed), changed };
}

function storedChange(responseBody: unknown): StaffPageChange {
  if (!isRecord(responseBody) || !isRecord(responseBody.changed)) return {};
  return Object.fromEntries(
    Object.entries(responseBody.changed).filter(
      (entry): entry is [string, StaffPageChange[string]] =>
        entry[1] === null ||
        ["string", "number", "boolean"].includes(typeof entry[1]),
    ),
  );
}

async function settleStaffPageEffect(
  env: Env,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  work: StaffPageMember,
  effect: StaffPageEffect,
): Promise<StaffPageToolReceipt> {
  const decision = await evaluateHarnessFlowSink(
    execution.scope.database,
    execution.scope.accountAccess,
    acceptedExecutionAuthority(lease.session.sessionId, lease.turn.turnId),
    { flowLabel: effect.flowLabel, sink: effect.sink },
  );
  const exit = {
    decision,
    flowLabel: effect.flowLabel,
    sink: effect.sink,
    action: {
      operation: effect.operation,
      arguments: { route: effect.route, body: effect.body },
    },
  };
  let passed = false;
  if (!(await toolEffectPassesExit(env, execution, lease, exit, "check"))) {
    if (!(await toolEffectPassesExit(env, execution, lease, exit)))
      throw new Error(`Staff page effect is not authorized: ${decision.kind}`);
    passed = true;
  }
  const identity = await resolveUser({
    db: env.DB,
    userId: work.member.userId,
  });
  if (identity === null) {
    throw new Error("Staff page member has no user");
  }
  const digest = await digestCanonical({
    sessionId: lease.session.sessionId,
    turnId: lease.turn.turnId,
    operationId: effect.operationId,
    operation: effect.operation,
    route: effect.route,
  });
  const receiptId = `agent_${digest.replace(/[^0-9a-f]/gu, "").slice(-40)}`;
  const scope = {
    userId: identity.userId,
    organisationScope: execution.scope.organisationId,
    route: effect.route,
    operation: effect.operation,
  };
  const boundary = {
    kind: "unversioned" as const,
    idempotencyKey: receiptId,
    requestHash: await digestCanonical(effect.body),
  };
  const replay = await readControlMutationReplay({
    db: execution.scope.database,
    scope,
    boundary,
  });
  await requireSessionExecution(execution, lease);
  if (replay.kind === "replay") {
    return staffPageReceipt(
      receiptId,
      effect,
      storedChange(replay.receipt.responseBody),
    );
  }
  if (replay.kind === "conflict") {
    throw new Error("Staff page receipt conflict");
  }
  await effect.exit?.("pass_or_ask", "asked");
  if (!passed && !(await toolEffectPassesExit(env, execution, lease, exit)))
    throw new Error(`Staff page effect is not authorized: ${decision.kind}`);
  const outcome = await effect.run(receiptId);
  if (outcome.kind === "refused") {
    throw new StaffPageRequestError(outcome.message);
  }
  const { changed } = outcome;
  const receipt = await recordOrganisationCommerceMutationReceipt({
    executionScope: execution.scope,
    identity,
    scope,
    boundary,
    causationId: String(lease.turn.turnId),
    responseBody: { ok: true, operation: effect.operation, changed },
    now: Date.now(),
  });
  if (!receipt.ok) {
    throw new Error(`Staff page receipt: ${receipt.error.code}`);
  }
  await effect.settled();
  return staffPageReceipt(receiptId, effect, changed);
}

export type StoredAccessEnded = Readonly<{
  kind: "stored_access_ended";
  result: string;
}>;

export function storedAccessEnded(draft: string): StoredAccessEnded {
  return {
    kind: "stored_access_ended",
    result: `The edit is saved in the ${draft}, but your access to the ${draft} ended while it saved. Tell the person that the edit is saved. Do not read, quote or edit the ${draft} again.`,
  };
}

type DraftThreadLink = Readonly<{
  caseId: CaseId;
  integrationAccountId: IntegrationAccountId;
  conversationId: string;
}>;

type SharedDraftEdit = Readonly<{
  draft: string;
  caseId: string;
  capabilityId:
    | typeof CAPABILITY_KEYS.commerceMenuDraftEdit
    | typeof CAPABILITY_KEYS.commerceWorkflowCanvasMove
    | typeof CAPABILITY_KEYS.commerceRecipeSave
    | typeof CAPABILITY_KEYS.commerceSupplyCostSave
    | typeof CAPABILITY_KEYS.commerceSupplierCreate;
  integrationAccountId: string;
  resourceScope: string;
  readSharedThread: () => Promise<DraftThreadLink | null>;
  notConnected: string;
}>;

async function draftSharedReaders(
  lease: HarnessTurnLease,
  edit: SharedDraftEdit,
): Promise<
  | readonly import("@kiji-kinetics/authority/policy/information-flow/index").FlowAudience[]
  | null
> {
  const authority = lease.requestAuthority;
  if (authority.kind !== "shared_conversation") return null;
  const sharing = await edit.readSharedThread();
  return sharing !== null &&
    sharing.caseId === edit.caseId &&
    sharing.integrationAccountId === authority.integrationAccountId &&
    sharing.conversationId === authority.conversationId
    ? [
        {
          kind: "conversation",
          integrationAccountId: sharing.integrationAccountId,
          conversationId: sharing.conversationId,
        },
      ]
    : null;
}

export async function passSharedDraftExit(
  env: Env,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  member: OrganisationMember,
  edit: Pick<
    SharedDraftEdit,
    "draft" | "capabilityId" | "integrationAccountId" | "resourceScope"
  >,
  flowLabel: StoredFlowLabel,
  sharedWith: readonly import("@kiji-kinetics/authority/policy/information-flow/index").FlowAudience[],
  mode: "pass_or_ask" | "check" = "pass_or_ask",
  writerRule: "ask" | "asked" = "ask",
  refused?: (decision: FlowSinkDecision) => void,
): Promise<void> {
  const organisationId = execution.scope.organisationId;
  const revision = await readActiveOrganisationMembershipRevision({
    db: execution.scope.database,
    organisationId,
  });
  if (revision === null) {
    throw new Error(`${edit.draft} membership unavailable`);
  }
  const destination = buildControlAuthority({
    organisationId,
    requesterPersonId: member.personId,
    userId: member.userId,
    membershipRevision: revision,
    role: member.role,
  });
  const sink = {
    kind: "tool_effect" as const,
    destinationAuthority: destination.requestAuthority,
    capabilityId: edit.capabilityId,
    integrationAccountId: edit.integrationAccountId,
    resourceScope: edit.resourceScope,
    approvalSatisfied: false,
    readByEveryMember: { sharedWith },
  };
  const decision = await evaluateHarnessFlowSink(
    execution.scope.database,
    execution.scope.accountAccess,
    acceptedExecutionAuthority(lease.session.sessionId, lease.turn.turnId),
    { flowLabel, sink },
  );
  if (
    !(await toolEffectPassesExit(
      env,
      execution,
      lease,
      {
        decision,
        flowLabel,
        sink,
        repeatInRequest: heldEffectCoversRequest(edit.resourceScope),
        writerRule,
      },
      mode,
    ))
  ) {
    refused?.(decision);
    throw new Error(`${edit.draft} disclosure is not authorized`);
  }
}

export type EmailMailboxReadScope = Readonly<{
  capability: Variant<CapabilityDefinition, "provider_resource">;
  inputLabel: FlowLabel;
}>;

export function requireCurrentEmailToolLease(
  storage: DurableObjectStorage,
  lease: HarnessTurnLease,
  assignment: CaseAssignment,
): CaseId {
  const authorized = preflightHarnessTurnLease(storage, lease, Date.now());
  if (!authorized.ok) {
    throw new Error(`Email authority unavailable: ${authorized.error.code}`);
  }
  if (assignment.sessionId !== lease.session.sessionId) {
    throw new Error("Email session binding invalid");
  }
  const caseId = parseCaseId(assignment.caseId);
  if (!caseId.ok) {
    throw new Error("Email Case identity is invalid");
  }
  return caseId.value;
}

export function selectProviderResourceGrants(
  grants: readonly AccessGrant[],
  capability: Variant<CapabilityDefinition, "provider_resource">,
): readonly AccessGrant[] {
  const matches: AccessGrant[] = [];
  for (const grant of grants) {
    if (
      grant.target.kind === "provider_resource" &&
      grant.target.capabilityId === capability.capabilityId &&
      grant.target.capabilityVersion === capability.capabilityVersion &&
      grant.target.integrationAccountId === capability.integrationAccountId &&
      grant.target.resourceScope === capability.resourceScope
    ) {
      matches.push(grant);
    }
  }
  return matches;
}

export function readAccessGrantId(grant: AccessGrant): string {
  return grant.grantId;
}

export async function requireLiveBakeryReadAuthority(
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
): Promise<void> {
  await requireSessionExecution(execution, lease);
  const live = await validateLiveRequestAuthority({
    db: execution.scope.database,
    accountAccess: execution.scope.accountAccess,
    userAuthority: acceptedExecutionAuthority(
      lease.session.sessionId,
      lease.turn.turnId,
    ),
    action: "execute",
    authority: lease.requestAuthority,
  });
  if (!live.ok) {
    throw new Error("Saved bakery authority has changed");
  }
  await requireSessionExecution(execution, lease);
}

async function toolEffectPassesExit(
  env: Env,
  execution: SessionExecutionAdmission,
  lease: HarnessTurnLease,
  input: {
    decision: Awaited<ReturnType<typeof evaluateHarnessFlowSink>>;
    flowLabel: import("@kiji-kinetics/authority/policy/information-flow/index").FlowLabel;
    sink: import("@kiji-kinetics/authority/policy/information-flow/index").ToolEffectSink;
    repeatInRequest?: boolean;
    action?: EffectAction;
    writerRule?: "ask" | "asked";
  },
  mode: "pass_or_ask" | "check" = "pass_or_ask",
): Promise<boolean> {
  const { decision } = input;
  if (decision.kind === "allow") {
    return true;
  }
  if (
    (decision.kind !== "deny" && decision.kind !== "approval_required") ||
    (decision.reason.code !== "audience_not_permitted" &&
      decision.reason.code !== "outside_written")
  ) {
    return false;
  }
  const writerAsked = input.writerRule === "asked";
  if (writerAsked && decision.reason.code === "outside_written") return true;
  const rules = await evaluateHarnessFlowSink(
    execution.scope.database,
    execution.scope.accountAccess,
    acceptedExecutionAuthority(lease.session.sessionId, lease.turn.turnId),
    { flowLabel: await emptyFlowLabel(), sink: input.sink },
  );
  if (rules.kind !== "allow") {
    return false;
  }
  const reason: HeldOutputReason =
    decision.reason.code === "outside_written"
      ? "outside_written"
      : decision.reason.reasonCode === "aifc.outside_organisation" ||
          decision.reason.reasonCode === "aifc.other_recipient"
        ? "outside_organisation"
        : "private_source";
  const reasons: readonly HeldOutputReason[] =
    reason !== "outside_written" &&
    !writerAsked &&
    toolEffectAsksAfterOutsideText(input.flowLabel, input.sink)
      ? [reason, "outside_written"]
      : [reason];
  const request = (each: HeldOutputReason) => ({
    execution,
    lease,
    effect: input.sink,
    flowLabel: input.flowLabel,
    repeatInRequest: input.repeatInRequest === true,
    reason: each,
    action: input.action ?? null,
  });
  const missing: HeldOutputReason[] = [];
  for (const each of reasons)
    if (reasons.length > 1 || mode === "check")
      if (!(await exitApprovalPassReady(request(each)))) missing.push(each);
  if (mode === "check") return missing.length === 0;
  const first = missing[0];
  if (first !== undefined)
    return passOrAskForExitApproval({ env, ...request(first) });
  for (const each of reasons)
    if (!(await passOrAskForExitApproval({ env, ...request(each) })))
      return false;
  return true;
}

export async function evaluateHarnessFlowSink(
  db: OrganisationDatabase,
  accountAccess: import("@kiji-kinetics/tenancy/organisation-access/access").OrganisationAccess,
  userAuthority: import("@kiji-kinetics/tenancy/organisation-access/access").OrganisationUserAuthority,
  input: {
    flowLabel: import("@kiji-kinetics/authority/policy/information-flow/index").FlowLabel;
    sink: import("@kiji-kinetics/authority/policy/information-flow/index").ToolEffectSink;
  },
) {
  const authority = input.sink.destinationAuthority;
  if (authority.kind === "control") {
    return evaluateChatFlowLabelSink(
      db,
      accountAccess,
      input.flowLabel,
      authority,
      input.sink,
    );
  }
  const current = await validateLiveRequestAuthority({
    db,
    accountAccess,
    userAuthority,
    authority,
    action: "execute",
  });
  if (!current.ok) {
    return { kind: "unavailable" as const };
  }
  const check = await currentFlowSinkCheck({
    db,
    flowLabel: input.flowLabel,
    sink: input.sink,
  });
  if (!check.ok) {
    return { kind: "unavailable" as const };
  }
  return evaluateFlowLabelSink(check.value);
}

export function proposalFlowEffect<Result>(
  lease: HarnessTurnLease,
  effect: Readonly<{
    capabilityId: HarnessCapabilityName;
    integrationAccountId: IntegrationAccountId;
    resourceScope: string;
  }>,
  run: () => Promise<Result>,
): ToolEffect<Result> {
  return {
    kind: "effect",
    label: {
      source: "work",
      unavailable: "Proposal information-flow context unavailable",
    },
    sink: {
      kind: "tool_effect",
      destinationAuthority: lease.requestAuthority,
      capabilityId: effect.capabilityId,
      integrationAccountId: effect.integrationAccountId,
      resourceScope: effect.resourceScope,
      approvalSatisfied: false,
    },
    refusal: (decision) =>
      `The proposal requires policy resolution: ${decision}`,
    run,
  };
}

export type FlowSinkDecision = Awaited<
  ReturnType<typeof evaluateHarnessFlowSink>
>;

type SharedDraftSink = Pick<
  SharedDraftEdit,
  "draft" | "capabilityId" | "integrationAccountId" | "resourceScope"
>;

export type ToolEffect<Result = unknown> =
  | UncheckedEffect<Result>
  | Readonly<{
      kind: "effect";
      label: Readonly<{ source: "turn" | "work"; unavailable: string }>;
      sink: import("@kiji-kinetics/authority/policy/information-flow/index").ToolEffectSink;
      action?: EffectAction;
      refusal: (decision: string) => string;
      run: () => Promise<Result>;
    }>
  | Readonly<{
      kind: "shared_draft";
      member: OrganisationMember;
      unavailable: string;
      draft:
        | Readonly<{
            shared: "every_member";
            edit: SharedDraftSink;
            refused?: (decision: FlowSinkDecision) => void;
          }>
        | Readonly<{ shared: "lookup"; edit: SharedDraftEdit }>;
      run: () => Promise<Result>;
    }>
  | Readonly<{
      kind: "staff_page";
      work: StaffPageMember;
      unavailable: string;
      effect: Omit<StaffPageEffect, "flowLabel" | "exit">;
      content?: Readonly<{ member: OrganisationMember; edit: SharedDraftSink }>;
    }>;

type EffectContext = Readonly<{
  env: Env;
  storage: DurableObjectStorage;
  execution: SessionExecutionAdmission;
  lease: HarnessTurnLease;
}>;

export async function turnFlowLabel(
  context: Pick<EffectContext, "storage" | "execution" | "lease">,
  unavailable: string,
): Promise<StoredFlowLabel> {
  const { storage, execution, lease } = context;
  const current = await readPersistedSessionTurnFlowBinding(storage.sql, {
    organisationId: execution.scope.organisationId,
    sessionId: lease.session.sessionId,
    turnId: lease.turn.turnId,
  });
  if (
    !current.ok ||
    current.value === null ||
    current.value.authorityPartitionDigest !== lease.authorityPartitionDigest
  ) {
    throw new Error(unavailable);
  }
  return current.value.binding.flowLabel;
}

async function sessionWorkLabel(
  context: EffectContext,
  unavailable: string,
): Promise<StoredFlowLabel> {
  const { storage, execution, lease } = context;
  const flow = await readSessionInformationFlow(storage.sql, {
    organisationId: execution.scope.organisationId,
    sessionId: lease.session.sessionId,
  });
  if (
    !flow.ok ||
    flow.value === null ||
    flow.value.context.authorityPartitionDigest !==
      lease.authorityPartitionDigest
  ) {
    throw new Error(unavailable);
  }
  return flow.value.context.workLabel;
}

export async function settleToolEffect(
  context: EffectContext,
  effect: ToolEffect,
): Promise<unknown> {
  const { env, execution, lease } = context;
  switch (effect.kind) {
    case "none":
      return effect.run();
    case "effect": {
      const flowLabel =
        effect.label.source === "turn"
          ? await turnFlowLabel(context, effect.label.unavailable)
          : await sessionWorkLabel(context, effect.label.unavailable);
      const decision = await evaluateHarnessFlowSink(
        execution.scope.database,
        execution.scope.accountAccess,
        acceptedExecutionAuthority(lease.session.sessionId, lease.turn.turnId),
        { flowLabel, sink: effect.sink },
      );
      if (
        !(await toolEffectPassesExit(env, execution, lease, {
          decision,
          flowLabel,
          sink: effect.sink,
          ...(effect.action === undefined ? {} : { action: effect.action }),
        }))
      ) {
        throw new Error(effect.refusal(decision.kind));
      }
      return effect.run();
    }
    case "shared_draft": {
      const flowLabel = await turnFlowLabel(context, effect.unavailable);
      const { draft } = effect;
      let sharedWith: readonly import("@kiji-kinetics/authority/policy/information-flow/index").FlowAudience[] =
        [];
      if (draft.shared === "lookup") {
        const everyRoleReads = (
          ["owner", "admin", "operator", "viewer"] as const
        ).every((role) =>
          labelAllowsAudiences(flowLabel, [
            { kind: "organisation_role", role },
          ]),
        );
        const readers = everyRoleReads
          ? []
          : await draftSharedReaders(lease, draft.edit);
        if (readers === null) throw new Error(draft.edit.notConnected);
        sharedWith = readers;
      }
      await passSharedDraftExit(
        env,
        execution,
        lease,
        effect.member,
        draft.edit,
        flowLabel,
        sharedWith,
        "pass_or_ask",
        "ask",
        draft.shared === "every_member" ? draft.refused : undefined,
      );
      return effect.run();
    }
    case "staff_page": {
      const flowLabel = await turnFlowLabel(context, effect.unavailable);
      const { content } = effect;
      return settleStaffPageEffect(env, execution, lease, effect.work, {
        ...effect.effect,
        flowLabel,
        ...(content === undefined
          ? {}
          : {
              exit: passSharedDraftExit.bind(
                null,
                env,
                execution,
                lease,
                content.member,
                content.edit,
                flowLabel,
                [],
              ),
            }),
      });
    }
    default:
      return assertNever(effect);
  }
}
