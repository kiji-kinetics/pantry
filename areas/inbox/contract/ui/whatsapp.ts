import type { WhatsAppSettings } from "@kiji-kinetics/control-api";

export function whatsappSettingsInput(
  accountId: string,
  agentId: string | null,
  settings: Partial<WhatsAppSettings>,
) {
  return {
    accountId,
    agent: agentId,
    settings: {
      agentMode: settings.agentMode ?? null,
      alwaysWaitTopics: settings.alwaysWaitTopics ?? null,
      relevantTopics: settings.relevantMessageTopics ?? null,
      acknowledgement: settings.automaticAcknowledgementText ?? null,
      activeChats: settings.maxActiveCases ?? null,
      messagesEachHour: settings.maxMessagesPerHour ?? null,
      tokensEachDay: settings.dailyAgentTokenBudget ?? null,
      messageBytes: settings.maxMessageBytes ?? null,
      messagesEachChat: settings.maxActiveCaseMessages ?? null,
      bytesEachChat: settings.maxActiveCaseBytes ?? null,
      waitSeconds: settings.debounceSeconds ?? null,
    },
  };
}

export function whatsappAccountsPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/whatsapp-accounts`;
}

export function whatsappAccountRevokePath(
  organisationId: string,
  integrationAccountId: string,
): string {
  return `${whatsappAccountsPath(organisationId)}/${encodeURIComponent(integrationAccountId)}/revoke`;
}

function whatsappRepliesPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/whatsapp-replies`;
}

export function whatsappReplyPath(
  organisationId: string,
  proposalId: string,
): string {
  return `${whatsappRepliesPath(organisationId)}/${encodeURIComponent(proposalId)}`;
}

export function whatsappCasePath(
  organisationId: string,
  caseId: string,
): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/whatsapp-cases/${encodeURIComponent(caseId)}`;
}
