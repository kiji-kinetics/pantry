import React from "react";
import type {
  BankPayout,
  BankPayoutSource,
  BankPayoutsWindow,
} from "@kiji-kinetics/control-api";

import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import {
  calendarDay,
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
  type PeriodWindow,
  type TimeLanesItem,
  type TimeLanesSection,
  type TimeLanesStatus,
  type TimeLanesStep,
  type TimeLanesTone,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { PAYOUT_PROVIDER_NAMES, readBankPayouts } from "./requests";
import { PAYOUT_MESSAGES, type PayoutText } from "../payouts/payout-messages";

// The money from card sales that reaches the shop's bank: a bar from the first
// sale that a payout pays out to the day that it arrives. Payouts are few, so
// the page opens on the month.

function sections(messages: PayoutText): readonly TimeLanesSection[] {
  return [
    { key: "problem", name: messages.notPaid, emphasis: true },
    { key: "moving", name: messages.onItsWay, emphasis: false },
    { key: "arrived", name: messages.bank.inTheBank, emphasis: false },
  ];
}

type Section = "problem" | "moving" | "arrived";

function sectionOf(payout: BankPayout): Section {
  switch (payout.status) {
    case "arrived":
      return "arrived";
    case "on_its_way":
      return "moving";
    case "failed":
    case "cancelled":
      return "problem";
  }
}

const SECTION_TONE: Record<Section, TimeLanesTone> = {
  problem: "red",
  moving: "blue",
  arrived: "green",
};

const PROVIDER: Record<
  BankPayout["provider"],
  Readonly<{ name: string; letter: string }>
> = {
  square: { name: PAYOUT_PROVIDER_NAMES.square, letter: "Sq" },
};

function arrivalTime(arrivalDate: string): number {
  const [year = 0, month = 1, day = 1] = arrivalDate.split("-").map(Number);
  return new Date(year, month - 1, day, 12).getTime();
}

function dayWords(at: number): string {
  return new Date(at).toLocaleDateString(portalLocale(), {
    month: "short",
    day: "numeric",
  });
}

function arrivalWords(
  payout: BankPayout,
  arrival: number,
  text: PayoutText["bank"],
): string {
  switch (payout.status) {
    case "arrived":
      return text.arrived(dayWords(arrival));
    case "on_its_way":
      return text.due(dayWords(arrival));
    case "failed":
      return text.failedSuffix;
    case "cancelled":
      return text.cancelledSuffix;
  }
}

function payoutNote(
  payout: BankPayout,
  text: PayoutText["bank"],
): string | null {
  if (payout.status === "failed") return text.notAccepted;
  if (payout.status === "cancelled") return text.cancelled;
  if (payout.amount.amountMinor < 0)
    return text.tookBack(PROVIDER[payout.provider].name);
  return payout.sales === null
    ? text.noSales(PROVIDER[payout.provider].name)
    : null;
}

function payoutItem(payout: BankPayout, messages: PayoutText): TimeLanesItem {
  const text = messages.bank;
  const section = sectionOf(payout);
  const tone = SECTION_TONE[section];
  const provider = PROVIDER[payout.provider];
  const sentAt = Date.parse(payout.sentAt);
  const arrival = arrivalTime(payout.arrivalDate);
  const start = Math.min(
    payout.sales === null ? sentAt : Date.parse(payout.sales.from),
    arrival,
  );
  const steps: TimeLanesStep[] = [
    ...(payout.sales === null
      ? []
      : [
          {
            at: Date.parse(payout.sales.from),
            text: text.firstSale,
            tone: "info" as const,
          },
          {
            at: Date.parse(payout.sales.to),
            text: text.lastSale,
            tone: "info" as const,
          },
        ]),
    { at: sentAt, text: text.sentIt(provider.name), tone: "info" },
    {
      at: arrival,
      label: dayWords(arrival),
      text:
        section === "arrived"
          ? text.inTheBank
          : section === "moving"
            ? text.dueAtBank
            : messages.notPaid,
      tone:
        section === "arrived"
          ? "done"
          : section === "moving"
            ? "wait"
            : "failed",
    },
  ];
  return {
    id: `${payout.provider}:${payout.payoutId}`,
    section,
    start,
    end: arrival,
    title: formatMoneyMinor(payout.amount.amountMinor, payout.amount.currency),
    untitled: false,
    suffix: arrivalWords(payout, arrival, text),
    suffixTone: section === "problem" ? "red" : "grey",
    tone,
    avatar: { tone, letter: provider.letter },
    waits: [],
    parent: null,
    muted: section === "arrived",
    card: {
      meta: text.meta(provider.name, payout.payoutId),
      steps,
      note: payoutNote(payout, text),
      action: null,
    },
  };
}

function SourceNotice(props: {
  readonly source: BankPayoutSource;
  readonly integrationsPath: string;
}): React.ReactNode {
  const text = useMessages(PAYOUT_MESSAGES).bank;
  const { name } = PROVIDER[props.source.provider];
  const connect = <a href={props.integrationsPath}>{text.connect(name)}</a>;
  switch (props.source.state) {
    case "read":
      return null;
    case "unavailable":
      return <TimeLanesNote>{text.noAnswer(name)}</TimeLanesNote>;
    case "needs_permission":
    case "scope_missing":
      return (
        <TimeLanesNote>{text.needsPermission(name, connect)}</TimeLanesNote>
      );
    case "refresh_failed":
      return <TimeLanesNote>{text.refreshFailed(name, connect)}</TimeLanesNote>;
    case "revoked":
      return <TimeLanesNote>{text.revoked(name, connect)}</TimeLanesNote>;
  }
}

/** A sum for each state, when the payouts share one currency. */
function total(payouts: readonly BankPayout[]): string | null {
  const first = payouts[0];
  if (
    first === undefined ||
    payouts.some((payout) => payout.amount.currency !== first.amount.currency)
  )
    return null;
  return formatMoneyMinor(
    payouts.reduce((sum, payout) => sum + payout.amount.amountMinor, 0),
    first.amount.currency,
  );
}

function BankPayoutsLanes(props: {
  readonly control: PeriodControl;
  readonly clock: number;
  readonly integrationsPath: string;
  readonly read: BankPayoutsWindow;
  readonly status?: TimeLanesStatus;
}): React.ReactNode {
  const messages = useMessages(PAYOUT_MESSAGES);
  const text = messages.bank;
  const { control, read } = props;
  const { period } = control;
  const [range, setRange] = usePeriodRange(period);
  const now = nowIn(period, props.clock);
  const arrived = read.payouts.filter(
    (payout) => sectionOf(payout) === "arrived",
  );
  const moving = read.payouts.filter(
    (payout) => sectionOf(payout) === "moving",
  );
  const arrivedTotal = total(arrived);
  const movingTotal = total(moving);
  const providers = new Set(read.sources.map((source) => source.provider));
  return (
    <TimeLanesFrame
      control={control}
      now={now}
      future
      {...(props.status === undefined ? {} : { status: props.status })}
      range={range}
      onFit={() => setRange(null)}
      summary={
        <>
          {arrivedTotal === null ? null : (
            <span>{text.inTheBankTotal(arrivedTotal)}</span>
          )}
          {movingTotal === null ? null : (
            <span>{text.onItsWayTotal(movingTotal)}</span>
          )}
          <span>{text.count(read.payouts.length)}</span>
        </>
      }
      notices={read.sources.map((source) => (
        <SourceNotice
          key={source.provider}
          source={source}
          integrationsPath={props.integrationsPath}
        />
      ))}
      notes={
        read.truncated ? (
          <TimeLanesNote>
            {messages.truncated(periodWords(period))}
          </TimeLanesNote>
        ) : null
      }
      empty={
        read.sources.length === 0
          ? {
              title: text.noProvider,
              detail: text.noProviderDetail,
              action: (
                <a className="secondary" href={props.integrationsPath}>
                  {text.openIntegrations}
                </a>
              ),
            }
          : read.payouts.length === 0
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
        items={read.payouts.map((payout) => payoutItem(payout, messages))}
        bounds={[period.from, period.to]}
        now={now}
        range={range}
        onRange={setRange}
        legend={
          <TimeLanesKey
            owners={[...providers].map((provider) => ({
              tone: "green" as const,
              letter: PROVIDER[provider].letter,
              name: PROVIDER[provider].name,
            }))}
            link={null}
          />
        }
      />
    </TimeLanesFrame>
  );
}

const NO_PAYOUTS: BankPayoutsWindow = {
  sources: [],
  truncated: false,
  payouts: [],
};

/** The Payouts page. It reads when it opens and when the period changes. */
export function BankPayoutsRoute(props: {
  readonly organisationId: string;
  readonly integrationsPath: string;
}): React.ReactNode {
  const { organisationId } = props;
  const messages = useMessages(PAYOUT_MESSAGES);
  const control = usePeriod(Date.now(), "month");
  const reader = React.useCallback(
    (window: PeriodWindow, signal: AbortSignal) =>
      readBankPayouts(
        organisationId,
        // The provider gives the day at the bank, not a time.
        { from: calendarDay(window.from), to: calendarDay(window.to) },
        signal,
      ),
    [organisationId],
  );
  const read = usePeriodRead(control, reader, {
    record: `bank-payouts:${organisationId}`,
    loading: messages.loading,
    failed: messages.bank.failed,
  });
  return (
    <section aria-label={messages.bank.page}>
      <BankPayoutsLanes
        control={control}
        clock={Date.now()}
        integrationsPath={props.integrationsPath}
        read={read.value ?? NO_PAYOUTS}
        status={read.status}
      />
    </section>
  );
}
