/**
 * Opens a permission request that an agent turn made: from the link that a
 * Slack thread holds, or in place in a paused Portal chat. Allow turns each
 * item's capability on and adds each item's grant through the same Access
 * mutations as the Access page, then records the decision. A Slack request
 * then continues in its thread; a Portal chat continues its paused run. An
 * item is a capability or the read of one record type. Deny stops the
 * request. A member who cannot decide sees who must, and in a chat gets a
 * link to send them.
 */
import React from "react";
import { Building2 } from "lucide-react";
import {
  parseAgentPermissionRequestView,
  type AgentPermissionDecision,
  type AgentPermissionRequestView,
} from "@kiji-kinetics/control-api";
import {
  ControlApiError,
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import {
  PermissionRequestDialog,
  PantryMark,
  type PermissionRequestDecision,
} from "@kiji-kinetics/ui/index";
import type { AccessRouteTransport } from "@kiji-kinetics/control-api/portal/access-models";
import { ACCESS_TEXTS } from "@kiji-kinetics/control-api/texts/access";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import { createGrants, enableCapabilities } from "./permission-enable";
import { AGENT_NAME } from "@kiji-kinetics/ui/agent-name";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";

type MemberRole = AgentPermissionRequestView["requesterRole"];

/**
 * The words of an agent's permission request. The held answer prompt of the
 * Access page shows the same result titles, so it reads them here.
 */
export const PERMISSION_DECISION_MESSAGES = defineMessages({
  en: {
    close: "Close",
    requestAllowed: "Request allowed",
    requestDenied: "Request denied",
    unavailable: "This permission request is unavailable",
    askResendInSlack: "Ask the person to send the request again in Slack.",
    stopThenAsk: "Stop this response, then ask again.",
    stopResponse: "Stop response",
    eachGrantAbove: "each grant above",
    wouldLike: (agent: string, labels: string) =>
      `${agent} would like to ${labels}`,
    askedInChat: (thisChat: boolean, role: string) =>
      `Asked in ${thisChat ? "this chat" : "a Portal chat"} for the ${role} role.`,
    /** The sentence around the link to the Slack thread. */
    askedInSlack: {
      before: "Asked in a ",
      link: "Slack thread",
      after: (role: string) => ` for the ${role} role.`,
    },
    listHeading: (agent: string) => `This will allow ${agent} to:`,
    grantedTo: (description: string, subject: string) =>
      `${description} Granted to ${subject}.`,
    appliesInSlack: (grants: string) =>
      `Applies to the whole workspace and to ${grants}. A Slack channel needs its own grant to read records, because everyone in the channel sees the answer. Change it in Access and data flow.`,
    appliesInChat: (grants: string) =>
      `Applies to the whole workspace and to ${grants}. Change it in Access and data flow.`,
    canNow: (agent: string, labels: string, next: string) =>
      `${agent} can now ${labels}. ${next}`,
    slackUnreachable:
      "Slack is not reachable now, so the agent continues in the Slack thread when the Slack connection works again.",
    continuesInSlack: "The agent continues in the Slack thread.",
    memberContinues: "The member continues the paused chat with Check again.",
    stoppedUntilSlack:
      "The agent stopped the request. Kiji Pantry tells the Slack thread when the Slack connection works again.",
    stopped: "The agent stopped the request.",
    expiredInSlack:
      "This request is older than seven days. Ask the person to send it again in Slack.",
    expiredInChat:
      "This request is older than seven days. Ask the member to ask again in the chat.",
    ownerMustAllow: "An owner or admin must allow this.",
    continueRunsStep: "Continue runs the paused step again.",
    continue: "Continue",
    cannotDoStep: "The agent cannot do this step. Stop the response to end it.",
    expired: "This request is older than seven days.",
    /** The sentence around the link that a member sends. */
    sendLink: {
      before: "An owner or admin must allow this. Send them ",
      link: "this link",
      after: ".",
    },
    checkAgain: "Check again",
    unreadableAgain: "The request could not be read again.",
    unreadable: "The request could not be read.",
    unreadableRefresh: "The request could not be read. Refresh and try again.",
    unanswered: "The request could not be answered. Try again.",
    /** Joins the last two labels: "a and b". */
    and: " and ",
    separator: ", ",
  },
  ja: {
    close: "閉じる",
    requestAllowed: "リクエストを許可しました",
    requestDenied: "リクエストを拒否しました",
    unavailable: "この権限リクエストは表示できません",
    askResendInSlack:
      "Slack でリクエストをもう一度送るよう、依頼した人に伝えてください。",
    stopThenAsk: "この応答を止めてから、もう一度依頼してください。",
    stopResponse: "応答を停止",
    eachGrantAbove: "上の各付与先",
    wouldLike: (agent, labels) => `${agent} が「${labels}」を求めています`,
    askedInChat: (thisChat, role) =>
      `${thisChat ? "このチャット" : "Portal のチャット"}で、${role}の役割として依頼されました。`,
    askedInSlack: {
      before: "",
      link: "Slack のスレッド",
      after: (role) => `で、${role}の役割として依頼されました。`,
    },
    listHeading: (agent) => `${agent} に許可される内容:`,
    grantedTo: (description, subject) => `${description} 付与先: ${subject}。`,
    appliesInSlack: (grants) =>
      `ワークスペース全体と、${grants}に適用します。Slack のチャネルで記録を読むには、そのチャネル専用の付与が必要です。チャネルの全員が回答を見るためです。変更は「アクセスとデータの流れ」で行います。`,
    appliesInChat: (grants) =>
      `ワークスペース全体と、${grants}に適用します。変更は「アクセスとデータの流れ」で行います。`,
    canNow: (agent, labels, next) =>
      `${agent} は「${labels}」ができるようになりました。${next}`,
    slackUnreachable:
      "現在 Slack に接続できません。Slack との接続が戻ると、エージェントは Slack のスレッドで続けます。",
    continuesInSlack: "エージェントは Slack のスレッドで続けます。",
    memberContinues:
      "メンバーが「もう一度確認」を押すと、止まったチャットが続きます。",
    stoppedUntilSlack:
      "エージェントはリクエストを止めました。Slack との接続が戻ると、Kiji Pantry が Slack のスレッドに伝えます。",
    stopped: "エージェントはリクエストを止めました。",
    expiredInSlack:
      "このリクエストは7日より前のものです。Slack でもう一度送るよう、依頼した人に伝えてください。",
    expiredInChat:
      "このリクエストは7日より前のものです。チャットでもう一度依頼するよう、メンバーに伝えてください。",
    ownerMustAllow: "これはオーナーまたは管理者が許可する必要があります。",
    continueRunsStep: "「続ける」を押すと、止まった手順をもう一度実行します。",
    continue: "続ける",
    cannotDoStep:
      "エージェントはこの手順を実行できません。応答を停止して終了してください。",
    expired: "このリクエストは7日より前のものです。",
    sendLink: {
      before: "これはオーナーまたは管理者が許可する必要があります。",
      link: "このリンク",
      after: "を送ってください。",
    },
    checkAgain: "もう一度確認",
    unreadableAgain: "リクエストをもう一度読み込めませんでした。",
    unreadable: "リクエストを読み込めませんでした。",
    unreadableRefresh:
      "リクエストを読み込めませんでした。更新して、もう一度お試しください。",
    unanswered: "リクエストに回答できませんでした。もう一度お試しください。",
    and: "、",
    separator: "、",
  },
});

type Messages = (typeof PERMISSION_DECISION_MESSAGES)["en"];

type Props = Readonly<{
  organisationId: string;
  requestId: string;
  workspaceName: string;
  access: Pick<AccessRouteTransport, "read" | "mutate">;
  open?: boolean;
  onClose: () => void;
  /** Runs after the decision is recorded; a chat continues or stops here. */
  onDecided: (decision: AgentPermissionDecision) => unknown;
  /** A paused Portal chat that waits for this request. */
  chat?: ChatRun;
  /**
   * The language of the text: the caller passes `useLanguage()`. A contract
   * reads no Portal state.
   */
  language: Language;
  /**
   * The name of a member role, for a language other than English: the
   * caller passes `roleName` of `@kiji-kinetics/control-api/texts/role-names`. English
   * names the role by its value.
   */
  roleName: (role: MemberRole, language: Language) => string;
}>;

/** The paused run of a Portal chat whose agent made the request. */
export type ChatRun = Readonly<{
  /** Run the paused step again; fails while the request is not allowed. */
  resume: () => Promise<void>;
  stop: () => Promise<void>;
  /** The Portal link that opens this request for an owner or admin. */
  requestUrl: string;
}>;

type Load =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready"; view: AgentPermissionRequestView }>
  | Readonly<{ kind: "failed"; message: string }>;

export function AgentPermissionRequestPrompt(props: Props): React.ReactNode {
  const { organisationId, requestId } = props;
  const language = props.language;
  const messages = PERMISSION_DECISION_MESSAGES[language];
  const [load, setLoad] = React.useState<Load>({ kind: "loading" });
  const [pending, setPending] = React.useState<"allow" | "deny" | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let current = true;
    void readRequest(messages, organisationId, requestId).then((next) => {
      if (current) setLoad(next);
    });
    return () => {
      current = false;
    };
  }, [messages, organisationId, requestId]);

  const decide = React.useCallback(
    async (decision: AgentPermissionDecision): Promise<boolean> => {
      if (load.kind !== "ready") return false;
      setPending(decision);
      setError(null);
      try {
        if (decision === "allow") {
          const failure = await allowRequest(props, language, load.view);
          if (failure !== null) {
            setError(failure);
            return false;
          }
        }
        await controlMutation(
          `${requestPath(organisationId, requestId)}/decision`,
          "POST",
          { decision },
        );
        setLoad(await readRequest(messages, organisationId, requestId));
        await props.onDecided(decision);
        return true;
      } catch (caught) {
        setError(decisionError(messages, caught));
        return false;
      } finally {
        setPending(null);
      }
    },
    [language, load, messages, organisationId, props, requestId],
  );

  const runChat = React.useCallback(
    async (
      action: (run: ChatRun) => Promise<void>,
      which: "allow" | "deny",
    ) => {
      if (props.chat === undefined) return;
      setPending(which);
      setError(null);
      try {
        await action(props.chat);
      } catch (caught) {
        setError(decisionError(messages, caught));
      } finally {
        setPending(null);
      }
    },
    [messages, props.chat],
  );

  const open = props.open ?? true;
  if (load.kind === "loading") return null;
  if (load.kind === "failed")
    return (
      <PermissionRequestDialog
        open={open}
        onClose={props.onClose}
        requester={{ name: AGENT_NAME, icon: <PantryMark /> }}
        target={workspaceParty(props.workspaceName)}
        title={messages.unavailable}
        subtitle={load.message}
        listHeading=""
        items={[]}
        selectedIds={[]}
        onSelectionChange={ignoreSelection}
        decision={
          props.chat === undefined
            ? {
                kind: "explain",
                message: messages.askResendInSlack,
                pending: null,
                error: null,
                primary: { label: messages.close, onSelect: props.onClose },
                secondary: null,
              }
            : {
                kind: "explain",
                message: messages.stopThenAsk,
                pending: pending === null ? null : "primary",
                error,
                primary: {
                  label: messages.stopResponse,
                  onSelect: () => void runChat(stopRun, "deny"),
                },
                secondary: null,
              }
        }
        footnote={null}
        signedInAs={null}
      />
    );

  const view = load.view;
  const labels = joinLabels(
    messages,
    language,
    view.items.map((item) => CAPABILITY_TEXTS.in(language, item.label)),
  );
  // Who gets the grants is said once when every item goes to the same subject.
  const subject = sharedGrantSubject(view);
  const grants =
    subject === null
      ? messages.eachGrantAbove
      : ACCESS_TEXTS.in(language, subject);
  const role =
    language === "en"
      ? view.requesterRole
      : props.roleName(view.requesterRole, language);
  return (
    <PermissionRequestDialog
      open={open}
      onClose={props.onClose}
      requester={{ name: AGENT_NAME, icon: <PantryMark /> }}
      target={workspaceParty(props.workspaceName)}
      title={messages.wouldLike(AGENT_NAME, labels)}
      subtitle={
        view.threadUrl === null ? (
          messages.askedInChat(props.chat !== undefined, role)
        ) : (
          <>
            {messages.askedInSlack.before}
            <a href={view.threadUrl} target="_blank" rel="noreferrer">
              {messages.askedInSlack.link}
            </a>
            {messages.askedInSlack.after(role)}
          </>
        )
      }
      listHeading={messages.listHeading(AGENT_NAME)}
      items={view.items.map((item) => ({
        id: item.itemId,
        label: CAPABILITY_TEXTS.in(language, item.label),
        description:
          subject === null
            ? messages.grantedTo(
                CAPABILITY_TEXTS.in(language, item.description),
                ACCESS_TEXTS.in(language, item.grant.subjectLabel),
              )
            : CAPABILITY_TEXTS.in(language, item.description),
        required: true,
      }))}
      selectedIds={view.items.map((item) => item.itemId)}
      onSelectionChange={ignoreSelection}
      decision={
        props.chat === undefined
          ? decisionFor(
              messages,
              view,
              labels,
              pending,
              error,
              decide,
              props.onClose,
            )
          : chatDecisionFor(
              messages,
              view,
              labels,
              props.chat,
              pending,
              error,
              decide,
              runChat,
            )
      }
      footnote={
        view.origin === "slack_thread"
          ? messages.appliesInSlack(grants)
          : messages.appliesInChat(grants)
      }
      signedInAs={null}
    />
  );
}

