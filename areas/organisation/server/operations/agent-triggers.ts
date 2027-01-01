import type { CueBinding } from "@kiji-kinetics/agent/data/agent-operations";
import {
  isTimeOfDay,
  scheduleTimeKey,
} from "@kiji-kinetics/agent/schedules/window";
import { shopHours } from "@kiji-kinetics/area-cafe-contract/server/shop-hours";
import type { ScheduleSpec, ScheduleWeekday } from "@kiji-kinetics/control-api";
import { longTextFacts } from "@kiji-kinetics/operations/draft-change";
import {
  defineOperation,
  refused,
  type OperationFact,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, orNull, RECORD_ID } from "@kiji-kinetics/operations/read";
import { assertNever } from "@kiji-kinetics/std";
import { Type } from "typebox";
import {
  AGENT_NAME,
  AGENT_REFUSALS,
  agentChange,
  AGENT_STEP,
  findPlace,
  isRefused,
  LABELS,
  named,
  OFF,
  ON,
  PAGE_VERSION,
  PLACE,
  watchedRecords,
  typedText,
  type AgentPlan,
  type StepContext,
} from "./agent-change";

const WEEKDAY_WORDS: Readonly<Record<ScheduleWeekday, Words>> = {
  mon: { en: "Monday", ja: "月曜日" },
  tue: { en: "Tuesday", ja: "火曜日" },
  wed: { en: "Wednesday", ja: "水曜日" },
  thu: { en: "Thursday", ja: "木曜日" },
  fri: { en: "Friday", ja: "金曜日" },
  sat: { en: "Saturday", ja: "土曜日" },
  sun: { en: "Sunday", ja: "日曜日" },
};

const TRIGGER_LABELS = {
  when: { en: "When", ja: "実行の時刻" },
  event: { en: "Event", ja: "きっかけ" },
  state: { en: "State", ja: "状態" },
  starts: { en: "Agent that it starts", ja: "開始するエージェント" },
} as const satisfies Readonly<Record<string, Words>>;

const TASK = Type.Optional(
  typedText(0, 20_000, {
    description:
      "What the agent does at each start. Leave it out to keep the task of now. An empty text removes it.",
  }),
);

const BEFORE = oneOf(["none", "on", "off", "other"]);

type TriggerBefore = "none" | "on" | "off" | "other";

const TRIGGER_STEP = {
  ...AGENT_STEP,
  level: 2,
  readBack: "agent_read",
} as const;

type Trigger = Readonly<{ enabled: boolean; instructionBody: string | null }>;

function changedTrigger(
  current: Trigger | null,
  input: Readonly<{ on: boolean; task?: string }>,
) {
  const before = current?.instructionBody ?? null;
  const task = input.task === undefined ? before : input.task.trim() || null;
  const state = (on: boolean) => (on ? ON : OFF);
  const was: TriggerBefore =
    current === null
      ? "none"
      : task !== before
        ? "other"
        : current.enabled
          ? "on"
          : "off";
  return {
    task,
    before: was,
    changed:
      current === null || current.enabled !== input.on || task !== before,
    facts: [
      {
        label: TRIGGER_LABELS.state,
        before: current === null ? null : state(current.enabled),
        after: state(input.on),
      },
      ...(task === before
        ? []
        : longTextFacts(LABELS.task, before, task ?? "")),
    ] satisfies readonly OperationFact[],
  };
}

function stepBack(before: TriggerBefore, on: boolean): boolean | null {
  switch (before) {
    case "none":
      return on ? false : null;
    case "on":
      return true;
    case "off":
      return false;
    case "other":
      return null;
    default:
      return assertNever(before);
  }
}

type ScheduleInput = Readonly<{
  agent: string;
  area?: string;
  every: "hour" | "day" | "week";
  weekday?: ScheduleWeekday;
  time: string;
  timeZone?: string;
  on: boolean;
  task?: string;
  version?: number;
}>;

type ScheduleSet = Readonly<{
  agentId: string;
  installationId: string;
  scheduleId: string;
  timeZone: string | null;
  on: boolean;
  before: TriggerBefore;
  changed: boolean;
}>;

