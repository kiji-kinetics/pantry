/**
 * Opens the permission request of a paused run. A run that paused on a chat
 * action's disabled capability gets this prompt: Allow turns each capability
 * on through the Access route, with the same authority and audit as the
 * Access page, and then resumes the run. A run whose agent asked for
 * permission gets the agent request prompt, which also adds the grants. A
 * member who cannot allow sees who must instead.
 */
import React from "react";
import type {
  ChatPermissionDecision,
  ChatPermissionRequest,
  ConversationId,
} from "@kiji-kinetics/control-api";
import {
  PermissionRequestDialog,
  PantryMark,
  type PermissionRequestDecision,
} from "@kiji-kinetics/ui/index";
import type { AccessRouteTransport } from "@kiji-kinetics/control-api/portal/access-models";
import {
  AgentPermissionRequestPrompt,
  workspaceParty,
  type ChatRun,
} from "@kiji-kinetics/area-organisation-contract/ui/features/access/agent-permission-request";
import {
  enableCapabilities,
  mayEnableEvery,
} from "@kiji-kinetics/area-organisation-contract/ui/features/access/permission-enable";
import { decideChatPermission } from "./api";
import { AGENT_NAME } from "@kiji-kinetics/ui/agent-name";
import type { Chat } from "@kiji-kinetics/control-api/portal/chat";
import type { Variant } from "@kiji-kinetics/type-utils";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { roleName } from "@kiji-kinetics/control-api/texts/role-names";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import { CHAT_MESSAGES } from "./chat-messages";

const PERMISSION_MESSAGES = defineMessages({
  en: {
    notAnswered: "The request could not be answered. Try again.",
    listJoin: ", ",
    askOwner: (labels: string) =>
      `Ask an owner or admin of this workspace to allow ${labels}. Then select Check again.`,
    checkAgain: "Check again",
    title: (agent: string, action: string) =>
      `${agent} would like to ${lowerFirst(action)}`,
    expectedOnly: "Only allow this if you expected this request.",
    requestedFor: (object: React.ReactNode): React.ReactNode => (
      <>Requested for {object}</>
    ),
    listHeading: (agent: string) => `This will allow ${agent} to:`,
    footnote: (link: React.ReactNode): React.ReactNode => (
      <>Applies to the whole workspace. Turn it off in {link}.</>
    ),
    waiting: (action: string) =>
      `The agent is waiting for permission to ${lowerFirst(action)}.`,
    review: "Review",
  },
  ja: {
    notAnswered: "リクエストに回答できませんでした。もう一度お試しください。",
    listJoin: "、",
    askOwner: (labels) =>
      `このワークスペースのオーナーか管理者に、${labels}の許可を依頼してください。その後「もう一度確認」を選んでください。`,
    checkAgain: "もう一度確認",
    title: (agent, action) =>
      `${agent}が次の操作の許可を求めています: ${action}`,
    expectedOnly: "このリクエストに心当たりがある場合だけ許可してください。",
    requestedFor: (object) => <>対象: {object}</>,
    listHeading: (agent) => `${agent}に次の操作を許可します:`,
    footnote: (link) => (
      <>
        ワークスペース全体に適用されます。オフにするには{link}を開いてください。
      </>
    ),
    waiting: (action) =>
      `エージェントが次の操作の権限を待っています: ${action}`,
    review: "確認",
  },
});

type Props = Readonly<{
  organisationId: string;
  conversationId: ConversationId;
  permission: ChatPermissionRequest;
  workspaceName: string;
  signedInAs: string | null;
  accessPath: string;
  access: Pick<AccessRouteTransport, "read" | "mutate">;
  onDecided: (conversation: Chat) => void;
}>;

type Authority =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "grant" }>
  | Readonly<{ kind: "explain" }>;

type Pending = "allow" | "deny" | null;

export function ChatPermissionPrompt(props: Props): React.ReactNode {
  return props.permission.items.every(isAgentRequestItem) ? (
    <ChatAgentPermissionPrompt {...props} />
  ) : (
    <ChatCapabilityPermissionPrompt {...props} />
  );
}

/** The request that the run's agent made, allowed in place. */
function ChatAgentPermissionPrompt(props: Props): React.ReactNode {
  const { organisationId, conversationId, permission, onDecided } = props;
  const language = useLanguage();
  const [open, setOpen] = React.useState(true);
  const decide = React.useCallback(
    async (decision: ChatPermissionDecision) => {
      onDecided(
        await decideChatPermission(
          organisationId,
          conversationId,
          permission.permissionRequestId,
          decision,
        ),
      );
    },
    [conversationId, onDecided, organisationId, permission],
  );
  const chat = React.useMemo<ChatRun>(
    () => ({
      resume: () => decide("resume"),
      stop: () => decide("deny"),
      requestUrl: new URL(
        `${props.accessPath}?permissionRequest=${encodeURIComponent(permission.permissionRequestId)}`,
        window.location.origin,
      ).href,
    }),
    [decide, permission, props.accessPath],
  );
  return (
    <>
      {open ? null : (
        <WaitingBanner
          action={actionText(permission, language)}
          onReview={setOpen}
        />
      )}
      <AgentPermissionRequestPrompt
        organisationId={organisationId}
        requestId={permission.permissionRequestId}
        workspaceName={props.workspaceName}
        access={props.access}
        open={open}
        onClose={() => setOpen(false)}
        onDecided={(decision) =>
          decide(decision === "allow" ? "resume" : "deny")
        }
        chat={chat}
        language={language}
        roleName={roleName}
      />
    </>
  );
}

