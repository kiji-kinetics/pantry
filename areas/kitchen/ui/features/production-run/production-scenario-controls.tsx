import { Select } from "@kiji-kinetics/ui/select";
import React from "react";
import type {
  HostRequest,
  HostView,
} from "@kiji-kinetics/production-simulation";
import type { Variant } from "@kiji-kinetics/type-utils";
import { seconds } from "./oven-logistics";
import { ReviewedControl } from "./reviewed-control";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/** The words of the scenario controls. Resource ids stay as they are. */
const MESSAGES = defineMessages({
  en: {
    laterHorizon: "Choose a horizon later than the current horizon.",
    chooseResource: "Choose a resource.",
    futureStart: "Choose a future start and a later end.",
    invalid: "Invalid control values.",
    clock: "Use non-negative seconds on the 2 ms clock.",
    label: "Scenario controls",
    keeps:
      "Existing work keeps its accepted history. This change applies to this execution.",
    changed: "The run changed after review. Review the values again.",
    confirm: "Confirm scenario change",
    edit: "Edit scenario change",
    extend: "Extend the run horizon",
    horizon: "New horizon (seconds)",
    reviewHorizon: "Review horizon extension",
    withhold: "Schedule resource unavailability",
    withholdNote:
      "Active work continues. The resource cannot admit new work during the selected interval.",
    resource: "Resource to withhold",
    from: "Unavailable from (seconds)",
    to: "Available again (seconds)",
    reviewInterval: "Review resource interval",
    extendTo: (at: string) =>
      `Extend the horizon to ${at} seconds. If the old horizon stopped execution, this resumes it.`,
    withholdFrom: (resource: string, from: string, to: string) =>
      `Withhold ${resource} from ${from} to ${to} seconds.`,
  },
  ja: {
    laterHorizon: "現在の終了時刻より後の時刻を選んでください。",
    chooseResource: "設備を選んでください。",
    futureStart: "これからの開始時刻と、それより後の終了時刻を選んでください。",
    invalid: "操作の値が正しくありません。",
    clock: "0以上の秒数を、2 msの単位で入力してください。",
    label: "シナリオの操作",
    keeps:
      "進行中の作業は確定した履歴を保ちます。この変更はこの実行に適用されます。",
    changed: "確認の後に実行が変わりました。値をもう一度確認してください。",
    confirm: "シナリオの変更を確定",
    edit: "シナリオの変更を編集",
    extend: "実行の終了時刻を延ばす",
    horizon: "新しい終了時刻(秒)",
    reviewHorizon: "終了時刻の延長を確認",
    withhold: "設備を使えない時間を予定する",
    withholdNote:
      "進行中の作業は続きます。選んだ時間のあいだ、この設備は新しい作業を受け付けません。",
    resource: "止める設備",
    from: "使えなくなる時刻(秒)",
    to: "また使える時刻(秒)",
    reviewInterval: "設備の時間を確認",
    extendTo: (at) =>
      `終了時刻を${at}秒に延ばします。前の終了時刻で実行が止まっていた場合は、再開します。`,
    withholdFrom: (resource, from, to) =>
      `${resource}を${from}秒から${to}秒まで止めます。`,
  },
});

export type ReviewedScenarioControl = Variant<
  HostRequest,
  "extend-horizon" | "withhold-resource"
>;
/**
 * The latest time that a cell has computed. A withheld interval must start
 * after it, because a command takes effect only where no cell has computed.
 */
function computedThrough(view: HostView): number {
  let time = view.time;
  for (const cell of view.cells) if (cell.boundary > time) time = cell.boundary;
  return time;
}

type Props = Readonly<{
  view: HostView;
  enabled: boolean;
  apply(command: ReviewedScenarioControl): void;
}>;
/** Review pins the control revision. Later changes require a new review. */
export class ProductionScenarioControls extends ReviewedControl<
  ReviewedScenarioControl,
  Props
