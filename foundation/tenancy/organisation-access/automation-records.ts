import type { RequestAuthority } from "@kiji-kinetics/contracts";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Variant } from "@kiji-kinetics/type-utils";

export type AutomationRecordCondition = Readonly<{
  sql: string;
  bindings: readonly (string | number)[];
}>;

export type WorkflowAutomationRecords = Readonly<{
  workflowIsCurrent(
    authority: Variant<RequestAuthority, "workflow">,
  ): AutomationRecordCondition;
}>;

export const workflowAutomationRecords = definePort<WorkflowAutomationRecords>(
  "workflow_automation_records",
);

export type InboxAutomationRecords = Readonly<{
  agentMailboxIsCurrent(
    authority: Variant<RequestAuthority, "agent_mailbox">,
  ): AutomationRecordCondition;
  whatsAppSupportIsCurrent(
    authority: Variant<RequestAuthority, "whatsapp_support">,
  ): AutomationRecordCondition;
}>;

export const inboxAutomationRecords = definePort<InboxAutomationRecords>(
  "inbox_automation_records",
);
