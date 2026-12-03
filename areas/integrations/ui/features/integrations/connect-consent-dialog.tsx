import React from "react";
import { Check, CircleAlert } from "lucide-react";

import {
  providerLabel,
  providerTile,
} from "@kiji-kinetics/area-integrations-contract/ui/integration-catalogue";
import { ProviderTile } from "@kiji-kinetics/ui/page-components";
import { AuthorizationScreen } from "@kiji-kinetics/ui/index";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

/**
 * The text of a provider sign-in before it starts; setup cards share it. This
 * file is public, so it reads no Portal state: the caller passes the language.
 */
export const CONSENT_MESSAGES = defineMessages({
  en: {
    connectTo: (app: string) => `Connect to ${app}`,
    subtitle: "Let Kiji Pantry use this account for your workspace.",
    whatHappens: "What happens when you continue",
    signInAt: (app: string) => `Sign in at ${app}`,
    neverSeesPassword: "Pantry never sees your password.",
    youApprove: "You approve the access",
    onlyWhatYouApprove: (app: string) =>
      `Pantry gets only what you approve at ${app}.`,
    youStayInControl: "You stay in control",
    disableAnyTime: "Disable this connection at any time.",
    manageInIntegrations:
      "Manage your connections at any time in Integrations.",
    continue: "Continue",
    cancel: "Cancel",
  },
  ja: {
    connectTo: (app) => `${app} に接続`,
    subtitle:
      "Kiji Pantry がこのアカウントをワークスペースで使えるようにします。",
    whatHappens: "続けると、次のようになります",
    signInAt: (app) => `${app} でログイン`,
    neverSeesPassword: "Pantry がパスワードを見ることはありません。",
    youApprove: "アクセスはあなたが承認します",
    onlyWhatYouApprove: (app) =>
      `Pantry は、${app} で承認した範囲だけを使います。`,
    youStayInControl: "いつでも管理できます",
    disableAnyTime: "この接続はいつでも無効にできます。",
    manageInIntegrations: "接続は「連携」でいつでも管理できます。",
    continue: "続ける",
    cancel: "キャンセル",
  },
});

/**
 * Says what a provider sign-in does before it starts, on an authorization
 * screen of its own. The sign-in opens from the Continue click, so the browser
 * still treats the popup as user-opened.
 */
export function ConnectConsentDialog(
  props: Readonly<{
    /** The provider that is about to open; null keeps the dialog closed. */
    provider: string | null;
    /** The signed-in person, shown as the account chip when known. */
    signedInAs?: string | null;
    close: () => void;
    confirm: () => void;
    /** The caller passes `useLanguage()`. */
    language: Language;
  }>,
): React.ReactNode {
  const messages = CONSENT_MESSAGES[props.language];
  const provider = props.provider;
  const label = provider === null ? "" : providerLabel(provider);
  return (
    <AuthorizationScreen
      open={provider !== null}
      onClose={props.close}
      className="connect-consent"
      requester={{
        name: "Kiji Pantry",
        icon: <ProviderTile provider="builtin_commerce" label="Kiji Pantry" />,
      }}
      target={{
        name: label,
        icon: (
          <ProviderTile
            provider={provider === null ? "generic" : providerTile(provider)}
            label={label}
          />
        ),
      }}
      title={messages.connectTo(label)}
      subtitle={messages.subtitle}
      asideHeading={messages.whatHappens}
      aside={
        <ul className="connect-consent-points">
          <ConsentPoint
            title={messages.signInAt(label)}
            detail={messages.neverSeesPassword}
          />
          <ConsentPoint
            title={messages.youApprove}
            detail={messages.onlyWhatYouApprove(label)}
          />
          <ConsentPoint
            title={messages.youStayInControl}
            detail={messages.disableAnyTime}
          />
        </ul>
      }
      confirm={{ label: messages.continue, onSelect: props.confirm }}
      cancelLabel={messages.cancel}
      footnote={messages.manageInIntegrations}
      account={
        props.signedInAs === undefined || props.signedInAs === null
          ? null
          : { name: props.signedInAs, action: null }
      }
    />
  );
}

/**
 * One line of what a sign-in or a setup means. A caution carries its own mark,
 * so the point does not depend on its colour.
 */
export function ConsentPoint(
  props: Readonly<{
    title: string;
    detail: string;
    mark?: "done" | "caution";
  }>,
): React.ReactNode {
  const caution = props.mark === "caution";
  return (
    <li className={caution ? "connect-consent-caution" : undefined}>
      {caution ? (
        <CircleAlert aria-hidden="true" size={18} />
      ) : (
        <Check aria-hidden="true" size={18} />
      )}
      <span>
        <strong>{props.title}</strong>
        <small>{props.detail}</small>
      </span>
    </li>
  );
}
