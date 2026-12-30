import { toast } from "sonner";

import { providerLabel } from "@kiji-kinetics/area-integrations-contract/ui/integration-catalogue";
import type { SupportDiagnostics } from "@kiji-kinetics/control-api/portal/settings";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const MESSAGES = defineMessages({
  en: {
    activationNeedsSupport: (reference: string) =>
      `Activation needs support. Quote reference ${reference} — it stays visible above the setup checklist.`,
    providerNotConnected: (provider: string, reference: string) =>
      `${provider} could not be connected. Support reference ${reference}.`,
  },
  ja: {
    activationNeedsSupport: (reference) =>
      `有効化にはサポートが必要です。参照番号 ${reference} をお伝えください。この番号は設定チェックリストの上に表示されたままです。`,
    providerNotConnected: (provider, reference) =>
      `${provider} を接続できませんでした。サポート参照番号: ${reference}`,
  },
});

export function ownSupportDiagnostics(
  diagnostics: SupportDiagnostics | null,
  active: { readonly id: string } | null,
): SupportDiagnostics | null {
  if (diagnostics === null || diagnostics.provider === null) return diagnostics;
  return active?.id === diagnostics.provider ? diagnostics : null;
}

export function announceSupportDiagnostics(
  diagnostics: SupportDiagnostics | null,
): void {
  if (diagnostics === null) return;
  console.error("[activation] Support diagnostics", {
    reference: diagnostics.supportReference,
    provider: diagnostics.provider,
    account: diagnostics.displayAccount,
    reason: diagnostics.reasonCode,
    occurredAt: new Date(diagnostics.occurredAt).toISOString(),
    retry: diagnostics.retryStatus,
    lastSuccessfulPhase: diagnostics.lastSuccessfulPhase,
    webhooks: diagnostics.webhookHealth,
    projectionRevision: diagnostics.projectionRevision,
  });
  const messages = MESSAGES[portalLanguage()];
  toast.error(
    diagnostics.provider === null
      ? messages.activationNeedsSupport(diagnostics.supportReference)
      : messages.providerNotConnected(
          providerLabel(diagnostics.provider),
          diagnostics.supportReference,
        ),
  );
}
