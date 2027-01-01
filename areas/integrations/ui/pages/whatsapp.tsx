import { Select } from "@kiji-kinetics/ui/select";
import React from "react";

import {
  EmptyState,
  Notice,
  ProviderTile,
  StatusChip,
  formatRelativeTime,
  type StatusChipStatus,
} from "@kiji-kinetics/ui/page-components";
import { ConsentPoint } from "../features/integrations/connect-consent-dialog";
import {
  LastAttemptNotice,
  ProviderConnectAction,
  providerAttemptFailureCopy,
  type ProviderAttemptDiagnostics,
  type ProviderAttemptFailureCopy,
  type ProviderConnectionState,
} from "../provider-onboarding";
import type {
  SettingsMutationFeedback,
  WhatsAppPanelActions,
} from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import type { MutationLedger } from "@kiji-kinetics/control/portal/mutation-state";
import {
  mutationBlocked,
  renderMutationFeedback,
} from "../features/integrations/settings-support";
import {
  type WhatsAppSurface,
  parseWhatsAppPolicyDraft,
  type WhatsAppAccountView,
  type WhatsAppRuntimeView,
} from "@kiji-kinetics/control-api/portal/whatsapp";
import {
  WHATSAPP_LIMIT_BOUNDS,
  type WhatsAppIngressLimits,
  type WhatsAppProviderHealth,
} from "@kiji-kinetics/control-api";
import type { OrganisationInferenceSelection } from "@kiji-kinetics/control-api/portal/settings";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { INTEGRATIONS_MESSAGES } from "../features/integrations/integrations-messages";

