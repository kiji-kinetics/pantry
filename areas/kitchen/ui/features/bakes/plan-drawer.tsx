import React from "react";
import type { BakePlan, BakePlanRow } from "@kiji-kinetics/kitchen-control-api";
import { SideDrawer } from "@kiji-kinetics/ui/index";
import { ChartLegend, DemandBars } from "@kiji-kinetics/ui/charts";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BAKES_MESSAGES, type BakesText } from "./bakes-messages";
import {
  changeWords,
  dateWords,
  reasonWords,
  stateWords,
  stepLine,
  weekdayName,
} from "./plan-words";

type PlanText = BakesText["plan"];

/**
 * Plan 106 phase 2: one product of the bake plan in a side drawer. The facts
 * of the level, the reasons of the suggestion, a chart of the last same
 * weekdays (the pieces sold, the pieces lost after a sell-out, the level of
 * each day and the suggested level), and what each accepted step of the
 * product earned. The footer holds the same Accept and Keep as the row.
 */
export function PlanDrawer(
  props: Readonly<{
    plan: BakePlan;
    row: BakePlanRow | null;
    footer: React.ReactNode;
    /** Why the last write of the row failed. */
    problem: string | null;
    close: () => void;
  }>,
): React.ReactNode {
  const { plan, row } = props;
  const text = useMessages(BAKES_MESSAGES).plan;
  return (
    <SideDrawer
      open={row !== null}
      title={row?.productName ?? ""}
      close={props.close}
      footer={row?.suggestion == null ? undefined : props.footer}
    >
      {row === null ? null : (
        <div className="side-drawer-body bakes-form">
          <PlanFacts plan={plan} row={row} text={text} />
          {props.problem === null ? null : (
            <p className="bakes-refusal" role="alert">
              {props.problem}
            </p>
          )}
          <PlanReasons plan={plan} row={row} text={text} />
          <PlanChart plan={plan} row={row} text={text} />
          <PlanSteps plan={plan} row={row} text={text} />
        </div>
      )}
    </SideDrawer>
  );
}

type Part = Readonly<{ plan: BakePlan; row: BakePlanRow; text: PlanText }>;

function PlanFacts({ plan, row, text }: Part): React.ReactNode {
  const words = text.drawer;
  const weekday = weekdayName(plan.weekday);
  const suggestion = row.suggestion;
  const oven = ovenFact(plan, row, text);
  return (
    <dl className="bakes-facts">
      <dt>{words.level(weekday)}</dt>
      <dd>{row.levelPieces}</dd>
      <dt>{words.state(row.pastDays.length, weekday)}</dt>
      <dd>{stateWords(row.state, text)}</dd>
      {suggestion === null ? null : (
        <>
          <dt>{words.suggestion}</dt>
          <dd>
            {suggestion.firstDate === plan.date
              ? changeWords(row)
              : `${changeWords(row)} · ${text.firstDate(
                  dateWords(suggestion.firstDate, "short"),
                )}`}
          </dd>
        </>
      )}
      <dt>{words.keeps}</dt>
      <dd>{words.keepsDays(row.keepsDays)}</dd>
      {row.limitPieces === null ? null : (
        <>
          <dt>{words.limit}</dt>
          <dd>{row.limitPieces}</dd>
        </>
      )}
      {row.decideBy === null ? null : (
        <>
          <dt>{words.decideBy}</dt>
          <dd>
            {words.deadline(
              row.decideBy.time,
              row.decideBy.date < plan.date,
              row.decideBy.passed,
            )}
          </dd>
        </>
      )}
      {oven === null ? null : (
        <>
          <dt>{words.oven}</dt>
          <dd>{oven}</dd>
        </>
      )}
    </dl>
  );
}

/**
 * The oven of the product (D10): its load, why it has no oven time, or a
 * hand bake. A shop with no oven check has no line.
 */