function sharedGrantSubject(view: AgentPermissionRequestView): string | null {
  const subjects = new Set(view.items.map(grantSubjectLabel));
  const [only] = subjects;
  return subjects.size === 1 && only !== undefined ? only : null;
}

function grantSubjectLabel(
  item: AgentPermissionRequestView["items"][number],
): string {
  return item.grant.subjectLabel;
}

function decisionFor(
  messages: Messages,
  view: AgentPermissionRequestView,
  labels: string,
  pending: "allow" | "deny" | null,
  error: string | null,
  decide: (decision: AgentPermissionDecision) => Promise<boolean>,
  close: () => void,
): PermissionRequestDecision {
  const closeAction = { label: messages.close, onSelect: close };
  if (view.status === "allowed")
    return {
      kind: "result",
      tone: "allowed",
      title: messages.requestAllowed,
      message: messages.canNow(
        AGENT_NAME,
        labels,
        view.waitingForSlack
          ? messages.slackUnreachable
          : view.origin === "slack_thread"
            ? messages.continuesInSlack
            : messages.memberContinues,
      ),
      pending: null,
      error: null,
      primary: closeAction,
      secondary: null,
    };
  if (view.status !== "pending")
    return {
      kind: "result",
      tone: "denied",
      title: messages.requestDenied,
      message: view.waitingForSlack
        ? messages.stoppedUntilSlack
        : messages.stopped,
      pending: null,
      error: null,
      primary: closeAction,
      secondary: null,
    };
  if (view.expired)
    return {
      kind: "explain",
      message:
        view.origin === "slack_thread"
          ? messages.expiredInSlack
          : messages.expiredInChat,
      pending: null,
      error: null,
      primary: closeAction,
      secondary: null,
    };
  if (!view.mayDecide)
    return {
      kind: "explain",
      message: messages.ownerMustAllow,
      pending: null,
      error: null,
      primary: closeAction,
      secondary: null,
    };
  return {
    kind: "grant",
    pending,
    error,
    onAllow: () => decide("allow"),
    onDeny: () => void decide("deny"),
  };
}