const MESSAGES = defineMessages({
  en: {
    notAvailable:
      "WhatsApp connections aren’t available on this Kiji Pantry deployment yet. That is a setup step on the Kiji side, not something to fix in your account. Numbers already connected keep working.",
    numbersShared: (count: number) =>
      `Meta shared ${count === 1 ? "a number" : `${count} numbers`} with Kiji Pantry. Turn on each number that you want to use. Message handling stays off until then.`,
    noNumberTitle: "No WhatsApp number is connected",
    noNumberDetail:
      "A workspace admin can connect an eligible WhatsApp Business Platform number.",
    conversationsInInbox:
      "Customer conversations and the agent’s replies are in the Inbox.",
    connectWhatsApp: "Connect WhatsApp",
    addAnotherNumber: "Add another number",
    metaLoginTitle: "Have your Meta login ready",
    metaLoginDetail: "You need full control of your business in Meta.",
    codeTitle: "Use a number that can get a code",
    codeDetail: "Meta sends a code to confirm the phone number.",
    offTitle: "Nothing happens until you turn it on",
    offDetail:
      "After you connect, choose an agent for the number, then turn it on.",
    testBusinessesOnly:
      "Meta limits this to the test businesses of Kiji for now. It opens to everyone after Meta approves Kiji.",
    addNumber: "Add number",
    opensMeta:
      "Opens Meta in a new window. Kiji Pantry never sees your Facebook password.",
    metaSetupPending:
      "Connections open when Kiji finishes its Meta setup. You do not need to do anything yet.",
    waitingHint:
      "Finish in the Meta window: sign in, choose the business and phone number, and approve access. This page updates as soon as Meta responds.",
    accessFinePrint:
      "Meta gives access only to the business and number you approve. Kiji keeps that access encrypted, and it never appears in the browser.",
    failures: {
      provider_asset_missing: {
        summary:
          "Meta finished the sign-in without sharing a Business Portfolio and WhatsApp Business Account that Kiji Pantry can use.",
        nextStep:
          "Try again and choose a Business Portfolio, WhatsApp Business Account, and phone number before finishing. If Meta says Kiji can't onboard customers right now, that is a pending approval on the Kiji side, not a problem with your account; contact support and quote the reference below.",
      },
      provider_account_ineligible: {
        summary:
          "The WhatsApp Business Account Meta shared has no phone number that Kiji Pantry can use.",
        nextStep:
          "Add a phone number to that account in WhatsApp Manager, then try again.",
      },
      provider_scope_missing: {
        summary:
          "Meta didn't grant every WhatsApp permission that Kiji Pantry needs.",
        nextStep: "Try again and approve all the requested permissions.",
      },
    },
    processing:
      "Kiji Pantry receives new text messages after you turn on this number. It does not import earlier chats or browse your WhatsApp inbox. While a support Case is open, Kiji stores its text messages for up to 24 hours after the customer's latest message. Kiji deletes a proposed reply sooner when it is sent, rejected, replaced or expired. WhatsApp keeps messages under Meta's terms. Pantry can send replies only in the same 24-hour window.",
    aiAccount: {
      before: "Your AI account, ",
      after:
        ", processes these messages under your organisation's data terms. The agent setting in the Inbox decides what Pantry sends with no approval:",
    },
    noAgent: {
      label: "No agent:",
      detail:
        "Pantry sends your fixed acknowledgement with no approval. People write all other replies.",
    },
    agentDrafts: {
      label: "Agent drafts:",
      detail:
        "each agent reply waits for approval in the Inbox. Pantry sends no acknowledgement.",
    },
    agentAnswers: {
      label: "Agent answers",
      detail:
        "(the default): if a message matches your topics, the agent's reply goes with no approval. If it names a topic that always waits, the reply waits for approval. Any other message gets your fixed acknowledgement with no approval.",
    },
    whatsAppNumber: "WhatsApp number",
    selectToContinue:
      "Meta shared this number with Kiji Pantry. Choose an agent and turn on message handling to use it. Pantry routes no messages here until then.",
    discard: "Discard",
    resumeProcessing: "Resume processing",
    disableProcessing: "Disable processing",
    revokeAccess: "Revoke access",
    revokeNotice:
      "Revoking removes Kiji Pantry's access to this WhatsApp Business Account in Meta and revokes every phone number connected through it. Open Cases are closed and their stored text is deleted. Reconnecting afterwards needs a fresh Embedded Signup.",
    agent: "Agent",
    addAgentFirst: "Add an agent to this workspace before continuing.",
    messageHandling: "Message handling",
    enableMessageHandling: "Enable message handling",
    maxActiveCases: "Maximum open Cases",
    maxMessagesPerHour: "Messages admitted per hour",
    dailyAgentTokenBudget: "Daily agent token budget",
    maxMessageBytes: "Maximum message bytes",
    maxActiveCaseMessages: "Messages kept per open Case",
    maxActiveCaseBytes: "Bytes kept per open Case",
    debounceSeconds: "Burst debounce seconds (10–30)",
    relevantTopics: "Relevant customer topics",
    relevantTopicsHelp:
      "Separate words or phrases with commas. Matching messages are handled immediately by the assigned agent.",
    acknowledgement: "Automatic acknowledgement",
    acknowledgementHelp:
      "Sent when a customer message does not match an agent Cue.",
    saveSettings: "Save settings",
    enableSupport: "Enable WhatsApp support",
    confirmRevoke: (wabaId: string) =>
      `Revoke Kiji Pantry's access to WhatsApp Business Account ${wabaId}? Every phone number connected through it stops working and open Cases are deleted.`,
    webhookLive: "Webhook live",
    verifying: "Verifying",
    notSubscribed: "Not subscribed",
    revoked: "Revoked",
    disabledByDefault:
      "Processing is disabled. Enable message handling to start receiving messages.",
    disabledByOperator: (version: number) =>
      `Processing is disabled by policy revision ${version}.`,
    enabledPolicy: (
      version: number,
      cases: number,
      perHour: number,
      debounce: number,
    ) =>
      `Processing enabled by revision ${version}: up to ${cases} open Cases, ${perHour} messages an hour, ${debounce}s burst debounce.`,
    paused: (reason: string) => `Paused (${reason})`,
    runningTurn: "Running an agent turn",
    nextTurn: (when: string) => `Next turn ${when}`,
    waitingForMessages: "Waiting for messages",
    runtime: (
      processing: string,
      cases: number,
      admitted: number,
      tokens: number,
    ) =>
      `${processing} · ${cases} open Cases · ${admitted} messages in the last hour · ${tokens} agent tokens used today.`,
    inferenceProviders: {
      claude_oauth: "Claude OAuth (Pi)",
      codex_subscription: "OpenAI Codex (your ChatGPT subscription)",
      organisation_openai_api_key: "OpenAI (your API key)",
      organisation_anthropic_api_key: "Anthropic Claude (your API key)",
      organisation_google_api_key: "Google Gemini (your API key)",
      pantry_platform: "Kiji AI",
    },
  },
  ja: {
    notAvailable:
      "この Kiji Pantry の環境では、WhatsApp はまだ接続できません。これは Kiji 側の設定作業で、お客様のアカウントで直すものではありません。接続済みの番号はそのまま使えます。",
    numbersShared: (count) =>
      `Meta から Kiji Pantry に、番号が${count}件共有されました。使う番号をオンにしてください。それまで、メッセージの処理はオフのままです。`,
    noNumberTitle: "WhatsApp の番号が接続されていません",
    noNumberDetail:
      "ワークスペースの管理者が、対象の WhatsApp Business Platform の番号を接続できます。",
    conversationsInInbox:
      "お客様との会話とエージェントの返信は、受信トレイにあります。",
    connectWhatsApp: "WhatsApp を接続",
    addAnotherNumber: "別の番号を追加",
    metaLoginTitle: "Meta のログイン情報を用意する",
    metaLoginDetail: "Meta で、ビジネスの完全な管理権限が必要です。",
    codeTitle: "確認コードを受け取れる番号を使う",
    codeDetail: "Meta が電話番号の確認コードを送ります。",
    offTitle: "オンにするまで何も動きません",
    offDetail:
      "接続したら、番号を担当するエージェントを選んでから、オンにしてください。",
    testBusinessesOnly:
      "現在、Meta はこの機能を Kiji のテスト用ビジネスに限っています。Meta が Kiji を承認すると、すべての方が使えるようになります。",
    addNumber: "番号を追加",
    opensMeta:
      "新しいウィンドウで Meta を開きます。Kiji Pantry が Facebook のパスワードを見ることはありません。",
    metaSetupPending:
      "Kiji が Meta の設定を終えると、接続できるようになります。今は何もする必要はありません。",
    waitingHint:
      "Meta のウィンドウで手続きを終えてください。ログインし、ビジネスと電話番号を選んで、アクセスを承認します。Meta が応答すると、このページはすぐに更新されます。",
    accessFinePrint:
      "Meta がアクセスを許可するのは、承認したビジネスと番号だけです。Kiji はこのアクセス権を暗号化して保管し、ブラウザーに表示することはありません。",
    failures: {
      provider_asset_missing: {
        summary:
          "Meta のログインは完了しましたが、Kiji Pantry が使える Business Portfolio と WhatsApp Business Account が共有されませんでした。",
        nextStep:
          "もう一度お試しください。完了する前に、Business Portfolio、WhatsApp Business Account、電話番号を選んでください。Meta が「Kiji は現在お客様を登録できません」と表示した場合は、Kiji 側の承認待ちで、お客様のアカウントの問題ではありません。サポートに連絡し、下の参照番号をお伝えください。",
      },
      provider_account_ineligible: {
        summary:
          "Meta が共有した WhatsApp Business Account には、Kiji Pantry が使える電話番号がありません。",
        nextStep:
          "WhatsApp Manager でそのアカウントに電話番号を追加してから、もう一度お試しください。",
      },
      provider_scope_missing: {
        summary:
          "Kiji Pantry に必要な WhatsApp の権限の一部を、Meta が許可しませんでした。",
        nextStep:
          "もう一度お試しください。求められたすべての権限を承認してください。",
      },
    },
    processing:
      "この番号をオンにすると、Kiji Pantry は新しいテキストメッセージを受け取ります。以前のチャットの取り込みや、WhatsApp の受信トレイの閲覧はしません。サポートのケースが開いている間、Kiji はお客様の最新のメッセージから最大24時間、そのテキストメッセージを保存します。返信の案は、送信、却下、差し替え、期限切れのいずれかのときに、それより早く削除します。WhatsApp は Meta の規約に従ってメッセージを保管します。Pantry が返信を送れるのも、同じ24時間の間だけです。",
    aiAccount: {
      before: "AIアカウント（",
      after:
        "）が、組織のデータ規約に従ってこれらのメッセージを処理します。承認なしで Pantry が送る内容は、受信トレイのエージェント設定で次のように決まります。",
    },
    noAgent: {
      label: "エージェントなし：",
      detail:
        "Pantry は決まった受付メッセージを承認なしで送ります。それ以外の返信は、すべて人が書きます。",
    },
    agentDrafts: {
      label: "エージェントが下書き：",
      detail:
        "エージェントの返信はすべて、受信トレイで承認を待ちます。Pantry は受付メッセージを送りません。",
    },
    agentAnswers: {
      label: "エージェントが回答",
      detail:
        "（初期設定）：メッセージがトピックに合うと、エージェントの返信は承認なしで送られます。常に承認を待つトピックに触れている場合、返信は承認を待ちます。それ以外のメッセージには、承認なしで決まった受付メッセージが送られます。",
    },
    whatsAppNumber: "WhatsApp の番号",
    selectToContinue:
      "Meta がこの番号を Kiji Pantry に共有しました。使うには、エージェントを選んで、メッセージの処理を有効にしてください。それまで、Pantry はここにメッセージを振り分けません。",
    discard: "破棄",
    resumeProcessing: "処理を再開",
    disableProcessing: "処理を無効にする",
    revokeAccess: "アクセスを取り消す",
    revokeNotice:
      "取り消すと、Meta 上のこの WhatsApp Business Account への Kiji Pantry のアクセスを削除し、このアカウントで接続したすべての電話番号を取り消します。開いているケースは閉じられ、保存したテキストは削除されます。あとで再接続するには、Embedded Signup をもう一度行う必要があります。",
    agent: "エージェント",
    addAgentFirst:
      "続ける前に、このワークスペースにエージェントを追加してください。",
    messageHandling: "メッセージの処理",
    enableMessageHandling: "メッセージの処理を有効にする",
    maxActiveCases: "開いているケースの上限",
    maxMessagesPerHour: "1時間に受け付けるメッセージ数",
    dailyAgentTokenBudget: "エージェントの1日のトークン予算",
    maxMessageBytes: "メッセージの最大バイト数",
    maxActiveCaseMessages: "開いているケースごとに保存するメッセージ数",
    maxActiveCaseBytes: "開いているケースごとに保存するバイト数",
    debounceSeconds: "連続メッセージをまとめる秒数（10〜30）",
    relevantTopics: "対応するお客様のトピック",
    relevantTopicsHelp:
      "語句はカンマで区切ってください。合うメッセージには、割り当てたエージェントがすぐに対応します。",
    acknowledgement: "自動の受付メッセージ",
    acknowledgementHelp:
      "お客様のメッセージがエージェントのシグナルに合わないときに送ります。",
    saveSettings: "設定を保存",
    enableSupport: "WhatsApp サポートを有効にする",
    confirmRevoke: (wabaId) =>
      `WhatsApp Business Account ${wabaId} への Kiji Pantry のアクセスを取り消しますか？このアカウントで接続したすべての電話番号が使えなくなり、開いているケースは削除されます。`,
    webhookLive: "Webhook 稼働中",
    verifying: "確認中",
    notSubscribed: "未登録",
    revoked: "取り消し済み",
    disabledByDefault:
      "処理は無効です。メッセージの受信を始めるには、メッセージの処理を有効にしてください。",
    disabledByOperator: (version) =>
      `ポリシーのバージョン ${version} により、処理は無効です。`,
    enabledPolicy: (version, cases, perHour, debounce) =>
      `バージョン ${version} により処理は有効です。開いているケースは最大${cases}件、メッセージは1時間に${perHour}件まで、連続メッセージは${debounce}秒でまとめます。`,
    paused: (reason) => `一時停止中（${reason}）`,
    runningTurn: "エージェントが処理中",
    nextTurn: (when) => `次の処理は${when}`,
    waitingForMessages: "メッセージを待っています",
    runtime: (processing, cases, admitted, tokens) =>
      `${processing} · 開いているケース${cases}件 · 直近1時間のメッセージ${admitted}件 · 今日のエージェントのトークン使用量 ${tokens}`,
    inferenceProviders: {
      claude_oauth: "Claude OAuth (Pi)",
      codex_subscription: "OpenAI Codex（自社の ChatGPT サブスクリプション）",
      organisation_openai_api_key: "OpenAI（自社のAPIキー）",
      organisation_anthropic_api_key: "Anthropic Claude（自社のAPIキー）",
      organisation_google_api_key: "Google Gemini（自社のAPIキー）",
      pantry_platform: "Kiji AI",
    },
  },
});

