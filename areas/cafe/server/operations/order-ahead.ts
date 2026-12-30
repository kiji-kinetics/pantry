import {
  changeOrderAhead,
  orderAheadIsPaused,
  readOrderAhead,
  type OrderAheadChangeResult,
  type OrderAheadPatch,
} from "@kiji-kinetics/area-cafe-contract/server/order-ahead-commands";
import { operationMerchant } from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { CommercePickupAheadPolicyV1 } from "@kiji-kinetics/commerce-client";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull } from "@kiji-kinetics/operations/read";
import { Type, type Static } from "typebox";

/**
 * Order ahead (Plan 104) as operations (FND-12): the settings of the café for
 * a pickup time that the buyer chooses, and the pause of a day. An admin
 * changes the settings. Staff pause order ahead and end the pause, as they
 * mark an item sold out.
 */

const SLOT_MINUTES = [5, 10, 15, 20, 30, 60] as const;
const CUTOFF = "^(?:(?:[01]\\d|2[0-3]):[0-5]\\d|none)$";

/** The parts of the policy that an admin sets. Null in an input: no change. */
const settings = {
  state: oneOf(["on", "off"]),
  daysAhead: Type.Integer({ minimum: 0, maximum: 14 }),
  slotMinutes: Type.Unsafe<(typeof SLOT_MINUTES)[number]>({
    type: "integer",
    enum: SLOT_MINUTES,
  }),
  /** 0: no limit. */
  slotCapacity: Type.Integer({ minimum: 0, maximum: 500 }),
  /** `none`: the orders for the next day stay open. */
  cutoff: Type.String({ pattern: CUTOFF }),
};

