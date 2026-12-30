import React from "react";
import {
  WhatsAppIntegrationPanel,
  type WhatsAppInstallationOption,
} from "../../pages/whatsapp";
import type { MailboxInstallationOption } from "@kiji-kinetics/area-inbox-contract/ui/pages/agent-mailbox";

export function InstalledAgentsWhatsAppPanel(
  props: Omit<
    React.ComponentProps<typeof WhatsAppIntegrationPanel>,
    "installations"
  > & { readonly agents: readonly MailboxInstallationOption[] },
): React.ReactNode {
  const { agents, ...panel } = props;
  return (
    <WhatsAppIntegrationPanel
      {...panel}
      installations={agents.flatMap(installedAgentOption)}
    />
  );
}

function installedAgentOption(
  option: MailboxInstallationOption,
): readonly WhatsAppInstallationOption[] {
  return option.kind === "ready"
    ? [{ installationId: option.installationId, label: option.label }]
    : [];
}