type WhatsAppMessages = (typeof MESSAGES)["en"];

export type WhatsAppInstallationOption = {
  readonly installationId: string;
  readonly label: string;
};

type WhatsAppInferenceSelection = OrganisationInferenceSelection;

export type WhatsAppConnectionActionState = ProviderConnectionState;

type WhatsAppNumberControls = {
  readonly canManage: boolean;
  readonly actions: WhatsAppPanelActions;
  readonly mutations: MutationLedger;
  readonly feedback: SettingsMutationFeedback;
};

type WhatsAppPanelProps = WhatsAppNumberControls & {
  readonly surface: WhatsAppSurface | undefined;
  readonly installations: readonly WhatsAppInstallationOption[] | undefined;
  readonly inferenceSelection: WhatsAppInferenceSelection;
  readonly connectionAction: WhatsAppConnectionActionState;
  readonly lastAttempt: ProviderAttemptDiagnostics | null;
};

const EMPTY_SURFACE: WhatsAppSurface = {
  applicationConfigured: false,
  accounts: [],
  replies: [],
};

export function WhatsAppIntegrationPanel(
  props: WhatsAppPanelProps,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const surface = props.surface ?? EMPTY_SURFACE;
  const installations = props.installations ?? [];
  const hasAccounts = surface.accounts.length > 0;
  const discovered = surface.accounts.filter(isDiscoveredNumber).length;
  const setup: WhatsAppConnectionSetupFacts = {
    applicationConfigured: surface.applicationConfigured,
    connectionAction: props.connectionAction,
    lastAttempt: props.lastAttempt,
    inferenceProvider:
      messages.inferenceProviders[props.inferenceSelection.kind],
    actions: props.actions,
  };
  return (
    <>
      {surface.applicationConfigured ? null : (
        <Notice tone="warning" announcement="none">
          {messages.notAvailable}
        </Notice>
      )}
      {discovered > 0 && props.canManage ? (
        <Notice tone="success" announcement="polite">
          {messages.numbersShared(discovered)}
        </Notice>
      ) : null}
      {!hasAccounts ? (
        props.canManage ? (
          <WhatsAppConnectionSetup kind="first_connection" {...setup} />
        ) : (
          <EmptyState
            title={messages.noNumberTitle}
            detail={messages.noNumberDetail}
          />
        )
      ) : (
        [...surface.accounts]
          .sort(compareDiscoveredFirst)
          .map((account) => (
            <WhatsAppAccountCard
              key={account.integrationAccountId}
              account={account}
              installations={installations}
              canManage={props.canManage}
              actions={props.actions}
              mutations={props.mutations}
              feedback={props.feedback}
            />
          ))
      )}
      {!hasAccounts ? null : (
        <p className="notice-text">{messages.conversationsInInbox}</p>
      )}
      {props.canManage && hasAccounts ? (
        <WhatsAppConnectionSetup kind="additional_connection" {...setup} />
      ) : null}
    </>
  );
}

