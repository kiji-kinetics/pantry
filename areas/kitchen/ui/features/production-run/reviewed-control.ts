import React from "react";
import { errorMessage } from "@kiji-kinetics/std";
import type { HostView } from "@kiji-kinetics/production-simulation";
import type { StrictUnion } from "@kiji-kinetics/type-utils";

type Pinned = Readonly<{ expectedControlRevision: number }>;

export type Review<Command extends Pinned> = StrictUnion<
  | Readonly<{ kind: "editing"; message: string }>
  | Readonly<{ kind: "reviewing"; command: Command }>
>;

export type ReviewedControlProps<Command extends Pinned> = Readonly<{
  view: HostView;
  enabled: boolean;
  apply(command: Command): void;
}>;

export abstract class ReviewedControl<
  Command extends Pinned,
  Props extends ReviewedControlProps<Command>,
> extends React.Component<Props, Readonly<{ review: Review<Command> }>> {
  state: Readonly<{ review: Review<Command> }> = {
    review: { kind: "editing", message: "" },
  };

  protected setReview(review: Review<Command>): void {
    this.setState({ review });
  }

  protected failed(error: unknown, fallback: string): void {
    this.setReview({ kind: "editing", message: errorMessage(error, fallback) });
  }

  protected edit(): void {
    this.setReview({ kind: "editing", message: "" });
  }

  protected current(command: Command): boolean {
    return command.expectedControlRevision === this.props.view.controlRevision;
  }

  protected confirm(): void {
    const review = this.state.review;
    if (
      review.kind !== "reviewing" ||
      !this.props.enabled ||
      !this.current(review.command)
    )
      return;
    this.props.apply(review.command);
    this.edit();
  }
}
