import React from "react";
import { Tooltip } from "@base-ui/react/tooltip";
import { Check, Copy, LoaderCircle, Split } from "lucide-react";
import "./agent-components.css";
import { defineMessages } from "@kiji-kinetics/std/language";
import { COMMON_MESSAGES } from "./common-messages";
import { useMessages } from "./language";

const MESSAGES = defineMessages({
  en: {
    actions: { message: "Message actions", response: "Response actions" },
    copy: { message: "Copy message", response: "Copy response" },
    copiedSubject: { message: "Copied message", response: "Copied response" },
    preparingFork: "Preparing fork…",
    noHistory: "Accepted history is unavailable for this response",
    fork: "Branch in new chat",
    copiedNotice: { message: "Message copied.", response: "Response copied." },
    copyFailed: {
      message: "Could not copy this message. Try again.",
      response: "Could not copy this response. Try again.",
    },
  },
  ja: {
    actions: { message: "メッセージの操作", response: "回答の操作" },
    copy: { message: "メッセージをコピー", response: "回答をコピー" },
    copiedSubject: {
      message: "メッセージをコピーしました",
      response: "回答をコピーしました",
    },
    preparingFork: "分岐を準備しています…",
    noHistory: "この回答には確定した履歴がありません",
    fork: "新しいチャットに分岐",
    copiedNotice: {
      message: "メッセージをコピーしました。",
      response: "回答をコピーしました。",
    },
    copyFailed: {
      message: "メッセージをコピーできませんでした。もう一度お試しください。",
      response: "回答をコピーできませんでした。もう一度お試しください。",
    },
  },
});

type ResponseActionsMessages = (typeof MESSAGES)["en"];

export type ResponseActionsProps = {
  readonly text: string;
  readonly subject?: "message" | "response";
  readonly onFork?: () => void;
  readonly forkDisabled?: boolean;
  readonly forking?: boolean;
};
type CopyState = "idle" | "copying" | "copied" | "failed";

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
  { readonly copy: CopyState }
> {
  state: { readonly copy: CopyState } = { copy: "idle" };
  private mounted = false;

  componentDidMount(): void {
    this.mounted = true;
  }
  componentWillUnmount(): void {
    this.mounted = false;
  }

  private copy(): void {
    void this.writeCopy();
  }
  private async writeCopy(): Promise<void> {
    if (this.state.copy === "copying") return;
    this.setState({ copy: "copying" });
    let copied: CopyState;
    try {
      await navigator.clipboard.writeText(this.props.text);
      copied = "copied";
    } catch {
      copied = "failed";
    }
    if (this.mounted) this.setState({ copy: copied });
  }
  private fork(): void {
    if (
      this.state.copy === "copying" ||
      this.props.forkDisabled ||
      this.props.forking
    )
      return;
    this.props.onFork?.();
  }

  render(): React.ReactNode {
    const busy = this.state.copy === "copying";
    const copied = this.state.copy === "copied";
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
          {copied ? messages.copiedNotice[subject] : ""}
        </span>
        {this.state.copy === "failed" && (
          <p className="response-actions-error" role="alert">
            {messages.copyFailed[subject]}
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
    </Tooltip.Root>
  );
}
