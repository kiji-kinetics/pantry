import React from "react";
import { ResponseActions } from "@kiji-kinetics/ui/index";

const TEXT =
  "The production sheet includes 24 plain financiers and 14 chocolate financiers.";

export class ResponseActionsPreview extends React.Component<
  object,
  { readonly forks: number }
> {
  state = { forks: 0 };
  private fork(): void {
    this.setState({ forks: this.state.forks + 1 });
  }
  render(): React.ReactNode {
    return (
      <section
        className="agent-preview-actions"
        aria-label="Response actions preview"
      >
        <h2>Response actions</h2>
        <p>{TEXT}</p>
        <ResponseActions text={TEXT} onFork={this.fork.bind(this)} />
        <p role="status">
          {this.state.forks === 0
            ? "No fork requested."
            : `Fork requested ${this.state.forks} times.`}
        </p>
      </section>
    );
  }
}
