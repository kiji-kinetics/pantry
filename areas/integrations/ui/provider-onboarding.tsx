import React from "react";

import { formatRelativeTime } from "@kiji-kinetics/ui/formatting";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

/**
 * The text of a provider sign-in. This file is public, so it reads no Portal
 * state: the caller passes the language.
 */
export const PROVIDER_ONBOARDING_MESSAGES = defineMessages({
  en: {
    cancel: "Cancel",
    opening: (service: string) => `Opening ${service}…`,
    /** A sign-in window that is open: "Waiting for Google…". */
    waitingFor: (service: string) => `Waiting for ${service}…`,
    openingInWindow: (service: string) => `Opening ${service} in a new window…`,
    lastAttempt: (when: string) => `Your last attempt (${when}) didn’t finish.`,
    nothingStored: (summary: string) =>
      `${summary} Nothing was stored, and anything already connected is unchanged.`,
    supportReference: (nextStep: string) => `${nextStep} Support reference:`,
    /** What went wrong at the provider, and what to do, by reason code. */
    failures: {
      authorization_cancelled: {
        summary: (service: string) =>
          `The ${service} sign-in was closed or declined before it finished.`,
        nextStep: "Start again when you're ready.",
      },
      authorization_expired: {
        summary: (service: string) =>
          `The ${service} sign-in sat idle too long and expired.`,
        nextStep: "Start again.",
      },
      provider_scope_missing: {
        summary: (service: string) =>
          `${service} didn't grant every permission that Kiji Pantry asked for.`,
        nextStep:
          "Try again. On the consent screen, tick every box before you continue.",
      },
      provider_account_already_claimed: {
        summary: (service: string) =>
          `This ${service} account is already connected to another Kiji Pantry organisation.`,
        nextStep:
          "Use a different account, or delete the other organisation first.",
      },
      provider_account_ineligible: {
        summary: (service: string) =>
          `${service} finished the sign-in without an account that Kiji Pantry can use.`,
        nextStep: "Try again with a different account.",
      },
      provider_asset_missing: {
        summary: (service: string) =>
          `${service} finished the sign-in without sharing the business account that Kiji Pantry needs.`,
        nextStep: "Try again and choose the account before finishing.",
      },
      provider_environment_mismatch: {
        summary: (service: string) =>
          `The ${service} account belongs to a different environment than this workspace.`,
        nextStep: "Connect an account that matches this workspace.",
      },
      provider_distribution_disabled: {
        summary: (service: string) =>
          `This Kiji Pantry deployment isn't set up for ${service} connections yet.`,
        nextStep:
          "Nothing for you to fix. Contact support and quote the reference below.",
      },
      provider_state_invalid: {
        summary: (service: string) =>
          `Pantry couldn't verify what ${service} sent back.`,
        nextStep: "Start a new connection.",
      },
      provider_unavailable: {
        summary: (service: string) => `${service} didn't answer in time.`,
        nextStep: "Try again in a few minutes.",
      },
      credential_verification_failed: {
        summary: () => "Pantry couldn't store the connection securely.",
        nextStep: "Try again. Contact support if it happens twice.",
      },
      other: {
        summary: () => "The connection couldn't be completed.",
        nextStep:
          "Try again. If it keeps failing, contact support and quote the reference below.",
      },
    },
  },
  ja: {
    cancel: "キャンセル",
    opening: (service) => `${service} を開いています…`,
    waitingFor: (service) => `${service} を待っています…`,
    openingInWindow: (service) => `${service} を新しい画面で開いています…`,
    lastAttempt: (when) => `前回の接続（${when}）は完了しませんでした。`,
    nothingStored: (summary) =>
      `${summary}何も保存していません。接続済みのものはそのままです。`,
    supportReference: (nextStep) => `${nextStep}サポート用の参照番号:`,
    failures: {
      authorization_cancelled: {
        summary: (service) =>
          `${service} のログインは、終わる前に閉じられたか、拒否されました。`,
        nextStep: "準備ができたら、もう一度始めてください。",
      },
      authorization_expired: {
        summary: (service) =>
          `${service} のログインが長い間操作されず、期限が切れました。`,
        nextStep: "もう一度始めてください。",
      },
      provider_scope_missing: {
        summary: (service) =>
          `${service} が、Kiji Pantry の求めた権限の一部を許可しませんでした。`,
        nextStep:
          "もう一度お試しください。同意画面では、すべての項目にチェックを入れてから続けてください。",
      },
      provider_account_already_claimed: {
        summary: (service) =>
          `この ${service} アカウントは、すでに Kiji Pantry の別の組織に接続されています。`,
        nextStep:
          "別のアカウントを使うか、先にもう一方の組織を削除してください。",
      },
      provider_account_ineligible: {
        summary: (service) =>
          `${service} のログインは終わりましたが、Kiji Pantry が使えるアカウントがありませんでした。`,
        nextStep: "別のアカウントでもう一度お試しください。",
      },
      provider_asset_missing: {
        summary: (service) =>
          `${service} のログインは終わりましたが、Kiji Pantry に必要なビジネスアカウントが共有されませんでした。`,
        nextStep:
          "もう一度お試しください。終える前にアカウントを選んでください。",
      },
      provider_environment_mismatch: {
        summary: (service) =>
          `この ${service} アカウントは、このワークスペースとは別の環境のものです。`,
        nextStep: "このワークスペースに合うアカウントを接続してください。",
      },
      provider_distribution_disabled: {
        summary: (service) =>
          `この Kiji Pantry の環境では、${service} の接続をまだ設定していません。`,
        nextStep:
          "お客様側で直すものはありません。サポートに連絡し、下の参照番号を伝えてください。",
      },
      provider_state_invalid: {
        summary: (service) =>
          `${service} から返された内容を Pantry が確認できませんでした。`,
        nextStep: "新しい接続を始めてください。",
      },
      provider_unavailable: {
        summary: (service) => `${service} が時間内に応答しませんでした。`,
        nextStep: "数分後にもう一度お試しください。",
      },
      credential_verification_failed: {
        summary: () => "Pantry が接続を安全に保存できませんでした。",
        nextStep:
          "もう一度お試しください。2回続けて起きる場合は、サポートにお問い合わせください。",
      },
      other: {
        summary: () => "接続を完了できませんでした。",
        nextStep:
          "もう一度お試しください。失敗が続く場合は、サポートに連絡し、下の参照番号を伝えてください。",
      },
    },
  },
});

