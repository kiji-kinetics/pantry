import type { FileContextProvider } from "@kiji-kinetics/contracts";
import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import { toast } from "sonner";
import { EmptyState } from "@kiji-kinetics/ui/page-components";
import { MutationLedger } from "@kiji-kinetics/control/portal/mutation-state";
import {
  LastAttemptNotice,
  ProviderConnectAction,
  providerAttemptFailureCopy,
  type ProviderAttemptDiagnostics,
} from "../../provider-onboarding";
import { providerLabel } from "@kiji-kinetics/area-integrations-contract/ui/integration-catalogue";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { CONSENT_MESSAGES, ConsentPoint } from "./connect-consent-dialog";
import { INTEGRATIONS_MESSAGES } from "./integrations-messages";
import { connectionNeedsAttention } from "./accounts";
import {
  integrationAccountIsConnected,
  mutationFeedbackMessage,
  providerConnectionState,
} from "./settings-support";
import type { IntegrationAccount, SupportDiagnostics } from "@kiji-kinetics/control-api/portal/settings";
import type { IntegrationsPageActions, PendingProviderAuthorization, SettingsMutationFeedback } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";

const MESSAGES = defineMessages({
  en: {
    needAttention: (names: readonly string[]) =>
      `${formatConnectionList(names)} need${names.length === 1 ? "s" : ""} attention.`,
    noAccount: (service: string) => `No ${service} account is connected`,
    adminConnects: (service: string) =>
      `A workspace admin can connect ${service} so agents can use business files.`,
    whatPantryAccesses: (service: string) =>
      `What Kiji Pantry can access in ${service}`,
    youChoose: "You choose what to share",
    dropboxPick: "Agents see only the folders and files you pick.",
    filesPick: "Agents see only the files you pick.",
    readOnly: "Read only",
    neverEdits: "Kiji Pantry never edits, moves or shares your files.",
    passwordStays: (service: string) =>
      `Your password stays with ${service}. Remove access at any time.`,
    continueWith: (service: string) => `Continue with ${service}`,
    finishSigningIn: (service: string) =>
      `Finish signing in to ${service} in the window that opened. This page updates as soon as you approve.`,
    opensInWindow: (service: string) =>
      `Opens ${service} in a new window. Use a business account if you have one.`,
  },
  ja: {
    needAttention: (names) => `${names.join("、")} の確認が必要です。`,
    noAccount: (service) => `${service} アカウントは接続されていません`,
    adminConnects: (service) =>
      `ワークスペースの管理者が ${service} を接続すると、エージェントが業務のファイルを使えます。`,
    whatPantryAccesses: (service) =>
      `Kiji Pantry が ${service} でアクセスできるもの`,
    youChoose: "共有するものはあなたが選びます",
    dropboxPick: "エージェントは、選んだフォルダとファイルだけを見ます。",
    filesPick: "エージェントは、選んだファイルだけを見ます。",
    readOnly: "読み取り専用",
    neverEdits:
      "Kiji Pantry がファイルを編集、移動、共有することはありません。",
    passwordStays: (service) =>
      `パスワードは ${service} にだけ保存されます。アクセスはいつでも削除できます。`,
    continueWith: (service) => `${service} で続ける`,
    finishSigningIn: (service) =>
      `開いた画面で ${service} へのログインを完了してください。承認すると、このページはすぐに更新されます。`,
    opensInWindow: (service) =>
      `${service} を新しい画面で開きます。ビジネス用のアカウントがあれば、それを使ってください。`,
  },
});

/**
 * Connection health is not page furniture: a healthy strip says nothing, and
 * a broken provider announces itself once: the console carries the detail
 * and a toast carries the glance.
 */
export function connectionAttentionMessage(
  accounts: readonly IntegrationAccount[],
): string | null {
  const names = accounts
    .filter(connectionNeedsAttention)
    .map(accountProviderName);
  if (names.length === 0) return null;
  return MESSAGES[portalLanguage()].needAttention(names);
}

function accountProviderName(account: IntegrationAccount): string {
  return providerLabel(account.provider);
}

export function announceConnectionAttention(message: string | null): void {
  if (message === null) return;
  console.warn(`[integrations] ${message}`);
  toast.warning(message);
}

function formatConnectionList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

export function IntegrationSetup(props: {
  /** Null when the dialog's own title already names the step. */
  readonly title: string | null;
  readonly children: React.ReactNode;
}): React.ReactNode {
  return (
    <div className="integration-setup">
      {props.title === null ? null : <h4>{props.title}</h4>}
      {props.children}
    </div>
  );
}

