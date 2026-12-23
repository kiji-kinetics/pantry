import React from "react";
import type { OrderQueueEntry } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useLatestRead, useNow } from "@kiji-kinetics/ui/index";
import {
  GlanceTile,
  StateDots,
  type StateTone,
} from "@kiji-kinetics/ui/charts";
import { useMessages } from "@kiji-kinetics/ui/language";
import { useLateAfter } from "./late-after";
import { orderTime } from "./order-times";
import { readOrderQueue } from "./requests";

/**
 * The "Kitchen orders" tile of the strip of Today: the open pickups of the
 * order queue as one number, and one dot for each order. Red is an order that
 * is late by the rule of this device (`useLateAfter`), amber is an order that
 * staff still make, and green is an order that waits for its buyer. The tile
 * opens the order queue, where the person moves an order.
 *
 * The tile reads the queue again each 20 seconds while the page is on screen.
 * It keeps no socket: the order queue page is the live view.
 */

const REFRESH_MS = 20_000;

const MESSAGES = defineMessages({
  en: {
    title: "Kitchen orders",
    unit: "open",
    loading: "Loading…",
    failed: "Could not be read",
    none: "No open order",
    parts: (late: number, making: number, ready: number) =>
      [
        ...(late > 0 ? [`${late} late`] : []),
        ...(making > 0 ? [`${making} to make`] : []),
        ...(ready > 0 ? [`${ready} ready`] : []),
      ].join(" · "),
  },
  ja: {
    title: "キッチンの注文",
    unit: "件",
    loading: "読み込み中…",
    failed: "読み込めませんでした",
    none: "受付中の注文はありません",
    parts: (late, making, ready) =>
      [
        ...(late > 0 ? [`遅れ ${late}`] : []),
        ...(making > 0 ? [`調理中 ${making}`] : []),
        ...(ready > 0 ? [`受け渡し待ち ${ready}`] : []),
      ].join("・"),
  },
});

/** The dots come in this order: the late orders first. */
const MARK_ORDER: readonly StateTone[] = ["bad", "warn", "ok"];

function orderMark(
  entry: OrderQueueEntry,
  now: number,
  lateAfterMs: number,
): StateTone {
  if (orderTime(entry, now, lateAfterMs).late) return "bad";
  return entry.stage === "preparing" ? "warn" : "ok";
}

export default function TodayKitchen(
  props: Readonly<{ organisationId: string; queueHref: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const read = React.useCallback(
    (signal: AbortSignal) => readOrderQueue(organisationId, signal),
    [organisationId],
  );
  const { read: loaded } = useLatestRead(read, {
    everyMs: REFRESH_MS,
    pauseWhenHidden: true,
  });
  const text = useMessages(MESSAGES);
  const now = useNow(REFRESH_MS);
  const lateAfter = useLateAfter();
  if (loaded.kind !== "ready")
    return (
      <GlanceTile
        title={text.title}
        to={props.queueHref}
        value={null}
        note={loaded.kind === "loading" ? text.loading : text.failed}
      >
        <StateDots marks={[]} empty={6} />
      </GlanceTile>
    );
  const marks = loaded.value
    .map((entry) => orderMark(entry, now, lateAfter.ms))
    .sort(
      (left, right) => MARK_ORDER.indexOf(left) - MARK_ORDER.indexOf(right),
    );
  const count = (tone: StateTone): number =>
    marks.filter((mark) => mark === tone).length;
  return (
    <GlanceTile
      title={text.title}
      to={props.queueHref}
      value={String(marks.length)}
      unit={text.unit}
      note={
        marks.length === 0
          ? text.none
          : text.parts(count("bad"), count("warn"), count("ok"))
      }
    >
      <StateDots marks={marks} empty={6} />
    </GlanceTile>
  );
}
