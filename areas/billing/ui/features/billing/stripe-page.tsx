import React from "react";
import { controlRefusalCode } from "@kiji-kinetics/control/portal/control-client";
import type { PaymentPage } from "@kiji-kinetics/control-api/portal/billing";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { operationFailure } from "@kiji-kinetics/ui/operation-failure";
import { BillingUnavailableError, openBillingPayment } from "./api";

const MESSAGES = defineMessages({
  en: {
    managePayment: "Manage payment",
    ownerOnly: "Only the owner can set up or manage payment.",
    unavailable: "Billing is unavailable.",
    providerUnavailable: "Pantry could not reach Stripe. Try again.",
    pageFailed: "Pantry could not open the payment page. Try again.",
  },
  ja: {
    managePayment: "支払いを管理",
    ownerOnly: "支払いを設定・管理できるのはオーナーだけです。",
    unavailable: "請求を表示できません。",
    providerUnavailable:
      "Pantry は Stripe に接続できませんでした。もう一度お試しください。",
    pageFailed:
      "Pantry は支払いのページを開けませんでした。もう一度お試しください。",
  },
});

export function useStripePage(organisationId: string) {
  const language = useLanguage();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const go = async (page: PaymentPage): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      window.location.assign(
        await openBillingPayment(
          organisationId,
          page,
          `${window.location.pathname}${window.location.search}`,
        ),
      );
    } catch (caught) {
      setError(billingErrorMessage(language, caught));
      setBusy(false);
    }
  };
  return {
    busy,
    open: (page: PaymentPage): void => void go(page),
    problem:
      error === null ? null : (
        <p className="pantry-settings-problem" role="alert">
          {error}
        </p>
      ),
    messages: MESSAGES[language],
  };
}

export function billingErrorMessage(
  language: keyof typeof MESSAGES,
  error: unknown,
): string {
  const messages = MESSAGES[language];
  if (error instanceof BillingUnavailableError) return messages.unavailable;
  if (controlRefusalCode(error) === "billing_unavailable")
    return messages.providerUnavailable;
  return operationFailure(error, messages.pageFailed);
}
