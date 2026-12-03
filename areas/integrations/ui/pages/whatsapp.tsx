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
import { WHATSAPP_DEFAULT_POLICY_DRAFT } from "@kiji-kinetics/area-inbox-contract/ui/whatsapp";
import type { WhatsAppPanelActions } from "@kiji-kinetics/area-integrations-contract/ui/features/integrations/settings-types";
import {
  type WhatsAppSurface,
  parseWhatsAppPolicyDraft,
  type WhatsAppAccountView,
  type WhatsAppPolicyDraft,
  type WhatsAppPolicyView,
  type WhatsAppRuntimeView,
} from "@kiji-kinetics/control-api/portal/whatsapp";
import type { WhatsAppProviderHealth } from "@kiji-kinetics/control-api";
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
      `Meta shared ${count === 1 ? "a number" : `${count} numbers`} with Kiji Pantry. Choose which to use. Message handling stays off until you enable it.`,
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
      "After you connect, choose the number and an agent, then turn it on.",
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
    /** The text around the name of the AI account, which shows in bold. */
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
      "Meta shared this number with Kiji Pantry. Select it to continue setup. Pantry does not route messages here until you enable message handling.",
    useThisNumber: "Use this number",
    discard: "Discard",
    resumeProcessing: "Resume processing",
    disableProcessing: "Disable processing",
    revokeAccess: "Revoke access",
    revokeNotice:
      "Revoking removes Kiji Pantry's access to this WhatsApp Business Account in Meta and revokes every phone number connected through it. Open Cases are closed and their stored text is deleted. Reconnecting afterwards needs a fresh Embedded Signup.",
    chooseAgent: "Choose an agent",
    assignAnAgent: "Assign an agent",
    agent: "Agent",
    assignAgent: "Assign agent",
    changeAgent: "Change agent",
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
    savePolicy: "Save policy",
    enableSupport: "Enable WhatsApp support",
    assignBeforeEnable: "Assign an agent before enabling message handling.",
    confirmRevoke: (wabaId: string) =>
      `Revoke Kiji Pantry's access to WhatsApp Business Account ${wabaId}? Every phone number connected through it stops working and open Cases are deleted.`,
    webhookLive: "Webhook live",
    verifying: "Verifying",
    notSubscribed: "Not subscribed",
    revoked: "Revoked",
    disabledByDefault:
      "Processing is disabled. Publish an ingress policy to start receiving messages.",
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
    /**
     * The disclosure names the provider that will process admitted messages,
     * so the operator who enables a number sees where customer text goes.
     */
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
      `Meta から Kiji Pantry に、番号が${count}件共有されました。使う番号を選んでください。有効にするまで、メッセージの処理はオフのままです。`,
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
      "接続したら、番号とエージェントを選んでから、オンにしてください。",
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
      "Meta がこの番号を Kiji Pantry に共有しました。設定を続けるには、この番号を選んでください。メッセージの処理を有効にするまで、Pantry はここにメッセージを振り分けません。",
    useThisNumber: "この番号を使う",
    discard: "破棄",
    resumeProcessing: "処理を再開",
    disableProcessing: "処理を無効にする",
    revokeAccess: "アクセスを取り消す",
    revokeNotice:
      "取り消すと、Meta 上のこの WhatsApp Business Account への Kiji Pantry のアクセスを削除し、このアカウントで接続したすべての電話番号を取り消します。開いているケースは閉じられ、保存したテキストは削除されます。あとで再接続するには、Embedded Signup をもう一度行う必要があります。",
    chooseAgent: "エージェントを選択",
    assignAnAgent: "エージェントの割り当て",
    agent: "エージェント",
    assignAgent: "エージェントを割り当て",
    changeAgent: "エージェントを変更",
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
    savePolicy: "ポリシーを保存",
    enableSupport: "WhatsApp サポートを有効にする",
    assignBeforeEnable:
      "メッセージの処理を有効にする前に、エージェントを割り当ててください。",
    confirmRevoke: (wabaId) =>
      `WhatsApp Business Account ${wabaId} への Kiji Pantry のアクセスを取り消しますか？このアカウントで接続したすべての電話番号が使えなくなり、開いているケースは削除されます。`,
    webhookLive: "Webhook 稼働中",
    verifying: "確認中",
    notSubscribed: "未登録",
    revoked: "取り消し済み",
    disabledByDefault:
      "処理は無効です。メッセージの受信を始めるには、受信ポリシーを公開してください。",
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

/**
 * The WhatsApp setup: connect a number, assign an agent and publish the ingress
 * policy. Conversations and reply approvals are in the Inbox (Plan 83), so this
 * page holds no customer content.
 */

export type WhatsAppInstallationOption = {
  readonly installationId: string;
  readonly label: string;
};

type WhatsAppInferenceSelection = OrganisationInferenceSelection;

export type WhatsAppConnectionActionState = ProviderConnectionState;