> {
  private review(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const messages = MESSAGES[portalLanguage()];
    try {
      const commandId = crypto.randomUUID();
      const expectedControlRevision = this.props.view.controlRevision;
      if (fields.get("kind") === "extend-horizon") {
        const horizon = formTime(fields, "horizon");
        if (horizon <= this.props.view.horizon)
          throw new Error(messages.laterHorizon);
        this.setReview({
          kind: "reviewing",
          command: {
            kind: "extend-horizon",
            commandId,
            expectedControlRevision,
            horizon,
          },
        });
      } else {
        const start = formTime(fields, "start");
        const end = formTime(fields, "end");
        const resource = fields.get("resource");
        if (typeof resource !== "string" || resource.length === 0)
          throw new Error(messages.chooseResource);
        if (start <= computedThrough(this.props.view) || end <= start)
          throw new Error(messages.futureStart);
        this.setReview({
          kind: "reviewing",
          command: {
            kind: "withhold-resource",
            commandId,
            expectedControlRevision,
            resource,
            interval: { start, end },
          },
        });
      }
    } catch (error) {
      this.failed(error, messages.invalid);
    }
  }

  render(): React.ReactNode {
    const { view, enabled } = this.props;
    if (view.production.kind === "unavailable") return null;
    const resources =
      view.logistics.kind === "available" ? view.logistics.resources : [];
    const messages = MESSAGES[portalLanguage()];
    return (
      <section aria-label={messages.label}>
        <h3>{messages.label}</h3>
        {this.state.review.kind === "reviewing" ? (
          <div>
            <p>{controlDescription(this.state.review.command)}</p>
            <p>{messages.keeps}</p>
            {!this.current(this.state.review.command) && (
              <p role="status">{messages.changed}</p>
            )}
            <button
              disabled={!enabled || !this.current(this.state.review.command)}
              onClick={this.confirm.bind(this)}
            >
              {messages.confirm}
            </button>
            <button onClick={this.edit.bind(this)}>{messages.edit}</button>
          </div>
        ) : (
          <>
            {this.state.review.message && (
              <p role="status">{this.state.review.message}</p>
            )}
            <h4>{messages.extend}</h4>
            <form onSubmit={this.review.bind(this)}>
              <input type="hidden" name="kind" value="extend-horizon" />
              <label>
                {messages.horizon}
                <input
                  name="horizon"
                  type="number"
                  required
                  step="0.002"
                  min={(view.horizon + 2000) / 1e6}
                  defaultValue={view.horizon / 1e6 + 3600}
                />
              </label>
              <button disabled={!enabled}>{messages.reviewHorizon}</button>
            </form>
            <details>
              <summary>{messages.withhold}</summary>
              <p>{messages.withholdNote}</p>
              <form onSubmit={this.review.bind(this)}>
                <input type="hidden" name="kind" value="withhold-resource" />
                <label>
                  {messages.resource}
                  <Select.Root
                    name="resource"
                    required
                    items={resources.map(resourceItem)}
                    defaultValue={resources[0]?.id ?? null}
                  >
                    <Select.Trigger>
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Popup>{resources.map(resourceOption)}</Select.Popup>
                  </Select.Root>
                </label>
                <label>
                  {messages.from}
                  <input
                    name="start"
                    type="number"
                    required
                    step="0.002"
                    min={(computedThrough(view) + 2000) / 1e6}
                  />
                </label>
                <label>
                  {messages.to}
                  <input
                    name="end"
                    type="number"
                    required
                    step="0.002"
                    min={(computedThrough(view) + 4000) / 1e6}
                  />
                </label>
                <button
                  disabled={!enabled || view.status.kind === "stopped-at-limit"}
                >
                  {messages.reviewInterval}
                </button>
              </form>
            </details>
          </>
        )}
      </section>
    );
  }
}
function formTime(fields: FormData, field: string): number {
  const raw = fields.get(field);
  const value =
    typeof raw === "string" && raw.trim() !== "" ? Number(raw) * 1e6 : NaN;
  if (!Number.isSafeInteger(value) || value < 0 || value % 2000 !== 0)
    throw new Error(MESSAGES[portalLanguage()].clock);
  return value;
}
function resourceItem(
  resource: Readonly<{ id: string }>,
): Readonly<{ value: string; label: string }> {
  return { value: resource.id, label: resource.id };
}
function resourceOption(resource: Readonly<{ id: string }>): React.ReactNode {
  return (
    <Select.Item key={resource.id} value={resource.id}>
      {resource.id}
    </Select.Item>
  );
}
function controlDescription(command: ReviewedScenarioControl): string {
  const messages = MESSAGES[portalLanguage()];
  if (command.kind === "extend-horizon")
    return messages.extendTo(seconds(command.horizon));
  return messages.withholdFrom(
    command.resource,
    seconds(command.interval.start),
    seconds(command.interval.end),
  );
}
