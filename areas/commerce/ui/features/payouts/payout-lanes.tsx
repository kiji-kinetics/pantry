import React from "react";

import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import {
  duration,
  nowIn,
  periodWords,
  TimeLanes,
  TimeLanesFrame,
  TimeLanesKey,
  TimeLanesNote,
  usePeriod,
  usePeriodRange,
  usePeriodRead,
  type PeriodControl,
  type TimeLanesItem,
  type TimeLanesSection,
  type TimeLanesStatus,
  type TimeLanesStep,
  type TimeLanesTone,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  needsOperator,
  payoutGuidance,
  readPayoutsInWindow,
  supplierPayoutAuditPath,
} from "./api";
import { PAYOUT_MESSAGES, type PayoutText } from "./payout-messages";
import type { DatedSupplierPayout } from "@kiji-kinetics/control-api/portal/payouts";

// Money paid to suppliers over time: a bar from when each payout was proposed to
// its last change, or to now while its outcome is still open. Payouts are few,
// so the timeline opens on the month.

function sections(messages: PayoutText): readonly TimeLanesSection[] {
  const text = messages.supplier.lanes;
  return [
    { key: "person", name: text.needsPerson, emphasis: true },
    { key: "problem", name: messages.notPaid, emphasis: true },
    { key: "moving", name: messages.onItsWay, emphasis: false },
    { key: "sent", name: text.sent, emphasis: false },
  ];
}

type Section = "person" | "problem" | "moving" | "sent";

function sectionOf(payout: DatedSupplierPayout): Section {
  if (needsOperator(payout)) return "person";
  switch (payout.state) {
    case "settled":
      return "sent";
    case "failed":
    case "returned":
    case "reversed":
    case "cancelled":
      return "problem";
    default:
      return "moving";
  }
}

const SECTION_TONE: Record<Section, TimeLanesTone> = {
  person: "coral",
  problem: "red",
  moving: "blue",
  sent: "green",
};

function payoutItem(
  payout: DatedSupplierPayout,
  now: number | null,
  organisationId: string,
  messages: PayoutText,
): TimeLanesItem {
  const text = messages.supplier.lanes;
  const section = sectionOf(payout);
  const tone = SECTION_TONE[section];
  const open = section === "person" || section === "moving";
  const end = open
    ? Math.max(now ?? payout.updatedAt, payout.updatedAt)
    : payout.updatedAt;
  const steps: TimeLanesStep[] = [
    { at: payout.createdAt, text: text.proposed, tone: "info" },
    open
      ? { at: null, text: text.outcomeUnknown, tone: "wait" }
      : {
          at: payout.updatedAt,
          text: section === "sent" ? text.sentConfirmed : text.endedUnpaid,
          tone: section === "sent" ? "done" : "failed",
        },
  ];
  return {
    id: payout.payoutId,
    section,
    start: payout.createdAt,
    end,
    title: `${payout.supplierId} · ${formatMoneyMinor(payout.recipientAmountMinor, payout.currency)}`,
    untitled: false,
    suffix: section === "sent" ? duration(end - payout.createdAt) : null,
    suffixTone: "grey",
    tone,
    avatar: {
      tone,
      letter: payout.rail === "gmo_aozora_private" ? "G" : "W",
    },
    waits: section === "person" ? [{ from: payout.updatedAt, to: null }] : [],
    parent: null,
    muted: section === "sent",
    card: {
      meta: `${payout.rail === "gmo_aozora_private" ? "GMO Aozora" : "Wise"} · ${messages.payable(payout.payableId)}`,
      steps,
      note: payoutGuidance(payout),
      action: {
        label: messages.downloadAudit,
        run: () =>
          window.location.assign(
            supplierPayoutAuditPath(organisationId, payout.payoutId),
          ),
      },
    },
  };
}

function PayoutLanes(props: {
  readonly control: PeriodControl;
  readonly clock: number;
  readonly organisationId: string;
  readonly payouts: readonly DatedSupplierPayout[];
  readonly truncated: boolean;
  readonly status?: TimeLanesStatus;
}): React.ReactNode {
  const messages = useMessages(PAYOUT_MESSAGES);
  const text = messages.supplier.lanes;
  const { control, payouts } = props;
  const { period } = control;
  const [range, setRange] = usePeriodRange(period);
  const now = nowIn(period, props.clock);
  const items = payouts.map((payout) =>
    payoutItem(payout, now ?? props.clock, props.organisationId, messages),
  );
  const sent = payouts.filter((payout) => sectionOf(payout) === "sent");
  const currencies = new Set(sent.map((payout) => payout.currency));
  const onlyCurrency = currencies.size === 1 ? [...currencies][0] : undefined;
  const waiting = items.filter((item) => item.section === "person").length;
  return (
    <TimeLanesFrame
      control={control}
      now={now}
      {...(props.status === undefined ? {} : { status: props.status })}
      range={range}
      onFit={() => setRange(null)}
      summary={
        <>
          <span>{text.sentCount(sent.length)}</span>
          {onlyCurrency === undefined ? null : (
            <span>
              {text.paid(
                formatMoneyMinor(
                  sent.reduce(
                    (sum, payout) => sum + payout.recipientAmountMinor,
                    0,
                  ),
                  onlyCurrency,
                ),
              )}
            </span>
          )}
          {waiting > 0 ? (
            <span className="time-lanes-summary-wait">
              {text.waiting(waiting)}
            </span>
          ) : null}
        </>
      }
      notes={
        props.truncated ? (
          <TimeLanesNote>
            {messages.truncated(periodWords(period))}
          </TimeLanesNote>
        ) : null
      }
      empty={
        items.length === 0
          ? {
              title: text.empty(periodWords(period)),
              detail: text.emptyDetail,
            }
          : null
      }
    >
      <TimeLanes
        label={text.label}
        sections={sections(messages)}
        items={items}
        bounds={[period.from, period.to]}
        now={now}
        range={range}
        onRange={setRange}
        legend={
          <TimeLanesKey
            owners={[
              { tone: "green", letter: "W", name: "Wise" },
              { tone: "green", letter: "G", name: "GMO Aozora" },
              { tone: "coral", letter: "!", name: text.personActs },
            ]}
            link={null}
          />
        }
      />
    </TimeLanesFrame>
  );
}

/** The payouts of a period. It reads when it opens and on each change. */
export function PayoutTimeline(props: {
  readonly organisationId: string;
}): React.ReactNode {
  const { organisationId } = props;
  const messages = useMessages(PAYOUT_MESSAGES);
  const control = usePeriod(Date.now(), "month");
  const reader = React.useCallback(
    (window: Readonly<{ from: number; to: number }>) =>
      readPayoutsInWindow(organisationId, window),
    [organisationId],
  );
  const read = usePeriodRead(control, reader, {
    record: `supplier-payouts:${organisationId}`,
    loading: messages.loading,
    failed: messages.supplier.lanes.failed,
    empty: (window) => window.payouts.length === 0,
  });
  return (
    <PayoutLanes
      control={control}
      clock={Date.now()}
      organisationId={organisationId}
      payouts={read.value?.payouts ?? []}
      truncated={read.value?.truncated ?? false}
      status={read.status}
    />
  );
}
