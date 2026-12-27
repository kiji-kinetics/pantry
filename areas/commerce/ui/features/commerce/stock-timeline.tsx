import React from "react";
import type { StockRow } from "@kiji-kinetics/commerce-contracts";
import {
  parseInventoryDeliveries,
  type InventoryDeliveries,
  type InventoryDelivery,
} from "@kiji-kinetics/kitchen-control-api";

import { readInventoryDeliveries } from "./requests";
import {
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";
import {
  nowIn,
  periodWords,
  TimeLanes,
  TimeLanesFrame,
  TimeLanesKey,
  TimeLanesNote,
  usePeriod,
  usePeriodRange,
  useWiderWhenEmpty,
  type PeriodControl,
  type TimeLanesItem,
  type TimeLanesSection,
} from "@kiji-kinetics/ui/index";
import type { Variant } from "@kiji-kinetics/type-utils";
import { COMMON_MESSAGES } from "@kiji-kinetics/ui/common-messages";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { COMMERCE_MESSAGES } from "./commerce-messages";
import { STOCK_MESSAGES, type StockText } from "./stock-messages";

// What expires and what arrives: each lot on its expiry date and each open
// purchase on its delivery date. The rows are the ones the page's search,
// location and category keep, so the timeline and the list show the same stock.

function sections(
  names: StockText["timeline"]["sections"],
): readonly TimeLanesSection[] {
  return [
    { key: "expired", name: names.expired, emphasis: true },
    { key: "late", name: names.late, emphasis: true },
    { key: "expires", name: names.expires, emphasis: false },
    { key: "arrives", name: names.arrives, emphasis: false },
  ];
}

/** The words of the lanes, and the name of a stock read's unit. */
type LaneText = Readonly<{
  timeline: StockText["timeline"];
  receivedOf: StockText["purchases"]["receivedOf"];
  end: string;
  stockQuantity: (text: string) => string;
}>;

type Dated = Readonly<{ item: TimeLanesItem; at: number; overdue: boolean }>;

/** Lots that still hold stock, on the day that they expire. */
function lotEvents(
  text: LaneText,
  rows: readonly StockRow[],
  now: number,
  onOpen: (rowId: string) => void,
): readonly Dated[] {
  return rows.flatMap((row) =>
    row.lots.flatMap((lot) => {
      const at =
        lot.expiresAt === null ? Number.NaN : Date.parse(lot.expiresAt);
      if (
        !Number.isFinite(at) ||
        lot.status !== "available" ||
        parseFloat(lot.remaining) === 0
      )
        return [];
      const overdue = at < now;
      const tone = overdue ? ("red" as const) : ("coral" as const);
      return [
        {
          at,
          overdue,
          item: {
            id: `lot-${lot.id}`,
            section: overdue ? "expired" : "expires",
            start: at,
            end: at,
            title: `${row.name} · ${lot.code}`,
            untitled: false,
            suffix: text.stockQuantity(lot.remaining),
            suffixTone: overdue ? ("red" as const) : ("grey" as const),
            tone,
            avatar: {
              tone,
              letter: overdue ? "!" : text.timeline.letters.expires,
            },
            waits: [],
            parent: null,
            muted: false,
            card: {
              meta: row.location,
              steps: [
                {
                  at,
                  text: text.timeline.lotLeft(
                    overdue,
                    text.stockQuantity(lot.remaining),
                  ),
                  tone: overdue ? ("failed" as const) : ("wait" as const),
                },
              ],
              note: null,
              action: {
                label: text.timeline.openItem,
                run: () => onOpen(row.id),
              },
            },
          },
        },
      ];
    }),
  );
}

/** Open purchases that have a delivery date, on that date. */
function deliveryEvents(
  text: LaneText,
  rows: readonly StockRow[],
  deliveries: readonly InventoryDelivery[],
  now: number,
  onOpen: (rowId: string) => void,
): readonly Dated[] {
  return deliveries.flatMap((delivery) => {
    const row = rows.find(
      (candidate) =>
        candidate.inventoryItemId === delivery.inventoryItemId &&
        candidate.locationId === delivery.locationId,
    );
    const at =
      delivery.expectedAt === null
        ? Number.NaN
        : Date.parse(delivery.expectedAt);
    if (row === undefined || !Number.isFinite(at)) return [];
    const overdue = at < now || delivery.status === "late";
    const tone = overdue ? ("red" as const) : ("blue" as const);
    return [
      {
        at,
        overdue,
        item: {
          id: `delivery-${delivery.id}`,
          section: overdue ? "late" : "arrives",
          start: at,
          end: at,
          title: row.name,
          untitled: false,
          suffix: text.stockQuantity(delivery.required),
          suffixTone: overdue ? ("red" as const) : ("grey" as const),
          tone,
          avatar: {
            tone,
            letter: overdue ? "!" : text.timeline.letters.arrives,
          },
          waits: [],
          parent: null,
          muted: false,
          card: {
            meta: `${delivery.supplier} · ${row.location}`,
            steps: [
              {
                at,
                text: overdue
                  ? text.timeline.wasDue
                  : text.timeline.dueToArrive,
                tone: overdue ? ("failed" as const) : ("info" as const),
              },
            ],
            note: `${text.receivedOf(
              text.stockQuantity(delivery.received),
              text.stockQuantity(delivery.required),
            )}${text.end}`,
            action: {
              label: text.timeline.openItem,
              run: () => onOpen(row.id),
            },
          },
        },
      },
    ];
  });
}

function StockLanes(props: {
  readonly control: PeriodControl;
  readonly clock: number;
  readonly rows: readonly StockRow[];
  readonly deliveries: Variant<InventoryDeliveries, "ready">;
  readonly onOpen: (rowId: string) => void;
  readonly notice?: React.ReactNode;
}): React.ReactNode {
  const { control, clock, rows, deliveries, onOpen } = props;
  const language = useLanguage();
  const stock = STOCK_MESSAGES[language];
  const words = stock.timeline;
  const text: LaneText = {
    timeline: words,
    receivedOf: stock.purchases.receivedOf,
    end: stock.purchases.end,
    stockQuantity: COMMERCE_MESSAGES[language].stockQuantity,
  };
  const { period } = control;
  const [range, setRange] = usePeriodRange(period);
  const now = nowIn(period, clock);
  const events = [
    ...lotEvents(text, rows, clock, onOpen),
    ...deliveryEvents(text, rows, deliveries.entries, clock, onOpen),
  ];
  const shown = events.filter(
    (event) => event.at >= period.from && event.at < period.to,
  );
  const items = shown.map((event) => event.item);
  // A lot that expired before this period, or a delivery that it missed, still
  // needs a person. The arrows reach it; this count says that it is there.
  const earlier = events.filter(
    (event) => event.overdue && event.at < period.from,
  ).length;
  const undated = deliveries.entries.filter(
    (delivery) =>
      delivery.expectedAt === null &&
      rows.some(
        (row) =>
          row.inventoryItemId === delivery.inventoryItemId &&
          row.locationId === delivery.locationId,
      ),
  ).length;
  const count = (section: string): number =>
    items.filter((item) => item.section === section).length;
  const expiring = count("expires") + count("expired");
  useWiderWhenEmpty(control, period, items.length === 0);
  return (
    <TimeLanesFrame
      className="stock-lanes"
      control={control}
      now={now}
      future
      range={range}
      onFit={() => setRange(null)}
      summary={
        <>
          <span>{words.expireCount(<b>{expiring}</b>, expiring)}</span>
          <span>
            {words.arriveCount(<b>{count("arrives")}</b>, count("arrives"))}
          </span>
          {count("late") > 0 ? (
            <span className="time-lanes-summary-failed">
              {words.lateCount(<b>{count("late")}</b>)}
            </span>
          ) : null}
          {earlier > 0 ? (
            <span className="time-lanes-summary-failed">
              {words.earlierCount(<b>{earlier}</b>)}
            </span>
          ) : null}
          {undated > 0 ? (
            <span>{words.undatedCount(<b>{undated}</b>)}</span>
          ) : null}
        </>
      }
      notices={props.notice}
      notes={
        deliveries.truncated ? (
          <TimeLanesNote>{words.truncated}</TimeLanesNote>
        ) : null
      }
      empty={
        items.length === 0
          ? {
              title: words.emptyTitle(periodWords(period)),
              detail: words.emptyDetail,
            }
          : null
      }
    >
      <TimeLanes
        label={words.label}
        sections={sections(words.sections)}
        items={items}
        bounds={[period.from, period.to]}
        now={now}
        range={range}
        onRange={setRange}
        legend={
          <TimeLanesKey
            owners={[
              {
                tone: "coral",
                letter: words.letters.expires,
                name: words.sections.expires,
              },
              {
                tone: "blue",
                letter: words.letters.arrives,
                name: words.sections.arrives,
              },
              { tone: "red", letter: "!", name: words.needsPerson },
            ]}
            link={null}
          />
        }
      />
    </TimeLanesFrame>
  );
}

type Loaded =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed" }>
  | Readonly<{ kind: "ready"; deliveries: InventoryDeliveries }>;

/** Reads the open purchases when it opens. The page holds the lots. */
export function StockTimeline(props: {
  readonly organisationId: string;
  readonly rows: readonly StockRow[];
  readonly onOpen: (rowId: string) => void;
}): React.ReactNode {
  const { organisationId } = props;
  const words = STOCK_MESSAGES[useLanguage()].timeline;
  const common = useMessages(COMMON_MESSAGES);
  const control = usePeriod(Date.now(), "week");
  const [loaded, setLoaded] = React.useState<Loaded>({ kind: "loading" });
  const request = React.useRef(0);
  const load = React.useCallback(async (): Promise<void> => {
    const current = ++request.current;
    setLoaded({ kind: "loading" });
    try {
      const raw = await readInventoryDeliveries(organisationId);
      const deliveries = parseInventoryDeliveries(
        (raw as { deliveries?: unknown }).deliveries,
      );
      if (current === request.current) setLoaded({ kind: "ready", deliveries });
    } catch {
      if (current === request.current) setLoaded({ kind: "failed" });
    }
  }, [organisationId]);
  React.useEffect(() => {
    void load();
  }, [load]);
  if (loaded.kind === "loading") return <PageSkeleton label={words.loading} />;
  if (loaded.kind === "failed")
    return (
      <RecoverableError
        message={words.failed}
        action={
          <button
            className="secondary"
            type="button"
            onClick={() => void load()}
          >
            {common.tryAgain}
          </button>
        }
      />
    );
  // Lots still show when the purchases could not be read. A shop with no
  // purchasing has no purchase, so its timeline has no note.
  const deliveries =
    loaded.deliveries.kind === "ready"
      ? loaded.deliveries
      : ({
          kind: "ready",
          purchasing: true,
          entries: [],
          truncated: false,
        } as const);
  return (
    <StockLanes
      control={control}
      clock={Date.now()}
      rows={props.rows}
      deliveries={deliveries}
      onOpen={props.onOpen}
      notice={
        loaded.deliveries.kind === "unavailable" ? (
          <TimeLanesNote>{words.purchasingUnavailable}</TimeLanesNote>
        ) : null
      }
    />
  );
}
