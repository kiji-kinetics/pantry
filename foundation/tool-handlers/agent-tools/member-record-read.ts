import { admitSessionInformationFlowObservation } from "@kiji-kinetics/agent/actors/agent-session-information-flow";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import type {
  ControlRole,
  OrganisationMember,
} from "@kiji-kinetics/tenancy/data/control-plane";
import {
  createCurrentSourceFlowLabel,
  decideAutomaticContextAdmission,
  decideContextAdmission,
  digestCanonical,
  ObservationEvidence,
  outsideWrittenFlowLabel,
} from "@kiji-kinetics/authority/policy/index";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { liveDeviceMember } from "./session-support";

export async function requireLiveMember(
  context: Pick<SessionToolContext, "execution" | "lease">,
  may: ((member: OrganisationMember) => boolean) | undefined,
  refusal: () => Error,
): Promise<OrganisationMember> {
  const { execution, lease } = context;
  await requireSessionExecution(execution, lease);
  const member = await liveDeviceMember(
    execution.scope.database,
    execution.scope.organisationId,
    lease,
  );
  if (member === null || may?.(member) === false) throw refusal();
  return member;
}

type MemberRecordSource =
  | Readonly<{
      kind:
        | "device_fleet"
        | "recipe_workflow"
        | "jev_settings"
        | "bake_board"
        | "kitchen_scenario"
        | "kitchen_floor_layout"
        | "billing_account"
        | "books_ledger"
        | "asker_private"
        | "ingress";
    }>
  | Readonly<{ kind: "page_record"; lowestRole: ControlRole }>;

type MemberRecordEntry = Readonly<{
  observe: (value: unknown, writtenOutside: boolean) => Promise<void>;
}>;

export async function enterMemberRecord(
  { storage, execution, lease, assignment }: SessionToolContext,
  source: MemberRecordSource,
  recordId: string,
  how: "asked" | "automatic",
): Promise<MemberRecordEntry | null> {
  const { scope } = execution;
  const label = await createCurrentSourceFlowLabel({
    ...source,
    db: scope.database,
    authority: lease.requestAuthority,
  });
  if (!label.ok) throw new Error(`${recordId} source policy unavailable`);
  const subject = {
    kind: "authority_derived" as const,
    requestAuthority: lease.requestAuthority,
    caseId: String(assignment.caseId),
  };
  const admission = await (how === "asked"
    ? decideContextAdmission({ subject, inputLabel: label.value })
    : decideAutomaticContextAdmission({
        subject,
        inputLabel: label.value,
        recipient: null,
      }));
  if (admission.kind !== "admit") return null;
  return {
    observe: async (value, writtenOutside) => {
      await requireSessionExecution(execution, lease);
      const inputLabel = writtenOutside
        ? await outsideWrittenFlowLabel(label.value)
        : label.value;
      const now = Date.now();
      const evidence = await ObservationEvidence.create({
        source: {
          kind: "organisation_record",
          organisationId: scope.organisationId,
          recordId,
        },
        sourceRevision: now,
        contentDigest: await digestCanonical(value),
        inputLabel,
        observedAt: now,
      });
      if (!evidence.ok) throw new Error(`${recordId} observation is invalid`);
      const admitted = await admitSessionInformationFlowObservation({
        authorizeCommit: requireSessionExecution.bind(null, execution, lease),
        sql: storage.sql,
        transactionSync: storage.transactionSync.bind(storage),
        organisationId: scope.organisationId,
        sessionId: lease.session.sessionId,
        turnId: lease.turn.turnId,
        authorityPartitionDigest: lease.authorityPartitionDigest,
        inputLabel,
        observation: evidence.value,
        observedAt: evidence.value.observedAt,
      });
      if (!admitted.ok)
        throw new Error(`${recordId} observation admission failed`);
      await requireSessionExecution(execution, lease);
    },
  };
}

export async function readMemberRecord<Value>(
  context: SessionToolContext,
  input: Readonly<{
    source: Exclude<MemberRecordSource["kind"], "page_record">;
    recordId: string;
    mayRead?: (member: OrganisationMember) => boolean;
    refusal: () => Error;
    read: (member: OrganisationMember) => Promise<Value>;
  }>,
): Promise<Value> {
  const member = await requireLiveMember(context, input.mayRead, input.refusal);
  const entry = await enterMemberRecord(
    context,
    { kind: input.source },
    input.recordId,
    "asked",
  );
  if (entry === null)
    throw new Error(`${input.recordId} context admission denied`);
  const value = await input.read(member);
  await entry.observe(value, false);
  return value;
}
