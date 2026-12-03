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

/**
 * Every integration dialog reads the organisation's newest open support
 * reference, whichever provider it belongs to. A provider's failure is news
 * only in that provider's own dialog: an old Stripe Connect failure must not
 * appear when the owner opens the AI account. An activation failure has no
 * provider and belongs to every dialog.
 */
export function ownSupportDiagnostics(
  diagnostics: SupportDiagnostics | null,
  active: { readonly id: string } | null,
): SupportDiagnostics | null {
  if (diagnostics === null || diagnostics.provider === null) return diagnostics;
  return active?.id === diagnostics.provider ? diagnostics : null;
}

/**
 * Activation failures are support material, not page furniture: the full fact
 * sheet goes to the console for a bug report, and the toast carries the one
 * thing worth retyping: the support reference.
 */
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