function ovenFact(
  plan: BakePlan,
  row: BakePlanRow,
  text: PlanText,
): string | null {
  for (const oven of plan.ovens) {
    const item = oven.items.find(
      (candidate) => candidate.inventoryItemId === row.inventoryItemId,
    );
    if (item !== undefined)
      return text.drawer.ovenLoad(
        oven.ovenName,
        item.batches,
        Math.round(item.minutes),
      );
  }
  const gap = plan.ovenUnknown.find(
    (unknown) => unknown.inventoryItemId === row.inventoryItemId,
  );
  if (gap !== undefined)
    return text.drawer.noOvenTime(text.ovenGap(gap.reason));
  return plan.ovens.length === 0 && plan.ovenUnknown.length === 0
    ? null
    : text.drawer.byHand;
}

function PlanReasons({ plan, row, text }: Part): React.ReactNode {
  const suggestion = row.suggestion;
  const weekday = weekdayName(plan.weekday);
  const lower =
    suggestion?.kind === "level" && suggestion.lower !== null
      ? suggestion.lower
      : null;
  return (
    <section className="bakes-plan-part" aria-labelledby="bakes-plan-why">
      <h3 id="bakes-plan-why">{text.drawer.why}</h3>
      {suggestion === null ? (
        <p className="bakes-plan-quiet">{text.drawer.noSuggestion}</p>
      ) : (
        <ul className="bakes-plan-reasons">
          {suggestion.reasons.map((reason, index) => (
            <li key={`${reason.kind}-${index}`}>
              {reasonWords(reason, weekday, text)}
            </li>
          ))}
          {lower === null ? null : (
            <li>
              {text.gives(lower.productName, lower.fromPieces, lower.toPieces)}
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/** The last same weekdays as bars, with their facts in words below. */
function PlanChart({ plan, row, text }: Part): React.ReactNode {
  const words = text.drawer;
  const weekday = weekdayName(plan.weekday);
  const days = row.pastDays;
  if (days.length === 0) return null;
  const suggestion = row.suggestion;
  const target = suggestion?.kind === "level" ? suggestion.toPieces : null;
  const lost = days.some((day) => day.lostPieces > 0);
  return (
    <section className="bakes-plan-part" aria-labelledby="bakes-plan-chart">
      <h3 id="bakes-plan-chart">{words.chart(days.length, weekday)}</h3>
      <ChartLegend
        items={[
          { mark: "fill", label: words.sold },
          ...(lost ? [{ mark: "faint" as const, label: words.lost }] : []),
          { mark: "tick", label: words.dayLevel },
          ...(target === null
            ? []
            : [{ mark: "dash" as const, label: words.suggested }]),
        ]}
      />
      <DemandBars
        height={168}
        days={days.map((day) => ({
          label: dateWords(day.date, "short"),
          sold: day.soldPieces,
          lost: day.lostPieces,
          level: day.levelPieces,
        }))}
        target={
          target === null ? null : { value: target, label: String(target) }
        }
        label={words.chartLabel(days.length, weekday)}
      />
      <ol className="bakes-plan-days">
        {days.map((day) => (
          <li key={day.date}>
            {words.dayLine(
              dateWords(day.date, "short"),
              day.soldPieces,
              day.soldOutAt,
              day.lostPieces,
              day.wastePieces,
              day.levelPieces,
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** D7: one line for each accepted step of the product. */
function PlanSteps({ plan, row, text }: Part): React.ReactNode {
  const currency = plan.currency;
  if (row.paidOff.length === 0 || currency === null) return null;
  return (
    <section className="bakes-plan-part" aria-labelledby="bakes-plan-steps">
      <h3 id="bakes-plan-steps">{text.drawer.paidOff}</h3>
      <ul className="bakes-plan-reasons">
        {row.paidOff.map((step) => (
          <li key={step.stepId}>{stepLine(step, currency, text)}</li>
        ))}
      </ul>
    </section>
  );
}
