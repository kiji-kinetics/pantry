import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { nativeChatAudienceMatchesAuthority } from "./native-audience";
import { digestCanonical } from "./digest";
import {
  audiencesForDestination,
  labelAllowsAudiences,
  policyAllowsAudiences,
  labelAllowsRecipient,
  parseFlowRecipient,
  policyLevel,
  type FlowLabel,
} from "./labels";
import { digestFlowBinding, type FlowBinding } from "./oac";
import { CAPABILITY_KEYS } from "../../authorization/capability-catalogue";
import type {
  CanonicalFlowPolicy,
  ConversationDeliverySink,
  FlowAudience,
  FlowDecision,
  FlowDecisionReason,
  FlowLabelDecision,
  FlowRecipient,
  FlowSink,
  ToolEffectSink,
} from "./types";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  decideOrganisationToolEffect,
  readCurrentOrganisationAuthz,
  type CurrentOrganisationAuthz,
} from "./organisation-authz";
import { parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";

const EVERY_ROLE: readonly FlowAudience[] = [
  { kind: "organisation_role", role: "owner" },
  { kind: "organisation_role", role: "admin" },
  { kind: "organisation_role", role: "operator" },
  { kind: "organisation_role", role: "viewer" },
];

type SinkWithoutToolEffect =
  | Exclude<FlowSink, { kind: "native_chat" | "tool_effect" }>
  | Readonly<{
      kind: "native_chat";
      audience: Variant<FlowSink, "native_chat">["audience"];
      sink: Exclude<
        Variant<FlowSink, "native_chat">["sink"],
        { kind: "tool_effect" }
      >;
    }>;

export type FlowSinkCheck =
  | Readonly<{
      readonly flowLabel: FlowLabel;
      readonly sink: FlowSink;
      readonly organisationAuthz: CurrentOrganisationAuthz;
    }>
  | Readonly<{
      readonly flowLabel: FlowLabel;
      readonly sink: SinkWithoutToolEffect;
      readonly organisationAuthz: null;
    }>;

export async function currentFlowSinkCheck(
  input: Readonly<{
    readonly db: OrganisationDatabase;
    readonly flowLabel: FlowLabel;
    readonly sink: FlowSink;
  }>,
): Promise<Result<FlowSinkCheck, string>> {
  if (isSinkWithoutToolEffect(input.sink))
    return {
      ok: true,
      value: {
        flowLabel: input.flowLabel,
        sink: input.sink,
        organisationAuthz: null,
      },
    };
  const effect =
    input.sink.kind === "native_chat" ? input.sink.sink : input.sink;
  const organisationId = parseOrganisationId(
    effect.destinationAuthority.organisationId,
  );
  if (!organisationId.ok)
    return { ok: false, error: "organisation_id_invalid" };
  const organisationAuthz = await readCurrentOrganisationAuthz(
    input.db,
    organisationId.value,
  );
  if (!organisationAuthz.ok) return organisationAuthz;
  return {
    ok: true,
    value: {
      flowLabel: input.flowLabel,
      sink: input.sink,
      organisationAuthz: organisationAuthz.value,
    },
  };
}

function isSinkWithoutToolEffect(
  sink: FlowSink,
): sink is SinkWithoutToolEffect {
  return (
    sink.kind !== "tool_effect" &&
    (sink.kind !== "native_chat" || sink.sink.kind !== "tool_effect")
  );
}

export function evaluateFlowLabelSink(input: FlowSinkCheck): FlowLabelDecision {
  const sink: Exclude<FlowSink, { kind: "native_chat" }> =
    input.sink.kind === "native_chat" ? input.sink.sink : input.sink;
  if (
    input.sink.kind === "native_chat" &&
    !nativeChatAudienceMatchesAuthority(
      input.sink.audience,
      input.sink.sink.destinationAuthority,
    )
  ) {
    return {
      kind: "deny",
      reason: audienceNotPermittedReason(),
    };
  }
  const audiences =
    sink.kind === "tool_effect" && sink.readByEveryMember !== undefined
      ? [...EVERY_ROLE, ...sink.readByEveryMember.sharedWith]
      : input.sink.kind === "native_chat"
        ? input.sink.audience.readers
        : sink.kind === "typesafe_system_one"
          ? sink.processing.kind === "public_fixture"
            ? []
            : audiencesForDestination(sink.processing.authority)
          : audiencesForDestination(sink.destinationAuthority);
  if (
    sink.kind === "typesafe_system_one" &&
    !validTypeSafeSink(input.flowLabel, sink)
  ) {
    return {
      kind: "deny",
      reason: audienceNotPermittedReason(),
    };
  }
  if (sink.kind === "typesafe_system_one") {
    if (
      !labelAllowsAudiences(input.flowLabel, audiences) ||
      !labelAllowsRecipient(input.flowLabel, null)
    )
      return {
        kind: "deny",
        reason: audienceNotPermittedReason(),
      };
    return { kind: "allow" };
  }
  const exit = decideExit(
    input.flowLabel,
    audiences,
    sink,
    sink.kind === "tool_effect" && sink.readByEveryMember !== undefined
      ? sink.readByEveryMember.sharedWith
      : null,
  );
  if (exit.kind !== "allow") return exit;
  if (sink.kind !== "tool_effect") return { kind: "allow" };
  if (input.organisationAuthz === null)
    return {
      kind: "deny",
      reason: audienceNotPermittedReason(),
    };
  const rules = decideOrganisationToolEffect(input.organisationAuthz, sink);
  if (rules.kind !== "allow") return rules;
  return decideWriter(input.flowLabel, sink);
}

function decideWriter(
  label: FlowLabel,
  sink: ToolEffectSink,
): FlowLabelDecision {
  if (!toolEffectAsksAfterOutsideText(label, sink)) return { kind: "allow" };
  return {
    kind: "approval_required",
    reason: {
      code: "outside_written",
      ruleId: null,
      reasonCode: "aifc.outside_written",
    },
  };
}

export async function decideFlowSink(
  input: DistributiveOmit<FlowSinkCheck, "flowLabel"> &
    Readonly<{ readonly binding: FlowBinding }>,
): Promise<FlowDecision> {
  const flowBindingDigest = await digestFlowBinding(input.binding);
  const evaluated = evaluateFlowLabelSink(
    input.organisationAuthz === null
      ? {
          flowLabel: input.binding.flowLabel,
          sink: input.sink,
          organisationAuthz: null,
        }
      : {
          flowLabel: input.binding.flowLabel,
          sink: input.sink,
          organisationAuthz: input.organisationAuthz,
        },
  );
  const decisionDigest = await computeDecisionDigest(
    evaluated.kind,
    flowBindingDigest,
    input.sink,
    evaluated.kind === "allow" ? null : evaluated.reason,
  );
  switch (evaluated.kind) {
    case "allow":
      return { kind: "allow", flowBindingDigest, decisionDigest };
    case "approval_required":
      return {
        kind: "approval_required",
        flowBindingDigest,
        decisionDigest,
        reason: evaluated.reason,
      };
    case "deny":
      return {
        kind: "deny",
        flowBindingDigest,
        decisionDigest,
        reason: evaluated.reason,
      };
  }
}

export async function approvedOutputDecision(
  binding: FlowBinding,
  requestId: string,
): Promise<Readonly<{ flowBindingDigest: string; decisionDigest: string }>> {
  const flowBindingDigest = await digestFlowBinding(binding);
  return {
    flowBindingDigest,
    decisionDigest: await digestCanonical({
      effect: "approved",
      flowBindingDigest,
      requestId,
    }),
  };
}

function decideExit(
  label: FlowLabel,
  audiences: readonly FlowAudience[],
  sink: ConversationDeliverySink | ToolEffectSink,
  sharedWithEveryMember: readonly FlowAudience[] | null,
): FlowLabelDecision {
  const recipientBound = sinkSendsToRecipient(sink);
  const outside = sinkReachesOutside(sink);
  const otherService =
    outside &&
    sink.kind === "tool_effect" &&
    OTHER_SERVICE_CAPABILITIES.has(sink.capabilityId);
  let needsApproval = false;
  for (const policy of label.policies) {
    if (policy.owner.kind === "recipient_constraint") {
      if (recipientBound && !isBoundRecipient(policy.owner.recipient, sink))
        return {
          kind: "deny",
          reason: {
            code: "audience_not_permitted",
            ruleId: null,
            reasonCode: "aifc.other_recipient",
          },
        };
      continue;
    }
    const level = policyLevel(policy);
    if (otherService && level === "internal") {
      if (cameFromDestination(policy, sink)) continue;
    } else if (
      sharedWithEveryMember !== null && level === "private"
        ? policyAllowsAudiences(policy, sharedWithEveryMember) ||
          EVERY_ROLE.every((role) => policyAllowsAudiences(policy, [role]))
        : policyAllowsAudiences(policy, audiences)
    )
      continue;
    if (level === "private") return denied();
    if (outside) needsApproval = true;
  }
  return needsApproval
    ? {
        kind: "approval_required",
        reason: {
          code: "audience_not_permitted",
          ruleId: null,
          reasonCode: "aifc.outside_organisation",
        },
      }
    : { kind: "allow" };
}

/**
 * The capabilities whose effect stays inside the Organisation or its connected
 * tools. `pnpm lint:ifc-boundaries` refuses a tool effect whose capability is in
 * no class set here. An operation says in its own definition where its content
 * goes (FND-12), so its capability is here only when a tool uses it too.
 *
 * @public `scripts/check-ifc-destinations.mjs` reads this declaration from the
 * source text.
 */
export const INSIDE_CAPABILITIES: ReadonlySet<string> = new Set([
  CAPABILITY_KEYS.commerceMenuDraftEdit,
  CAPABILITY_KEYS.commerceWorkflowCanvasMove,
  CAPABILITY_KEYS.commerceSupplyCostSave,
  CAPABILITY_KEYS.commerceSupplierCreate,
  CAPABILITY_KEYS.kitchenPhysicsRun,
  CAPABILITY_KEYS.organisationLogoChange,
  CAPABILITY_KEYS.booksEntryPropose,
  CAPABILITY_KEYS.messageLinkRead,
  CAPABILITY_KEYS.slackMessagePropose,
  "commerce.action.propose",
]);

export function toolEffectAsksAfterOutsideText(
  label: FlowLabel,
  sink: ToolEffectSink,
): boolean {
  return (
    label.writer === "outside" &&
    !sink.approvalSatisfied &&
    !PASSES_AFTER_OUTSIDE_TEXT.has(sink.capabilityId)
  );
}

const PASSES_AFTER_OUTSIDE_TEXT: ReadonlySet<string> = new Set([
  CAPABILITY_KEYS.emailReplyPropose,
  CAPABILITY_KEYS.emailOperationalPropose,
  CAPABILITY_KEYS.slackMessagePropose,
  CAPABILITY_KEYS.marketingEmailDraftEdit,
  "commerce.action.propose",
  CAPABILITY_KEYS.messageLinkRead,
]);

const RECIPIENT_CAPABILITIES: ReadonlySet<string> = new Set([
  CAPABILITY_KEYS.emailReplyPropose,
  CAPABILITY_KEYS.emailOperationalPropose,
  CAPABILITY_KEYS.whatsappSupportReplySend,
  CAPABILITY_KEYS.inboxMailReplySend,
]);

const OUTSIDE_CAPABILITIES: ReadonlySet<string> = new Set([
  CAPABILITY_KEYS.whatsappSupportReplySend,
  CAPABILITY_KEYS.commerceCatalogPublish,
  CAPABILITY_KEYS.commerceCatalogUpdateDescription,
]);

const OTHER_SERVICE_CAPABILITIES: ReadonlySet<string> = new Set([]);

export function capabilityReachesOutside(capabilityId: string): boolean {
  return [
    RECIPIENT_CAPABILITIES,
    OUTSIDE_CAPABILITIES,
    OTHER_SERVICE_CAPABILITIES,
  ].some((outside) => outside.has(capabilityId));
}

function cameFromDestination(
  policy: CanonicalFlowPolicy,
  sink: ConversationDeliverySink | ToolEffectSink,
): boolean {
  return (
    sink.kind === "tool_effect" &&
    policy.owner.kind === "integration_resource" &&
    policy.owner.integrationAccountId === sink.integrationAccountId &&
    policy.owner.resourceScope === sink.resourceScope
  );
}

function sinkSendsToRecipient(
  sink: ConversationDeliverySink | ToolEffectSink,
): boolean {
  return (
    sink.kind === "tool_effect" &&
    (sink.recipient !== undefined ||
      RECIPIENT_CAPABILITIES.has(sink.capabilityId))
  );
}

function sinkReachesOutside(
  sink: ConversationDeliverySink | ToolEffectSink,
): boolean {
  return sink.kind === "conversation_delivery"
    ? sink.reachesOutside === true
    : (OUTSIDE_CAPABILITIES.has(sink.capabilityId) ||
        OTHER_SERVICE_CAPABILITIES.has(sink.capabilityId)) &&
        !sink.approvalSatisfied;
}

function isBoundRecipient(
  bound: FlowRecipient,
  sink: ConversationDeliverySink | ToolEffectSink,
): boolean {
  if (sink.kind !== "tool_effect") return false;
  const named = parseFlowRecipient(sink.recipient ?? null);
  return named !== null && JSON.stringify(named) === JSON.stringify(bound);
}

function denied(): FlowLabelDecision {
  return {
    kind: "deny",
    reason: audienceNotPermittedReason(),
  };
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

function validTypeSafeSink(
  label: FlowLabel,
  sink: Variant<FlowSink, "typesafe_system_one">,
): boolean {
  if (
    sink.organisationId.length === 0 ||
    (sink.funding.kind !== "pantry_platform" &&
      (sink.funding.kind !== "organisation_byo" ||
        !Number.isSafeInteger(sink.funding.connectionRevision) ||
        sink.funding.connectionRevision < 1))
  )
    return false;
  if (sink.processing.kind === "public_fixture") {
    if (
      !Number.isSafeInteger(sink.processing.fixtureRevision) ||
      sink.processing.fixtureRevision < 1 ||
      label.policies.length !== 0
    )
      return false;
  } else if (
    sink.processing.authority.organisationId !== sink.organisationId ||
    label.policies.length === 0
  )
    return false;
  for (const policy of label.policies) {
    if (
      policy.owner.kind !== "platform" &&
      policy.owner.organisationId !== sink.organisationId
    )
      return false;
  }
  return true;
}

function audienceNotPermittedReason(): FlowDecisionReason {
  return {
    code: "audience_not_permitted",
    ruleId: null,
    reasonCode: "aifc.audience_not_permitted",
  };
}

async function computeDecisionDigest(
  effect: FlowDecision["kind"],
  flowBindingDigest: string,
  sink: FlowSink,
  reason: FlowDecisionReason | null,
): Promise<string> {
  return digestCanonical({ effect, flowBindingDigest, sink, reason });
}

export type CaseConversationSinkRefusal = {
  readonly code:
    | "case_flow_authority_partition_changed"
    | "case_flow_destination_invalid"
    | "case_flow_destination_mismatch"
    | `case_flow_sink_${Exclude<FlowDecision["kind"], "allow">}`;
};

export function sinkRefusalAsksPerson(code: string): boolean {
  return (
    code === "case_flow_sink_deny" ||
    code === "case_flow_sink_approval_required"
  );
}
