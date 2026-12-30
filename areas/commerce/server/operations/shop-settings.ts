import { operationMerchant } from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type {
  CommerceDeliverySchedulePolicyV1,
  ShopLocation,
} from "@kiji-kinetics/commerce-client";
import { SHOP_ADDRESS_MAX_CHARACTERS } from "@kiji-kinetics/commerce-contracts/records/api-shop-location";
import { textLimit } from "@kiji-kinetics/contract-schema";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";
import {
  changeShopDeliverySchedule,
  readShopDeliverySchedule,
  type DeliveryScheduleChange,
  type DeliverySchedulePatch,
} from "../delivery-schedule";
import {
  changeShopLocation,
  patchedShopLocation,
  readShopLocationSetting,
  type ShopLocationPatch,
} from "../shop-location";

/**
 * Two settings of the shop as operations (FND-12): the days that it ships
 * (Plan 190 phase 1) and its location (Plan 170 phase 4). An admin changes
 * them on the Orders page and on the Hours & roster page, and the agent
 * changes them for an admin.
 */

const CLOCK_OR_NONE = "^(?:(?:[01]\\d|2[0-3]):[0-5]\\d|none)$";

/** The parts of the schedule. Null in an input: no change. */
const schedule = {
  state: oneOf(["on", "off"]),
  preparationDays: Type.Integer({ minimum: 0, maximum: 14 }),
  /** `none`: an order of any time counts as one of its own day. */
  cutoff: Type.String({ pattern: CLOCK_OR_NONE }),
  /** 0 is Monday. An empty list: each day that the shop is open. */
  shipWeekdays: Type.Array(Type.Integer({ minimum: 0, maximum: 6 }), {
    maxItems: 7,
  }),
  daysAhead: Type.Integer({ minimum: 1, maximum: 60 }),
  /** 0: no limit. */
  shipDayCapacity: Type.Integer({ minimum: 0, maximum: 500 }),
  timeSlots: Type.Boolean(),
};