export function ProviderConnectButton(props: {
  readonly provider: "airtable" | "notion";
  readonly onClick: () => Promise<void>;
  readonly busy: boolean;
  readonly feedback: SettingsMutationFeedback;
}): React.ReactNode {
  const error = mutationFeedbackMessage(props.feedback, {
    kind: "connect_provider",
    provider: props.provider,
  });
  const errorId = `${props.provider}-connection-error`;
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const service = providerLabel(props.provider);
  return (
    <div className="provider-connect">
      <Button
        variant="primary"
        aria-label={shared.connectAppInPopup(service)}
        onClick={props.onClick}
        disabled={props.busy}
        aria-describedby={error === null ? undefined : errorId}
      >
        {shared.connectApp(service)}
      </Button>
      {error === null ? null : (
        <p id={errorId} className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** The organisation's open support reference, when it belongs to one of these providers. */
export function providerAttemptDiagnostics(
  diagnostics: SupportDiagnostics | null,
  providers: readonly string[],
): ProviderAttemptDiagnostics | null {
  if (
    diagnostics === null ||
    diagnostics.provider === null ||
    !providers.includes(diagnostics.provider)
  ) {
    return null;
  }
  return {
    provider: diagnostics.provider,
    supportReference: diagnostics.supportReference,
    reasonCode: diagnostics.reasonCode,
    occurredAt: diagnostics.occurredAt,
  };
}

type FileStorageIntegrationPanelProps = {
  readonly provider: FileContextProvider;
  readonly accounts: readonly IntegrationAccount[];
  readonly accountList: (
    accounts: readonly IntegrationAccount[],
  ) => React.ReactNode;
  readonly canManage: boolean;
  readonly mutations: MutationLedger;
  readonly pendingAuthorization: PendingProviderAuthorization | null;
  readonly lastAttempt: ProviderAttemptDiagnostics | null;
  readonly actions: IntegrationsPageActions;
  readonly feedback: SettingsMutationFeedback;
};

export function FileStorageIntegrationPanel(
  props: FileStorageIntegrationPanelProps,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const service = providerLabel(props.provider);
  const connected = props.accounts.some(integrationAccountIsConnected);
  return (
    <>
      {props.accountList(props.accounts)}
      {!connected && !props.canManage ? (
        <EmptyState
          title={messages.noAccount(service)}
          detail={messages.adminConnects(service)}
        />
      ) : null}
      {props.canManage ? (
        <FileStorageSetup
          connected={connected}
          provider={props.provider}
          mutations={props.mutations}
          pendingAuthorization={props.pendingAuthorization}
          lastAttempt={props.lastAttempt}
          feedback={props.feedback}
          actions={props.actions}
        />
      ) : null}
    </>
  );
}

function FileStorageSetup(props: {
  readonly connected: boolean;
  readonly provider: FileContextProvider;
  readonly mutations: MutationLedger;
  readonly pendingAuthorization: PendingProviderAuthorization | null;
  readonly lastAttempt: ProviderAttemptDiagnostics | null;
  readonly feedback: SettingsMutationFeedback;
  readonly actions: IntegrationsPageActions;
}): React.ReactNode {
  const provider = props.provider;
  const state = providerConnectionState(
    props.mutations,
    props.pendingAuthorization,
    props.feedback,
    provider,
  );
  const service = providerLabel(provider);
  const messages = useMessages(MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const language = useLanguage();
  const consent = CONSENT_MESSAGES[language];
  return (
    <section
      className="provider-consent"
      aria-label={
        props.connected
          ? shared.connectAnotherAccount(service)
          : shared.connectApp(service)
      }
    >
      <ul
        className="connect-consent-points"
        aria-label={messages.whatPantryAccesses(service)}
      >
        <ConsentPoint
          title={messages.youChoose}
          detail={
            provider === "dropbox" ? messages.dropboxPick : messages.filesPick
          }
        />
        <ConsentPoint title={messages.readOnly} detail={messages.neverEdits} />
        <ConsentPoint
          title={consent.youStayInControl}
          detail={messages.passwordStays(service)}
        />
      </ul>
      <ProviderConnectAction
        id="file-storage-setup"
        service={service}
        label={messages.continueWith(service)}
        state={state}
        disabled={false}
        connect={
          provider === "dropbox"
            ? props.actions.connectDropbox
            : props.actions.connectGoogleDrive
        }
        cancel={props.actions.cancelProviderAuthorization}
        help={messages.opensInWindow(service)}
        waitingHint={messages.finishSigningIn(service)}
        language={language}
      />
      {props.lastAttempt === null ? null : (
        <LastAttemptNotice
          attempt={props.lastAttempt}
          copy={providerAttemptFailureCopy(
            providerLabel(props.lastAttempt.provider),
            props.lastAttempt.reasonCode,
            language,
          )}
          language={language}
        />
      )}
    </section>
  );
}