const TIME_ZONE = Type.String({ pattern: "^[A-Za-z0-9_+/-]{1,64}$" });

async function timeZoneOf(
  { scope, now }: StepContext,
  given: string | undefined,
): Promise<string | null> {
  if (given !== undefined) return given;
  const hours = await shopHours
    .use()
    .readAt(scope.database, scope.organisationId, now);
  return hours?.timeZone ?? null;
}

function scheduleSpec(
  { every, weekday, time }: ScheduleInput,
  timezone: string | null,
): ScheduleSpec | null {
  if (every === "hour")
    return { cadence: "hourly", minuteOfHour: Number(time.slice(-2)) };
  if (timezone === null) return null;
  if (every === "day") return { cadence: "daily", timeOfDay: time, timezone };
  return weekday === undefined
    ? null
    : { cadence: "weekly", weekday, timeOfDay: time, timezone };
}

function scheduleWords(spec: ScheduleSpec): Words {
  switch (spec.cadence) {
    case "hourly":
      return {
        en: `Every hour, ${spec.minuteOfHour} minutes past`,
        ja: `毎時${spec.minuteOfHour}分`,
      };
    case "daily":
      return {
        en: `Every day at ${spec.timeOfDay} (${spec.timezone})`,
        ja: `毎日 ${spec.timeOfDay}（${spec.timezone}）`,
      };
    case "weekly": {
      const day = WEEKDAY_WORDS[spec.weekday];
      return {
        en: `Every ${day.en} at ${spec.timeOfDay} (${spec.timezone})`,
        ja: `毎週${day.ja} ${spec.timeOfDay}（${spec.timezone}）`,
      };
    }
    default:
      return assertNever(spec);
  }
}

const SCHEDULE_REFUSALS = {
  ...AGENT_REFUSALS,
  time_zone_missing: {
    status: 409,
    words: {
      en: "The shop has no opening hours, so its time zone is not known. Give the time zone. Nothing changed.",
      ja: "店舗の営業時間が未設定のため、タイムゾーンが分かりません。タイムゾーンを指定してください。変更していません。",
    },
    agent: "Give timeZone, such as Asia/Tokyo.",
  },
} as const;