const inputSchema = Type.Object(
  {
    state: orNull(settings.state),
    daysAhead: orNull(settings.daysAhead),
    slotMinutes: orNull(settings.slotMinutes),
    slotCapacity: orNull(settings.slotCapacity),
    cutoff: orNull(settings.cutoff),
    // The revision that a page showed. A later one refuses the change.
    expectedRevision: orNull(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

type SettingsInput = Static<typeof inputSchema>;
type Replaced = Static<typeof replacedSchema>;

const replacedSchema = Type.Object(settings, { additionalProperties: false });

type SetRefusal =
  "order_ahead_invalid" | "order_ahead_changed" | "order_ahead_busy";

const LABELS = {
  state: { en: "Order ahead", ja: "事前注文" },
  daysAhead: { en: "Days after today", ja: "受付日数（今日より後）" },
  slotMinutes: { en: "Minutes in one slot", ja: "1枠の長さ（分）" },
  slotCapacity: { en: "Orders in one slot", ja: "1枠の注文数" },
  cutoff: {
    en: "Orders for the next day close at",
    ja: "翌日分の受付締め切り",
  },
  today: { en: "Order ahead today", ja: "本日の事前注文" },
} as const satisfies Readonly<Record<string, Words>>;

const ON: Words = { en: "on", ja: "オン" };
const OFF: Words = { en: "off", ja: "オフ" };
const NO_LIMIT: Words = { en: "no limit", ja: "上限なし" };
const NEVER: Words = { en: "never", ja: "締め切りなし" };
const OPEN: Words = { en: "takes orders", ja: "受付中" };
const PAUSED: Words = {
  en: "paused until midnight",
  ja: "深夜0時まで停止",
};

const BUSY = {
  status: 409,
  words: {
    en: "Another person changed the order-ahead settings at the same time. Nothing changed.",
    ja: "ほかの人が同時に事前注文の設定を変更しました。変更していません。",
  },
  agent: "Call order_ahead_read before you try again.",
} as const;

export const orderAheadSet = defineOperation({
  id: "order_ahead.set",
  title: { en: "Change the order-ahead settings", ja: "事前注文の設定を変更" },
  description:
    "Change the shop's order-ahead settings, as an admin does on the Menu items sheet. Set each field that must not change to null. " +
    "state: on or off. daysAhead: 0 (only today) to 14. slotMinutes: 5, 10, 15, 20, 30 or 60. slotCapacity: 1 to 500 orders in one slot, or 0 for no limit. cutoff: a time on the shop's clock such as 18:00, when the orders for the next day close, or none. " +
    "expectedRevision: null. To stop the orders for the rest of today, use order_ahead_pause. " +
    "The order page shows the change at once. Orders that buyers already placed do not change.",
  input: inputSchema,
  outcome: Type.Object(
    {
      changed: Type.Boolean(),
      revision: Type.Integer({ minimum: 0 }),
      /** The settings before the change. */
      replaced: replacedSchema,
    },
    { additionalProperties: false },
  ),
  check: (input) =>
    Object.keys(patchOf(input)).length === 0 ? "order_ahead_invalid" : null,
  refusals: {
    order_ahead_invalid: {
      status: 422,
      words: {
        en: "The shop refused these settings. Nothing changed.",
        ja: "この設定は受け付けられませんでした。変更していません。",
      },
      agent:
        "Give one field that is not null. daysAhead is 0 to 14, slotMinutes is 5, 10, 15, 20, 30 or 60, slotCapacity is 0 to 500, and cutoff is a time such as 18:00, or none.",
    },
    order_ahead_changed: {
      status: 409,
      words: {
        en: "Another person changed the order-ahead settings. Look at them again. Nothing changed.",
        ja: "ほかの人が事前注文の設定を変更しました。もう一度確認してください。変更していません。",
      },
      agent: "Call order_ahead_read before you try again.",
    },
    order_ahead_busy: BUSY,
  },
  subject: () => ({ type: "order_ahead", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.commerceOrderAheadManage,
    role: "admin",
    readRole: "operator",
  },
  // States, numbers and a time: the input holds no text.
  content: {
    scope: "order-ahead:cafe",
    reaches: "organisation",
    readers: "asker",
  },
  // Buyers choose their pickup times from these settings.
  level: 2,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "order_ahead.set",
    input: (_input, { replaced }) => ({ ...replaced, expectedRevision: null }),
  },
  readBack: "order_ahead_read",
  card: async (context: OperationCardContext<Env>, input) => {
    const merchant = await operationMerchant(context);
    const current = merchant === null ? null : await readOrderAhead(merchant);
    if (current === null) throw new Error("Commerce gave no order-ahead");
    const before = shown(replacedOf(current.policy));
    const after = shown({ ...replacedOf(current.policy), ...setOf(input) });
    const facts = (Object.keys(setOf(input)) as (keyof Replaced)[]).map(
      (field): OperationFact => ({
        label: LABELS[field],
        before: before[field],
        after: after[field],
      }),
    );
    return { kind: "card", facts };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The order-ahead settings are saved."
        : "The order-ahead settings had these values already.",
    ja: ({ changed }) =>
      changed
        ? "事前注文の設定を保存しました。"
        : "事前注文の設定はすでにこの内容です。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<
    OperationRun<
      Readonly<{ changed: boolean; revision: number; replaced: Replaced }>,
      SetRefusal
    >
  > => {
    const saved = await change(context, patchOf(input), input.expectedRevision);
    if (saved === null) return { kind: "unavailable" };
    if (!saved.ok)
      return refused(
        saved.code === "order_ahead_no_hours"
          ? "order_ahead_invalid"
          : saved.code,
      );
    return {
      kind: "done",
      outcome: {
        changed: saved.changed,
        revision: saved.settings.revision,
        replaced: replacedOf(saved.before),
      },
    };
  },
});

export const orderAheadPause = defineOperation({
  id: "order_ahead.pause",
  title: { en: "Pause order ahead for today", ja: "本日の事前注文を停止" },
  description:
    "Stop every order for a chosen pickup time until the shop's next midnight, or end that pause, as staff do on the Menu items sheet. " +
    "paused true: the order page offers no later time today. paused false: the pause ends, and the settings apply again. Orders that buyers already placed do not change.",
  input: Type.Object(
    { paused: Type.Boolean() },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      paused: Type.Boolean(),
      /** False: order ahead had this state already. */
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    order_ahead_no_hours: {
      status: 409,
      words: {
        en: "The café menu has no serving hours, so the shop has no clock for a pause until midnight. Set the serving hours on the Menu items sheet. Nothing changed.",
        ja: "カフェメニューに提供時間がないため、深夜0時までの停止ができません。メニューの提供時間を設定してください。変更していません。",
      },
      agent: "Tell the person. Do not call the tool again in this turn.",
    },
    order_ahead_busy: BUSY,
  },
  subject: () => ({ type: "order_ahead", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.commerceOrderAheadManage,
    role: "operator",
    readRole: "operator",
  },
  content: {
    scope: "order-ahead:cafe",
    reaches: "organisation",
    readers: "asker",
  },
  // A step of the day, as "sold out today" is: the other state takes it back.
  level: 1,
  repeat: "value",
  undo: {
    kind: "operation",
    id: "order_ahead.pause",
    // A call that changed nothing has nothing to take back.
    input: ({ paused }, { changed }) => ({
      paused: changed ? !paused : paused,
    }),
  },
  readBack: "order_ahead_read",
  card: async (context: OperationCardContext<Env>, { paused }) => {
    const merchant = await operationMerchant(context);
    const current = merchant === null ? null : await readOrderAhead(merchant);
    if (current === null) throw new Error("Commerce gave no order-ahead");
    if (paused && current.timeZone === null)
      return refused("order_ahead_no_hours");
    return {
      kind: "card",
      facts: [
        {
          label: LABELS.today,
          before: orderAheadIsPaused(current.policy, context.now)
            ? PAUSED
            : OPEN,
          after: paused ? PAUSED : OPEN,
        },
      ],
    };
  },
  say: {
    en: ({ paused, changed }) =>
      paused
        ? changed
          ? "Order ahead is paused until the shop's next midnight."
          : "Order ahead was paused already."
        : changed
          ? "The pause is over. Order ahead takes orders again."
          : "Order ahead was not paused.",
    ja: ({ paused, changed }) =>
      paused
        ? changed
          ? "事前注文を深夜0時まで停止しました。"
          : "事前注文はすでに停止中です。"
        : changed
          ? "停止を解除しました。事前注文を再開します。"
          : "事前注文は停止していません。",
  },
  run: async (
    context: OperationContext<Env>,
    { paused },
  ): Promise<
    OperationRun<
      Readonly<{ paused: boolean; changed: boolean }>,
      "order_ahead_no_hours" | "order_ahead_busy"
    >
  > => {
    const saved = await change(
      context,
      { pause: paused ? "today" : "none" },
      null,
    );
    if (saved === null) return { kind: "unavailable" };
    if (saved.ok)
      return { kind: "done", outcome: { paused, changed: saved.changed } };
    return refused(
      saved.code === "order_ahead_no_hours"
        ? "order_ahead_no_hours"
        : "order_ahead_busy",
    );
  },
});

type Refused = Exclude<
  Extract<OrderAheadChangeResult, { ok: false }>["code"],
  "commerce_unavailable"
>;

/** One change of the policy. Null: Commerce gave no answer, nothing changed. */
async function change(
  context: OperationContext<Env>,
  patch: OrderAheadPatch,
  expectedRevision: number | null,
): Promise<
  | Extract<OrderAheadChangeResult, { ok: true }>
  | Readonly<{ ok: false; code: Refused }>
  | null
> {
  const merchant = await operationMerchant(context);
  if (merchant === null) return null;
  const saved = await changeOrderAhead(
    merchant,
    patch,
    context.now,
    expectedRevision ?? undefined,
  );
  if (saved.ok) return saved;
  return saved.code === "commerce_unavailable"
    ? null
    : { ok: false, code: saved.code };
}

/** The fields of the input that name a value. */
function setOf(input: SettingsInput): Partial<Replaced> {
  const { expectedRevision: _, ...fields } = input;
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== null),
  );
}

/** The input as the command of the shop takes it. */
function patchOf(input: SettingsInput): OrderAheadPatch {
  const { slotCapacity, cutoff, ...others } = setOf(input);
  return {
    ...others,
    ...(slotCapacity === undefined
      ? {}
      : { slotCapacity: slotCapacity === 0 ? null : slotCapacity }),
    ...(cutoff === undefined
      ? {}
      : { cutoff: cutoff === "none" ? null : cutoff }),
  };
}

/** A policy in the words of the input, so an undo gives it back. */
function replacedOf(policy: CommercePickupAheadPolicyV1): Replaced {
  return {
    state: policy.state,
    daysAhead: policy.daysAhead,
    slotMinutes: policy.slotMinutes,
    slotCapacity: policy.slotCapacity ?? 0,
    cutoff: policy.cutoff ?? "none",
  };
}

function shown(
  values: Replaced,
): Readonly<Record<keyof Replaced, OperationFact["after"]>> {
  return {
    state: values.state === "on" ? ON : OFF,
    daysAhead: String(values.daysAhead),
    slotMinutes: String(values.slotMinutes),
    slotCapacity:
      values.slotCapacity === 0 ? NO_LIMIT : String(values.slotCapacity),
    cutoff: values.cutoff === "none" ? NEVER : values.cutoff,
  };
}