type OnboardingMessages = (typeof PROVIDER_ONBOARDING_MESSAGES)["en"];
type FailureKey = keyof OnboardingMessages["failures"];

/**
 * The pieces every provider onboarding card shares: the one primary action
 * with its progress spoken aloud, and the dated record of a last attempt that
 * did not finish. File storage, email, and WhatsApp compose these with their
 * own copy; nothing here knows a provider by name.
 */

/**
 * Where one provider's connection stands, from the pieces the route keeps:
 * the in-flight start request, the consent window it is waiting on, and the
 * last failure it recorded. At most one of them holds at a time.
 */
export type ProviderConnectionState =
  | { readonly kind: "idle" }
  | { readonly kind: "opening" }
  | { readonly kind: "waiting" }
  | { readonly kind: "failed"; readonly message: string };

/**
 * The organisation's latest connection attempt that failed at the provider
 * callback, as the control plane recorded it. It stays until a later attempt
 * for the same provider succeeds, so it is dated rather than treated as live.
 */
export type ProviderAttemptDiagnostics = {
  readonly provider: string;
  readonly supportReference: string;
  readonly reasonCode: string;
  readonly occurredAt: number;
};

export type ProviderAttemptFailureCopy = {
  /** What went wrong, in the operator's words. */
  readonly summary: string;
  /** What to do about it. */
  readonly nextStep: string;
};

/**
 * The one primary action of an onboarding card. The button names what it is
 * doing, a live region narrates the wait, a cancel appears only while a
 * consent window is open, and the help and error text are tied to the button.
 */