type WhatsAppPanelProps = {
  readonly surface: WhatsAppSurface | undefined;
  readonly installations: readonly WhatsAppInstallationOption[] | undefined;
  readonly inferenceSelection: WhatsAppInferenceSelection;
  readonly connectionAction: WhatsAppConnectionActionState;
  /** The last connection attempt that failed at Meta, until a later one succeeds. */
  readonly lastAttempt: ProviderAttemptDiagnostics | null;
  readonly canManage: boolean;
  readonly actions: WhatsAppPanelActions;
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
          .map(
            renderWhatsAppAccountCard.bind(
              null,
              installations,
              props.canManage,
              props.actions,
            ),
          )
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

/** Numbers still waiting to be chosen sort above configured ones, so the next action is on top. */
function compareDiscoveredFirst(
  left: WhatsAppAccountView,
  right: WhatsAppAccountView,
): number {
  return Number(isDiscoveredNumber(right)) - Number(isDiscoveredNumber(left));
}

function renderWhatsAppAccountCard(
  installations: readonly WhatsAppInstallationOption[],
  canManage: boolean,
  actions: WhatsAppPanelActions,
  account: WhatsAppAccountView,
): React.ReactNode {
  return (
    <WhatsAppAccountCard
      key={account.integrationAccountId}
      account={account}
      installations={installations}
      canManage={canManage}
      actions={actions}
    />
  );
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

/**
 * The connection sheet: what the person needs and what happens, one action, and
 * the data handling in small print under it.
 */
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

/**
 * Meta's reasons, in the operator's words. The one that matters most is the
 * sign-in that ends without a Business Portfolio or WhatsApp Business
 * Account: the same outcome follows from skipping the asset step and from
 * Meta not yet allowing new businesses to onboard through Pantry, and the
 * callback cannot tell them apart, so the copy names both without blaming
 * the operator. A shared account with no usable number is its own case.
 */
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

/**
 * The enablement disclosure. It describes the actual temporary processing
 * boundary rather than a marketing retention label, and it names the
 * inference provider the organisation selected. The list says, for each agent
 * setting of the Inbox, what goes with no approval: `processWhatsAppCaseTurn`
 * holds a reply for a person only in `draft` and for an always-wait topic in
 * `answer`, and the Connector sends every other reply at once.
 */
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

function WhatsAppAccountCard(props: {
  readonly account: WhatsAppAccountView;
  readonly installations: readonly WhatsAppInstallationOption[];
  readonly canManage: boolean;
  readonly actions: WhatsAppPanelActions;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const shared = useMessages(INTEGRATIONS_MESSAGES);
  const account = props.account;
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
          <p className="notice-text">
            {policySummary(account.policy, messages)}
          </p>
        )}
        {account.runtime === null ? null : (
          <p className="notice-text">
            {runtimeSummary(account.runtime, messages)}
          </p>
        )}
        {props.canManage && account.selectedAt === null ? (
          <div className="connection-actions">
            <button
              type="button"
              className="connection-primary-action"
              onClick={runAction.bind(
                null,
                props.actions.select.bind(null, account.integrationAccountId),
              )}
            >
              {messages.useThisNumber}
            </button>
            <button
              type="button"
              onClick={confirmRevoke.bind(null, props.actions, account)}
            >
              {messages.discard}
            </button>
          </div>
        ) : null}
        {props.canManage && account.selectedAt !== null ? (
          <>
            <WhatsAppAgentAssignment
              account={account}
              installations={props.installations}
              actions={props.actions}
            />
            <WhatsAppPolicyForm account={account} actions={props.actions} />
            <div className="connection-actions">
              {paused ? (
                <button
                  type="button"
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
              <button
                type="button"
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
              <button
                type="button"
                onClick={runAction.bind(
                  null,
                  props.actions.reconnect.bind(
                    null,
                    account.integrationAccountId,
                  ),
                )}
              >
                {shared.reconnect}
              </button>
              <button
                type="button"
                onClick={confirmRevoke.bind(null, props.actions, account)}
              >
                {messages.revokeAccess}
              </button>
            </div>
            <p className="notice-text">{messages.revokeNotice}</p>
          </>
        ) : null}
      </div>
    </article>
  );
}

function WhatsAppAgentAssignment(props: {
  readonly account: WhatsAppAccountView;
  readonly installations: readonly WhatsAppInstallationOption[];
  readonly actions: WhatsAppPanelActions;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const selectId = `whatsapp-agent-${props.account.integrationAccountId}`;
  const agents = [
    { value: "", label: messages.chooseAgent },
    ...props.installations.map((installation) => ({
      value: installation.installationId,
      label: installation.label,
    })),
  ];
  return (
    <form
      className="integration-form whatsapp-setup-form"
      onSubmit={submitAgentAssignment.bind(null, props)}
    >
      <h5>{messages.assignAnAgent}</h5>
      <label htmlFor={selectId}>{messages.agent}</label>
      <Select.Root
        name="installationId"
        items={agents}
        defaultValue={props.account.binding?.installationId ?? ""}
        disabled={props.installations.length === 0}
      >
        <Select.Trigger id={selectId}>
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
      <button type="submit" disabled={props.installations.length === 0}>
        {props.account.binding === null
          ? messages.assignAgent
          : messages.changeAgent}
      </button>
      {props.installations.length === 0 ? (
        <p className="notice-text">{messages.addAgentFirst}</p>
      ) : null}
    </form>
  );
}

function WhatsAppPolicyForm(props: {
  readonly account: WhatsAppAccountView;
  readonly actions: WhatsAppPanelActions;
}): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const policy = props.account.policy;
  const defaults: WhatsAppPolicyDraft =
    policy.kind === "enabled"
      ? {
          maxActiveCases: policy.maxActiveCases,
          maxMessagesPerHour: policy.maxMessagesPerHour,
          dailyAgentTokenBudget: policy.dailyAgentTokenBudget,
          maxMessageBytes: policy.maxMessageBytes,
          maxActiveCaseMessages: policy.maxActiveCaseMessages,
          maxActiveCaseBytes: policy.maxActiveCaseBytes,
          debounceSeconds: policy.debounceSeconds,
          relevantMessageTopics: policy.relevantMessageTopics,
          automaticAcknowledgementText: policy.automaticAcknowledgementText,
        }
      : WHATSAPP_DEFAULT_POLICY_DRAFT;
  const prefix = `whatsapp-policy-${props.account.integrationAccountId}`;
  const bindingHelpId = `${prefix}-binding-help`;
  return (
    <form
      className="integration-form whatsapp-setup-form"
      onSubmit={submitPolicy.bind(null, props)}
    >
      <h5>
        {policy.kind === "enabled"
          ? messages.messageHandling
          : messages.enableMessageHandling}
      </h5>
      {policyField(
        `${prefix}-cases`,
        "maxActiveCases",
        messages.maxActiveCases,
        defaults.maxActiveCases,
      )}
      {policyField(
        `${prefix}-hour`,
        "maxMessagesPerHour",
        messages.maxMessagesPerHour,
        defaults.maxMessagesPerHour,
      )}
      {policyField(
        `${prefix}-tokens`,
        "dailyAgentTokenBudget",
        messages.dailyAgentTokenBudget,
        defaults.dailyAgentTokenBudget,
      )}
      {policyField(
        `${prefix}-bytes`,
        "maxMessageBytes",
        messages.maxMessageBytes,
        defaults.maxMessageBytes,
      )}
      {policyField(
        `${prefix}-count`,
        "maxActiveCaseMessages",
        messages.maxActiveCaseMessages,
        defaults.maxActiveCaseMessages,
      )}
      {policyField(
        `${prefix}-casebytes`,
        "maxActiveCaseBytes",
        messages.maxActiveCaseBytes,
        defaults.maxActiveCaseBytes,
      )}
      {policyField(
        `${prefix}-debounce`,
        "debounceSeconds",
        messages.debounceSeconds,
        defaults.debounceSeconds,
      )}
      <label htmlFor={`${prefix}-relevant-topics`}>
        {messages.relevantTopics}
      </label>
      <textarea
        id={`${prefix}-relevant-topics`}
        name="relevantMessageTopics"
        rows={4}
        maxLength={2_000}
        defaultValue={defaults.relevantMessageTopics}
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
        defaultValue={defaults.automaticAcknowledgementText}
        aria-describedby={`${prefix}-acknowledgement-help`}
      />
      <p id={`${prefix}-acknowledgement-help`} className="notice-text">
        {messages.acknowledgementHelp}
      </p>
      <button
        type="submit"
        className="connection-primary-action"
        disabled={props.account.binding === null}
        aria-describedby={
          props.account.binding === null ? bindingHelpId : undefined
        }
      >
        {policy.kind === "enabled"
          ? messages.savePolicy
          : messages.enableSupport}
      </button>
      {props.account.binding === null ? (
        <p id={bindingHelpId} className="notice-text">
          {messages.assignBeforeEnable}
        </p>
      ) : null}
    </form>
  );
}

function policyField(
  id: string,
  name: string,
  label: string,
  value: number,
): React.ReactNode {
  return (
    <React.Fragment key={name}>
      <label htmlFor={id}>{label}</label>
      <input id={id} name={name} type="number" min={1} defaultValue={value} />
    </React.Fragment>
  );
}

function submitAgentAssignment(
  props: {
    readonly account: WhatsAppAccountView;
    readonly actions: WhatsAppPanelActions;
  },
  event: React.FormEvent<HTMLFormElement>,
): void {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const installationId = formData.get("installationId");
  if (typeof installationId !== "string" || installationId.length === 0) return;
  void props.actions.bindAgent(
    props.account.integrationAccountId,
    installationId,
  );
}

function submitPolicy(
  props: {
    readonly account: WhatsAppAccountView;
    readonly actions: WhatsAppPanelActions;
  },
  event: React.FormEvent<HTMLFormElement>,
): void {
  event.preventDefault();
  const draft = parseWhatsAppPolicyDraft(new FormData(event.currentTarget));
  if (draft === null) return;
  void props.actions.publishPolicy(props.account.integrationAccountId, draft);
}

/**
 * Revocation is not reversible from here: it removes Pantry's Meta access for
 * the whole business account, so it asks before it acts.
 */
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
  policy: WhatsAppPolicyView,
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
        policy.maxActiveCases,
        policy.maxMessagesPerHour,
        policy.debounceSeconds,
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
