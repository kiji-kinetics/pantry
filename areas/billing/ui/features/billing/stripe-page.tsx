import React from "react";
import { ControlApiError } from "@kiji-kinetics/control/portal/control-client";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import {
  BillingUnavailableError,
  openBillingPayment,
  type StripePage,
} from "./api";

const MESSAGES = defineMessages({
  en: {
    managePayment: "Manage payment",
    ownerOnly: "Only the owner can set up or manage payment.",
    unavailable: "Billing is unavailable.",
    closed: "Your shop cannot buy this yet.",
    alreadySetUp: "Payment is set up. Use Manage payment to change it.",
    planActive: "Your shop has a plan. Use Manage payment to change it.",
    currencyFixed:
      "Your shop pays in the other currency. Load the page again to see its prices.",
    accountMissing: "Set up payment first.",
    providerUnavailable: "Pantry could not reach Stripe. Try again.",
    pageFailed: "Pantry could not open the payment page. Try again.",
  },
  ja: {
    managePayment: "支払いを管理",
    ownerOnly: "支払いを設定・管理できるのはオーナーだけです。",
    unavailable: "請求を表示できません。",
    closed: "この商品はまだ購入できません。",
    alreadySetUp:
      "支払いは設定済みです。変更するには「支払いを管理」を使ってください。",
    planActive:
      "すでにプランを契約しています。変更するには「支払いを管理」を使ってください。",
    currencyFixed:
      "お支払いの通貨が異なります。ページを再読み込みして価格を確認してください。",
    accountMissing: "先に支払いを設定してください。",
    providerUnavailable:
      "Pantry は Stripe に接続できませんでした。もう一度お試しください。",
    pageFailed:
      "Pantry は支払いのページを開けませんでした。もう一度お試しください。",
  },
});

/** Opens a Stripe page in this tab. Stripe returns the person to this page. */
export function useStripePage(organisationId: string) {
  const language = useLanguage();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const go = async (page: StripePage): Promise<void> => {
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
    open: (page: StripePage): void => void go(page),
    problem:
      error === null ? null : (
        <p className="pantry-settings-problem" role="alert">
          {error}
        </p>
      ),
    messages: MESSAGES[language],
  };
}

/** A short sentence for a refused read or a payment page that did not open. */
export function billingErrorMessage(
  language: keyof typeof MESSAGES,
  error: unknown,
): string {
  const messages = MESSAGES[language];
  if (error instanceof BillingUnavailableError) return messages.unavailable;
  // The control role check hides a route from a member who may not use it.
  if (error instanceof ControlApiError && error.status === 404)
    return messages.ownerOnly;
  const code =
    error instanceof ControlApiError &&
    isRecord(error.details) &&
    typeof error.details.error === "string"
      ? error.details.error
      : null;
  switch (code) {
    case "billing_closed":
      return messages.closed;
    case "billing_payment_already_set_up":
      return messages.alreadySetUp;
    case "billing_plan_active":
      return messages.planActive;
    case "billing_currency_fixed":
      return messages.currencyFixed;
    case "billing_account_missing":
      return messages.accountMissing;
    case "billing_provider_refused":
    case "billing_provider_unavailable":
    case "billing_unavailable":
      return messages.providerUnavailable;
    default:
      return error instanceof Error ? error.message : messages.pageFailed;
  }
}
