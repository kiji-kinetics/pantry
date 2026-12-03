import React from "react";
import type { ActiveAttempt } from "@kiji-kinetics/production-simulation/recipes/bakery/workcell-attempt";
import {
  rackOffset,
  supportsRackLayout,
  type RackLayoutProposal,
  type RackLayoutReview,
} from "./rack-layout";
import { TrayLayoutPreview } from "./tray-layout-preview";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

const RACK_TEXT = defineMessages({
  en: {
    enterOffsets: "Enter both rack offsets in millimetres.",
    reviewOffsets: "Review rack offsets before applying a placement.",
    summary: (tray: string) => `Rack placement experiment · ${tray}`,
    translate:
      "Translate the rack horizontally. Height, orientation, robot and table remain fixed. Offsets use the original model’s X/Y axes in millimetres.",
    drag: (tray: string) =>
      `Drag the rack in the floor plan or set the offsets for ${tray}'s first request, then review them. The dashed outline marks its applied position. Simulation is required after Apply.`,
    x: "X offset (mm)",
    y: "Y offset (mm)",
    checking: "Checking placement…",
    review: "Review rack placement",
    discard: "Discard rack placement",
    reviewSection: "Rack placement review",
    offsets: (oldX: number, oldY: number, x: number, y: number) =>
      `Applied: X ${oldX}, Y ${oldY} mm → proposed: X ${x}, Y ${y} mm.`,
    clears: (tray: string) =>
      `Applying clears ${tray}'s results. Run it in the browser to simulate the new placement.`,
    apply: "Apply rack placement",
  },
  ja: {
    enterOffsets: "ラックのずれを両方ともミリメートルで入力してください。",
    reviewOffsets: "配置を適用する前に、ラックのずれを確認してください。",
    summary: (tray) => `ラックの配置の実験 · ${tray}`,
    translate:
      "ラックを水平に動かします。高さ、向き、ロボット、台は固定です。ずれは元のモデルの X/Y 軸のミリメートルです。",
    drag: (tray) =>
      `間取り図でラックをドラッグするか、${tray}の最初のリクエストのずれを設定してから確認します。破線は適用済みの位置です。適用のあとでシミュレーションが必要です。`,
    x: "X のずれ (mm)",
    y: "Y のずれ (mm)",
    checking: "配置を確認中…",
    review: "ラックの配置を確認",
    discard: "ラックの配置を破棄",
    reviewSection: "ラックの配置の確認",
    offsets: (oldX, oldY, x, y) =>
      `適用済み: X ${oldX}, Y ${oldY} mm → 提案: X ${x}, Y ${y} mm。`,
    clears: (tray) =>
      `適用すると${tray}の結果を消去します。新しい配置をシミュレーションするには、ブラウザーで実行します。`,
    apply: "ラックの配置を適用",
  },
});

type RackLayoutActions = Readonly<{
  previewRackLayout(xMm: number, yMm: number): void;
  prepareRackLayout(xMm: number, yMm: number): Promise<void>;
  applyRackLayout(proposal: RackLayoutProposal): void;
  discardRackLayout(): void;
}>;
// A rack translation of one rehearsal tray's first request. The rack drags in
// the tray's layout preview or takes numeric offsets.
type Props = Readonly<{
  attempt: ActiveAttempt;
  review: RackLayoutReview;
  actions: RackLayoutActions;
  tray: string;
}>;
type Values = Readonly<{ xMm: string; yMm: string; preparing: boolean }>;
type State = Values & Readonly<{ expanded: boolean }>;

