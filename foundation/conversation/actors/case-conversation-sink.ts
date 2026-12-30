import type { AuthorityPartition, RequestAuthority } from "@kiji-kinetics/contracts";
import type { Variant } from "@kiji-kinetics/type-utils";

import type { Env } from "@kiji-kinetics/kernel/env";
import {
  decideFlowSink,
  type CaseConversationSinkRefusal,
  type FlowBinding,
} from "@kiji-kinetics/authority/policy/index";
import type { FlowDecision } from "@kiji-kinetics/authority/policy/index";
import type { Result } from "@kiji-kinetics/kernel/result";
import { slackSurfaceParts } from "@kiji-kinetics/authority/slack/surface-parts";

export type AllowFlowDecision = Variant<FlowDecision, "allow">;

type ConversationDeliveryAuthority = Variant<
  RequestAuthority,
  "direct_conversation" | "shared_conversation" | "workflow"
>;

type CurrentConversationAuthority = {
  readonly requestAuthority: RequestAuthority;
  readonly authorityPartition: Pick<AuthorityPartition, "digest">;
};

export async function decideCaseConversationSink(
  currentAuthority: CurrentConversationAuthority,
  binding: FlowBinding,
  channelId: string,
  env: Env,
): Promise<Result<AllowFlowDecision, CaseConversationSinkRefusal>> {
  if (
    binding.authorityPartitionDigest !==
    currentAuthority.authorityPartition.digest
  )
    return refusal("case_flow_authority_partition_changed");
  return decideStoredFlowConversationSink(
    currentAuthority.requestAuthority,
    binding,
    channelId,
    env,
  );
}

export async function decideStoredFlowConversationSink(
  requestAuthority: RequestAuthority,
  binding: FlowBinding,
  channelId: string,
  env: Env,
): Promise<Result<AllowFlowDecision, CaseConversationSinkRefusal>> {
  const destinationAuthority = conversationDestinationAuthority(
    requestAuthority,
  );
  if (destinationAuthority === null)
    return refusal("case_flow_destination_invalid");
  if (
    destinationAuthority.kind !== "workflow" &&
    destinationAuthority.conversationId !== channelId
  )
    return refusal("case_flow_destination_mismatch");
  const decision = await decideFlowSink({
    binding,
    organisationAuthz: null,
    sink: {
      kind: "conversation_delivery",
      destinationAuthority,
      ...(destinationAuthority.kind !== "direct_conversation" &&
      (await slackSurfaceParts
        .use()
        .conversationReachesOutside(
          env,
          destinationAuthority,
          binding.flowLabel,
          channelId,
        ))
        ? { reachesOutside: true as const }
        : {}),
    },
  });
  return decision.kind === "allow"
    ? { ok: true, value: decision }
    : refusal(`case_flow_sink_${decision.kind}`);
}

function refusal(
  code: CaseConversationSinkRefusal["code"],
): Result<never, CaseConversationSinkRefusal> {
  return { ok: false, error: { code } };
}

function conversationDestinationAuthority(
  authority: RequestAuthority,
): ConversationDeliveryAuthority | null {
  switch (authority.kind) {
    case "direct_conversation":
    case "shared_conversation":
    case "workflow":
      return authority;
    case "agent_mailbox":
    case "whatsapp_support":
    case "control":
      return null;
  }
}
