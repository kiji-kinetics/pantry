import React from "react";
import { defineMessages, type Language } from "@kiji-kinetics/std/language";
import { registerBakeryWorkspaceReveal } from "./bakery-surface-registry";

const MESSAGES = defineMessages({
  en: { back: "Return to current page" },
  ja: { back: "元のページに戻る" },
});

/**
 * The shell's gate for the console's tools: while `active` is false, the
 * pages inside get no tools. The Portal passes `ConsoleToolsGate`.
 */
type ConsoleToolsGatePort = React.ComponentType<
  Readonly<{ active: boolean; children: React.ReactNode }>
>;

type Props = Readonly<{
  /** The Portal's language: the shell passes `useLanguage()`. */
  language: Language;
  organisationId: string;
  currentPageIsBakery: boolean;
  chatOpen: boolean;
  gate: ConsoleToolsGatePort;
  children: React.ReactNode;
  bakery: React.ReactNode;
}>;

type State =
  | Readonly<{ kind: "unmounted"; visibility?: never }>
  | Readonly<{ kind: "mounted"; visibility: "retained" | "revealed" }>;

export class BakeryWorkspaceReveal extends React.Component<Props, State> {
  state: State = { kind: "unmounted" };
  private unregister: (() => void) | null = null;
  private readonly departing = React.createRef<HTMLDivElement>();
  private readonly back = React.createRef<HTMLButtonElement>();
  private previousFocus: HTMLElement | null = null;

  componentDidMount(): void {
    this.unregister = registerBakeryWorkspaceReveal(
      this.props.organisationId,
      this.reveal.bind(this),
    );
    if (this.props.currentPageIsBakery)
      this.setState({ kind: "mounted", visibility: "retained" });
  }

  componentDidUpdate(previous: Props, previousState: State): void {
    if (this.state.kind === "unmounted" && this.props.currentPageIsBakery)
      this.setState({ kind: "mounted", visibility: "retained" });
    if (
      previous.chatOpen &&
      !this.props.chatOpen &&
      this.state.kind === "mounted"
    )
      this.setState({ kind: "mounted", visibility: "retained" });
    if (
      previousState.visibility !== "revealed" &&
      this.state.visibility === "revealed" &&
      this.previousFocus !== null
    )
      this.back.current?.focus();
  }

  componentWillUnmount(): void {
    this.unregister?.();
  }

  private reveal(): Promise<void> {
    if (!this.props.chatOpen)
      return Promise.reject(new Error("The initiating chat is closed."));
    if (this.departing.current?.querySelector("dialog[open]"))
      return Promise.reject(
        new Error(
          "Finish or close the current page's open dialog before loading Kitchen.",
        ),
      );
    const focused = document.activeElement;
    if (this.state.visibility !== "revealed")
      this.previousFocus =
        focused instanceof HTMLElement &&
        this.departing.current?.contains(focused)
          ? focused
          : null;
    return new Promise<void>(this.commitReveal.bind(this));
  }

  private commitReveal(resolve: () => void): void {
    this.setState({ kind: "mounted", visibility: "revealed" }, resolve);
  }

  private close(): void {
    this.setState(
      { kind: "mounted", visibility: "retained" },
      this.restoreFocus.bind(this),
    );
  }

  private restoreFocus(): void {
    if (this.previousFocus?.isConnected) this.previousFocus.focus();
    this.previousFocus = null;
  }

  render(): React.ReactNode {
    const revealed = this.state.visibility === "revealed";
    const visible = this.props.currentPageIsBakery || revealed;
    const Gate = this.props.gate;
    return (
      <>
        <div
          ref={this.departing}
          className="bakery-workspace-region"
          hidden={visible}
        >
          {/* Only the region on screen holds the console's tools. A hidden
              Simulator would keep the shell's rail and top bar away. */}
          <Gate active={!visible}>{this.props.children}</Gate>
        </div>
        <div className="bakery-workspace-region" hidden={!visible}>
          {revealed && !this.props.currentPageIsBakery ? (
            <button
              ref={this.back}
              type="button"
              className="button subtle bakery-workspace-return"
              onClick={this.close.bind(this)}
            >
              {MESSAGES[this.props.language].back}
            </button>
          ) : null}
          <Gate active={visible}>
            {this.state.kind === "mounted" || this.props.currentPageIsBakery
              ? this.props.bakery
              : null}
          </Gate>
        </div>
      </>
    );
  }
}