export class RackLayoutEditor extends React.Component<Props, State> {
  state: State = {
    ...this.values(),
    expanded: this.props.review.kind === "prepared",
  };
  private values(): Values {
    const review = this.props.review;
    if (review.kind === "invalid")
      return {
        xMm: String(review.xMm),
        yMm: String(review.yMm),
        preparing: false,
      };
    const proposal =
      review.kind === "prepared"
        ? review.proposal
        : review.kind === "draft"
          ? review
          : null;
    const layout =
      proposal !== null
        ? proposal.layout
        : this.props.attempt.input.request.layout;
    const [x, y] = rackOffset(layout);
    return { xMm: String(x), yMm: String(y), preparing: false };
  }
  componentDidUpdate(previous: Props): void {
    if (previous.attempt !== this.props.attempt) this.setState(this.values());
    else if (
      previous.review !== this.props.review &&
      this.props.review.kind !== "none"
    ) {
      const review = this.props.review;
      if (review.kind === "invalid") {
        this.setState({ xMm: String(review.xMm), yMm: String(review.yMm) });
        return;
      }
      const [x, y] = rackOffset(
        review.kind === "prepared" ? review.proposal.layout : review.layout,
      );
      this.setState({ xMm: String(x), yMm: String(y) });
    }
  }
  private change(
    axis: "xMm" | "yMm",
    event: React.ChangeEvent<HTMLInputElement>,
  ): void {
    const x = axis === "xMm" ? event.currentTarget.value : this.state.xMm;
    const y = axis === "yMm" ? event.currentTarget.value : this.state.yMm;
    this.setState({ xMm: x, yMm: y });
    if (x.trim() === "" || y.trim() === "")
      this.props.actions.discardRackLayout();
    else this.props.actions.previewRackLayout(Number(x), Number(y));
  }
  private async prepare(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    this.setState({ preparing: true });
    await this.props.actions.prepareRackLayout(
      Number(this.state.xMm),
      Number(this.state.yMm),
    );
    this.setState({ preparing: false });
  }
  // The preview mounts only while the experiment is open.
  private toggled(event: React.SyntheticEvent<HTMLDetailsElement>): void {
    this.setState({ expanded: event.currentTarget.open });
  }
  private discard(): void {
    this.props.actions.discardRackLayout();
    const [x, y] = rackOffset(this.props.attempt.input.request.layout);
    this.setState({ xMm: String(x), yMm: String(y), preparing: false });
  }
  render(): React.ReactNode {
    if (!supportsRackLayout(this.props.attempt)) return null;
    const { review, attempt, actions } = this.props;
    const proposal = review.kind === "prepared" ? review.proposal : null;
    const [oldX, oldY] = rackOffset(attempt.input.request.layout);
    const [x, y] =
      proposal === null
        ? [Number(this.state.xMm), Number(this.state.yMm)]
        : rackOffset(proposal.layout);
    const incomplete =
      this.state.xMm.trim() === "" || this.state.yMm.trim() === "";
    const invalid = incomplete || review.kind === "invalid";
    const text = RACK_TEXT[portalLanguage()];
    const message = incomplete
      ? text.enterOffsets
      : review.kind === "invalid"
        ? review.message
        : review.kind === "draft"
          ? review.fit.message
          : text.reviewOffsets;
    return (
      <details
        className="rack-layout-editor"
        open={proposal !== null ? true : undefined}
        onToggle={this.toggled.bind(this)}
      >
        <summary>{text.summary(this.props.tray)}</summary>
        <p>{text.translate}</p>
        <p>{text.drag(this.props.tray)}</p>
        {this.state.expanded && (
          <TrayLayoutPreview
            applied={attempt.input.request.layout}
            review={review}
            preview={actions.previewRackLayout}
          />
        )}
        {proposal === null && <p role="status">{message}</p>}
        <form onSubmit={this.prepare.bind(this)}>
          <label>
            {text.x}
            <input
              type="number"
              required
              min={-600}
              max={600}
              step={1}
              value={this.state.xMm}
              disabled={this.state.preparing}
              onChange={this.change.bind(this, "xMm")}
            />
          </label>
          <label>
            {text.y}
            <input
              type="number"
              required
              min={-600}
              max={600}
              step={1}
              value={this.state.yMm}
              disabled={this.state.preparing}
              onChange={this.change.bind(this, "yMm")}
            />
          </label>
          <button type="submit" disabled={this.state.preparing || invalid}>
            {this.state.preparing ? text.checking : text.review}
          </button>
        </form>
        {proposal === null &&
          (this.state.xMm !== String(oldX) ||
            this.state.yMm !== String(oldY)) && (
            <button type="button" onClick={this.discard.bind(this)}>
              {text.discard}
            </button>
          )}
        {proposal !== null && (
          <section aria-label={text.reviewSection}>
            <p>{text.offsets(oldX, oldY, x, y)}</p>
            <p role="status">{proposal.message}</p>
            <p>{text.clears(this.props.tray)}</p>
            <button
              disabled={proposal.kind === "blocked"}
              onClick={actions.applyRackLayout.bind(null, proposal)}
            >
              {text.apply}
            </button>
            <button onClick={this.discard.bind(this)}>{text.discard}</button>
          </section>
        )}
      </details>
    );
  }
}