/**
 * The choices in a paused Portal chat. After an allow, or once an owner or
 * admin allowed the request from its link, the run continues. A member who
 * cannot decide sends the link and checks again.
 */
function chatDecisionFor(
  messages: Messages,
  view: AgentPermissionRequestView,
  labels: string,
  chat: ChatRun,
  pending: "allow" | "deny" | null,
  error: string | null,
  decide: (decision: AgentPermissionDecision) => Promise<boolean>,
  runChat: (
    action: (run: ChatRun) => Promise<void>,
    which: "allow" | "deny",
  ) => Promise<void>,
): PermissionRequestDecision {
  const busy =
    pending === "allow" ? "primary" : pending === "deny" ? "secondary" : null;
  const stop = {
    label: messages.stopResponse,
    onSelect: () => void runChat(stopRun, "deny"),
  };
  if (view.status === "allowed")
    return {
      kind: "result",
      tone: "allowed",
      title: messages.requestAllowed,
      message: messages.canNow(AGENT_NAME, labels, messages.continueRunsStep),
      pending: busy,
      error,
      primary: {
        label: messages.continue,
        onSelect: () => void runChat(resumeRun, "allow"),
      },
      secondary: stop,
    };
  if (view.status === "denied")
    return {
      kind: "result",
      tone: "denied",
      title: messages.requestDenied,
      message: messages.cannotDoStep,
      pending: busy === null ? null : "primary",
      error,
      primary: stop,
      secondary: null,
    };
  if (view.expired)
    return {
      kind: "explain",
      message: messages.expired,
      pending: busy === null ? null : "primary",
      error,
      primary: stop,
      secondary: null,
    };
  if (!view.mayDecide)
    return {
      kind: "explain",
      message: (
        <>
          {messages.sendLink.before}
          <a href={chat.requestUrl}>{messages.sendLink.link}</a>
          {messages.sendLink.after}
        </>
      ),
      pending: busy,
      error,
      primary: {
        label: messages.checkAgain,
        onSelect: () => void runChat(resumeRun, "allow"),
      },
      secondary: stop,
    };
  return {
    kind: "grant",
    pending,
    error,
    onAllow: () => decide("allow"),
    onDeny: () => void decide("deny"),
  };
}

