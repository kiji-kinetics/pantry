import React from "react";
import { LockKeyhole, Users } from "lucide-react";
import {
  parseChatDisclosureFailure, chatDisclosureMessage,
  parseProjectAccessDetails,
  type Project,
  type ProjectMember,
  type ChatInsertion,
} from "@kiji-kinetics/control-api";
import { errorMessage, isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";
import { controlRead, controlWrite, readCookie, refusedBody } from "@kiji-kinetics/control/portal/control-client";
import { DialogHeading, cancelDialog, syncDialog } from "@kiji-kinetics/ui/dialog";
import { readChat, mutateChatDirectory } from "./api";
import { chatText, type ChatText } from "./chat-messages";
import type { ChatConversationSummary } from "@kiji-kinetics/control-api/portal/chat";
import "./project-sharing.css";

export type ConversationSharingIntent = Readonly<{
  kind: "move" | "share";
  conversation: ChatConversationSummary;
  project: Project;
  insertion: ChatInsertion;
}>;
type Props = Readonly<{
  organisationId: string;
  intent: ConversationSharingIntent | null;
  close: () => void;
  onChanged: () => Promise<void>;
}>;
type Panel =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed"; message: string }>
  | Readonly<{
      kind: "ready";
      members: readonly ProjectMember[];
      revision: number;
      accessRevision: number;
      choice: "private" | "shared";
      canShare: boolean;
      busy: boolean;
      error: string | null;
    }>;

export class ConversationSharingDialog extends React.Component<
  Props,
  { panel: Panel }
> {
  state: { panel: Panel } = { panel: { kind: "loading" } };
  private readonly dialog = React.createRef<HTMLDialogElement>();
  private readonly headingId = `conversation-sharing-${crypto.randomUUID()}`;
  private version = 0;
  /** The intent that the dialog shows, kept while the dialog fades out. */
  private shown: ConversationSharingIntent | null = null;
  private readonly closed = (): void => {
    this.shown = null;
    this.forceUpdate();
  };

  componentDidMount(): void {
    if (this.props.intent !== null) void this.load();
  }
  componentDidUpdate(previous: Props): void {
    if (previous.intent !== this.props.intent) {
      this.version += 1;
      if (this.props.intent !== null) void this.load();
    }
    syncDialog(this.dialog, this.props.intent !== null, this.closed);
  }
  componentWillUnmount(): void {
    this.version += 1;
    syncDialog(this.dialog, false);
  }
  private async load(): Promise<void> {
    const intent = this.props.intent;
    if (intent === null) return;
    const version = ++this.version;
    this.setState({ panel: { kind: "loading" } });
    try {
      const raw = await controlRead(
        `${this.path()}?${new URLSearchParams({ project: intent.project.id })}`,
      );
      if (
        !isRecord(raw) ||
        !isRecord(raw.project) ||
        !isNonNegativeInteger(raw.revision)
      )
        throw new Error(chatText().sharing.readAudience);
      const details = parseProjectAccessDetails({
        access: raw.project.access,
        members: raw.members,
        candidates: [],
      });
      if (details === null || details.access.kind !== "shared")
        throw new Error(chatText().sharing.chooseShared);
      if (version !== this.version) return;
      this.setState({
        panel: {
          kind: "ready",
          members: details.members,
          revision: raw.revision,
          accessRevision: details.access.accessRevision,
          choice:
            intent.kind === "share" ||
            intent.conversation.sharing.visibility === "shared"
              ? "shared"
              : "private",
          canShare: details.access.role !== "viewer",
          busy: false,
          error: null,
        },
      });
    } catch (error) {
      if (version === this.version)
        this.setState({
          panel: { kind: "failed", message: errorMessage(error) },
        });
    }
  }
  private path(): string {
    const intent = this.props.intent;
    if (intent === null) throw new Error(chatText().sharing.chooseChat);
    return `/v1/control/organisations/${encodeURIComponent(this.props.organisationId)}/chat/conversations/${intent.conversation.id}/access`;
  }
  private choose(choice: "private" | "shared"): void {
    const panel = this.state.panel;
    if (panel.kind === "ready" && !panel.busy)
      this.setState({ panel: { ...panel, choice } });
  }
  private async submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const intent = this.props.intent;
    const panel = this.state.panel;
    if (intent === null || panel.kind !== "ready" || panel.busy) return;
    const version = this.version;
    let sharingAccepted = false;
    this.setState({ panel: { ...panel, busy: true, error: null } });
    try {
      if (panel.choice === "shared") {
        const csrf = readCookie("pantry_csrf");
        if (csrf === null) throw new Error(chatText().signInAgain.shareChats);
        const raw = await controlWrite(this.path(), "POST", {
          kind:
            intent.conversation.sharing.visibility === "shared"
              ? "move_shared_conversation"
              : "share_conversation",
          operationId: crypto.randomUUID(),
          projectId: intent.project.id,
          expectedRevision: panel.revision,
          expectedProjectAccessRevision: panel.accessRevision,
        }).catch(refusedBody);
        if (!isRecord(raw) || raw.kind !== "accepted")
          throw new Error(sharingError(raw));
        sharingAccepted = true;
      }
      if (intent.kind === "move") {
        const current = await readChat(
          this.props.organisationId,
          intent.conversation.id,
        );
        const placement = current.conversation?.placement;
        if (placement === null || placement === undefined)
          throw new Error(chatText().sharing.chatUnavailable);
        await mutateChatDirectory(this.props.organisationId, {
          kind: "move_chat",
          operationId: crypto.randomUUID(),
          expectedDirectoryRevision: current.projectDirectory.revision,
          conversationId: intent.conversation.id,
          expectedMembershipRevision: placement.membershipRevision,
          destination: { projectId: intent.project.id },
          insertion: intent.insertion,
        });
      }
      await this.props.onChanged();
      if (version === this.version) this.props.close();
    } catch (error) {
      if (sharingAccepted) {
        await this.props.onChanged().catch(ignoreRefreshFailure);
        if (version === this.version)
          this.setState({
            panel: {
              kind: "failed",
              message: chatText().sharing.savedNotRefreshed,
            },
          });
      } else if (version === this.version)
        this.setState({
          panel: { ...panel, busy: false, error: errorMessage(error) },
        });
    }
  }
  render(): React.ReactNode {
    if (this.props.intent !== null) this.shown = this.props.intent;
    const intent = this.shown;
    const panel = this.state.panel;
    const alreadyShared = intent?.conversation.sharing.visibility === "shared";
    const chat = chatText();
    const text = chat.sharing;
    return (
      <dialog
        ref={this.dialog}
        className="project-dialog project-sharing-dialog"
        aria-labelledby={this.headingId}
        onCancel={cancelDialog.bind(null, this.props.close)}
      >
        <DialogHeading
          id={this.headingId}
          title={alreadyShared ? text.moveShared : text.chatVisibility}
          close={this.props.close}
        />
        {panel.kind === "loading" ? (
          <p role="status">{text.loadingProjectMembers}</p>
        ) : panel.kind === "failed" ? (
          <p role="alert">{panel.message}</p>
        ) : (
          <form onSubmit={this.submit.bind(this)}>
            <p>
              <strong>{intent?.conversation.title}</strong> →{" "}
              <strong>{intent?.project.name}</strong>
            </p>
            {!alreadyShared && intent?.kind === "move" ? (
              <fieldset className="chat-sharing-choices">
                <legend className="sr-only">{text.whoCanSee}</legend>
                <label>
                  <input
                    type="radio"
                    name={this.headingId}
                    checked={panel.choice === "private"}
                    disabled={panel.busy}
                    onChange={this.choose.bind(this, "private")}
                  />
                  <LockKeyhole size={17} aria-hidden="true" />
                  <span>
                    <strong>{text.keepPrivate}</strong>
                    <small>{text.keepPrivateHint}</small>
                  </span>
                </label>
                <label>
                  <input
                    type="radio"
                    name={this.headingId}
                    checked={panel.choice === "shared"}
                    disabled={panel.busy || !panel.canShare}
                    onChange={this.choose.bind(this, "shared")}
                  />
                  <Users size={17} aria-hidden="true" />
                  <span>
                    <strong>{chat.shareWithProject}</strong>
                    <small>{text.shareHint}</small>
                  </span>
                </label>
              </fieldset>
            ) : (
              <p>{text.historyAvailable}</p>
            )}
            <p className="chat-sharing-audience-label">{text.projectMembers}</p>
            <ul className="project-member-list">
              {panel.members.map(renderAudienceMember.bind(null, chat))}
            </ul>
            <p className="chat-sharing-hint">{text.newMembersHint}</p>
            {panel.error === null ? null : <p role="alert">{panel.error}</p>}
            <div className="project-dialog-actions">
              <button
                type="button"
                disabled={panel.busy}
                onClick={this.props.close}
              >
                {!alreadyShared && panel.error !== null
                  ? text.keepPrivate
                  : chat.cancel}
              </button>
              <button
                type="submit"
                className="primary-button"
                disabled={
                  panel.busy || (panel.choice === "shared" && !panel.canShare)
                }
              >
                {panel.busy
                  ? chat.saving
                  : alreadyShared
                    ? text.moveShared
                    : panel.choice === "shared"
                      ? chat.shareWithProject
                      : text.movePrivately}
              </button>
            </div>
          </form>
        )}
      </dialog>
    );
  }
}

function renderAudienceMember(
  chat: ChatText,
  member: ProjectMember,
): React.ReactNode {
  return (
    <li key={member.userId}>
      <span>{member.displayName}</span>
      <small>{chat.role[member.role]}</small>
    </li>
  );
}
function sharingError(raw: unknown): string {
  const failure = parseChatDisclosureFailure(raw);
  if (failure !== null) return chatDisclosureMessage(failure.reason);
  const chat = chatText();
  if (!isRecord(raw)) return chat.sharing.sharingFailed;
  const code = raw.code ?? raw.error;
  if (code === "chat_running") return chat.sharing.turnRunning;
  if (code === "chat_work_unfinished") return chat.request.blockedWork;
  if (code === "chat_history_forbidden" || code === "chat_history_unavailable")
    return chat.sharing.historyForbidden;
  if (code === "chat_share_conflict") return chat.sharing.shareConflict;
  return chat.sharing.destinationGone;
}

function ignoreRefreshFailure(): void {}
