import type { Env } from "@kiji-kinetics/kernel/env";
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { Variant } from "@kiji-kinetics/type-utils";

import type { OrganisationUserAuthority } from "@kiji-kinetics/tenancy/organisation-access/access";
import { decideCaseConversationSink } from "@kiji-kinetics/conversation/actors/case-conversation-sink";
import {
  compileTurnAuthority,
  type CompiledTurnAuthority,
} from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import {
  supplierPayoutReads,
  type SupplierPayoutRow,
} from "@kiji-kinetics/area-commerce-contract/server/supplier-payouts";
import type { OrganisationId, SessionId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  advanceInformationFlowContext,
  digestCanonical,
  flowBindingForContext,
  InformationFlowContext,
  ObservationEvidence,
  type FlowBinding,
  type FlowLabel,
} from "@kiji-kinetics/authority/policy/index";
import { readCurrentOrganisationPolicySnapshot } from "@kiji-kinetics/authority/policy-snapshot";
import {
  renderOutgoingPayouts,
  renderPayoutOutcome,
} from "./supplier-payout-cards";
import type { SupplierPayoutQuery } from "./supplier-payout-command";
import type { SlackCommandRole } from "./ingress-admission";

type SupplierPayoutReply =
  | Readonly<{ kind: "answer"; text: string }>
  | Readonly<{ kind: "not_permitted" }>;

const PAYOUT_READ_ROLES: readonly SlackCommandRole[] = [
  "owner",
  "admin",
  "operator",
];

const NOT_PERMITTED: SupplierPayoutReply = { kind: "not_permitted" };

export async function replyToSupplierPayoutQuery(
  input: Readonly<{
    env: Env;
    scope: OrganisationExecutionScope;
    membershipRole: SlackCommandRole;
    requestAuthority: Variant<
      RequestAuthority,
      "direct_conversation" | "shared_conversation"
    >;
    userAuthority: OrganisationUserAuthority;
    channelId: string;
    sessionId: SessionId;
    replyId: string;
    query: SupplierPayoutQuery;
    now: number;
  }>,
): Promise<SupplierPayoutReply> {
  if (!PAYOUT_READ_ROLES.includes(input.membershipRole)) return NOT_PERMITTED;
  const db = input.scope.database;
  const organisationId = input.scope.organisationId;
  const policy = await readCurrentOrganisationPolicySnapshot(
    db,
    organisationId,
  );
  if (!policy.ok) return NOT_PERMITTED;
  const authority = await compileTurnAuthority({
    db,
    accountAccess: input.scope.accountAccess,
    userAuthority: input.userAuthority,
    action: "execute",
    organisationId,
    requestAuthority: input.requestAuthority,
    policy: { version: policy.value.version },
  });
  if (!authority.ok) return NOT_PERMITTED;
  const payoutReads = supplierPayoutReads.use();
  const label = await payoutReads.supplierPayoutLabel({
    db,
    organisationId,
    grants: authority.value.effectiveGrantSet.selectedGrants,
  });
  if (label === null) return NOT_PERMITTED;

  const payouts =
    input.query.kind === "supplier"
      ? await payoutReads.listSupplierPayoutsForSupplier(
          db,
          organisationId,
          input.query.supplierId,
        )
      : await payoutReads.listUnresolvedSupplierPayouts(db, organisationId);
  const text = answerText(input.query, payouts);
  const binding = await payoutReplyBinding({
    authority: authority.value,
    organisationId,
    sessionId: input.sessionId,
    replyId: input.replyId,
    label,
    payouts,
    text,
    observedAt: input.now,
  });
  if (binding === null) return NOT_PERMITTED;
  const decision = await decideCaseConversationSink(
    authority.value,
    binding,
    input.channelId,
    input.env,
  );
  return decision.ok ? { kind: "answer", text } : NOT_PERMITTED;
}

async function payoutReplyBinding(
  input: Readonly<{
    authority: CompiledTurnAuthority;
    organisationId: OrganisationId;
    sessionId: SessionId;
    replyId: string;
    label: FlowLabel;
    payouts: readonly SupplierPayoutRow[];
    text: string;
    observedAt: number;
  }>,
): Promise<FlowBinding | null> {
  const context = await InformationFlowContext.create({
    organisationId: input.organisationId,
    sessionId: input.sessionId,
    authorityPartitionDigest: input.authority.authorityPartition.digest,
  });
  if (!context.ok) return null;
  const evidence = await ObservationEvidence.create({
    source: {
      kind: "organisation_record",
      organisationId: input.organisationId,
      recordId: "supplier-payouts",
    },
    sourceRevision: newestRevision(input.payouts),
    contentDigest: await digestCanonical(input.text),
    inputLabel: input.label,
    observedAt: input.observedAt,
  });
  if (!evidence.ok) return null;
  const advanced = await advanceInformationFlowContext({
    context: context.value,
    observation: evidence.value,
    inputLabel: input.label,
  });
  return advanced.ok
    ? flowBindingForContext(advanced.value.context, input.replyId)
    : null;
}

function newestRevision(payouts: readonly SupplierPayoutRow[]): number {
  let newest = 1;
  for (const payout of payouts)
    if (payout.revision > newest) newest = payout.revision;
  return newest;
}

function answerText(
  query: SupplierPayoutQuery,
  payouts: readonly SupplierPayoutRow[],
): string {
  if (query.kind !== "supplier") return renderOutgoingPayouts(payouts);
  return payouts.length === 0
    ? `Nothing has been paid to ${query.supplierId}.`
    : payouts.map(renderPayoutOutcome).join("\n");
}