function resumeRun(run: ChatRun): Promise<void> {
  return run.resume();
}

function stopRun(run: ChatRun): Promise<void> {
  return run.stop();
}

/**
 * Turn on each item's capability that is off, then add the role grant for
 * each item that the requester still lacks. The server checks the result
 * again.
 */
async function allowRequest(
  props: Props,
  language: Language,
  view: AgentPermissionRequestView,
): Promise<string | null> {
  const messages = PERMISSION_DECISION_MESSAGES[language];
  const enabled = await enableCapabilities(
    props.access,
    props.organisationId,
    view.items,
    language,
  );
  if (enabled !== null) return enabled;
  const current = await readRequest(
    messages,
    props.organisationId,
    props.requestId,
  );
  if (current.kind !== "ready") return messages.unreadableAgain;
  return createGrants(
    props.access,
    props.organisationId,
    current.view.items.filter(notGranted).map(itemGrant),
    language,
  );
}

async function readRequest(
  messages: Messages,
  organisationId: string,
  requestId: string,
): Promise<Load> {
  try {
    const view = parseAgentPermissionRequestView(
      await controlRead(requestPath(organisationId, requestId)),
    );
    return view === null
      ? { kind: "failed", message: messages.unreadable }
      : { kind: "ready", view };
  } catch {
    return { kind: "failed", message: messages.unreadableRefresh };
  }
}

