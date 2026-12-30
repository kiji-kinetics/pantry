import { defaultDenyPolicy } from "@kiji-kinetics/authority/policy-snapshot";
import { describe, expect, it } from "vitest";

import {
  FlowLabel,
  evaluateFlowLabelSink,
  organisationAuthzFromPolicy,
} from "@kiji-kinetics/authority/policy/information-flow/index";
import type { ContextVisibility } from "@kiji-kinetics/authority/authorization/access-grants/types";
import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { Variant } from "@kiji-kinetics/type-utils";

const DM_OWNER: ContextVisibility = {
  kind: "person",
  personId: "person_1",
};

const NO_ORGANISATION_RULES = organisationAuthzFromPolicy(
  defaultDenyPolicy({ now: 0 }),
);

describe("message attachment information-flow denial", function attachmentFlowSuite() {
  it("denies delivery to a destination the attachment's label does not admit", async function deniesForeignDestination() {
    const label = await attachmentLabel([DM_OWNER]);

    const decision = evaluateFlowLabelSink({
      organisationAuthz: NO_ORGANISATION_RULES,
      flowLabel: label,
      sink: {
        kind: "conversation_delivery",
        destinationAuthority: sharedConversation("channel_public"),
      },
    });

    expect(decision.kind).toBe("deny");
  });

  it("allows delivery back to the conversation that carried the file", async function allowsOriginatingConversation() {
    const label = await attachmentLabel([
      DM_OWNER,
      {
        kind: "conversation",
        integrationAccountId: "account_1",
        conversationId: "dm_1",
      },
    ]);

    const decision = evaluateFlowLabelSink({
      organisationAuthz: NO_ORGANISATION_RULES,
      flowLabel: label,
      sink: {
        kind: "conversation_delivery",
        destinationAuthority: directConversation("dm_1"),
      },
    });

    expect(decision.kind).toBe("allow");
  });

  it("denies a tool effect that would carry the file out of its audience", async function deniesToolEffect() {
    const label = await attachmentLabel([DM_OWNER]);

    const decision = evaluateFlowLabelSink({
      organisationAuthz: NO_ORGANISATION_RULES,
      flowLabel: label,
      sink: {
        kind: "tool_effect",
        destinationAuthority: sharedConversation("channel_other"),
        capabilityId: "commerce.action.propose",
        integrationAccountId: "account_other",
        resourceScope: "commerce_store:store_1",
        approvalSatisfied: false,
      },
    });

    expect(decision.kind).toBe("deny");
  });
});

async function attachmentLabel(
  readers: readonly ContextVisibility[],
): Promise<FlowLabel> {
  const created = await FlowLabel.create([
    {
      owner: { kind: "organisation", organisationId: "organisation_flow" },
      readers,
    },
  ]);

  if (!created.ok) {
    throw new Error(`attachment label fixture invalid: ${created.error.code}`);
  }

  return created.value;
}

function sharedConversation(
  conversationId: string,
): Variant<RequestAuthority, "shared_conversation"> {
  return {
    kind: "shared_conversation",
    organisationId: "organisation_flow",
    requesterPersonId: "person_1",
    membershipRevision: 1,
    role: "operator",
    connectorId: "connector_1",
    integrationAccountId: "account_1",
    conversationId,
  };
}

function directConversation(
  conversationId: string,
): Variant<RequestAuthority, "direct_conversation"> {
  return {
    kind: "direct_conversation",
    organisationId: "organisation_flow",
    requesterPersonId: "person_1",
    membershipRevision: 1,
    role: "operator",
    connectorId: "connector_1",
    integrationAccountId: "account_1",
    conversationId,
  };
}
