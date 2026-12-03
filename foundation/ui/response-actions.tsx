import React from "react";
import { Tooltip } from "@base-ui/react/tooltip";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  Check,
  Copy,
  LoaderCircle,
  RotateCw,
  Split,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import "./agent-components.css";
import "./action-menu.css";
import { GlideHighlight } from "./glide-highlight";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "./common-messages";
import { useMessages } from "./language";

const MESSAGES = defineMessages({
  en: {
    actions: { message: "Message actions", response: "Response actions" },
    copy: { message: "Copy message", response: "Copy response" },
    copiedSubject: { message: "Copied message", response: "Copied response" },
    rate: "Rate response",
    rated: { good: "Rated good response", bad: "Rated bad response" },
    good: "Good response",
    bad: "Bad response",
    regenerating: "Regenerating…",
    regenerate: "Regenerate response",
    preparingFork: "Preparing fork…",
    noHistory: "Accepted history is unavailable for this response",
    fork: "Branch in new chat",
    copiedNotice: { message: "Message copied.", response: "Response copied." },
    ratingRemoved: "Rating removed.",
    markedHelpful: "Response marked helpful.",
    markedUnhelpful: "Response marked unhelpful.",
    regenerationRequested: "Regeneration requested.",
    copyFailed: {
      message: "Could not copy this message. Try again.",
      response: "Could not copy this response. Try again.",
    },
    rateFailed: "Could not save your rating. Try again.",
    regenerateFailed: "Could not regenerate this response. Try again.",
  },
  ja: {
    actions: { message: "メッセージの操作", response: "回答の操作" },
    copy: { message: "メッセージをコピー", response: "回答をコピー" },
    copiedSubject: {
      message: "メッセージをコピーしました",
      response: "回答をコピーしました",
    },
    rate: "回答を評価",
    rated: { good: "良い回答と評価済み", bad: "良くない回答と評価済み" },
    good: "良い回答",
    bad: "良くない回答",
    regenerating: "再生成しています…",
    regenerate: "回答を再生成",
    preparingFork: "分岐を準備しています…",
    noHistory: "この回答には確定した履歴がありません",
    fork: "新しいチャットに分岐",
    copiedNotice: {
      message: "メッセージをコピーしました。",
      response: "回答をコピーしました。",
    },
    ratingRemoved: "評価を取り消しました。",
    markedHelpful: "回答を「役に立った」と評価しました。",
    markedUnhelpful: "回答を「役に立たなかった」と評価しました。",
    regenerationRequested: "再生成を依頼しました。",
    copyFailed: {
      message: "メッセージをコピーできませんでした。もう一度お試しください。",
      response: "回答をコピーできませんでした。もう一度お試しください。",
    },
    rateFailed: "評価を保存できませんでした。もう一度お試しください。",
    regenerateFailed: "回答を再生成できませんでした。もう一度お試しください。",
  },
});

type ResponseActionsMessages = (typeof MESSAGES)["en"];

export type ResponseRating = "good" | "bad" | null;
export type ResponseActionResult =
  | { readonly kind: "accepted"; readonly message?: never }
  | { readonly kind: "failed"; readonly message: string };

export type ResponseActionsProps = {
  readonly text: string;
  readonly subject?: "message" | "response";
  readonly rating?: ResponseRating;
  readonly ratingDisabled?: boolean;
  readonly onRate?: (rating: ResponseRating) => Promise<ResponseActionResult>;
  readonly onRegenerate?: () => Promise<ResponseActionResult>;
  readonly regenerateDisabled?: boolean;
  readonly onFork?: () => void;
  readonly forkDisabled?: boolean;
  readonly forking?: boolean;
};
type Action = "copy" | "rate" | "regenerate";
type Operation =
  | { readonly kind: "idle" }
  | { readonly kind: "pending"; readonly action: Action }
  | {
      readonly kind: "accepted";
      readonly action: Action;
      readonly message: string;
    }
  | {
      readonly kind: "failed";
      readonly action: Action;
      readonly message: string;
    };
type State = {
  readonly rating: ResponseRating;
  readonly operation: Operation;
};

/** Remount with the response identity when replacing a response. */
export function ResponseActions(props: ResponseActionsProps): React.ReactNode {
  return (
    <ResponseActionsView
      {...props}
      messages={useMessages(MESSAGES)}
      common={useMessages(COMMON_MESSAGES)}
    />
  );
}

class ResponseActionsView extends React.Component<
  ResponseActionsProps & {
    readonly messages: ResponseActionsMessages;
    readonly common: (typeof COMMON_MESSAGES)["en"];
  },
  State