function isDiscoveredNumber(account: WhatsAppAccountView): boolean {
  return account.selectedAt === null;
}

function compareDiscoveredFirst(
  left: WhatsAppAccountView,
  right: WhatsAppAccountView,
): number {
  return Number(isDiscoveredNumber(right)) - Number(isDiscoveredNumber(left));
}

type WhatsAppConnectionSetupFacts = {
  readonly applicationConfigured: boolean;
  readonly connectionAction: WhatsAppConnectionActionState;
  readonly lastAttempt: ProviderAttemptDiagnostics | null;
  readonly inferenceProvider: string;
  readonly actions: WhatsAppPanelActions;
};

type WhatsAppConnectionSetupProps = WhatsAppConnectionSetupFacts &
  (
    | { readonly kind: "first_connection" }
    | { readonly kind: "additional_connection" }
  );

function WhatsAppConnectionSetup(
  props: WhatsAppConnectionSetupProps,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const firstConnection = props.kind === "first_connection";
  const id = firstConnection
    ? "whatsapp-first-connection"
    : "whatsapp-additional-connection";
  return (
    <section
      className={
        firstConnection
          ? "provider-consent whatsapp-onboarding"
          : "provider-consent whatsapp-onboarding whatsapp-onboarding-compact"
      }
      aria-labelledby={`${id}-title`}
    >
      <h4 id={`${id}-title`} className="visually-hidden">
        {firstConnection ? messages.connectWhatsApp : messages.addAnotherNumber}
      </h4>
      <ul className="connect-consent-points">
        <ConsentPoint
          title={messages.metaLoginTitle}
          detail={messages.metaLoginDetail}
        />
        <ConsentPoint title={messages.codeTitle} detail={messages.codeDetail} />
        <ConsentPoint title={messages.offTitle} detail={messages.offDetail} />
      </ul>
      {firstConnection ? (
        <Notice tone="warning" announcement="none">
          {messages.testBusinessesOnly}
        </Notice>
      ) : null}
      <ProviderConnectAction
        id={id}
        service="Meta"
        label={firstConnection ? messages.connectWhatsApp : messages.addNumber}
        state={props.connectionAction}
        disabled={!props.applicationConfigured}
        connect={props.actions.connect}
        cancel={props.actions.cancelConnection}
        help={
          props.applicationConfigured
            ? messages.opensMeta
            : messages.metaSetupPending
        }
        waitingHint={messages.waitingHint}
        language={portalLanguage()}
      />
      {props.lastAttempt === null ? null : (
        <LastAttemptNotice
          attempt={props.lastAttempt}
          copy={whatsappAttemptFailureCopy(props.lastAttempt.reasonCode)}
          language={portalLanguage()}
        />
      )}
      <div className="connection-fine-print">
        <p>{messages.accessFinePrint}</p>
        <WhatsAppProcessingDisclosure
          inferenceProvider={props.inferenceProvider}
        />
      </div>
    </section>
  );
}

