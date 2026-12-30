import React from "react";

import {
  periodWords,
  TimeLanes,
  TimeLanesFrame,
  TimeLanesKey,
  usePeriodRange,
  type PeriodControl,
  type TimeLanesItem,
  type TimeLanesSection,
  type TimeLanesStatus,
  type TimeLanesStep,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { PAYMENT_MESSAGES, type PaymentText } from "./payment-messages";

export type PaymentStep = Readonly<{
  stepId: string;
  bought: string;
  channel: "online" | "counter";
  amount: string;
  at: number;
  state: "declined" | "paid";
  reason: string | null;
  orderCode: string | null;
  follows: string | null;
}>;

type PaymentLanesProps = Readonly<{
  control: PeriodControl;
  now: number | null;
  steps: readonly PaymentStep[];
  taken?: string;
  status?: TimeLanesStatus;
  notes?: React.ReactNode;
}>;

type Outcome = "open" | "recovered" | "paid";

function sections(text: PaymentText["lanes"]): readonly TimeLanesSection[] {
  return [
    { key: "open", name: text.sections.open, emphasis: true },
    { key: "recovered", name: text.sections.recovered, emphasis: false },
    { key: "paid", name: text.sections.paid, emphasis: false },
  ];
}

export function PaymentLanes(props: PaymentLanesProps): React.ReactNode {
  const text = useMessages(PAYMENT_MESSAGES).lanes;
  const { period } = props.control;
  const [range, setRange] = usePeriodRange(period);
  const now = props.now;
  const follows = new Map(
    props.steps.map((step) => [step.stepId, step.follows]),
  );
  const rootOf = (stepId: string): string => {
    const parent = follows.get(stepId) ?? null;
    return parent === null ? stepId : rootOf(parent);
  };
  const outcome = new Map<string, Outcome>();
  for (const step of props.steps) {
    const root = rootOf(step.stepId);
    if (step.state === "paid")
      outcome.set(root, step.follows === null ? "paid" : "recovered");
    else if (!outcome.has(root)) outcome.set(root, "open");
  }
  const orders = [...outcome.values()];
  const count = (state: Outcome): number =>
    orders.filter((value) => value === state).length;
  return (
    <TimeLanesFrame
      control={props.control}
      now={now}
      {...(props.status === undefined ? {} : { status: props.status })}
      range={range}
      onFit={() => setRange(null)}
      summary={
        <>
          <span>{text.payments(orders.length)}</span>
          {props.taken === undefined ? null : (
            <span>{text.taken(props.taken)}</span>
          )}
          <span>{text.notRecovered(count("open"))}</span>
        </>
      }
      notes={props.notes}
      empty={
        props.steps.length === 0
          ? {
              title: text.empty(periodWords(period)),
              detail: text.emptyDetail,
            }
          : null
      }
    >
      <TimeLanes
        label={text.label}
        sections={sections(text)}
        items={props.steps.map((step) =>
          stepItem(step, outcome.get(rootOf(step.stepId)) ?? "open", text),
        )}
        bounds={[period.from, period.to]}
        now={now}
        range={range}
        onRange={setRange}
        legend={
          <TimeLanesKey
            owners={[
              { tone: "red", letter: "¥", name: text.cardDeclined },
              { tone: "green", letter: "¥", name: text.cardPaid },
            ]}
            link={text.follows}
          />
        }
        linkWords={{ parent: text.follows, child: text.then }}
      />
    </TimeLanesFrame>
  );
}

function stepItem(
  step: PaymentStep,
  section: Outcome,
  text: PaymentText["lanes"],
): TimeLanesItem {
  const paid = step.state === "paid";
  const tone = paid ? "green" : "red";
  const steps: TimeLanesStep[] = [
    paid
      ? {
          at: step.at,
          text:
            step.orderCode === null
              ? text.paid(step.amount)
              : text.paidOrder(step.amount, step.orderCode),
          tone: "done",
        }
      : {
          at: step.at,
          text: text.declined(step.amount, step.reason),
          tone: "failed",
        },
  ];
  return {
    id: step.stepId,
    section,
    start: step.at,
    end: step.at,
    title:
      step.follows === null
        ? `${step.bought} · ${step.amount}`
        : text.retry(step.bought),
    untitled: false,
    suffix: paid ? text.paidSuffix : text.declinedSuffix,
    suffixTone: tone,
    tone,
    avatar: { tone, letter: "¥" },
    waits: [],
    parent: step.follows,
    muted: section !== "open",
    card: {
      meta: `${step.bought} · ${step.channel === "online" ? text.online : text.counter}`,
      steps,
      note: null,
      action: null,
    },
  };
}
