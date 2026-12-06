import React from "react";

import type {
  CueBinding,
  OperationalArea,
  ScheduleBinding,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import type { AgentOperationMutationState } from "@kiji-kinetics/area-organisation-contract/ui/pages/agent-console-shared";
import type { ScheduleWeekday } from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { humanizeIdentifier } from "@kiji-kinetics/ui/formatting";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import {
  Notice,
  RecoverableError,
  type StatusChipStatus,
} from "@kiji-kinetics/ui/page-components";
import { Select } from "@kiji-kinetics/ui/select";

/*
 * The parts that the pages of agents share: the words of their setup
 * (permissions, signals, schedules, states) and the feedback of a save. The
 * Agents page, an agent's page, the Skills view and the operational areas use
 * them (Plan 101).
 */

type Weekdays = Readonly<Record<ScheduleWeekday, string>>;

export const AGENT_MESSAGES = defineMessages({
  en: {
    saving: "Saving…",
    permissions: "Permissions",
    noPermissionsRequested: "This agent does not request any permissions.",
    capability: {
      "commerce.entity_plane.context": "Read commerce data",
      "commerce.action.propose": "Propose commerce changes",
    },
    cue: {
      inventory_low_stock: "Low stock",
      inventory_shortage: "Inventory shortage",
    },
    cueSource: { commerce: "Commerce" } as Readonly<Record<string, string>>,
    /** A signal trigger: "On low stock". */
    onCue: (event: string) => `On ${event.toLowerCase()}`,
    /** The source of a signal trigger: " · from commerce". */
    fromSource: (source: string) => ` · from ${source.toLowerCase()}`,
    lifecycle: {
      active: "Active",
      published: "Published",
      suspended: "Suspended",
      archived: "Archived",
    },
    notActive: "Not active",
    operationalArea: "Operational area",
    /** The tabs of the Agents page after "Agents". */
    activity: "Activity",
    schedules: "Schedules",
    activate: (name: string) => `Activate ${name}`,
    isActive: (name: string) => `${name} is active.`,
    instructions: "Instructions",
    showContents: "Show contents",
    edit: "Edit",
    hourlyAt: (minute: string) => `Hourly at :${minute}`,
    dailyAt: (time: string) => `Daily at ${time}`,
    /** A weekly run on the Agents page: "Mon at 07:00". */
    weekdayAt: (day: string, time: string) => `${day} at ${time}`,
    /** A weekly run on an agent's page: "Weekly on Monday at 07:00". */
    weeklyOn: (day: string, time: string) => `Weekly on ${day} at ${time}`,
    inTimezone: (schedule: string, timezone: string) =>
      `${schedule} (${timezone})`,
    weekdayShort: {
      mon: "Mon",
      tue: "Tue",
      wed: "Wed",
      thu: "Thu",
      fri: "Fri",
      sat: "Sat",
      sun: "Sun",
    } satisfies Weekdays as Weekdays,
    weekday: {
      mon: "Monday",
      tue: "Tuesday",
      wed: "Wednesday",
      thu: "Thursday",
      fri: "Friday",
      sat: "Saturday",
      sun: "Sunday",
    } satisfies Weekdays as Weekdays,
  },
  ja: {
    saving: "保存しています…",
    permissions: "権限",
    noPermissionsRequested: "このエージェントが求める権限はありません。",
    capability: {
      "commerce.entity_plane.context": "販売データを読む",
      "commerce.action.propose": "販売の変更を提案する",
    },
    cue: {
      inventory_low_stock: "在庫僅少",
      inventory_shortage: "在庫不足",
    },
    cueSource: { commerce: "販売" },
    onCue: (event) => `${event}のとき`,
    fromSource: (source) => ` · ${source}から`,
    lifecycle: {
      active: "有効",
      published: "公開済み",
      suspended: "停止中",
      archived: "アーカイブ済み",
    },
    notActive: "未稼働",
    operationalArea: "業務エリア",
    activity: "アクティビティ",
    schedules: "スケジュール",
    activate: (name) => `${name} を有効にする`,
    isActive: (name) => `${name} を有効にしました。`,
    instructions: "指示",
    showContents: "内容を表示",
    edit: "編集",
    hourlyAt: (minute) => `毎時 ${minute}分`,
    dailyAt: (time) => `毎日 ${time}`,
    weekdayAt: (day, time) => `毎週${day} ${time}`,
    weeklyOn: (day, time) => `毎週${day} ${time}`,
    inTimezone: (schedule, timezone) => `${schedule}（${timezone}）`,
    weekdayShort: {
      mon: "月曜",
      tue: "火曜",
      wed: "水曜",
      thu: "木曜",
      fri: "金曜",
      sat: "土曜",
      sun: "日曜",
    },
    weekday: {
      mon: "月曜日",
      tue: "火曜日",
      wed: "水曜日",
      thu: "木曜日",
      fri: "金曜日",
      sat: "土曜日",
      sun: "日曜日",
    },
  },
});

type AgentMessages = (typeof AGENT_MESSAGES)["en"];

/** The messages for code outside a component, such as a row's labels. */
export function agentMessages(): AgentMessages {
  return AGENT_MESSAGES[portalLanguage()];
}

type CapabilityChoice = {
  readonly value: string;
  readonly label: string;
};

type KnownCapability = keyof AgentMessages["capability"];
type KnownCue = keyof AgentMessages["cue"];

const CAPABILITY_VALUES: readonly KnownCapability[] = [
  "commerce.entity_plane.context",
  "commerce.action.propose",
];

const CUE_VALUES: readonly KnownCue[] = [
  "inventory_low_stock",
  "inventory_shortage",
];

/** The permissions that a new agent can request, in the person's language. */
export function agentCapabilities(): readonly CapabilityChoice[] {
  return CAPABILITY_VALUES.map(buildCapabilityChoice);
}

/** The signals that can start an agent, in the person's language. */
export function cueChoices(): readonly CapabilityChoice[] {
  const messages = agentMessages();
  return CUE_VALUES.map((value) => ({ value, label: messages.cue[value] }));
}

export function capabilityLabel(value: string): string {
  const labels: Readonly<Record<string, string>> = agentMessages().capability;
  return labels[value] ?? humanizeIdentifier(value);
}

function cueEventLabel(value: string): string {
  const labels: Readonly<Record<string, string>> = agentMessages().cue;
  return labels[value] ?? humanizeIdentifier(value);
}

export function buildCapabilityChoice(value: string): CapabilityChoice {
  return { value, label: capabilityLabel(value) };
}

/** A signal trigger as a phrase: "On low stock". */
export function cueTriggerLabel(binding: CueBinding): string {
  return agentMessages().onCue(cueEventLabel(binding.cueEventType));
}

/** A signal trigger with its source: "On low stock · from commerce". */
export function cueTriggerWithSource(binding: CueBinding): string {
  const messages = agentMessages();
  return `${cueTriggerLabel(binding)}${messages.fromSource(
    messages.cueSource[binding.cueSource] ??
      humanizeIdentifier(binding.cueSource),
  )}`;
}

/** A schedule with its timezone: "Daily at 06:30 (Asia/Tokyo)". */
export function scheduleTriggerLabel(binding: ScheduleBinding): string {
  const messages = agentMessages();
  switch (binding.spec.cadence) {
    case "hourly":
      return messages.hourlyAt(
        String(binding.spec.minuteOfHour).padStart(2, "0"),
      );
    case "daily":
      return messages.inTimezone(
        messages.dailyAt(binding.spec.timeOfDay),
        binding.spec.timezone,
      );
    case "weekly":
      return messages.inTimezone(
        messages.weekdayAt(
          messages.weekdayShort[binding.spec.weekday],
          binding.spec.timeOfDay,
        ),
        binding.spec.timezone,
      );
    default:
      return assertNever(binding.spec, "Unhandled agent console view");
  }
}

/** A schedule without its timezone: "Weekly on Monday at 07:00". */
export function scheduleSpecLabel(spec: ScheduleBinding["spec"]): string {
  const messages = agentMessages();
  switch (spec.cadence) {
    case "hourly":
      return messages.hourlyAt(String(spec.minuteOfHour).padStart(2, "0"));
    case "daily":
      return messages.dailyAt(spec.timeOfDay);
    case "weekly":
      return messages.weeklyOn(messages.weekday[spec.weekday], spec.timeOfDay);
    default:
      return assertNever(spec, "Unhandled agent console view");
  }
}

export function MutationFeedback(props: {
  readonly mutation: AgentOperationMutationState;
  readonly formKey: string;
}): React.ReactNode {
  const messages = useMessages(AGENT_MESSAGES);
  if (
    props.mutation.kind === "idle" ||
    props.mutation.formKey !== props.formKey
  )
    return null;
  switch (props.mutation.kind) {
    case "submitting":
      return (
        <Notice tone="neutral" announcement="polite">
          {messages.saving}
        </Notice>
      );
    case "succeeded":
      return (
        <Notice tone="success" announcement="polite">
          {props.mutation.message}
        </Notice>
      );
    case "failed":
      return (
        <RecoverableError message={props.mutation.message} action={null} />
      );
    default:
      return assertNever(props.mutation, "Unhandled agent console value");
  }
}

export function CapabilityChoices(props: {
  readonly name: "requestedCapabilities" | "grantedCapabilities";
  readonly capabilities: readonly CapabilityChoice[];
  readonly selected: readonly string[] | "all";
  readonly disabled: boolean;
}): React.ReactNode {
  const messages = useMessages(AGENT_MESSAGES);
  return (
    <fieldset className="permission-choices">
      <legend>{messages.permissions}</legend>
      {props.capabilities.length === 0 ? (
        <p>{messages.noPermissionsRequested}</p>
      ) : (
        <div>
          {props.capabilities.map(
            renderCapabilityChoice.bind(
              null,
              props.name,
              props.disabled,
              props.selected,
            ),
          )}
        </div>
      )}
    </fieldset>
  );
}

function renderCapabilityChoice(
  name: "requestedCapabilities" | "grantedCapabilities",
  disabled: boolean,
  selected: readonly string[] | "all",
  capability: CapabilityChoice,
): React.ReactNode {
  return (
    <label key={capability.value}>
      <input
        type="checkbox"
        name={name}
        value={capability.value}
        defaultChecked={
          selected === "all" || selected.includes(capability.value)
        }
        disabled={disabled}
      />
      <span>{capability.label}</span>
    </label>
  );
}

export function lifecycleChip(
  lifecycle: "active" | "archived" | "suspended" | "published",
): StatusChipStatus {
  const labels = agentMessages().lifecycle;
  switch (lifecycle) {
    case "active":
      return { kind: "success", label: labels.active };
    case "published":
      return { kind: "success", label: labels.published };
    case "suspended":
      return { kind: "warning", label: labels.suspended };
    case "archived":
      return { kind: "neutral", label: labels.archived };
    default:
      return assertNever(lifecycle, "Unhandled agent console value");
  }
}

/** One choice of a `Select`. */
export type ChoiceItem = Readonly<{ value: string; label: string }>;

export function renderChoiceItem(item: ChoiceItem): React.ReactNode {
  return (
    <Select.Item key={item.value} value={item.value}>
      {item.label}
    </Select.Item>
  );
}

/** The choice of an active operational area: the form field `areaId`. */
export function ActiveAreaField(props: {
  readonly areas: readonly OperationalArea[];
}): React.ReactNode {
  const messages = useMessages(AGENT_MESSAGES);
  const items = props.areas
    .filter((area) => area.lifecycle === "active")
    .map((area) => ({ value: area.areaId, label: area.name }));
  return (
    <label>
      <span>{messages.operationalArea}</span>
      <Select.Root
        name="areaId"
        required
        items={items}
        defaultValue={items[0]?.value ?? null}
      >
        <Select.Trigger>
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>{items.map(renderChoiceItem)}</Select.Popup>
      </Select.Root>
    </label>
  );
}