const scheduleInput = Type.Object(
  {
    state: orNull(schedule.state),
    preparationDays: orNull(schedule.preparationDays),
    cutoff: orNull(schedule.cutoff),
    shipWeekdays: orNull(schedule.shipWeekdays),
    daysAhead: orNull(schedule.daysAhead),
    shipDayCapacity: orNull(schedule.shipDayCapacity),
    timeSlots: orNull(schedule.timeSlots),
    // The revision that a page showed. A later one refuses the change.
    expectedRevision: orNull(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

const replacedSchedule = Type.Object(schedule, {
  additionalProperties: false,
});

type ScheduleInput = Static<typeof scheduleInput>;
type ReplacedSchedule = Static<typeof replacedSchedule>;

type ScheduleRefusal = Exclude<
  Extract<DeliveryScheduleChange, { ok: false }>["code"],
  "commerce_unavailable"
>;

const SCHEDULE_LABELS = {
  state: { en: "Delivery dates", ja: "お届け日指定" },
  preparationDays: { en: "Days to prepare an order", ja: "準備にかかる日数" },
  cutoff: {
    en: "An order counts for the next day from",
    ja: "当日分の受付終了時刻",
  },
  shipWeekdays: { en: "Ship days", ja: "発送する曜日" },
  daysAhead: {
    en: "Last delivery date, in days",
    ja: "何日先まで選べるか",
  },
  shipDayCapacity: {
    en: "Orders on one ship day",
    ja: "1日に発送できる注文数",
  },
  timeSlots: { en: "Time slots of the carrier", ja: "配送会社の時間帯" },
} as const satisfies Readonly<Record<keyof ReplacedSchedule, Words>>;

const ON: Words = { en: "on", ja: "オン" };
const OFF: Words = { en: "off", ja: "オフ" };
const NO_LIMIT: Words = { en: "no limit", ja: "上限なし" };
const NEVER: Words = { en: "never", ja: "終了時刻なし" };
const OPEN_DAYS: Words = { en: "each open day", ja: "営業日すべて" };
const WEEKDAYS: readonly Words[] = [
  { en: "Mon", ja: "月" },
  { en: "Tue", ja: "火" },
  { en: "Wed", ja: "水" },
  { en: "Thu", ja: "木" },
  { en: "Fri", ja: "金" },
  { en: "Sat", ja: "土" },
  { en: "Sun", ja: "日" },
];

export const deliveryScheduleSet = defineOperation({
  id: "delivery_schedule.set",
  title: {
    en: "Change the days that the shop ships",
    ja: "発送日と配達日の設定を変更",
  },
  description:
    "Change the days that the shop ships and the delivery dates that a buyer can choose, as an admin does on the Orders page. Set each field that must not change to null. " +
    "state: on or off. preparationDays: 0 to 14, the days between the order and the first ship day. cutoff: a time on the shop's clock such as 12:00, or none. shipWeekdays: the weekdays that the shop ships, 0 is Monday, or an empty list for each day that the shop is open. daysAhead: 1 to 60. shipDayCapacity: 1 to 500 orders, or 0 for no limit. timeSlots: true or false. expectedRevision: null. " +
    "The checkout page shows the change at once. Orders that buyers already placed keep their ship day.",
  input: scheduleInput,
  outcome: Type.Object(
    {
      changed: Type.Boolean(),
      revision: Type.Integer({ minimum: 0 }),
      /** The schedule before the change. */
      replaced: replacedSchedule,
    },
    { additionalProperties: false },
  ),
  check: (input) =>
    Object.keys(schedulePatch(input)).length === 0 ||
    new Set(input.shipWeekdays).size !== (input.shipWeekdays ?? []).length
      ? "delivery_schedule_invalid"
      : null,
  refusals: {
    delivery_schedule_invalid: {
      status: 422,
      words: {
        en: "The shop refused this schedule.",
        ja: "この設定は受け付けられませんでした。",
      },
      agent:
        "Give one field that is not null. cutoff is a time such as 12:00, or none, and shipWeekdays names each weekday one time.",
    },
    delivery_schedule_changed: {
      status: 409,
      words: {
        en: "Another person changed the delivery schedule. Look at it again.",
        ja: "ほかの人が発送日の設定を変更しました。もう一度確認してください。",
      },
      agent: "Call delivery_schedule_read before you try again.",
    },
    delivery_no_shipping: {
      status: 409,
      words: {
        en: "The shop has no storefront that ships, so it has no delivery schedule.",
        ja: "発送するストアがないため、発送日の設定はありません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
  },
  subject: () => ({ type: "delivery_schedule", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.commerceDeliveryScheduleManage,
    role: "admin",
    readRole: "operator",
  },
  // States, numbers and a time: the input holds no text.
  content: {
    scope: "delivery-schedule:shop",
    reaches: "organisation",
    readers: "asker",
  },
  // Buyers choose their delivery dates from this schedule.
  level: 2,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "delivery_schedule.set",
    input: (_input, { replaced }) => ({ ...replaced, expectedRevision: null }),
  },
  readBack: "delivery_schedule_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<ScheduleRefusal>> => {
    const merchant = await operationMerchant(context);
    const current =
      merchant === null ? null : await readShopDeliverySchedule(merchant);
    if (current === null) throw new Error("Commerce gave no delivery schedule");
    if (current === "none") return refused("delivery_no_shipping");
    const before = replacedOf(current.policy);
    const after = { ...before, ...scheduleFields(input) };
    return {
      kind: "card",
      facts: (
        Object.keys(scheduleFields(input)) as (keyof ReplacedSchedule)[]
      ).map((field): OperationFact => ({
        label: SCHEDULE_LABELS[field],
        before: scheduleShown(before)[field],
        after: scheduleShown(after)[field],
      })),
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The delivery schedule is saved."
        : "The delivery schedule had these values already.",
    ja: ({ changed }) =>
      changed
        ? "発送日の設定を保存しました。"
        : "発送日の設定はすでにこの内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<
      Readonly<{
        changed: boolean;
        revision: number;
        replaced: ReplacedSchedule;
      }>,
      ScheduleRefusal
    >
  > => {
    const merchant = await operationMerchant(context);
    if (merchant === null) return { kind: "unavailable" };
    const saved = await changeShopDeliverySchedule(
      merchant,
      schedulePatch(input),
      input.expectedRevision ?? undefined,
    );
    if (saved.ok)
      return {
        kind: "done",
        outcome: {
          changed: saved.changed,
          revision: saved.schedule.revision,
          replaced: replacedOf(saved.before),
        },
      };
    return saved.code === "commerce_unavailable"
      ? { kind: "unavailable" }
      : refused(saved.code);
  },
});

/** The fields of the input that name a value. */
function scheduleFields(input: ScheduleInput): Partial<ReplacedSchedule> {
  const { expectedRevision: _, ...fields } = input;
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== null),
  );
}

/** The input as the command of the shop takes it. */
function schedulePatch(input: ScheduleInput): DeliverySchedulePatch {
  const { cutoff, shipWeekdays, shipDayCapacity, ...others } =
    scheduleFields(input);
  return {
    ...others,
    ...(cutoff === undefined
      ? {}
      : { cutoff: cutoff === "none" ? null : cutoff }),
    ...(shipWeekdays === undefined
      ? {}
      : { shipWeekdays: shipWeekdays.length === 0 ? null : shipWeekdays }),
    ...(shipDayCapacity === undefined
      ? {}
      : { shipDayCapacity: shipDayCapacity === 0 ? null : shipDayCapacity }),
  };
}

/** A policy in the words of the input, so an undo gives it back. */
function replacedOf(
  policy: CommerceDeliverySchedulePolicyV1,
): ReplacedSchedule {
  return {
    state: policy.state,
    preparationDays: policy.preparationDays,
    cutoff: policy.cutoff ?? "none",
    shipWeekdays: [...(policy.shipWeekdays ?? [])].sort(),
    daysAhead: policy.daysAhead,
    shipDayCapacity: policy.shipDayCapacity ?? 0,
    timeSlots: policy.timeSlots,
  };
}

function scheduleShown(
  values: ReplacedSchedule,
): Readonly<Record<keyof ReplacedSchedule, OperationFact["after"]>> {
  const days = [...values.shipWeekdays].sort();
  const named = (language: keyof Words): string =>
    days.map((day) => WEEKDAYS[day]?.[language] ?? "").join(", ");
  return {
    state: values.state === "on" ? ON : OFF,
    preparationDays: String(values.preparationDays),
    cutoff: values.cutoff === "none" ? NEVER : values.cutoff,
    shipWeekdays:
      days.length === 0 ? OPEN_DAYS : { en: named("en"), ja: named("ja") },
    daysAhead: String(values.daysAhead),
    shipDayCapacity:
      values.shipDayCapacity === 0 ? NO_LIMIT : String(values.shipDayCapacity),
    timeSlots: values.timeSlots ? ON : OFF,
  };
}

const locationInput = Type.Object(
  {
    change: oneOf(["set", "clear_position", "remove"]),
    address: orNull(
      textLimit(
        Type.String({ minLength: 1, maxLength: SHOP_ADDRESS_MAX_CHARACTERS }),
      ),
    ),
    // The rule of the shop names a coordinate that is out of range, so the
    // form shows the refusal at its field.
    latitude: orNull(Type.Number()),
    longitude: orNull(Type.Number()),
    // The revision that a page showed. A later one refuses the change.
    expectedRevision: orNull(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

type LocationInput = Static<typeof locationInput>;

type LocationRefusal =
  | "shop_location_invalid"
  | "shop_location_changed"
  | "shop_location_no_address";

const NO_LOCATION: Words = { en: "no location", ja: "場所の登録なし" };
const MAP_FINDS: Words = {
  en: "the map finds the address",
  ja: "地図が住所から探す",
};

export const shopLocationSet = defineOperation({
  id: "shop_location.set",
  title: { en: "Change the location of the shop", ja: "店舗の場所を変更" },
  description:
    "Set or remove the location of the shop, as an admin does on the Hours & roster page. The order page of a pickup order shows it to buyers at once, with a Google map. " +
    "change set: writes each field that is not null and keeps the others. address: the text that buyers read, on at most 4 lines. latitude and longitude: the pin, always both, and only when the map puts the pin of the address in the wrong place. " +
    "change clear_position: removes the pin, so that the map finds the address again; use it with a new address when the shop moved. change remove: removes the whole location; set address, latitude and longitude to null. expectedRevision: null. " +
    "Use only an address and a position that the person gave. Do not guess a coordinate.",
  input: locationInput,
  outcome: Type.Object(
    {
      /** False: the shop had this location already. */
      changed: Type.Boolean(),
      revision: Type.Integer({ minimum: 0 }),
      hasLocation: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  check: (input) =>
    locationPatch(input) === null ? "shop_location_invalid" : null,
  refusals: {
    shop_location_invalid: {
      status: 422,
      words: {
        en: "The shop refused this location.",
        ja: "この場所は登録できません。",
      },
      agent:
        "The detail names the wrong field. Give latitude and longitude together. Change set needs an address or a position, clear_position takes no position, and remove takes no address and no position. The address has at most 4 lines.",
    },
    shop_location_changed: {
      status: 409,
      words: {
        en: "Another person changed the location. Look at it again.",
        ja: "ほかの人が店舗の場所を変更しました。もう一度確認してください。",
      },
      agent: "Call shop_location_read before you try again.",
    },
    shop_location_no_address: {
      status: 409,
      words: {
        en: "The shop has no address yet, and a position needs one.",
        ja: "住所がまだ登録されていません。位置の指定には住所が必要です。",
      },
      agent: "Ask the person for the address.",
    },
  },
  subject: () => ({ type: "shop_location", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.commerceShopLocationManage,
    role: "admin",
    // Each member reads the location, as each member reads the shop hours.
    readRole: "viewer",
  },
  // The address is text that each member and each buyer reads.
  content: {
    scope: "shop-location:shop",
    reaches: "organisation",
    readers: "every_member",
  },
  // Buyers go to this address. The address before is text, so the answer
  // cannot hold it for an undo: the person sets it again.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "shop_location_read",
  card: async (
    context: OperationCardContext<Env>,
    input,
  ): Promise<OperationCard<LocationRefusal>> => {
    const merchant = await operationMerchant(context);
    const current =
      merchant === null ? null : await readShopLocationSetting(merchant);
    if (current === null) throw new Error("Commerce gave no shop location");
    const next = nextLocation(current.location, input);
    if (next.kind === "refused") return next;
    return {
      kind: "card",
      facts: [
        {
          label: { en: "Address", ja: "住所" },
          before: current.location?.address ?? NO_LOCATION,
          after: next.location?.address ?? NO_LOCATION,
          written: true,
        },
        {
          label: { en: "Pin on the map", ja: "地図のピン" },
          before: pinShown(current.location),
          after: pinShown(next.location),
        },
      ],
    };
  },
  say: {
    en: ({ changed, hasLocation }) =>
      !changed
        ? "The shop had this location already."
        : hasLocation
          ? "The location is saved. The order page of a pickup order shows it now."
          : "The shop has no location now.",
    ja: ({ changed, hasLocation }) =>
      !changed
        ? "店舗の場所はすでにこの内容です。"
        : hasLocation
          ? "店舗の場所を保存しました。店頭受け取りの注文ページに表示されます。"
          : "店舗の場所を削除しました。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<
      Readonly<{ changed: boolean; revision: number; hasLocation: boolean }>,
      LocationRefusal
    >
  > => {
    const patch = locationPatch(input);
    if (patch === null) return refused("shop_location_invalid");
    const merchant = await operationMerchant(context);
    if (merchant === null) return { kind: "unavailable" };
    const saved = await changeShopLocation(
      merchant,
      patch,
      input.expectedRevision ?? undefined,
    );
    if (saved.ok)
      return {
        kind: "done",
        outcome: {
          changed: saved.changed,
          revision: saved.setting.revision,
          hasLocation: saved.setting.location !== null,
        },
      };
    switch (saved.code) {
      case "commerce_unavailable":
        return { kind: "unavailable" };
      case "shop_location_invalid":
        return refused(saved.code, { field: saved.field });
      default:
        return refused(saved.code);
    }
  },
});

/** The input as the command of the shop takes it. Null: the parts do not fit. */
function locationPatch(input: LocationInput): ShopLocationPatch | null {
  const { change, address, latitude, longitude } = input;
  if ((latitude === null) !== (longitude === null)) return null;
  const position =
    latitude === null || longitude === null ? null : { latitude, longitude };
  if (change === "remove")
    return address === null && position === null ? { kind: "remove" } : null;
  if (change === "clear_position" && position !== null) return null;
  if (change === "set" && address === null && position === null) return null;
  return {
    kind: "set",
    ...(address === null ? {} : { address }),
    ...(change === "set" && position === null ? {} : { position }),
  };
}

/** The location after the change, or the refusal that the step gets today. */
function nextLocation(
  location: ShopLocation | null,
  input: LocationInput,
):
  | Readonly<{ kind: "location"; location: ShopLocation | null }>
  | OperationRefused<LocationRefusal> {
  const patch = locationPatch(input);
  if (patch === null) return refused("shop_location_invalid");
  const next = patchedShopLocation(location, patch);
  if (next.ok) return { kind: "location", location: next.location };
  return next.code === "shop_location_invalid"
    ? refused(next.code, { field: next.field })
    : refused(next.code);
}

function pinShown(location: ShopLocation | null): OperationFact["after"] {
  if (location === null) return NO_LOCATION;
  const { position } = location;
  return position === null
    ? MAP_FINDS
    : `${String(position.latitude)}, ${String(position.longitude)}`;
}
