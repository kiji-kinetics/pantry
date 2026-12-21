import React from "react";
import type { OrderQueueEntry } from "@kiji-kinetics/control-api";
import {
  orderGiftCardLabel,
  orderGiftLine,
  orderGiftNoshiNote,
} from "@kiji-kinetics/area-commerce-contract/ui/features/orders/order-gift";
import { ProductThumb } from "@kiji-kinetics/ui/index";
import { useLanguage } from "@kiji-kinetics/ui/language";
import type { OrderQueueMessages } from "./order-queue-messages";
import type { OrderTime } from "./order-times";
import "./order-ticket.css";

/**
 * One order as a ticket, on the order queue page and on its full screen: the
 * code, the wait, the lines and the buttons that the caller gives. A modifier
 * has the ink of its item, because a missed "oat milk" is the costly error.
 * A gift order has a gift line under its head, such as "Gift · 御礼 · Tanaka",
 * with where the noshi goes and the card message that the buyer wrote.
 * The place of the ticket sets its sizes (`--ticket-*` in order-ticket.css).
 */
export function OrderTicket(
  props: Readonly<{
    entry: OrderQueueEntry;
    time: OrderTime;
    /** What stands beside the code: "9 min, late", "New", "4 min". */
    label: string;
    isNew?: boolean;
    thumb: "cell" | "row";
    /** A second line under the code, such as where the order came from. */
    meta?: React.ReactNode;
    ref?: React.Ref<HTMLLIElement>;
    style?: React.CSSProperties;
    onPointerDown?: () => void;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const { entry, time } = props;
  return (
    <li
      ref={props.ref}
      className="order-ticket"
      style={props.style}
      data-code={entry.code}
      data-late={time.late ? "" : undefined}
      data-new={props.isNew === true ? "" : undefined}
      onPointerDown={props.onPointerDown}
    >
      <div className="order-ticket-head">
        <strong>{entry.code}</strong>
        <span>{props.label}</span>
      </div>
      {props.meta == null ? null : (
        <div className="order-ticket-meta">{props.meta}</div>
      )}
      {entry.gift === null ? null : <TicketGift gift={entry.gift} />}
      <ul className="order-ticket-lines">
        {entry.lines.map((line, index) => (
          <li key={index}>
            <span>{line.quantity}</span>
            {line.image === null ? null : (
              <ProductThumb
                title={line.title}
                imageUrl={line.image.url}
                size={props.thumb}
              />
            )}
            <span>
              {line.title}
              {line.modifiers.length === 0 ? null : (
                <b>{line.modifiers.join(", ")}</b>
              )}
            </span>
          </li>
        ))}
      </ul>
      {props.children}
    </li>
  );
}

/** What staff wrap and write for a gift order. */
function TicketGift(
  props: Readonly<{ gift: NonNullable<OrderQueueEntry["gift"]> }>,
): React.ReactNode {
  const language = useLanguage();
  const { gift } = props;
  const note = orderGiftNoshiNote(gift, language);
  return (
    <div className="order-ticket-gift">
      <strong>{orderGiftLine(gift, language)}</strong>
      {note === null ? null : <span>{note}</span>}
      {gift.message === null ? null : (
        <p aria-label={orderGiftCardLabel(language)}>{gift.message}</p>
      )}
    </div>
  );
}

/** "9 min, late", "New", "4 min". A time that the buyer chose always shows. */
export function ticketLabel(
  words: OrderQueueMessages["kitchen"],
  time: OrderTime,
  isNew: boolean,
  chosen: boolean,
): string {
  if (time.late) return words.late(time.label);
  if (!isNew) return time.label;
  return chosen ? words.newWithTime(time.label) : words.new;
}
