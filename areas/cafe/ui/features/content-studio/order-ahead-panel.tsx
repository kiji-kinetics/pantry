import {
  COMMERCE_PICKUP_AHEAD_CAPACITY_LIMIT,
  COMMERCE_PICKUP_AHEAD_DAY_LIMIT,
  COMMERCE_PICKUP_AHEAD_SLOT_MINUTES,
} from "@kiji-kinetics/commerce-contracts/records/api-pickup-ahead";
import { defineMessages } from "@kiji-kinetics/std/language";
import {
  Button,
  SelectField,
  Switch,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import React from "react";

import {
  changeOrderAheadSettings,
  orderAheadRefusal,
  readOrderAheadSettings,
  type OrderAheadChange,
  type OrderAheadPolicy,
} from "./order-ahead-requests";

/**
 * Order ahead (Plan 104) on the Menu items sheet: a buyer chooses a pickup
 * time on the order page. An admin changes the settings. Staff pause order
 * ahead until the shop's next midnight. The serving hours of the menu are the
 * pickup hours, so this panel has no hours of its own.
 */
const MESSAGES = defineMessages({
  en: {
    heading: "Order ahead",
    detail:
      "Customers choose a pickup time on the order page. The serving hours are the pickup hours.",
    switchLabel: "Take orders for a later time",
    daysAhead: "How far ahead",
    days: (count: number) =>
      count === 0
        ? "Today only"
        : count === 1
          ? "Until tomorrow"
          : `${count} days ahead`,
    slot: "Time slot",
    minutes: (count: number) => `${count} minutes`,
    capacity: "Orders in one slot",
    noLimit: "No limit",
    cutoff: "Orders for the next day close at",
    noCutoff: "No closing time",
    save: "Save",
    saving: "Saving…",
    saved: "The order page shows the new pickup times.",
    pauseToday: "Pause for today",
    resume: "Take orders again",
    paused: "Paused until midnight. The order page offers no pickup time now.",
    noHours:
      "The menu has no serving hours, so the order page can offer no later time. Set the serving hours, then publish.",
    failure: {
      order_ahead_changed:
        "Another person changed these settings. The page shows them now.",
      order_ahead_invalid: "These settings are not possible. Check each value.",
      order_ahead_no_hours:
        "Set the serving hours first. A pause needs the shop's clock.",
      order_ahead_busy: "The shop is busy. Try again in a moment.",
      forbidden: "Only an admin can change these settings.",
    },
    notSaved: "The settings were not saved. Try again.",
  },
  ja: {
    heading: "事前注文",
    detail:
      "お客様が注文ページで受け取り時間を選びます。提供時間が受け取り時間になります。",
    switchLabel: "後の時間の注文を受け付ける",
    daysAhead: "受付期間",
    days: (count) =>
      count === 0 ? "当日のみ" : count === 1 ? "翌日まで" : `${count}日先まで`,
    slot: "時間枠",
    minutes: (count) => `${count}分`,
    capacity: "1枠の注文数",
    noLimit: "上限なし",
    cutoff: "翌日分の受付終了時刻",
    noCutoff: "終了時刻なし",
    save: "保存",
    saving: "保存中…",
    saved: "注文ページに新しい受け取り時間が表示されます。",
    pauseToday: "本日は停止",
    resume: "受付を再開",
    paused: "深夜0時まで停止中です。注文ページに受け取り時間は表示されません。",
    noHours:
      "メニューに提供時間がないため、注文ページで後の時間を選べません。提供時間を設定して公開してください。",
    failure: {
      order_ahead_changed:
        "ほかの人がこの設定を変更しました。最新の設定を表示しています。",
      order_ahead_invalid: "この設定は保存できません。各項目をご確認ください。",
      order_ahead_no_hours:
        "先に提供時間を設定してください。停止には店舗の時刻が必要です。",
      order_ahead_busy:
        "ただいま混み合っています。少し待ってからお試しください。",
      forbidden: "この設定を変更できるのは管理者のみです。",
    },
    notSaved: "設定を保存できませんでした。もう一度お試しください。",
  },
});

type Policy = OrderAheadPolicy;

/** The panel has one write at a time. */
const WRITE = "order-ahead";

/** The closing times that the select offers, on the hour. */
const CUTOFF_HOURS = Array.from(
  { length: 12 },
  (_, index) => `${index + 12}:00`,
);
const NO_CUTOFF = "none";

/** The parts that an admin saves; the pause has its own button. */
function sameSettings(left: Policy, right: Policy): boolean {
  return (
    left.state === right.state &&
    left.daysAhead === right.daysAhead &&
    left.slotMinutes === right.slotMinutes &&
    left.slotCapacity === right.slotCapacity &&
    left.cutoff === right.cutoff
  );
}

export function OrderAheadPanel(
  props: Readonly<{
    organisationId: string;
    /** Changes when the shop published its menu, so the panel reads again. */
    publication: string;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  const { organisationId } = props;
  const readSettings = React.useCallback(
    (signal: AbortSignal) => readOrderAheadSettings(organisationId, signal),
    [organisationId],
  );
  const { read, reload } = useLatestRead(readSettings, {
    reloadOn: props.publication,
  });
  const [edit, setEdit] = React.useState<Policy | null>(null);
  const [saved, setSaved] = React.useState(false);
  // The read after each write shows what the shop holds now, also after a
  // refusal: the page then shows what another person saved.
  const write = useMutation(
    (change: OrderAheadChange, idempotencyKey: string) =>
      changeOrderAheadSettings(organisationId, change, idempotencyKey),
    reload,
  );

  // A page that could not read the settings shows no half form.
  if (read.kind !== "ready") return null;
  const settings = read.value;
  const state = write.state(WRITE);
  const saving = state.kind === "running";
  const policy = edit ?? settings.policy;
  const on = policy.state === "on";
  const change = (part: Partial<Policy>): void => {
    setEdit({ ...policy, ...part });
    setSaved(false);
    write.reset(WRITE);
  };
  const send = async (body: OrderAheadChange): Promise<void> => {
    setSaved(false);
    const outcome = await write.run(WRITE, body);
    if (outcome.kind === "busy") return;
    const kept =
      outcome.kind === "failed" &&
      orderAheadRefusal(outcome.error)?.code !== "order_ahead_changed";
    // A refused value stays in the form, so that the person can correct it.
    if (!kept) setEdit(null);
    setSaved(outcome.kind === "done");
  };
  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void send({
      expectedRevision: settings.revision,
      state: policy.state,
      daysAhead: policy.daysAhead,
      slotMinutes: policy.slotMinutes,
      slotCapacity: policy.slotCapacity,
      cutoff: policy.cutoff,
    });
  };
  const dayItems = Array.from(
    { length: COMMERCE_PICKUP_AHEAD_DAY_LIMIT + 1 },
    (_, count) => ({ value: String(count), label: messages.days(count) }),
  );
  const slotItems = COMMERCE_PICKUP_AHEAD_SLOT_MINUTES.map((count) => ({
    value: String(count),
    label: messages.minutes(count),
  }));
  const cutoffTimes =
    policy.cutoff === null || CUTOFF_HOURS.includes(policy.cutoff)
      ? CUTOFF_HOURS
      : [...CUTOFF_HOURS, policy.cutoff].sort();
  const cutoffItems = [
    { value: NO_CUTOFF, label: messages.noCutoff },
    ...cutoffTimes.map((time) => ({ value: time, label: time })),
  ];
  const refusal =
    state.kind === "failed" ? orderAheadRefusal(state.error) : null;
  const failure =
    state.kind === "failed"
      ? (Object.entries(messages.failure).find(
          ([code]) => code === refusal?.code,
        )?.[1] ??
        refusal?.message ??
        messages.notSaved)
      : null;
  return (
    <form
      className="content-studio-review content-studio-order-ahead"
      onSubmit={submit}
    >
      <div>
        <h3 id="content-studio-order-ahead-heading">{messages.heading}</h3>
        <p>{messages.detail}</p>
      </div>
      <Switch
        aria-label={messages.switchLabel}
        checked={on}
        onCheckedChange={(checked) => change({ state: checked ? "on" : "off" })}
      />
      {on ? (
        <div className="content-studio-order-ahead-fields">
          <SelectField
            label={messages.daysAhead}
            items={dayItems}
            value={String(policy.daysAhead)}
            onChange={(value) => change({ daysAhead: Number(value) })}
          />
          <SelectField
            label={messages.slot}
            items={slotItems}
            value={String(policy.slotMinutes)}
            onChange={(value) => {
              const minutes = COMMERCE_PICKUP_AHEAD_SLOT_MINUTES.find(
                (count) => String(count) === value,
              );
              if (minutes !== undefined) change({ slotMinutes: minutes });
            }}
          />
          <label>
            <span>{messages.capacity}</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={COMMERCE_PICKUP_AHEAD_CAPACITY_LIMIT}
              placeholder={messages.noLimit}
              value={policy.slotCapacity ?? ""}
              onChange={(event) => {
                const count = Math.trunc(event.currentTarget.valueAsNumber);
                change({
                  slotCapacity:
                    Number.isFinite(count) && count >= 1
                      ? Math.min(count, COMMERCE_PICKUP_AHEAD_CAPACITY_LIMIT)
                      : null,
                });
              }}
            />
          </label>
          <SelectField
            label={messages.cutoff}
            items={cutoffItems}
            value={policy.cutoff ?? NO_CUTOFF}
            onChange={(value) => {
              if (value !== null)
                change({ cutoff: value === NO_CUTOFF ? null : value });
            }}
          />
        </div>
      ) : null}
      {on && settings.timeZone === null ? (
        <p className="content-studio-order-ahead-note">{messages.noHours}</p>
      ) : null}
      {settings.policy.state === "on" && settings.paused ? (
        <p className="content-studio-order-ahead-note" role="status">
          {messages.paused}
        </p>
      ) : null}
      <div className="content-studio-order-ahead-actions">
        <Button
          variant="secondary"
          type="submit"
          disabled={sameSettings(policy, settings.policy) || saving}
        >
          {saving ? messages.saving : messages.save}
        </Button>
        {settings.policy.state === "on" ? (
          <Button
            variant="secondary"
            disabled={saving}
            onClick={() =>
              void send({ pause: settings.paused ? "none" : "today" })
            }
          >
            {settings.paused ? messages.resume : messages.pauseToday}
          </Button>
        ) : null}
      </div>
      {saved ? (
        <p className="content-studio-published" role="status">
          {messages.saved}
        </p>
      ) : null}
      {failure === null ? null : (
        <p className="description-draft-error" role="alert">
          {failure}
        </p>
      )}
    </form>
  );
}