> {
  state: State = { rating: null, operation: { kind: "idle" } };
  private mounted = false;
  private pending = false;

  componentDidMount(): void {
    this.mounted = true;
  }
  componentWillUnmount(): void {
    this.mounted = false;
  }

  private async perform(
    action: Action,
    rating: ResponseRating = null,
  ): Promise<void> {
    if (
      this.pending ||
      (action === "rate" && this.props.ratingDisabled) ||
      (action === "regenerate" && this.props.regenerateDisabled)
    )
      return;
    this.pending = true;
    this.setState({ operation: { kind: "pending", action } });
    try {
      let result: ResponseActionResult;
      switch (action) {
        case "copy":
          await navigator.clipboard.writeText(this.props.text);
          result = { kind: "accepted" };
          break;
        case "rate":
          if (!this.props.onRate) return;
          result = await this.props.onRate(rating);
          break;
        case "regenerate":
          if (!this.props.onRegenerate) return;
          result = await this.props.onRegenerate();
          break;
        default:
          return assertNever(action, "Unknown response action");
      }
      if (!this.mounted) return;
      switch (result.kind) {
        case "accepted":
          this.setState({
            rating: action === "rate" ? rating : this.state.rating,
            operation: {
              kind: "accepted",
              action,
              message: actionConfirmation(
                this.props.messages,
                action,
                rating,
                this.props.subject ?? "response",
              ),
            },
          });
          break;
        case "failed":
          this.setState({
            operation: { kind: "failed", action, message: result.message },
          });
          break;
        default:
          assertNever(result, "Unknown response action");
      }
    } catch {
      if (this.mounted)
        this.setState({
          operation: {
            kind: "failed",
            action,
            message: actionFailure(
              this.props.messages,
              action,
              this.props.subject ?? "response",
            ),
          },
        });
    } finally {
      this.pending = false;
    }
  }

  private copy(): void {
    void this.perform("copy");
  }
  private rate(rating: Exclude<ResponseRating, null>): void {
    const current =
      this.props.rating === undefined ? this.state.rating : this.props.rating;
    void this.perform("rate", current === rating ? null : rating);
  }
  private regenerate(): void {
    void this.perform("regenerate");
  }
  private fork(): void {
    if (this.pending || this.props.forkDisabled || this.props.forking) return;
    this.props.onFork?.();
  }

  render(): React.ReactNode {
    const { operation } = this.state;
    const rating =
      this.props.rating === undefined ? this.state.rating : this.props.rating;
    const busy = operation.kind === "pending";
    const copied = operation.kind === "accepted" && operation.action === "copy";
    const regenerating = busy && operation.action === "regenerate";
    const subject = this.props.subject ?? "response";
    const messages = this.props.messages;
    return (
      <div className="response-actions">
        <Tooltip.Provider delay={350}>
          <div
            className="response-actions-row"
            role="group"
            aria-label={messages.actions[subject]}
            aria-busy={busy}
          >
            <ActionTip
              label={copied ? this.props.common.copied : messages.copy[subject]}
            >
              <button
                type="button"
                aria-label={
                  copied
                    ? messages.copiedSubject[subject]
                    : messages.copy[subject]
                }
                aria-disabled={busy}
                onClick={this.copy.bind(this)}
              >
                <span className="response-copy-icons" data-copied={copied}>
                  <Copy size={18} aria-hidden="true" />
                  <Check size={18} aria-hidden="true" />
                </span>
              </button>
            </ActionTip>
            {this.props.onRate && (
              <Menu.Root>
                <Tooltip.Root>
                  <Menu.Trigger
                    asChild
                    disabled={busy || this.props.ratingDisabled}
                  >
                    <Tooltip.Trigger
                      render={
                        <button
                          type="button"
                          aria-label={messages.rate}
                          aria-description={
                            rating === null ? undefined : messages.rated[rating]
                          }
                          data-rated={rating !== null}
                          disabled={busy || this.props.ratingDisabled}
                        >
                          <span
                            className="response-rating-icons"
                            data-rating={rating}
                          >
                            <ThumbsUp size={13} aria-hidden="true" />
                            <ThumbsDown size={13} aria-hidden="true" />
                          </span>
                        </button>
                      }
                    />
                  </Menu.Trigger>
                  <ActionTipPopup label={messages.rate} />
                </Tooltip.Root>
                <Menu.Portal>
                  <Menu.Content
                    className="action-menu response-rating-menu"
                    aria-label={messages.rate}
                    side="top"
                    align="start"
                    sideOffset={6}
                    collisionPadding={12}
                  >
                    <GlideHighlight target="[data-highlighted]" />
                    <Menu.CheckboxItem
                      className="action-menu-item"
                      checked={rating === "good"}
                      disabled={busy || this.props.ratingDisabled}
                      onSelect={this.rate.bind(this, "good")}
                    >
                      <ThumbsUp size={18} aria-hidden="true" />
                      <span className="action-menu-copy">{messages.good}</span>
                      <Menu.ItemIndicator>
                        <Check size={16} aria-hidden="true" />
                      </Menu.ItemIndicator>
                    </Menu.CheckboxItem>
                    <Menu.CheckboxItem
                      className="action-menu-item"
                      checked={rating === "bad"}
                      disabled={busy || this.props.ratingDisabled}
                      onSelect={this.rate.bind(this, "bad")}
                    >
                      <ThumbsDown size={18} aria-hidden="true" />
                      <span className="action-menu-copy">{messages.bad}</span>
                      <Menu.ItemIndicator>
                        <Check size={16} aria-hidden="true" />
                      </Menu.ItemIndicator>
                    </Menu.CheckboxItem>
                  </Menu.Content>
                </Menu.Portal>
              </Menu.Root>
            )}
            {this.props.onRegenerate && (
              <ActionTip
                label={
                  regenerating ? messages.regenerating : messages.regenerate
                }
              >
                <button
                  type="button"
                  aria-label={messages.regenerate}
                  aria-disabled={busy || this.props.regenerateDisabled}
                  aria-busy={regenerating}
                  onClick={this.regenerate.bind(this)}
                >
                  <RotateCw
                    size={18}
                    className={regenerating ? "agent-ui-spin" : undefined}
                    aria-hidden="true"
                  />
                </button>
              </ActionTip>
            )}
            {this.props.onFork && (
              <ActionTip
                label={
                  this.props.forking
                    ? messages.preparingFork
                    : this.props.forkDisabled
                      ? messages.noHistory
                      : messages.fork
                }
              >
                <button
                  type="button"
                  aria-label={messages.fork}
                  aria-haspopup="dialog"
                  aria-disabled={
                    busy || this.props.forkDisabled || this.props.forking
                  }
                  aria-busy={this.props.forking}
                  onClick={this.fork.bind(this)}
                >
                  {this.props.forking ? (
                    <LoaderCircle
                      size={18}
                      className="agent-ui-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Split
                      size={18}
                      className="response-fork-icon"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </ActionTip>
            )}
          </div>
        </Tooltip.Provider>
        <span className="agent-ui-sr-only" role="status">
          {operation.kind === "accepted" ? operation.message : ""}
        </span>
        {operation.kind === "failed" && (
          <p className="response-actions-error" role="alert">
            {operation.message}
          </p>
        )}
      </div>
    );
  }
}

function ActionTip(props: {
  readonly label: string;
  readonly children: React.ReactElement;
}): React.ReactNode {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={props.children} />
      <ActionTipPopup label={props.label} />
    </Tooltip.Root>
  );
}

function ActionTipPopup(props: { readonly label: string }): React.ReactNode {
  return (
    <Tooltip.Portal>
      <Tooltip.Positioner
        side="top"
        sideOffset={6}
        collisionPadding={8}
        className="response-action-tip-positioner"
      >
        <Tooltip.Popup className="response-action-tip">
          {props.label}
        </Tooltip.Popup>
      </Tooltip.Positioner>
    </Tooltip.Portal>
  );
}

function actionConfirmation(
  messages: ResponseActionsMessages,
  action: Action,
  rating: ResponseRating,
  subject: "message" | "response",
): string {
  switch (action) {
    case "copy":
      return messages.copiedNotice[subject];
    case "rate":
      return rating === null
        ? messages.ratingRemoved
        : rating === "good"
          ? messages.markedHelpful
          : messages.markedUnhelpful;
    case "regenerate":
      return messages.regenerationRequested;
    default:
      return assertNever(action, "Unknown response action");
  }
}
function actionFailure(
  messages: ResponseActionsMessages,
  action: Action,
  subject: "message" | "response",
): string {
  switch (action) {
    case "copy":
      return messages.copyFailed[subject];
    case "rate":
      return messages.rateFailed;
    case "regenerate":
      return messages.regenerateFailed;
    default:
      return assertNever(action, "Unknown response action");
  }
}
