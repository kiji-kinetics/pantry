import React from "react";
import type { ShopHours } from "@kiji-kinetics/control-api";
import { OpenStatus } from "@kiji-kinetics/area-cafe/ui/features/shop-hours/open-status";
import { readShopHours } from "@kiji-kinetics/area-cafe/ui/features/shop-hours/requests";
import { readSalesTimeline } from "@kiji-kinetics/area-commerce/ui/features/orders/requests";
import {
  dayAfter,
  salesOfDay,
  type SalesDay,
} from "@kiji-kinetics/area-commerce/ui/features/commerce/sales-day";
import { TODAY_MESSAGES } from "@kiji-kinetics/area-commerce/ui/features/commerce/today-messages";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Sparkline } from "@kiji-kinetics/ui/charts";
import { formatMoneyMinor } from "@kiji-kinetics/ui/formatting";
import { startOfDay, useLatestRead } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import type { OrganisationListItem } from "@kiji-kinetics/area-organisation-contract/ui/pages/organisations";

import { readWaitingApprovals } from "./pages/home-attention";

/*
 * One line for each shop on the Organisations page: if it is open, what it
 * sold today, and how many approvals wait. The figures are those of the Hours
 * page and of Today, from the same reads. Each read is authorized as on its
 * own page: a fact that the person may not read is not on the line. The page
 * reads each fact one time when it opens and writes nothing.
 */

const MESSAGES = defineMessages({
  en: {
    hoursNotSet: "Hours not set",
    noSaleToday: "No sales yet today",
    approvalsWait: (count: number) =>
      count === 1 ? "1 approval waits" : `${count} approvals wait`,
  },
  ja: {
    hoursNotSet: "営業時間が未設定",
    noSaleToday: "今日はまだ売上がありません",
    approvalsWait: (count) => `承認待ちが${count}件`,
  },
});

/** A fact of the line: not read yet or not readable, or its value. */
type Fact<Value> =
  Readonly<{ kind: "none" }> | Readonly<{ kind: "ready"; value: Value }>;

const NONE = { kind: "none" } as const;

type OrganisationGlanceFacts = Readonly<{
  /** Null for a shop with no saved hours. */
  hours: Fact<ShopHours | null>;
  /** Null for a day with no sale. */
  sales: Fact<SalesDay | null>;
  approvals: Fact<number>;
  now: number;
}>;

/** The line of one Organisation on the Organisations page. */
export function renderOrganisationGlance(
  organisation: OrganisationListItem,
): React.ReactNode {
  return <OrganisationGlance organisationId={organisation.organisationId} />;
}

/** Reads the facts of one Organisation and shows its line. */
function OrganisationGlance(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const dayStart = React.useMemo(() => startOfDay(Date.now()), []);
  const hours = useLatestRead(
    React.useCallback(
      async (signal: AbortSignal) =>
        (await readShopHours(organisationId, signal)).hours,
      [organisationId],
    ),
  ).read;
  const sales = useLatestRead(
    React.useCallback(
      (signal: AbortSignal) =>
        readSalesTimeline(
          organisationId,
          { from: dayStart, to: dayAfter(dayStart, 1) },
          signal,
        ),
      [organisationId, dayStart],
    ),
  ).read;
  const home = useLatestRead(
    React.useCallback(
      () => readWaitingApprovals(organisationId),
      [organisationId],
    ),
  ).read;
  return (
    <OrganisationGlanceLine
      hours={
        hours.kind === "ready" ? { kind: "ready", value: hours.value } : NONE
      }
      sales={
        sales.kind === "ready"
          ? {
              kind: "ready",
              value: salesOfDay(sales.value, sales.readAt, dayStart, []),
            }
          : NONE
      }
      approvals={
        home.kind === "ready" ? { kind: "ready", value: home.value } : NONE
      }
      now={Date.now()}
    />
  );
}

/** The line itself, from facts that are already read. */
export function OrganisationGlanceLine(
  props: OrganisationGlanceFacts,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const today = useMessages(TODAY_MESSAGES);
  const { hours, sales, approvals } = props;
  return (
    <span className="organisation-glance">
      {hours.kind === "none" ? null : hours.value === null ? (
        <span className="organisation-glance-muted">
          {messages.hoursNotSet}
        </span>
      ) : (
        <OpenStatus hours={hours.value} now={props.now} />
      )}
      {sales.kind === "none" ? null : sales.value === null ? (
        <span className="organisation-glance-muted">
          {messages.noSaleToday}
        </span>
      ) : (
        <span className="organisation-glance-sales">
          {today.sales.soFar(
            formatMoneyMinor(sales.value.pace.total, sales.value.currency),
            sales.value.orders,
          )}
          <Sparkline
            width={56}
            height={18}
            points={sales.value.pace.current}
            tone="muted"
          />
        </span>
      )}
      {approvals.kind === "none" || approvals.value === 0 ? null : (
        <span className="organisation-glance-waiting">
          {messages.approvalsWait(approvals.value)}
        </span>
      )}
    </span>
  );
}
