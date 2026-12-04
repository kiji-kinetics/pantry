import {
  addShopDays,
  shopHoursOn,
  shopLocalTime,
  shopMinuteText,
  shopOpenState,
  type ShopDay,
  type ShopHoursChange,
} from "@kiji-kinetics/control-api";
import {
  beginProposalStaging,
  type StageConfigurationDraft,
} from "@kiji-kinetics/agent/actors/session/proposal-staging";
import type { ToolTurnContext } from "@kiji-kinetics/agent/actors/session/tool-wiring";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import {
  readShopHoursAt,
  readShopHoursFrom,
} from "@kiji-kinetics/tenancy/data/shop-hours";
import {
  withToolContext,
  type SessionToolContext,
} from "@kiji-kinetics/agent/agent-tools/context";
import { liveDeviceMember } from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import {
  ShopHoursRequestError,
  type HoursToolServices,
  type ShopHoursReadRequest,
  type ShopHoursToolRead,
} from "./services";

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/** What a turn gets for the shop hours tools (Plan 102). */
export function hoursToolServices(
  turn: ToolTurnContext,
  stageConfigurationDraft: StageConfigurationDraft,
): HoursToolServices {
  return {
    readShopHours: withToolContext(turn)(readShopHoursForEmbeddedHarness),
    proposeShopHours: proposeShopHoursForEmbeddedHarness.bind(
      null,
      turn,
      stageConfigurationDraft,
    ),
  };
}

function hoursText(
  day: Pick<ShopDay, "closed" | "opensAtMinute" | "closesAtMinute">,
): string {
  return day.closed
    ? "closed"
    : `${shopMinuteText(day.opensAtMinute)}–${shopMinuteText(day.closesAtMinute)}`;
}

/**
 * The shop hours for the agent: what the Shop hours page shows. Every member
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

/**
 * Stages one change of the shop hours, for the person who asked to confirm on
 * a card. An operator may confirm, as an operator may save on the page.
 */
async function proposeShopHoursForEmbeddedHarness(
  context: SessionToolContext,
  stageConfigurationDraft: StageConfigurationDraft,
  change: ShopHoursChange,
): Promise<unknown> {
  const member = await liveDeviceMember(
    context.execution.scope.database,
    context.execution.scope.organisationId,
    context.lease,
  );
  if (member === null || !roleMayOperate(member.role))
    throw new ShopHoursRequestError(
      "Only an operator, an admin or the owner can change the shop hours, and the person who asked cannot. Nothing changed. Tell the person to ask one of them. Do not ask for a permission or retry.",
    );
  const staging = await beginProposalStaging(context, "Shop hours proposal", {
    portalChat: true,
  });
  return stageConfigurationDraft(staging, { family: "shop_hours", change }, {});
}
