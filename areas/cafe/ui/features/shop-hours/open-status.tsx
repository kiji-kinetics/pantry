import React from "react";
import {
  shopMinuteText,
  shopOpenState,
  type ShopHours,
} from "@kiji-kinetics/control-api";
import { useMessages } from "@kiji-kinetics/ui/language";

import { dateText } from "./page-text";
import { SHOP_HOURS_MESSAGES } from "./shop-hours-messages";
import "./open-status.css";

/** If the shop is open now, by the saved hours, and when that changes. */
export function OpenStatus(
  props: Readonly<{ hours: ShopHours; now: number }>,
): React.ReactNode {
  const messages = useMessages(SHOP_HOURS_MESSAGES);
  const state = shopOpenState(props.hours, props.now);
  const next = state.nextOpening;
  return (
    <span
      className="shop-hours-status"
      data-open={state.open ? "true" : undefined}
    >
      {state.open
        ? messages.openNow(shopMinuteText(state.today.closesAtMinute))
        : next === null
          ? messages.closedNow
          : next.date === state.today.date
            ? messages.opensToday(shopMinuteText(next.minute))
            : messages.opensOn(
                dateText(messages, next.date, { weekday: "long" }),
                shopMinuteText(next.minute),
              )}
    </span>
  );
}