export function whatsappAttemptFailureCopy(
  reasonCode: string,
): ProviderAttemptFailureCopy {
  const failures = MESSAGES[portalLanguage()].failures;
  switch (reasonCode) {
    case "provider_asset_missing":
    case "provider_account_ineligible":
    case "provider_scope_missing":
      return failures[reasonCode];
    default:
      return providerAttemptFailureCopy("Meta", reasonCode, portalLanguage());
  }
}

function WhatsAppProcessingDisclosure(props: {
  readonly inferenceProvider: string;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <>
      <p>{messages.processing}</p>
      <p>
        {messages.aiAccount.before}
        <strong>{props.inferenceProvider}</strong>
        {messages.aiAccount.after}
      </p>
      <ul>
        {renderAgentSetting(messages.noAgent)}
        {renderAgentSetting(messages.agentDrafts)}
        {renderAgentSetting(messages.agentAnswers)}
      </ul>
    </>
  );
}

function renderAgentSetting(
  setting: WhatsAppMessages["noAgent"],
): React.ReactNode {
  return (
    <li>
      <strong>{setting.label}</strong> {setting.detail}
    </li>
  );
}

function WhatsAppAccountCard(
  props: WhatsAppNumberControls &
    Readonly<{
      account: WhatsAppAccountView;
      installations: readonly WhatsAppInstallationOption[];
    }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const account = props.account;
  const mutation = {
    kind: "integration_account",
    integrationAccountId: account.integrationAccountId,
  } as const;
  const busy = mutationBlocked(props.mutations, mutation);
  const paused = account.runtime?.processing.kind === "paused";
  return (
    <article className="connection-card">
      <ProviderTile provider="whatsapp" label="WhatsApp" />
      <div className="connection-body">
        <div className="connection-head">
          <div>
            <h4>
              {account.verifiedName.length === 0
                ? messages.whatsAppNumber
                : account.verifiedName}
            </h4>
            <p>
              <bdi>{account.displayPhoneNumber}</bdi>
            </p>
          </div>
          <StatusChip
            status={providerHealthStatus(
              account.providerHealth,
              messages,
              shared.needsAttention,
            )}
          />
        </div>
        {account.selectedAt === null ? (
          <p className="notice-text">{messages.selectToContinue}</p>
        ) : (
          <p className="notice-text">{policySummary(account, messages)}</p>
        )}
        {account.runtime === null ? null : (
          <p className="notice-text">
            {runtimeSummary(account.runtime, messages)}
          </p>
        )}
        {renderMutationFeedback(props.feedback, mutation)}
        {props.canManage ? (
          <>
            <WhatsAppNumberForm
              key={`${account.policy.kind}:${account.binding?.installationId ?? ""}`}
              account={account}
              installations={props.installations}
              busy={busy}
              save={props.actions.save}
            />
            <div className="connection-actions">
              {paused ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={runAction.bind(
                    null,
                    props.actions.resume.bind(
                      null,
                      account.integrationAccountId,
                    ),
                  )}
                >
                  {messages.resumeProcessing}
                </button>
              ) : null}
              {account.policy.kind === "enabled" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={runAction.bind(
                    null,
                    props.actions.disable.bind(
                      null,
                      account.integrationAccountId,
                    ),
                  )}
                >
                  {messages.disableProcessing}
                </button>
              ) : null}
              {account.selectedAt === null ? null : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={runAction.bind(null, props.actions.connect)}
                >
                  {shared.reconnect}
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={confirmRevoke.bind(null, props.actions, account)}
              >
                {account.selectedAt === null
                  ? messages.discard
                  : messages.revokeAccess}
              </button>
            </div>
            {account.selectedAt === null ? null : (
              <p className="notice-text">{messages.revokeNotice}</p>
            )}
          </>
        ) : null}
      </div>
    </article>
  );
}