function requestPath(organisationId: string, requestId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/access-control/permission-requests/${encodeURIComponent(requestId)}`;
}

function decisionError(messages: Messages, caught: unknown): string {
  if (caught instanceof ControlApiError && caught.message.length > 0)
    return caught.message;
  return messages.unanswered;
}

function notGranted(
  item: AgentPermissionRequestView["items"][number],
): boolean {
  return !item.granted;
}

function itemGrant(item: AgentPermissionRequestView["items"][number]) {
  return { subjectRef: item.grant.subjectRef, target: item.grant.target };
}

/**
 * The workspace as the party that a permission request asks: the right tile
 * of every prompt's header, beside the tile of who asks.
 */
export function workspaceParty(name: string) {
  return {
    name,
    icon: <Building2 size={22} aria-hidden="true" />,
  };
}

/**
 * "a", "a and b", "a, b and c", each label once, and in lower case inside an
 * English sentence. A read for a Slack channel and the same read for a role
 * share one label.
 */
function joinLabels(
  messages: Messages,
  language: Language,
  labels: readonly string[],
): string {
  const lower = [
    ...new Set(language === "en" ? labels.map(lowerFirst) : labels),
  ];
  return lower.length <= 1
    ? lower.join("")
    : `${lower.slice(0, -1).join(messages.separator)}${messages.and}${lower[lower.length - 1]}`;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function ignoreSelection(): void {
  // Every item is required, so the selection cannot change.
}