function ChatCapabilityPermissionPrompt(props: Props): React.ReactNode {
  const { organisationId, conversationId, permission, access, onDecided } =
    props;
  const language = useLanguage();
  const text = PERMISSION_MESSAGES[language];
  const capabilities = React.useMemo(
    () => permission.items.filter(isCapabilityItem),
    [permission],
  );
  const [open, setOpen] = React.useState(true);
  const [authority, setAuthority] = React.useState<Authority>({
    kind: "loading",
  });
  const [pending, setPending] = React.useState<Pending>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let current = true;
    void access.read(organisationId, null, null).then((result) => {
      if (!current) return;
      setAuthority(
        result.ok && mayEnableEvery(result.value, capabilities)
          ? { kind: "grant" }
          : { kind: "explain" },
      );
    });
    return () => {
      current = false;
    };
  }, [access, organisationId, permission]);

  const decide = React.useCallback(
    async (
      decision: ChatPermissionDecision,
      enable: boolean,
    ): Promise<boolean> => {
      setPending(decision === "resume" ? "allow" : "deny");
      setError(null);
      try {
        if (enable) {
          const enabled = await enableCapabilities(
            access,
            organisationId,
            capabilities,
            language,
          );
          if (enabled !== null) {
            setError(enabled);
            return false;
          }
        }
        onDecided(
          await decideChatPermission(
            organisationId,
            conversationId,
            permission.permissionRequestId,
            decision,
          ),
        );
        return true;
      } catch (caught) {
        setError(
          caught instanceof Error && caught.message.length > 0
            ? caught.message
            : text.notAnswered,
        );
        return false;
      } finally {
        setPending(null);
      }
    },
    [access, conversationId, language, onDecided, organisationId, permission],
  );

  const labels = permission.items
    .map((item) => itemLabel(item, language))
    .join(text.listJoin);
  const decision: PermissionRequestDecision =
    authority.kind === "explain"
      ? {
          kind: "explain",
          message: text.askOwner(labels),
          pending:
            pending === "allow"
              ? "primary"
              : pending === "deny"
                ? "secondary"
                : null,
          error,
          primary: {
            label: text.checkAgain,
            onSelect: () => void decide("resume", false),
          },
          secondary: {
            label: CHAT_MESSAGES[language].composer.stop,
            onSelect: () => void decide("deny", false),
          },
        }
      : {
          kind: "grant",
          pending: authority.kind === "loading" ? "allow" : pending,
          error,
          onAllow: () => decide("resume", true),
          onDeny: () => void decide("deny", false),
        };

  return (
    <>
      {open ? null : (
        <WaitingBanner
          action={actionText(permission, language)}
          onReview={setOpen}
        />
      )}
      <PermissionRequestDialog
        open={open}
        onClose={() => setOpen(false)}
        requester={{ name: AGENT_NAME, icon: <PantryMark /> }}
        target={workspaceParty(props.workspaceName)}
        title={text.title(AGENT_NAME, actionText(permission, language))}
        subtitle={
          permission.object === null
            ? text.expectedOnly
            : text.requestedFor(<code>{permission.object}</code>)
        }
        listHeading={text.listHeading(AGENT_NAME)}
        items={capabilities.map((item) => ({
          id: item.capabilityId,
          label: itemLabel(item, language),
          description: CAPABILITY_TEXTS.in(language, item.description),
          required: true,
        }))}
        selectedIds={capabilities.map((item) => item.capabilityId)}
        onSelectionChange={ignoreSelection}
        decision={decision}
        footnote={text.footnote(
          <a href={props.accessPath}>
            {workspacePageText("access", language).navigationLabel}
          </a>,
        )}
        signedInAs={
          props.signedInAs === null
            ? null
            : { name: props.signedInAs, action: null }
        }
      />
    </>
  );
}

/** The server words the name of each item (`CAPABILITY_TEXTS`). */
function itemLabel(
  item: ChatPermissionRequest["items"][number],
  language: Language,
): string {
  return CAPABILITY_TEXTS.in(language, item.label);
}

/**
 * What the agent tried to do. The server words it in English from the names
 * of the items; another language joins the names of its own language.
 */
function actionText(
  permission: ChatPermissionRequest,
  language: Language,
): string {
  return language === "en"
    ? permission.action
    : permission.items
        .map((item) => itemLabel(item, language))
        .join(PERMISSION_MESSAGES[language].listJoin);
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function ignoreSelection(): void {
  // Every item is required, so the selection cannot change.
}

function WaitingBanner(
  props: Readonly<{ action: string; onReview: (open: boolean) => void }>,
): React.ReactNode {
  const text = PERMISSION_MESSAGES[useLanguage()];
  return (
    <div className="chat-permission-banner" role="status">
      <span>{text.waiting(props.action)}</span>
      <button
        type="button"
        className="secondary-button"
        onClick={() => props.onReview(true)}
      >
        {text.review}
      </button>
    </div>
  );
}

type CapabilityItem = Variant<
  ChatPermissionRequest["items"][number],
  "capability"
>;

function isCapabilityItem(
  item: ChatPermissionRequest["items"][number],
): item is CapabilityItem {
  return item.kind === "capability";
}

function isAgentRequestItem(
  item: ChatPermissionRequest["items"][number],
): boolean {
  return item.kind === "agent_request";
}