const LIMIT_FIELDS = [
  "maxActiveCases",
  "maxMessagesPerHour",
  "dailyAgentTokenBudget",
  "maxMessageBytes",
  "maxActiveCaseMessages",
  "maxActiveCaseBytes",
  "debounceSeconds",
] as const satisfies readonly (keyof WhatsAppIngressLimits)[];

type WhatsAppNumberFormProps = {
  readonly account: WhatsAppAccountView;
  readonly installations: readonly WhatsAppInstallationOption[];
  readonly busy: boolean;
  readonly save: WhatsAppPanelActions["save"];
};

function WhatsAppNumberForm(props: WhatsAppNumberFormProps): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { account, installations } = props;
  const { settings } = account;
  const on = account.policy.kind === "enabled";
  const prefix = `whatsapp-number-${account.integrationAccountId}`;
  const agents = installations.map(({ installationId, label }) => ({
    value: installationId,
    label,
  }));
  const serving = agents.find(
    ({ value }) => value === account.binding?.installationId,
  );
  const chosen = serving ?? agents[0];
  return (
    <form
      className="integration-form whatsapp-setup-form"
      onSubmit={submitNumber.bind(null, props)}
    >
      <h5>{on ? messages.messageHandling : messages.enableMessageHandling}</h5>
      <label htmlFor={`${prefix}-agent`}>{messages.agent}</label>
      <Select.Root
        name="installationId"
        items={agents}
        defaultValue={chosen?.value ?? null}
        disabled={chosen === undefined}
      >
        <Select.Trigger id={`${prefix}-agent`}>
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>
          {agents.map((agent) => (
            <Select.Item key={agent.value} value={agent.value}>
              {agent.label}
            </Select.Item>
          ))}
        </Select.Popup>
      </Select.Root>
      {chosen === undefined ? (
        <p className="notice-text">{messages.addAgentFirst}</p>
      ) : null}
      {LIMIT_FIELDS.map((field) => (
        <React.Fragment key={field}>
          <label htmlFor={`${prefix}-${field}`}>{messages[field]}</label>
          <input
            id={`${prefix}-${field}`}
            name={field}
            type="number"
            min={WHATSAPP_LIMIT_BOUNDS[field].minimum}
            max={WHATSAPP_LIMIT_BOUNDS[field].maximum}
            defaultValue={settings[field]}
          />
        </React.Fragment>
      ))}
      <label htmlFor={`${prefix}-relevant-topics`}>
        {messages.relevantTopics}
      </label>
      <textarea
        id={`${prefix}-relevant-topics`}
        name="relevantMessageTopics"
        rows={4}
        maxLength={2_000}
        defaultValue={settings.relevantMessageTopics}
        aria-describedby={`${prefix}-relevant-topics-help`}
      />
      <p id={`${prefix}-relevant-topics-help`} className="notice-text">
        {messages.relevantTopicsHelp}
      </p>
      <label htmlFor={`${prefix}-acknowledgement`}>
        {messages.acknowledgement}
      </label>
      <textarea
        id={`${prefix}-acknowledgement`}
        name="automaticAcknowledgementText"
        rows={3}
        maxLength={1_000}
        defaultValue={settings.automaticAcknowledgementText}
        aria-describedby={`${prefix}-acknowledgement-help`}
      />
      <p id={`${prefix}-acknowledgement-help`} className="notice-text">
        {messages.acknowledgementHelp}
      </p>
      <button
        type="submit"
        className="connection-primary-action"
        disabled={chosen === undefined || props.busy}
      >
        {on ? messages.saveSettings : messages.enableSupport}
      </button>
    </form>
  );
}

