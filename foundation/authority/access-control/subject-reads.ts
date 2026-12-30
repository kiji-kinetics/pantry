import type { RequestAuthority } from "@kiji-kinetics/contracts";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type {
  IntegrationAccountId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { GrantSubject } from "../authorization/access-grants/types";

export type SubjectSource = Readonly<{
  reference: string;
  option: string;
}>;

export function subjectSourcesSql(
  sources: readonly SubjectSource[],
  column: keyof SubjectSource,
): string {
  return sources.map((source) => source[column]).join(`
      UNION ALL
      `);
}

export type InboxSubjectReads = Readonly<{
  subjectSources: readonly SubjectSource[];
  agentMailboxAuthorityIsLive(
    db: OrganisationDatabase,
    authority: Variant<RequestAuthority, "agent_mailbox">,
  ): Promise<boolean>;
  whatsAppSupportAuthorityIsLive(
    db: OrganisationDatabase,
    authority: Variant<RequestAuthority, "whatsapp_support">,
  ): Promise<boolean>;
  mailboxPolicyVersion(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    integrationAccountId: IntegrationAccountId,
  ): Promise<number | null>;
  whatsAppPolicyVersion(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    integrationAccountId: IntegrationAccountId,
  ): Promise<number | null>;
  agentMailboxBindingIsCurrent(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    subject: Variant<GrantSubject, "agent_mailbox">,
  ): Promise<boolean>;
  whatsAppSupportBindingIsCurrent(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    subject: Variant<GrantSubject, "whatsapp_support">,
  ): Promise<boolean>;
}>;

export const inboxSubjectReads = definePort<InboxSubjectReads>(
  "inbox_subject_reads",
);

export type WorkflowSubjectReads = Readonly<{
  subjectSources: readonly SubjectSource[];
  cueSubscriptionAuthorityIsLive(
    db: OrganisationDatabase,
    authority: Variant<RequestAuthority, "workflow">,
  ): Promise<boolean>;
  scheduleBindingAuthorityIsLive(
    db: OrganisationDatabase,
    authority: Variant<RequestAuthority, "workflow">,
  ): Promise<boolean>;
  cueSubscriptionIsCurrent(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    subject: Variant<GrantSubject, "workflow">,
  ): Promise<boolean>;
  scheduleBindingIsCurrent(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    subject: Variant<GrantSubject, "workflow">,
  ): Promise<boolean>;
}>;

export const workflowSubjectReads = definePort<WorkflowSubjectReads>(
  "workflow_subject_reads",
);

export type ConversationSubjectReads = Readonly<{
  subjectSources: readonly SubjectSource[];
}>;

export const conversationSubjectReads = definePort<ConversationSubjectReads>(
  "conversation_subject_reads",
);

export function subjectSources(): readonly SubjectSource[] {
  return [
    ...conversationSubjectReads.use().subjectSources,
    ...workflowSubjectReads.use().subjectSources,
    ...inboxSubjectReads.use().subjectSources,
  ];
}
