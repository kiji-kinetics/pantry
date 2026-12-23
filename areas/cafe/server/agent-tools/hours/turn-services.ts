import {
  addShopDays,
  shopHoursOn,
  shopLocalTime,
  shopMinuteText,
  shopOpenState,
} from "@kiji-kinetics/control-api";
import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { readShopHoursAt, readShopHoursFrom } from "../../data/shop-hours";
import {
  withToolContext,
  type SessionToolContext,
} from "@kiji-kinetics/agent/agent-tools/context";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import { hoursText, WEEKDAYS } from "./clock-text";
import {
  ShopHoursRequestError,
  type HoursToolServices,
  type ShopHoursReadRequest,
  type ShopHoursToolRead,
} from "./services";

/** What a turn gets for the shop hours tools (Plan 102). */
export function hoursToolServices(
  turn: ToolTurnContext,
): HoursToolServices {
  return {
    readShopHours: withToolContext(turn)(readShopHoursForEmbeddedHarness),
  };
}

/**
 * The shop hours for the agent: what the Hours & roster page shows. Every member
 * may read them, under the record's source label.
 */
function readShopHoursForEmbeddedHarness(
  context: SessionToolContext,
  request: ShopHoursReadRequest,
): Promise<ShopHoursToolRead> {
  const { scope } = context.execution;
  return readMemberRecord(context, {
    source: "shop_hours",
    recordId: "shop-hours",
    refusal: () =>
      new ShopHoursRequestError(
        "Only a member of this workspace can read its shop hours. Nothing was read. Tell the person.",
      ),
    read: async () => {
      const now = Date.now();
      const current = await readShopHoursAt(
        scope.database,
        scope.organisationId,
        now,
      );
      if (current === null)
        return {
          set: false,
          timeZone: null,
          openNow: null,
          nextOpening: null,
          week: [],
          days: [],
        };
      const today = shopLocalTime(current.timeZone, now).date;
      const from = request.from ?? today;
      const hours =
        from >= today
          ? current
          : ((await readShopHoursFrom(
              scope.database,
              scope.organisationId,
              from,
            )) ?? current);
      const state = shopOpenState(current, now);
      return {
        set: true,
        timeZone: hours.timeZone,
        openNow: state.open,
        nextOpening:
          state.nextOpening === null
            ? null
            : {
                date: state.nextOpening.date,
                time: shopMinuteText(state.nextOpening.minute),
              },
        week: hours.week.map((day, index) => ({
          weekday: WEEKDAYS[index] ?? "",
          hours: hoursText(day),
        })),
        days: Array.from({ length: request.days }, (_, index) => {
          const day = shopHoursOn(hours, addShopDays(from, index));
          return {
            date: day.date,
            weekday: WEEKDAYS[day.weekday] ?? "",
            hours: hoursText(day),
            special: day.special,
            reason: day.reason,
          };
        }),
      };
    },
  });
}