function submitNumber(
  { account, save }: WhatsAppNumberFormProps,
  event: React.FormEvent<HTMLFormElement>,
): void {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const installationId = formData.get("installationId");
  const draft = parseWhatsAppPolicyDraft(formData);
  if (typeof installationId !== "string" || draft === null) return;
  void save(account, installationId, draft);
}

function confirmRevoke(
  actions: WhatsAppPanelActions,
  account: WhatsAppAccountView,
): void {
  const confirmed = globalThis.confirm(
    MESSAGES[portalLanguage()].confirmRevoke(account.wabaId),
  );
  if (!confirmed) return;
  void actions.revoke(account.integrationAccountId);
}

function runAction(action: () => Promise<void>): void {
  void action();
}

function providerHealthStatus(
  health: WhatsAppProviderHealth,
  messages: WhatsAppMessages,
  needsAttention: string,
): StatusChipStatus {
  switch (health.kind) {
    case "healthy":
      return { kind: "success", label: messages.webhookLive };
    case "pending":
      return { kind: "info", label: messages.verifying };
    case "degraded":
      return { kind: "warning", label: needsAttention };
    case "unsubscribed":
      return { kind: "warning", label: messages.notSubscribed };
    case "revoked":
      return { kind: "neutral", label: messages.revoked };
  }
}

function policySummary(
  { policy, settings }: WhatsAppAccountView,
  messages: WhatsAppMessages,
): string {
  switch (policy.kind) {
    case "disabled_by_default":
      return messages.disabledByDefault;
    case "disabled_by_operator":
      return messages.disabledByOperator(policy.policyVersion);
    case "enabled":
      return messages.enabledPolicy(
        policy.policyVersion,
        settings.maxActiveCases,
        settings.maxMessagesPerHour,
        settings.debounceSeconds,
      );
  }
}

function runtimeSummary(
  runtime: WhatsAppRuntimeView,
  messages: WhatsAppMessages,
): string {
  const processing =
    runtime.processing.kind === "paused"
      ? messages.paused(runtime.processing.reasonKind)
      : runtime.processing.kind === "processing"
        ? messages.runningTurn
        : runtime.processing.kind === "scheduled"
          ? messages.nextTurn(formatRelativeTime(runtime.processing.at))
          : messages.waitingForMessages;
  return messages.runtime(
    processing,
    runtime.activeCases,
    runtime.admittedLastHour,
    runtime.tokensConsumed,
  );
}