export const agentScheduleSet = defineOperation({
  ...TRIGGER_STEP,
  refusals: SCHEDULE_REFUSALS,
  id: "agent_schedule.set",
  title: { en: "Set a schedule of an agent", ja: "エージェントの予定を設定" },
  description:
    "Start an agent at a fixed time: each hour, each day or each week. Give the agent, every, the time as HH:MM, the weekday for each week, and the task that it does. For each hour, only the minutes of the time count. The time is the time of the shop when timeZone is left out. A schedule at the same time is changed, not added: use on false to stop it, and on true to start it again. To move a schedule, turn the old time off and set the new one.",
  words: {
    en: "every morning, run the agent each day at seven, weekly report, stop the daily run, pause the schedule, remind the agent, automatic start",
    ja: "毎朝、毎日7時に動かす、毎週の報告、毎日の実行を止める、予定を止める、自動で始める、定期実行",
  },
  input: Type.Object(
    {
      agent: AGENT_NAME,
      area: PLACE,
      every: oneOf(["hour", "day", "week"]),
      weekday: Type.Optional(
        oneOf(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
      ),
      time: Type.String({ pattern: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$" }),
      timeZone: Type.Optional(TIME_ZONE),
      on: Type.Boolean(),
      task: TASK,
      version: PAGE_VERSION,
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      agentId: RECORD_ID,
      installationId: RECORD_ID,
      scheduleId: RECORD_ID,
      timeZone: orNull(TIME_ZONE),
      on: Type.Boolean(),
      before: BEFORE,
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  check: ({ every, weekday, time }) =>
    (every === "week") === (weekday !== undefined) && isTimeOfDay(time)
      ? null
      : "value_not_valid",
  subject: (_input, outcome) => ({
    type: "agent_schedule",
    id: outcome?.scheduleId ?? null,
  }),
  undo: {
    kind: "operation",
    id: "agent_schedule.set",
    input: (
      { every, weekday, time },
      { installationId, timeZone, before, on },
    ) => {
      const back = stepBack(before, on);
      return back === null
        ? null
        : {
            agent: installationId,
            every,
            ...(weekday === undefined ? {} : { weekday }),
            time,
            ...(timeZone === null ? {} : { timeZone }),
            on: back,
          };
    },
  },
  say: {
    en: ({ on, changed }) =>
      changed
        ? on
          ? "The schedule is on."
          : "The schedule is off."
        : "The schedule is like this already.",
    ja: ({ on, changed }) =>
      changed
        ? on
          ? "予定をオンにしました。"
          : "予定をオフにしました。"
        : "予定はすでにこの設定です。",
  },
  ...agentChange<ScheduleInput, ScheduleSet, keyof typeof SCHEDULE_REFUSALS>(
    async (shop, input, context) => {
      const place = findPlace(shop, input);
      if (isRefused(place)) return place;
      const { definition, installation, area } = place.row;
      const { installationId } = installation;
      const spec = scheduleSpec(
        input,
        input.every === "hour"
          ? null
          : await timeZoneOf(context, input.timeZone),
      );
      if (spec === null) return refused("time_zone_missing");
      const timeKey = scheduleTimeKey(spec);
      const current =
        shop.scheduleBindings.find(
          (one) =>
            one.installationId === installationId &&
            one.scheduleTimeKey === timeKey,
        ) ?? null;
      const { task, before, changed, ...trigger } = changedTrigger(
        current,
        input,
      );
      const facts = [
        named(LABELS.agent, definition.displayName),
        named(LABELS.area, area.name),
        {
          label: TRIGGER_LABELS.when,
          before: null,
          after: scheduleWords(spec),
        },
        ...trigger.facts,
      ];
      const outcome = (scheduleId: string): ScheduleSet => ({
        agentId: definition.agentDefinitionId,
        installationId,
        scheduleId,
        timeZone: spec.cadence === "hourly" ? null : spec.timezone,
        on: input.on,
        before,
        changed,
      });
      if (current !== null) {
        const { bindingId, revision } = current;
        if (!changed)
          return { kind: "unchanged", facts, outcome: outcome(bindingId) };
        if (input.version !== undefined && input.version !== revision)
          return refused("version_changed");
        return {
          kind: "change",
          command: {
            kind: "update_schedule_binding",
            bindingId,
            expectedRevision: revision,
            enabled: input.on,
            instructionBody: task,
          },
          facts,
          outcome: () => outcome(bindingId),
        };
      }
      const scopeIds = watchedRecords(shop, place.row);
      if (scopeIds.length === 0) return refused("area_has_no_records");
      return {
        kind: "change",
        command: {
          kind: "configure_schedule_binding",
          areaId: area.areaId,
          scopeIds,
          installationId,
          spec,
          enabled: input.on,
          instructionBody: task,
        },
        facts,
        outcome: ({ recordId }) => outcome(recordId),
      };
    },
  ),
});

const CUE_SOURCE = "commerce";

const EVENT_WORDS = {
  inventory_low_stock: { en: "Stock is low", ja: "在庫が少なくなったとき" },
  entity_plane_changed: {
    en: "A record of the area changes",
    ja: "エリアの記録が変わったとき",
  },
} as const satisfies Readonly<Record<string, Words>>;

type CueInput = Readonly<{
  agent: string;
  area?: string;
  event: keyof typeof EVENT_WORDS;
  on: boolean;
  task?: string;
  version?: number;
}>;

type CueSet = Readonly<{
  agentId: string;
  installationId: string;
  on: boolean;
  before: TriggerBefore;
  changed: boolean;
}>;

export const agentCueSet = defineOperation({
  ...TRIGGER_STEP,
  id: "agent_cue.set",
  title: {
    en: "Set the event that starts an agent",
    ja: "エージェントを始めるきっかけを設定",
  },
  description:
    "Start an agent when something happens in the shop: inventory_low_stock when the stock of a product is low, or entity_plane_changed when a record of its area changes. Give the agent, the event, and the task that it does. One event starts one agent: a new agent takes the place of the earlier one, and the card names both. Use on false to stop it.",
  words: {
    en: "when the stock is low let the agent order, wake the agent, trigger, signal, react to a change, stop the trigger",
    ja: "在庫が少なくなったら動かす、きっかけ、トリガー、シグナル、変更があったら知らせる、トリガーを止める",
  },
  input: Type.Object(
    {
      agent: AGENT_NAME,
      area: PLACE,
      event: oneOf(["inventory_low_stock", "entity_plane_changed"]),
      on: Type.Boolean(),
      task: TASK,
      version: PAGE_VERSION,
    },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      agentId: RECORD_ID,
      installationId: RECORD_ID,
      on: Type.Boolean(),
      before: BEFORE,
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  subject: (_input, outcome) => ({
    type: "agent",
    id: outcome?.agentId ?? null,
  }),
  undo: {
    kind: "operation",
    id: "agent_cue.set",
    input: ({ event }, { installationId, before, on }) => {
      const back = stepBack(before, on);
      return back === null ? null : { agent: installationId, event, on: back };
    },
  },
  say: {
    en: ({ on, changed }) =>
      changed
        ? on
          ? "The event starts the agent now."
          : "The event does not start the agent now."
        : "The event is like this already.",
    ja: ({ on, changed }) =>
      changed
        ? on
          ? "きっかけをオンにしました。"
          : "きっかけをオフにしました。"
        : "きっかけはすでにこの設定です。",
  },
  ...agentChange((shop, input: CueInput): AgentPlan<CueSet> => {
    const place = findPlace(shop, input);
    if (isRefused(place)) return place;
    const { definition, installation, area } = place.row;
    const { agentDefinitionId, displayName } = definition;
    const { installationId } = installation;
    const bound: CueBinding | undefined = shop.cueBindings.find(
      ({ cueSource, cueEventType }) =>
        cueSource === CUE_SOURCE && cueEventType === input.event,
    );
    const current = bound?.installationId === installationId ? bound : null;
    const { task, before, changed, ...trigger } = changedTrigger(
      current,
      input,
    );
    const earlier =
      bound === undefined || current !== null
        ? undefined
        : shop.installations.find(
            (one) => one.installationId === bound.installationId,
          );
    const earlierName = shop.definitions.find(
      (one) => one.agentDefinitionId === earlier?.agentDefinitionId,
    )?.displayName;
    const facts: readonly OperationFact[] = [
      {
        label: TRIGGER_LABELS.starts,
        before: earlierName ?? null,
        after: displayName,
        written: true,
      },
      named(LABELS.area, area.name),
      {
        label: TRIGGER_LABELS.event,
        before: null,
        after: EVENT_WORDS[input.event],
      },
      ...trigger.facts,
    ];
    const outcome = (now: Pick<CueSet, "before" | "changed">): CueSet => ({
      agentId: agentDefinitionId,
      installationId,
      on: input.on,
      ...now,
    });
    if (current !== null) {
      const { bindingId, revision } = current;
      if (!changed)
        return {
          kind: "unchanged",
          facts,
          outcome: outcome({ before, changed }),
        };
      if (input.version !== undefined && input.version !== revision)
        return refused("version_changed");
      return {
        kind: "change",
        command: {
          kind: "update_cue_binding",
          bindingId,
          expectedRevision: revision,
          enabled: input.on,
          instructionBody: task,
        },
        facts,
        outcome: () => outcome({ before, changed }),
      };
    }
    if (!input.on)
      return {
        kind: "unchanged",
        facts,
        outcome: outcome({ before: "off", changed: false }),
      };
    const scopeIds = watchedRecords(shop, place.row);
    if (scopeIds.length === 0) return refused("area_has_no_records");
    return {
      kind: "change",
      command: {
        kind: "configure_cue_binding",
        areaId: area.areaId,
        scopeIds,
        installationId,
        cueSource: CUE_SOURCE,
        cueEventType: input.event,
        enabled: true,
        instructionBody: task,
      },
      facts,
      outcome: () =>
        outcome({
          before: bound === undefined ? "none" : "other",
          changed: true,
        }),
    };
  }),
});
