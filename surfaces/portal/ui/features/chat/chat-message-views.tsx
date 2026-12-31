import { ChatApprovalTrace, ChatReceiptTrace } from "./operation-events";
import type { ConversationId } from "@kiji-kinetics/control-api";
import {
  QuestionCard,
  StreamingText,
  ResponseActions,
} from "@kiji-kinetics/ui/index";
import React from "react";
import { toast } from "sonner";
import { ArrowUp, GitBranch, LoaderCircle, Pencil, Trash2 } from "lucide-react";
import { ChatSources } from "./sources";
import { ChatSelectedFile } from "./selected-file";
import { forkChatThread } from "./api";
import type {
  Chat,
  ChatTimelineView,
} from "@kiji-kinetics/control-api/portal/chat";
import type { ChatTurnUsage } from "@kiji-kinetics/control-api";
import { errorMessage } from "@kiji-kinetics/std";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import type { ChatPage } from "./route";
import {
  focusBranchPoint,
  formatUsage,
  timelineEventHasId,
} from "./chat-route-helpers";
import { ChatTurnActivity, type TurnActivity } from "./turn-activity";

export const chatMessageViews = {
  renderSelectedFile(
    this: ChatPage,
    file: File,
    index: number,
  ): React.ReactNode {
    return (
      <ChatSelectedFile
        key={index}
        file={file}
        disabled={this.state.sending || this.state.steering}
        onRemove={this.removeFile.bind(this, file)}
      />
    );
  },

  renderQueued(
    this: ChatPage,
    canSteer: boolean,
    item: {
      readonly id: string;
      readonly text: string;
    },
  ): React.ReactNode {
    const steering = this.state.steeringQueuedId === item.id;
    const text = this.text.message;
    const label = item.text.slice(0, 60);
    return (
      <li key={item.id}>
        <p title={item.text}>{item.text}</p>
        {canSteer ? (
          <button
            type="button"
            title={text.sendNowHint}
            aria-label={text.sendNow(label)}
            disabled={this.state.steeringQueuedId !== null}
            onClick={this.steerQueued.bind(this, item.id)}
          >
            {steering ? (
              <LoaderCircle
                size={16}
                className="chat-queue-spinner"
                aria-hidden="true"
              />
            ) : (
              <ArrowUp size={16} aria-hidden="true" />
            )}
          </button>
        ) : null}
        <button
          type="button"
          title={text.editQueuedHint}
          aria-label={text.editQueued(label)}
          disabled={steering}
          onClick={this.editQueued.bind(this, item.id)}
        >
          <Pencil size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          title={text.removeQueuedHint}
          aria-label={text.removeQueued(label)}
          disabled={steering}
          onClick={this.removeQueued.bind(this, item.id)}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </li>
    );
  },

  renderOutgoing(this: ChatPage): React.ReactNode {
    const text = this.outgoingText();
    if (text === null) return null;
    return (
      <article
        className="chat-message chat-user"
        aria-label={this.text.you}
        data-outgoing="true"
      >
        <p>{text}</p>
      </article>
    );
  },

  usageForMessage(this: ChatPage, messageId: string): ChatTurnUsage | null {
    if (
      this.state.page.kind !== "ready" ||
      this.state.page.data.conversation === null
    )
      return null;
    const event = this.state.page.data.conversation.timeline.find(
      timelineEventHasId.bind(null, messageId),
    );
    return event?.kind === "assistant" ? (event.usage ?? null) : null;
  },

  renderMessageTime(this: ChatPage, messageId: string): React.ReactNode {
    if (this.state.page.kind !== "ready") return null;
    const event = this.state.page.data.conversation?.timeline.find(
      timelineEventHasId.bind(null, messageId),
    );
    if (event === undefined) return null;
    const date = new Date(event.createdAt);
    // The model use of an answer shows when a person points at its time.
    const usage = formatUsage(this.usageForMessage(messageId));
    return (
      <time
        className="chat-message-time"
        dateTime={date.toISOString()}
        title={[date.toLocaleString(portalLocale()), usage]
          .filter(Boolean)
          .join("\n")}
      >
        {date.toLocaleTimeString(portalLocale(), {
          hour: "numeric",
          minute: "2-digit",
        })}
      </time>
    );
  },

  renderResponseActions(
    this: ChatPage,
    eventId: string,
    text: string,
  ): React.ReactNode {
    const conversation =
      this.state.page.kind === "ready"
        ? this.state.page.data.conversation
        : null;
    if (conversation === null) return null;
    const event = conversation.timeline.find(
      timelineEventHasId.bind(null, eventId),
    );
    const inherited =
      conversation.lineage.kind === "fork" &&
      event !== undefined &&
      event.sequence <= conversation.lineage.throughSequence;
    return (
      <div className="chat-response-actions">
        <ResponseActions
          key={eventId}
          text={text}
          onFork={
            this.props.canManage
              ? this.requestFork.bind(this, conversation.id, eventId)
              : undefined
          }
          forkDisabled={!conversation.forkableResponseIds.includes(eventId)}
          forking={this.state.forking}
        />
        {inherited ? <small>{this.text.message.inheritedHistory}</small> : null}
      </div>
    );
  },

  requestFork(
    this: ChatPage,
    sourceId: ConversationId,
    messageId: string,
  ): void {
    if (this.forkPending) return;
    this.setState({ forkConfirmation: { sourceId, messageId } });
  },

  closeForkConfirmation(this: ChatPage): void {
    this.setState({ forkConfirmation: null });
  },

  confirmFork(this: ChatPage): void {
    const target = this.state.forkConfirmation;
    if (target === null) return;
    this.setState(
      { forkConfirmation: null },
      this.forkResponse.bind(this, target.sourceId, target.messageId),
    );
  },

  async forkResponse(
    this: ChatPage,
    sourceId: ConversationId,
    messageId: string,
  ): Promise<void> {
    if (this.forkPending) return;
    this.forkPending = true;
    const key = `pantry:chat-fork:${this.props.organisationId}:${sourceId}:${messageId}`;
    const operationId = localStorage.getItem(key) ?? crypto.randomUUID();
    localStorage.setItem(key, operationId);
    this.setState({ error: null, forking: true });
    try {
      await this.flushDraftSave();
      const destinationId = await forkChatThread(
        this.props.organisationId,
        sourceId,
        messageId,
        operationId,
      );
      if (this.mounted) await this.selectThread(destinationId, true);
      if (this.mounted && this.conversationId === destinationId) {
        localStorage.removeItem(key);
        this.setState(
          { threadsExpanded: true },
          this.revealSelectedFork.bind(this),
        );
        toast.success(this.text.message.branchOpened, {
          description: this.text.message.branchOpenedDetail,
        });
      }
    } catch (error) {
      if (this.mounted)
        this.setState({
          error: errorMessage(error, this.text.message.forkFailed),
        });
    } finally {
      this.forkPending = false;
      if (this.mounted) this.setState({ forking: false });
    }
  },

  revealSelectedFork(this: ChatPage): void {
    this.layout.current
      ?.querySelector<HTMLAnchorElement>(
        '.chat-layout > .chat-thread-sidebar a[aria-current="page"]',
      )
      ?.scrollIntoView({ block: "nearest" });
    this.composer.current?.focus({ preventScroll: true });
  },

  renderBranchNavigation(this: ChatPage, conversation: Chat): React.ReactNode {
    const derived =
      this.state.page.kind === "ready"
        ? this.state.page.data.derivedThreads
        : [];
    if (conversation.lineage.kind === "side_case")
      return this.renderSideCaseSource();
    if (conversation.lineage.kind === "original" && derived.length === 0)
      return null;
    return (
      <nav
        className="chat-branch-navigation"
        aria-label={this.text.message.chatBranches}
      >
        {conversation.lineage.kind === "fork" ? (
          <div className="chat-branch-origin">
            <a
              href={`${this.props.basePath}?conversation=${encodeURIComponent(conversation.lineage.sourceConversationId)}#message-${encodeURIComponent(conversation.lineage.sourceMessageId)}`}
              onClick={this.openBranchPoint.bind(
                this,
                conversation.lineage.sourceConversationId,
                conversation.lineage.sourceMessageId,
              )}
            >
              <GitBranch size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{this.text.message.continuedFrom}</span>
            </a>
          </div>
        ) : null}
        {derived.length > 0 ? (
          <ul>{derived.map(this.renderDerivedThread.bind(this))}</ul>
        ) : null}
      </nav>
    );
  },

  /** Where a side Case came from: a link while its reader can open it. */
  renderSideCaseSource(this: ChatPage): React.ReactNode {
    const source =
      this.state.page.kind === "ready"
        ? this.state.page.data.sideCaseSource
        : null;
    if (source === null) return null;
    return (
      <nav
        className="chat-branch-navigation"
        aria-label={this.text.message.chatBranches}
      >
        <div className="chat-branch-origin">
          {source.kind === "available" ? (
            <a
              href={`${this.props.basePath}?conversation=${encodeURIComponent(source.conversationId)}`}
              onClick={this.openThread.bind(this, source.conversationId)}
            >
              <GitBranch size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{this.text.message.proposedIn(source.title)}</span>
            </a>
          ) : (
            <span className="chat-branch-unavailable">
              <GitBranch size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{this.text.message.proposedElsewhere}</span>
            </span>
          )}
        </div>
      </nav>
    );
  },

  async openBranchPoint(
    this: ChatPage,
    sourceId: ConversationId,
    messageId: string,
    event: React.MouseEvent<HTMLAnchorElement>,
  ): Promise<void> {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    )
      return;
    event.preventDefault();
    await this.selectThread(sourceId, true);
    const url = new URL(window.location.href);
    url.hash = `message-${messageId}`;
    window.history.replaceState(window.history.state, "", url);
    requestAnimationFrame(focusBranchPoint.bind(null, messageId));
  },

  renderDerivedThread(
    this: ChatPage,
    thread: import("@kiji-kinetics/control-api").ChatDerivedThread,
  ): React.ReactNode {
    return (
      <li key={thread.id}>
        <a
          href={`${this.props.basePath}?conversation=${encodeURIComponent(thread.id)}`}
          onClick={this.openThread.bind(this, thread.id)}
        >
          {thread.title}
        </a>
      </li>
    );
  },

  isInheritedEvent(this: ChatPage, event: ChatTimelineView): boolean {
    const conversation =
      this.state.page.kind === "ready"
        ? this.state.page.data.conversation
        : null;
    return (
      conversation?.lineage.kind === "fork" &&
      event.sequence <= conversation.lineage.throughSequence
    );
  },

  renderTimelineEvent(
    this: ChatPage,
    event: ChatTimelineView,
  ): React.ReactNode {
    if (event.kind === "assistant")
      return (
        <React.Fragment key={event.eventId}>
          {event.question === undefined ? (
            this.renderMessage({
              kind: "assistant",
              id: event.eventId,
              text: event.text,
            })
          ) : (
            <div id={`message-${event.eventId}`} tabIndex={-1}>
              <QuestionCard
                question={{ id: event.eventId, ...event.question }}
                availability={this.questionAvailability(event.eventId)}
                onSubmit={this.answerQuestion.bind(
                  this,
                  event.eventId,
                  event.question.title,
                )}
              />
              {this.renderResponseActions(event.eventId, event.text)}
            </div>
          )}
          {event.question === undefined ||
          event.sources === undefined ||
          event.sources.length === 0 ? null : (
            <ChatSources sources={event.sources} />
          )}
        </React.Fragment>
      );
    if (
      event.kind === "user" ||
      event.kind === "context" ||
      event.kind === "run_failed" ||
      event.kind === "run_cancelled"
    )
      return this.renderMessage({
        kind:
          event.kind === "context" ||
          event.kind === "run_failed" ||
          event.kind === "run_cancelled"
            ? "activity"
            : event.kind,
        id: event.eventId,
        text: event.text,
      });
    if (event.kind === "approval")
      return (
        <ChatApprovalTrace
          key={event.eventId}
          approval={event.approval}
          inherited={this.isInheritedEvent(event)}
        />
      );
    if (event.kind === "receipt")
      return <ChatReceiptTrace key={event.eventId} receipt={event.receipt} />;
    return null;
  },

  /** One turn's work: one line above its answer, with nested items. */
  renderTurnActivity(this: ChatPage, turn: TurnActivity): React.ReactNode {
    if (this.state.page.kind !== "ready") return null;
    const conversation = this.state.page.data.conversation;
    if (conversation === null) return null;
    return (
      <ChatTurnActivity
        turn={turn}
        work={conversation.work}
        inherited={this.isInheritedEvent.bind(this)}
        runDetails={
          this.props.canManage && this.props.activityPath !== undefined
            ? {
                organisationId: this.props.organisationId,
                conversationId: conversation.id,
                activityPath: this.props.activityPath,
              }
            : null
        }
      />
    );
  },

  renderStreamingMessage(this: ChatPage): React.ReactNode {
    if (
      (this.state.stream.kind !== "active" &&
        this.state.stream.kind !== "reconnecting") ||
      this.state.stream.text.length === 0
    )
      return null;
    return (
      <article
        className="chat-message chat-assistant chat-streaming"
        aria-label={this.text.message.responseInProgress}
        aria-live="off"
      >
        <StreamingText text={this.state.stream.text} streaming />
      </article>
    );
  },
};
