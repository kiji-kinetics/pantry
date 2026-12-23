import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  parseShopHoursChange,
  parseShopHoursSave,
  shopHoursChangeSchema,
  shopHoursOn,
  shopHoursSaveSchema,
  type ShopHours,
  type ShopHoursChange,
  type ShopHoursSave,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  type OperationContext,
  type OperationCard,
  type OperationCardContext,
  type OperationFact,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { Type, type Static } from "typebox";
import { hoursText } from "../agent-tools/hours/clock-text";
import { readShopHoursAt } from "../data/shop-hours";
import {
  saveShopHoursChange,
  saveShopHoursWithOrderPage,
} from "../shop-hours-save";

/** The opening hours of the shop (Plan 102), as an operation (FND-12). */

const inputSchema = Type.Object(
  {
    change: Type.Union([
      shopHoursChangeSchema,
      Type.Object(
        { kind: Type.Literal("all"), save: shopHoursSaveSchema },
        { additionalProperties: false },
      ),
    ]),
  },
  { additionalProperties: false },
);

type HoursChange = Static<typeof inputSchema>["change"];

const DAYS: readonly Words[] = [
  { en: "Monday", ja: "月曜日" },
  { en: "Tuesday", ja: "火曜日" },
  { en: "Wednesday", ja: "水曜日" },
  { en: "Thursday", ja: "木曜日" },
  { en: "Friday", ja: "金曜日" },
  { en: "Saturday", ja: "土曜日" },
  { en: "Sunday", ja: "日曜日" },
];

export const shopHoursChange = defineOperation({
  id: "shop_hours.change",
  title: { en: "Change the opening hours", ja: "営業時間を変更" },
  description:
    "Change the opening hours of the shop. Read shop_hours_read first. " +
    "change is one of: kind date with date, day and reason (one special date; reason is short text that buyers can read, or empty); kind date_cleared with date (the date is a usual day again); or kind weekday with weekday (0 is Monday) and day. " +
    "day has closed, opensAtMinute and closesAtMinute: minutes from midnight in the shop's time zone, so 08:00 is 480. A closed day keeps hours, such as 600 and 1140. " +
    "Kind all replaces the whole week and is for the page. For more than one date, call it one time for each date. The QR order page takes no order outside these hours.",
  input: inputSchema,
  outcome: Type.Object(
    {
      changed: Type.Boolean(),
      // What the QR order page of the shop got.
      orderPage: Type.Union([
        Type.Literal("updated"),
        Type.Literal("unchanged"),
        Type.Literal("no_shop"),
        Type.Literal("failed"),
      ]),
    },
    { additionalProperties: false },
  ),
  check: ({ change }) =>
    (change.kind === "all"
      ? parseShopHoursSave(change.save)
      : parseShopHoursChange(change)) === null
      ? "shop_hours_invalid"
      : null,
  refusals: {
    shop_hours_invalid: {
      status: 422,
      words: {
        en: "A day must open before it closes, on a real date.",
        ja: "開店時刻は閉店時刻より前にし、正しい日付を指定してください。",
      },
      agent: "Correct the times and call the tool again.",
    },
    shop_hours_not_set: {
      status: 409,
      words: {
        en: "The shop has no opening hours yet. Set them on the Hours & roster page first.",
        ja: "営業時間がまだ登録されていません。先に「営業時間とシフト」で登録してください。",
      },
    },
  },
  subject: ({ change }) => ({
    type: "shop_hours",
    id:
      change.kind === "date" || change.kind === "date_cleared"
        ? change.date
        : null,
  }),
  authority: {
    capability: CAPABILITY_KEYS.shopHoursPropose,
    role: "operator",
    readRole: "viewer",
  },
  // The reason of a special date is text that each member reads.
  content: {
    scope: "shop:hours",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "shop_hours_read",
  card,
  say: {
    en: ({ changed, orderPage }) =>
      `${changed ? "The opening hours are saved." : "The shop already had these hours."}${orderPage === "failed" ? " The order page did not get them. Save them again later." : ""}`,
    ja: ({ changed, orderPage }) =>
      `${changed ? "営業時間を保存しました。" : "営業時間はすでにこの内容です。"}${orderPage === "failed" ? "注文ページには反映できませんでした。後でもう一度保存してください。" : ""}`,
  },
  run: async (
    { env, scope, actor, now }: OperationContext<Env>,
    { change },
  ) => {
    const save = { env, scope, userId: actor.member.userId, now };
    const saved =
      change.kind === "all"
        ? await saveShopHoursWithOrderPage({ ...save, save: change.save })
        : await saveShopHoursChange({ ...save, change });
    return saved.ok
      ? {
          kind: "done",
          outcome: {
            changed: saved.value.changed,
            orderPage: saved.value.orderPage,
          },
        }
      : { kind: "refused", code: saved.error };
  },
});

async function card(
  { scope, now }: OperationCardContext<Env>,
  { change }: Readonly<{ change: HoursChange }>,
): Promise<OperationCard<"shop_hours_not_set">> {
  const hours = await readShopHoursAt(
    scope.database,
    scope.organisationId,
    now,
  );
  if (change.kind === "all")
    return { kind: "card", facts: allFacts(hours, change.save) };
  return hours === null
    ? { kind: "refused", code: "shop_hours_not_set" }
    : { kind: "card", facts: changeFacts(hours, change) };
}

/** The week, and each special date that the save changes. */
function allFacts(
  before: ShopHours | null,
  { hours: after, specialDaysFrom }: ShopHoursSave,
): readonly OperationFact[] {
  const dates = new Set(
    [...(before?.specialDays ?? []), ...after.specialDays]
      .map((day) => day.date)
      .filter((date) => date >= specialDaysFrom),
  );
  const specialText = (hours: ShopHours | null, date: string) =>
    dayText(hours?.specialDays.find((day) => day.date === date));
  return [
    ...DAYS.map((label, index) => ({
      label,
      before: dayText(before?.week[index]),
      after: dayText(after.week[index]),
    })),
    ...[...dates].sort().map((date) => ({
      label: { en: date, ja: date },
      before: specialText(before, date),
      after: specialText(after, date),
    })),
    ...(before?.timeZone === after.timeZone
      ? []
      : [
          {
            label: { en: "Time zone", ja: "タイムゾーン" },
            before: before?.timeZone ?? null,
            after: after.timeZone,
          },
        ]),
  ];
}

function changeFacts(
  hours: ShopHours,
  change: ShopHoursChange,
): readonly OperationFact[] {
  if (change.kind === "weekday")
    return [
      {
        label: DAYS[change.weekday] ?? { en: "Day", ja: "曜日" },
        before: dayText(hours.week[change.weekday]),
        after: dayText(change.day),
      },
    ];
  const { date } = change;
  const label = { en: date, ja: date };
  const today = shopHoursOn(hours, date);
  if (change.kind === "date_cleared")
    return [
      {
        label,
        before: dayText(today),
        after: dayText(hours.week[today.weekday]),
      },
    ];
  return [
    { label, before: dayText(today), after: dayText(change.day) },
    ...(change.reason === ""
      ? []
      : [
          {
            label: { en: "Reason", ja: "理由" },
            before: today.reason === "" ? null : today.reason,
            after: change.reason,
            written: true as const,
          },
        ]),
  ];
}

const CLOSED: Words = { en: "closed", ja: "休み" };

function dayText(
  day: Parameters<typeof hoursText>[0] | undefined,
): OperationFact["before"] {
  if (day === undefined) return null;
  return day.closed ? CLOSED : hoursText(day);
}