export function ProviderConnectAction(props: {
  readonly id: string;
  /** The service whose window opens, as the operator knows it (Meta, Google, Dropbox). */
  readonly service: string;
  readonly label: string;
  readonly state: ProviderConnectionState;
  /** Held closed by something outside the state, such as a missing deployment credential. */
  readonly disabled: boolean;
  readonly connect: () => Promise<void>;
  readonly cancel: () => void;
  /** A line under the button; null when the card already says it. */
  readonly help: string | null;
  readonly waitingHint: string;
  /** The caller passes `useLanguage()`. */
  readonly language: Language;
}): React.ReactNode {
  const messages = PROVIDER_ONBOARDING_MESSAGES[props.language];
  const helpId = `${props.id}-help`;
  const errorId = `${props.id}-error`;
  const busy = props.state.kind === "opening" || props.state.kind === "waiting";
  return (
    <>
      <div className="connection-actions provider-onboarding-actions">
        <button
          type="button"
          className="connection-primary-action"
          onClick={props.connect}
          disabled={props.disabled || busy}
          aria-describedby={
            [
              props.help === null ? null : helpId,
              props.state.kind === "failed" ? errorId : null,
            ]
              .filter(isPresent)
              .join(" ") || undefined
          }
        >
          {providerConnectLabel(
            messages,
            props.state,
            props.service,
            props.label,
          )}
        </button>
        {props.state.kind === "waiting" ? (
          <button type="button" onClick={props.cancel}>
            {messages.cancel}
          </button>
        ) : null}
        {props.help === null ? null : (
          <p id={helpId} className="notice-text">
            {props.help}
          </p>
        )}
      </div>
      <p className="provider-onboarding-status" role="status">
        {providerConnectProgress(
          messages,
          props.state,
          props.service,
          props.waitingHint,
        )}
      </p>
      {props.state.kind === "failed" ? (
        <p id={errorId} className="error-text" role="alert">
          {props.state.message}
        </p>
      ) : null}
    </>
  );
}

function isPresent(value: string | null): value is string {
  return value !== null;
}

function providerConnectLabel(
  messages: OnboardingMessages,
  state: ProviderConnectionState,
  service: string,
  label: string,
): string {
  switch (state.kind) {
    case "opening":
      return messages.opening(service);
    case "waiting":
      return messages.waitingFor(service);
    case "idle":
    case "failed":
      return label;
    default:
      return assertNever(state, "Unhandled provider onboarding state");
  }
}

function providerConnectProgress(
  messages: OnboardingMessages,
  state: ProviderConnectionState,
  service: string,
  waitingHint: string,
): string {
  switch (state.kind) {
    case "opening":
      return messages.openingInWindow(service);
    case "waiting":
      return waitingHint;
    case "idle":
    case "failed":
      return "";
    default:
      return assertNever(state, "Unhandled provider onboarding state");
  }
}

/**
 * A dated account of the last attempt that failed at the provider, with the
 * reference support will ask for. It is not a live alert: the operator may be
 * reading it days later, so it says when, what, and what to do next.
 */
export function LastAttemptNotice(props: {
  readonly attempt: ProviderAttemptDiagnostics;
  readonly copy: ProviderAttemptFailureCopy;
  /** The caller passes `useLanguage()`. */
  readonly language: Language;
}): React.ReactNode {
  const messages = PROVIDER_ONBOARDING_MESSAGES[props.language];
  return (
    <div className="notice notice-warning provider-last-attempt">
      <p>
        <strong>
          {messages.lastAttempt(formatRelativeTime(props.attempt.occurredAt))}
        </strong>{" "}
        {messages.nothingStored(props.copy.summary)}
      </p>
      <p>
        {messages.supportReference(props.copy.nextStep)}{" "}
        <code>{props.attempt.supportReference}</code>
      </p>
    </div>
  );
}

/**
 * The reason codes a provider callback can record, in the operator's words.
 * Codes without their own sentence still get an honest generic one; nothing
 * here echoes the code itself.
 */
export function providerAttemptFailureCopy(
  service: string,
  reasonCode: string,
  language: Language,
): ProviderAttemptFailureCopy {
  const failure =
    PROVIDER_ONBOARDING_MESSAGES[language].failures[failureKey(reasonCode)];
  return { summary: failure.summary(service), nextStep: failure.nextStep };
}

function failureKey(reasonCode: string): FailureKey {
  switch (reasonCode) {
    case "authorization_cancelled":
    case "authorization_expired":
    case "provider_scope_missing":
    case "provider_account_already_claimed":
    case "provider_account_ineligible":
    case "provider_asset_missing":
    case "provider_environment_mismatch":
    case "provider_distribution_disabled":
    case "provider_state_invalid":
    case "credential_verification_failed":
      return reasonCode;
    case "provider_rate_limited":
    case "provider_temporarily_unavailable":
      return "provider_unavailable";
    default:
      return "other";
  }
}
