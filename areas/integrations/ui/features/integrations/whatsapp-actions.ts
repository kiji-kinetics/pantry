import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import type {
  IntegrationsPageActions,
  IntegrationsRouteMutationContext,
  WhatsAppPanelActions,
} from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import type {
  WhatsAppAccountView,
  WhatsAppPolicyDraft,
} from "@kiji-kinetics/control-api/portal/whatsapp";
import { runIntegrationsCommand } from "./page-actions";

const MESSAGES = defineMessages({
  en: {
    turnedOn: (number: string) => `The agent helps the customers of ${number}.`,
    saved: "The settings of the number are saved.",
    resumed: "Processing resumed.",
    turnedOff: "Processing is off. New messages stay in WhatsApp.",
    revoked: "WhatsApp access revoked.",
  },
  ja: {
    turnedOn: (number) =>
      `${number} のお客様に、エージェントが対応するようになりました。`,
    saved: "番号の設定を保存しました。",
    resumed: "処理を再開しました。",
    turnedOff: "処理をオフにしました。新しいメッセージは WhatsApp に残ります。",
    revoked: "WhatsApp へのアクセスを取り消しました。",
  },
});

export function createWhatsAppPanelActions(
  context: IntegrationsRouteMutationContext,
  pageActions: IntegrationsPageActions,
): WhatsAppPanelActions {
  return {
    connect: pageActions.connectWhatsApp,
    cancelConnection: pageActions.cancelProviderAuthorization,
    save: saveWhatsAppNumber.bind(null, context),
    resume: runNumberCommand.bind(null, context, "resume_whatsapp", "resumed"),
    disable: runNumberCommand.bind(
      null,
      context,
      "disable_whatsapp",
      "turnedOff",
    ),
    revoke: runNumberCommand.bind(null, context, "revoke_whatsapp", "revoked"),
  };
}

function saveWhatsAppNumber(
  context: IntegrationsRouteMutationContext,
  {
    integrationAccountId,
    displayPhoneNumber,
    policy,
  }: Pick<
    WhatsAppAccountView,
    "integrationAccountId" | "displayPhoneNumber" | "policy"
  >,
  agentId: string,
  settings: WhatsAppPolicyDraft,
): Promise<void> {
  const messages = MESSAGES[portalLanguage()];
  const on = policy.kind === "enabled";
  return runIntegrationsCommand(
    context,
    {
      kind: on ? "save_whatsapp" : "turn_on_whatsapp",
      integrationAccountId,
      agentId,
      settings,
    },
    { kind: "integration_account", integrationAccountId },
    on ? messages.saved : messages.turnedOn(displayPhoneNumber),
  );
}

function runNumberCommand(
  context: IntegrationsRouteMutationContext,
  kind: "resume_whatsapp" | "disable_whatsapp" | "revoke_whatsapp",
  done: "resumed" | "turnedOff" | "revoked",
  integrationAccountId: string,
): Promise<void> {
  return runIntegrationsCommand(
    context,
    { kind, integrationAccountId },
    { kind: "integration_account", integrationAccountId },
    MESSAGES[portalLanguage()][done],
  );
}
