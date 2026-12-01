import { gmailConnectorIdValue } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import { whatsappConnectorIdValue } from "@kiji-kinetics/area-inbox-contract/server/connector-ids";
import type { CaseInboxPart } from "@kiji-kinetics/conversation/actors/case/parts";

/** The Inbox part of the Case: the Connector of a mailbox or a WhatsApp number. */
export const caseInboxPart: CaseInboxPart = {
  triggerConnectorId(authority) {
    return authority.kind === "agent_mailbox"
      ? gmailConnectorIdValue(authority.integrationAccountId)
      : whatsappConnectorIdValue(authority.integrationAccountId);
  },
};
