import { COMMERCE_DELIVERY_SCHEDULE_LIMITS as LIMITS } from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import {
  controlRefusalCode,
  refusalMessage,
} from "@kiji-kinetics/control/portal/control-client";
import { defineMessages } from "@kiji-kinetics/std/language";
import {
  Button,
  SegmentedChoice,
  SelectField,
  SideDrawer,
  Switch,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { PageHeadingActions } from "@kiji-kinetics/ui/page-heading-actions";
import React from "react";
import { toast } from "sonner";

import "../shop-form.css";
import {
  readDeliverySchedule,
  saveDeliverySchedule,
  type DeliveryPolicy,
  type DeliverySchedule,
} from "./delivery-schedule-requests";

/**
 * Delivery dates on the Orders page (Plan 190 phase 1): the days that the shop
 * ships, and the dates that a buyer can choose at the checkout. The button
 * shows only for an admin of a shop that ships. Commerce owns the rule.
 */
const MESSAGES = defineMessages({
  en: {
    title: "Delivery dates",
    detail:
      "Customers choose a delivery date at the checkout. Each order then shows the day to ship it.",
    on: "Let customers choose a delivery date",
    preparation: "Days to prepare an order",
    days: (count: number) => (count === 1 ? "1 day" : `${count} days`),
    cutoff: "Orders for the same day close at",
    noCutoff: "No closing time",
    cutoffNote: "A later order counts as an order of the next day.",
    shipDays: "Days that you ship",
    openDays: "Each day the shop is open",
    theseDays: "Only these days",
    holidayNote: "You ship nothing on a special day that closes the shop.",
    daysAhead: "How many days ahead customers can choose",
    capacity: "Orders that you ship in one day",
    noLimit: "No limit",
    slots: "Customers can also choose a time slot of the carrier",
    onlyJapan: "Only parcels inside Japan have a delivery date.",
    save: "Save",
    saving: "Saving…",
    saved: "The checkout page shows the new delivery dates.",
    failure: {
      delivery_schedule_changed:
        "Another person changed these settings. Close this form and open it again.",
      delivery_schedule_invalid:
        "These settings are not possible. Check each value.",
      other: "The settings were not saved. Try again.",
    },
  },
  ja: {
    title: "お届け日",
    detail:
      "お客様がチェックアウトでお届け日を選びます。注文ごとに発送する日が表示されます。",
    on: "お届け日の指定を受け付ける",
    preparation: "準備にかかる日数",
    days: (count) => `${count}日`,
    cutoff: "当日分の受付終了時刻",
    noCutoff: "終了時刻なし",
    cutoffNote: "この時刻より後の注文は、翌日の注文として扱います。",
    shipDays: "発送する曜日",
    openDays: "営業日すべて",
    theseDays: "曜日を選ぶ",
    holidayNote: "臨時休業日には発送しません。",
    daysAhead: "何日先まで選べるか",
    capacity: "1日に発送できる注文数",
    noLimit: "上限なし",
    slots: "配送会社の時間帯も選べるようにする",
    onlyJapan: "お届け日を指定できるのは国内配送だけです。",
    save: "保存",
    saving: "保存中…",
    saved: "チェックアウトに新しいお届け日が表示されます。",
    failure: {
      delivery_schedule_changed:
        "ほかの人がこの設定を変更しました。一度閉じてから開き直してください。",
      delivery_schedule_invalid:
        "この設定は保存できません。各項目をご確認ください。",
      other: "設定を保存できませんでした。もう一度お試しください。",
    },
  },
});

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const NO_CUTOFF = "none";
const HOURS = Array.from(
  { length: 24 },
  (_, hour) => `${String(hour).padStart(2, "0")}:00`,
);

export function DeliveryScheduleAction(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  const text = useMessages(MESSAGES);
  const reader = React.useCallback(
    (signal: AbortSignal) => readDeliverySchedule(organisationId, signal),
    [organisationId],
  );
  const { read, reload } = useLatestRead(reader);
  const [open, setOpen] = React.useState(false);
  // The form keeps its values and the revision that it opened with, also
  // after a refused save: a second save cannot undo another person's change.
  const [edit, setEdit] = React.useState<DeliverySchedule | null>(null);
  const save = useMutation<"save", DeliverySchedule, void>(
    ({ revision, policy }, key) =>
      saveDeliverySchedule(
        organisationId,
        { expectedRevision: revision, policy },
        key,
      ),
    reload,
  );
  // A shop that does not ship has no delivery dates.
  if (read.kind !== "ready" || read.value === null) return null;
  const saved = read.value;
  const schedule = edit ?? saved;
  const state = save.state("save");
  return (
    <>
      <PageHeadingActions>
        <Button
          variant="secondary"
          onClick={() => {
            save.reset("save");
            setEdit(saved);
            setOpen(true);
          }}
        >
          {text.title}
        </Button>
      </PageHeadingActions>
      <DeliveryScheduleDrawer
        open={open}
        policy={schedule.policy}
        change={(part) =>
          setEdit({ ...schedule, policy: { ...schedule.policy, ...part } })
        }
        busy={save.busy}
        failure={
          state.kind === "failed" ? scheduleFailure(state.error, text) : null
        }
        close={() => setOpen(false)}
        save={async () => {
          const outcome = await save.run("save", schedule);
          if (outcome.kind !== "done") return;
          setOpen(false);
          toast.success(text.saved);
        }}
      />
    </>
  );
}

type ScheduleText = (typeof MESSAGES)["en"];

function scheduleFailure(error: unknown, text: ScheduleText): string {
  switch (controlRefusalCode(error)) {
    case "delivery_schedule_changed":
      return text.failure.delivery_schedule_changed;
    case "delivery_schedule_invalid":
      return text.failure.delivery_schedule_invalid;
    default:
      return refusalMessage(error) ?? text.failure.other;
  }
}

function DeliveryScheduleDrawer(
  props: Readonly<{
    open: boolean;
    policy: DeliveryPolicy;
    busy: boolean;
    failure: string | null;
    change: (part: Partial<DeliveryPolicy>) => void;
    save: () => Promise<void>;
    close: () => void;
  }>,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const formId = React.useId();
  const { open, policy, change: set } = props;
  const dayItems = Array.from(
    { length: LIMITS.preparationDays + 1 },
    (_, count) => ({ value: String(count), label: text.days(count) }),
  );
  const cutoffs =
    policy.cutoff === null || HOURS.includes(policy.cutoff)
      ? HOURS
      : [...HOURS, policy.cutoff].sort();
  return (
    <SideDrawer
      open={open}
      title={text.title}
      close={props.close}
      footer={
        <Button
          variant="primary"
          type="submit"
          form={formId}
          disabled={props.busy}
        >
          {props.busy ? text.saving : text.save}
        </Button>
      }
    >
      <form
        id={formId}
        className="side-drawer-body shop-form"
        onSubmit={(event) => {
          event.preventDefault();
          void props.save();
        }}
      >
        <p className="shop-form-note">{text.detail}</p>
        <div className="shop-form-check">
          <Switch
            aria-label={text.on}
            checked={policy.state === "on"}
            onCheckedChange={(on) => set({ state: on ? "on" : "off" })}
          />
          <span aria-hidden="true">{text.on}</span>
        </div>
        {policy.state === "on" ? (
          <>
            <SelectField
              className="shop-form-field"
              label={text.preparation}
              items={dayItems}
              value={String(policy.preparationDays)}
              onChange={(value) => set({ preparationDays: Number(value) })}
            />
            <div className="shop-form-field">
              <SelectField
                className="shop-form-field"
                label={text.cutoff}
                items={[
                  { value: NO_CUTOFF, label: text.noCutoff },
                  ...cutoffs.map((time) => ({ value: time, label: time })),
                ]}
                value={policy.cutoff ?? NO_CUTOFF}
                onChange={(value) =>
                  set({ cutoff: value === NO_CUTOFF ? null : value })
                }
              />
              <small>{text.cutoffNote}</small>
            </div>
            <ShipDays
              text={text}
              value={policy.shipWeekdays}
              onChange={(shipWeekdays) => set({ shipWeekdays })}
            />
            <label className="shop-form-field">
              <span>{text.daysAhead}</span>
              <input
                type="number"
                inputMode="numeric"
                required
                min={1}
                max={LIMITS.daysAhead}
                step={1}
                value={policy.daysAhead}
                onChange={(event) =>
                  set({ daysAhead: Number(event.target.value) })
                }
              />
            </label>
            <label className="shop-form-field">
              <span>{text.capacity}</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={LIMITS.shipDayCapacity}
                step={1}
                placeholder={text.noLimit}
                value={policy.shipDayCapacity ?? ""}
                onChange={({ target }) =>
                  set({
                    shipDayCapacity:
                      target.value === "" ? null : Number(target.value),
                  })
                }
              />
            </label>
            <label className="shop-form-check">
              <input
                type="checkbox"
                checked={policy.timeSlots}
                onChange={(event) => set({ timeSlots: event.target.checked })}
              />
              <span>{text.slots}</span>
            </label>
            <p className="shop-form-note">{text.onlyJapan}</p>
          </>
        ) : null}
        {props.failure === null ? null : (
          <p className="error-text" role="alert">
            {props.failure}
          </p>
        )}
      </form>
    </SideDrawer>
  );
}

/** Each day that the shop is open, or the weekdays that the owner names. */
function ShipDays(
  props: Readonly<{
    text: ScheduleText;
    value: DeliveryPolicy["shipWeekdays"];
    onChange: (value: DeliveryPolicy["shipWeekdays"]) => void;
  }>,
): React.ReactNode {
  const { text, value } = props;
  return (
    <div className="shop-form-field">
      <span aria-hidden="true">{text.shipDays}</span>
      <SegmentedChoice
        label={text.shipDays}
        options={[
          { value: "open", label: text.openDays },
          { value: "named", label: text.theseDays },
        ]}
        value={value === null ? "open" : "named"}
        onChange={(choice) =>
          props.onChange(choice === "open" ? null : (value ?? WEEKDAYS))
        }
      />
      {value === null ? null : (
        <fieldset className="shop-form-days" aria-label={text.theseDays}>
          {WEEKDAYS.map((day) => (
            <label key={day} className="shop-form-check">
              <input
                type="checkbox"
                checked={value.includes(day)}
                // A shop that ships on no day turns the schedule off.
                disabled={value.length === 1 && value.includes(day)}
                onChange={(event) =>
                  props.onChange(
                    WEEKDAYS.filter((each) =>
                      each === day
                        ? event.target.checked
                        : value.includes(each),
                    ),
                  )
                }
              />
              <span>{weekdayName(day)}</span>
            </label>
          ))}
        </fieldset>
      )}
      <small>{text.holidayNote}</small>
    </div>
  );
}

/** 0 is Monday; 1 January 2024 was one. */
function weekdayName(day: number): string {
  return new Intl.DateTimeFormat(portalLocale(), {
    weekday: "short",
    timeZone: "UTC",
  }).format(Date.UTC(2024, 0, 1 + day));
}
