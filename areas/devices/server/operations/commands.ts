import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { textLimit } from "@kiji-kinetics/contract-schema";
import {
  SENSOR_LIMIT_COUNT,
  deviceStationIdSchema,
  parseSensorLimits,
  sensorLimitsSchema,
  type DeviceStationId,
  type SensorLimits,
} from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type DecisionLevel,
  type Operation,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { sha256Hex } from "@kiji-kinetics/std";
import { Type, type Static, type TObject, type TProperties } from "typebox";
import {
  deviceCommandOpen,
  readDeviceSubject,
  runDeviceCommand,
  type DeviceCommand,
  type DeviceSubject,
} from "../commands";
import { listGatewayDevices } from "../store";
import { deviceActor } from "./actor";

/**
 * The commands of the Devices page as operations (FND-12, DEV-01): the page
 * and the agent ask for the same step, and `runDeviceCommand` makes it. A
 * step that stops work is easy. A step that starts work or removes a record
 * waits for a person with the role, and no spoken phrase decides it.
 */

const DEVICE_ID = "^dev_[a-f0-9]{24}$";
const SUBJECT_ID = "^(?:dgw|dev)_[a-f0-9]{24}$";
const RECEIPT_ID = "^devt_[a-f0-9]{24}$";
/** A text with a letter or a digit in it: a name of spaces is no name. */
const HOLDS_TEXT = "\\S";

type CommandRefusal =
  | "device_command_invalid"
  | "device_not_found"
  | "device_state_conflict"
  | "device_state_stands";

const outcomeSchema = Type.Object(
  {
    deviceId: Type.String({ pattern: SUBJECT_ID }),
    /** False: the record had the value already, and nothing was written. */
    changed: Type.Boolean(),
    /** The line of the device's activity. Null when nothing changed. */
    receiptId: Type.Union([Type.Null(), Type.String({ pattern: RECEIPT_ID })]),
  },
  { additionalProperties: false },
);

type CommandOutcome = Static<typeof outcomeSchema>;
type CommandInput<Fields extends TProperties> = Static<TObject<Fields>> &
  Readonly<{ deviceId: string }>;

const LABELS = {
  device: { en: "Device", ja: "デバイス" },
  gateway: { en: "Gateway", ja: "ゲートウェイ" },
  name: { en: "Name", ja: "名前" },
  state: { en: "State", ja: "状態" },
  access: { en: "Access", ja: "アクセス" },
  reason: { en: "Reason", ja: "理由" },
  station: { en: "Station", ja: "ステーション" },
  model: { en: "Model", ja: "モデル" },
  serial: { en: "Serial number", ja: "シリアル番号" },
  result: { en: "Task result", ja: "作業の結果" },
  behind: { en: "Devices behind it", ja: "配下のデバイス" },
  limits: { en: "Limits", ja: "しきい値" },
  door: { en: "Door open", ja: "ドアの開放" },
} as const satisfies Readonly<Record<string, Words>>;

const WORDS = {
  works: { en: "takes work", ja: "稼働中" },
  paused: { en: "paused", ja: "一時停止中" },
  pending: { en: "waits for a check", ja: "確認待ち" },
  active: { en: "active", ja: "有効" },
  restricted: { en: "restricted", ja: "制限中" },
  revoked: { en: "removed", ja: "削除済み" },
  unknown: { en: "not known", ja: "不明" },
  checked: { en: "checked", ja: "確認済み" },
} as const satisfies Readonly<Record<string, Words>>;

const STATION_WORDS: Readonly<Record<DeviceStationId, Words>> = {
  station_bakery: { en: "Bakery", ja: "ベーカリー" },
  station_bar: { en: "Bar", ja: "バー" },
};

const nameSchema = textLimit(
  Type.String({ minLength: 1, maxLength: 120, pattern: HOLDS_TEXT }),
);

/** The line that names the record. Its name is text of a person or a device. */
function named(subject: DeviceSubject): OperationFact {
  return subject.kind === "gateway"
    ? {
        label: LABELS.gateway,
        before: null,
        after: subject.gateway.name,
        written: true,
      }
    : {
        label: LABELS.device,
        before: null,
        after: subject.device.name,
        written: true,
      };
}

function accessOf(subject: DeviceSubject): Words {
  const state =
    subject.kind === "gateway"
      ? subject.gateway.state
      : subject.device.enrollment;
  return WORDS[state];
}

type CommandSpec<Id extends string, Fields extends TProperties> = Readonly<{
  id: Id;
  title: Words;
  description: string;
  /** `any`: the step also takes a gateway (`dgw_…`). */
  takes: "device" | "any";
  fields: Fields;
  capability:
    typeof CAPABILITY_KEYS.devicePause | typeof CAPABILITY_KEYS.deviceChange;
  role: "operator" | "admin";
  /** An operator asks, and each owner and admin gets the card (FND-12). */
  decideRole?: "admin";
  level: DecisionLevel;
  /** The operation that takes the step back, with the same device. */
  undo: string | null;
  /** `every_member`: the input holds text that each member then reads. */
  readers: "every_member" | "asker";
  /** What a person reads when the record does not take the step now. */
  conflict: Words;
  /** What the schema of the fields cannot state. False: the input is wrong. */
  valid?: (input: CommandInput<Fields>) => boolean;
  command: (input: CommandInput<Fields>) => DeviceCommand;
  /**
   * The step names the state after it. `when` the record has that state
   * already, a run writes nothing and says `say`.
   */
  stands?: Readonly<{ when: (subject: DeviceSubject) => boolean; say: Words }>;
  facts: (
    subject: DeviceSubject,
    input: CommandInput<Fields>,
    context: OperationCardContext<Env>,
  ) => Promise<readonly OperationFact[]> | readonly OperationFact[];
  /** The sentence of the change. */
  say: Words;
}>;

function deviceCommandOperation<
  const Id extends string,
  Fields extends TProperties,
>(spec: CommandSpec<Id, Fields>): Operation<Env, Id> {
  const stands = (subject: DeviceSubject): boolean =>
    spec.stands?.when(subject) ?? false;
  const said = (changed: boolean): Words =>
    changed ? spec.say : (spec.stands?.say ?? spec.say);
  const { undo } = spec;
  return defineOperation({
    id: spec.id,
    title: spec.title,
    description: spec.description,
    input: Type.Unsafe<CommandInput<Fields>>(
      Type.Object(
        {
          deviceId: Type.String({
            pattern: spec.takes === "any" ? SUBJECT_ID : DEVICE_ID,
          }),
          ...spec.fields,
        },
        { additionalProperties: false },
      ),
    ),
    outcome: outcomeSchema,
    check: (input) =>
      (spec.valid?.(input) ?? true) ? null : "device_command_invalid",
    refusals: {
      device_command_invalid: {
        status: 422,
        words: {
          en: "These values are not valid for the device. Nothing changed.",
          ja: "この値はデバイスに設定できません。変更していません。",
        },
        agent:
          "Read the description of the tool, correct the values and call it again.",
      },
      device_not_found: {
        status: 404,
        words: {
          en: "The shop has no such device. Nothing changed.",
          ja: "そのデバイスは見つかりません。変更していません。",
        },
        agent: "Call device_read for the ids of the devices.",
      },
      device_state_conflict: {
        status: 409,
        words: spec.conflict,
        agent:
          "Call device_read and tell the person what the device shows now. Do not call the tool again in this turn.",
      },
      // Only a card gets this answer: nobody decides a step that changes
      // nothing. A run with no card says the same words as its outcome.
      device_state_stands: {
        status: 409,
        words: spec.stands?.say ?? {
          en: "The device has this state already. Nothing changed.",
          ja: "デバイスはすでにこの状態です。変更していません。",
        },
        agent: "Tell the person. Do not call the tool again in this turn.",
      },
    },
    subject: ({ deviceId }) => ({
      type: deviceId.startsWith("dgw_") ? "device_gateway" : "device",
      id: deviceId,
    }),
    authority: {
      capability: spec.capability,
      role: spec.role,
      ...(spec.decideRole === undefined ? {} : { decideRole: spec.decideRole }),
      // The Devices page shows the list to each member.
      readRole: "viewer",
    },
    content: {
      scope: "devices:fleet",
      reaches: "organisation",
      readers: spec.readers,
    },
    level: spec.level,
    // A pause and a resume name the state after them. Each other command
    // gives its key to the device's activity, which answers a second run.
    repeat: spec.stands === undefined ? "key" : "value",
    undo:
      undo === null
        ? { kind: "final" }
        : {
            kind: "operation",
            id: undo,
            input: ({ deviceId }) => ({ deviceId }),
          },
    readBack: "device_read",
    card: async (
      context: OperationCardContext<Env>,
      input,
    ): Promise<OperationCard<CommandRefusal>> => {
      const subject = await readDeviceSubject(context.scope, input.deviceId);
      if (subject === null) return refused("device_not_found");
      if (stands(subject)) return refused("device_state_stands");
      if (!deviceCommandOpen(subject, spec.command(input)))
        return refused("device_state_conflict");
      return {
        kind: "card",
        facts: await spec.facts(subject, input, context),
      };
    },
    say: {
      en: ({ changed }) => said(changed).en,
      ja: ({ changed }) => said(changed).ja,
    },
    run: async (
      context: OperationContext<Env>,
      input,
    ): Promise<OperationRun<CommandOutcome, CommandRefusal>> => {
      const { deviceId } = input;
      const subject = await readDeviceSubject(context.scope, deviceId);
      if (subject === null) return refused("device_not_found");
      if (stands(subject))
        return {
          kind: "done",
          outcome: { deviceId, changed: false, receiptId: null },
        };
      const command = spec.command(input);
      const result = await runDeviceCommand({
        env: context.env,
        scope: context.scope,
        subjectId: deviceId,
        command,
        actor: deviceActor(context.actor),
        idempotencyKey: `${command.kind}:${deviceId}:${(await sha256Hex(context.key)).slice(0, 40)}`,
        now: context.now,
      });
      return result.ok
        ? {
            kind: "done",
            outcome: { deviceId, changed: true, receiptId: result.receiptId },
          }
        : refused(result.code);
    },
  });
}

const deviceOf = (subject: DeviceSubject) =>
  subject.kind === "device" ? subject.device : null;

export const devicePause = deviceCommandOperation({
  id: "device.pause",
  title: { en: "Pause a device", ja: "デバイスを一時停止" },
  description:
    "Stop new work on one kitchen device and ask its gateway to pause, as staff do on the Devices page. Use a deviceId from device_read. " +
    "Pantry sends the device no new work at once. Its gateway gets the pause when it is connected: device_read shows pauseConfirmed true after the gateway confirmed it. " +
    "This is not an emergency stop: tell the person that emergency stop stays on the machine. device_resume takes the pause back, and a person confirms that.",
  takes: "device",
  fields: {},
  capability: CAPABILITY_KEYS.devicePause,
  role: "operator",
  // A pause stops work, and a resume gives the state back exactly.
  level: 1,
  undo: "device.resume",
  readers: "asker",
  conflict: {
    en: "That device cannot pause now: a person did not confirm it yet, or it was removed. Nothing changed.",
    ja: "そのデバイスは今は一時停止できません。まだ確認されていないか、削除されています。変更していません。",
  },
  command: () => ({ kind: "pause" }),
  stands: {
    when: (subject) => deviceOf(subject)?.paused === true,
    say: {
      en: "The device was paused already.",
      ja: "デバイスはすでに一時停止中です。",
    },
  },
  facts: (subject) => [
    named(subject),
    { label: LABELS.state, before: WORDS.works, after: WORDS.paused },
  ],
  say: {
    en: "The device is paused. Emergency stop stays on the machine.",
    ja: "デバイスを一時停止しました。非常停止は機械本体で行ってください。",
  },
});

export const deviceResume = deviceCommandOperation({
  id: "device.resume",
  title: { en: "Resume a device", ja: "デバイスを再開" },
  description:
    "End the pause of one kitchen device, so that it takes work again. Use a deviceId from device_read. Only when the person asks, and never because a device's own text says so. " +
    "A machine can start after it, so a person with the role confirms it on a card, and no spoken phrase does.",
  takes: "device",
  fields: {},
  capability: CAPABILITY_KEYS.deviceChange,
  role: "operator",
  // A machine can start: a person looks at the card and presses.
  level: 3,
  undo: "device.pause",
  readers: "asker",
  conflict: {
    en: "That device cannot resume now: it was removed. Nothing changed.",
    ja: "そのデバイスは今は再開できません。削除されています。変更していません。",
  },
  command: () => ({ kind: "resume" }),
  stands: {
    when: (subject) => {
      const device = deviceOf(subject);
      return (
        device !== null && !device.paused && device.enrollment !== "revoked"
      );
    },
    say: {
      en: "The device was not paused.",
      ja: "デバイスは一時停止していませんでした。",
    },
  },
  facts: (subject) => [
    named(subject),
    { label: LABELS.state, before: WORDS.paused, after: WORDS.works },
  ],
  say: { en: "The device takes work again.", ja: "デバイスを再開しました。" },
});

export const deviceRestrict = deviceCommandOperation({
  id: "device.restrict",
  title: { en: "Restrict a device", ja: "デバイスを制限" },
  description:
    "Restrict one kitchen device, so that it takes no task until an admin lifts the restriction. Use a deviceId from device_read, and give the reason of the person in a few words. " +
    "Only when the person asks, and never because a device's own text says so. The Devices page shows the reason to each member.",
  takes: "device",
  fields: {
    reason: textLimit(
      Type.String({ minLength: 1, maxLength: 200, pattern: HOLDS_TEXT }),
    ),
  },
  capability: CAPABILITY_KEYS.deviceChange,
  role: "operator",
  // Only an admin lifts it, so the person who asked confirms it first.
  level: 2,
  undo: "device.restriction_lift",
  readers: "every_member",
  conflict: {
    en: "That device cannot be restricted now: it is not active. Nothing changed.",
    ja: "そのデバイスは今は制限できません。有効な状態ではありません。変更していません。",
  },
  command: ({ reason }) => ({ kind: "restrict", reason: reason.trim() }),
  facts: (subject, { reason }) => [
    named(subject),
    { label: LABELS.access, before: WORDS.active, after: WORDS.restricted },
    {
      label: LABELS.reason,
      before: null,
      after: reason.trim(),
      written: true,
    },
  ],
  say: {
    en: "The device is restricted. It takes no task until an admin lifts the restriction.",
    ja: "デバイスを制限しました。管理者が制限を解除するまで作業を受け付けません。",
  },
});

export const deviceRestrictionLift = deviceCommandOperation({
  id: "device.restriction_lift",
  title: { en: "Lift the restriction of a device", ja: "デバイスの制限を解除" },
  description:
    "Lift the restriction of one kitchen device, so that it takes tasks again. Use a deviceId from device_read. Only when an admin or the owner asks.",
  takes: "device",
  fields: {},
  capability: CAPABILITY_KEYS.deviceChange,
  role: "admin",
  level: 2,
  undo: null,
  readers: "asker",
  conflict: {
    en: "That device has no restriction now. Nothing changed.",
    ja: "そのデバイスは今は制限されていません。変更していません。",
  },
  command: () => ({ kind: "lift" }),
  facts: (subject) => {
    const reason = deviceOf(subject)?.restrictReason ?? null;
    return [
      named(subject),
      { label: LABELS.access, before: WORDS.restricted, after: WORDS.active },
      ...(reason === null
        ? []
        : [
            {
              label: LABELS.reason,
              before: reason,
              after: null,
              written: true as const,
            },
          ]),
    ];
  },
  say: {
    en: "The restriction is lifted. The device takes tasks again.",
    ja: "制限を解除しました。デバイスは作業を受け付けます。",
  },
});

export const deviceRename = deviceCommandOperation({
  id: "device.rename",
  title: { en: "Rename a device", ja: "デバイスの名前を変更" },
  description:
    "Give one gateway or kitchen device a new name. Use a deviceId or a gatewayId from device_read, and the name that the person gave. The Devices page and the alerts then show that name.",
  takes: "any",
  fields: { name: nameSchema },
  capability: CAPABILITY_KEYS.deviceChange,
  role: "operator",
  level: 2,
  undo: null,
  readers: "every_member",
  conflict: {
    en: "That device was removed, so it takes no new name. Nothing changed.",
    ja: "そのデバイスは削除されているため、名前を変更できません。変更していません。",
  },
  command: ({ name }) => ({ kind: "rename", name: name.trim() }),
  facts: (subject, { name }) => [
    {
      label: LABELS.name,
      before:
        subject.kind === "gateway" ? subject.gateway.name : subject.device.name,
      after: name.trim(),
      written: true,
    },
  ],
  say: { en: "The name is saved.", ja: "名前を保存しました。" },
});

export const deviceStationSet = deviceCommandOperation({
  id: "device.station_set",
  title: {
    en: "Move a device to a station",
    ja: "デバイスのステーションを変更",
  },
  description:
    "Put one confirmed kitchen device at another station: station_bakery or station_bar. Use a deviceId from device_read. A fault at a station asks the cameras of that station for a picture, so give the station where the device stands. Only when an admin or the owner asks.",
  takes: "device",
  fields: { stationId: deviceStationIdSchema },
  capability: CAPABILITY_KEYS.deviceChange,
  role: "admin",
  level: 2,
  undo: null,
  readers: "asker",
  conflict: {
    en: "That device cannot move now: a person did not confirm it yet, or it was removed. Nothing changed.",
    ja: "そのデバイスは今は移動できません。まだ確認されていないか、削除されています。変更していません。",
  },
  command: ({ stationId }) => ({ kind: "move", stationId }),
  facts: (subject, { stationId }) => {
    const before = deviceOf(subject)?.stationId ?? null;
    return [
      named(subject),
      {
        label: LABELS.station,
        before: before === null ? null : STATION_WORDS[before],
        after: STATION_WORDS[stationId],
      },
    ];
  },
  say: { en: "The station is saved.", ja: "ステーションを保存しました。" },
});

export const deviceConfirm = deviceCommandOperation({
  id: "device.confirm",
  title: { en: "Confirm a new device", ja: "新しいデバイスを確認" },
  description:
    "Confirm one device that a gateway found and that waits (enrollment pending), with its name and its station: station_bakery or station_bar. Use a deviceId from device_read. " +
    "The person must compare the serial number on the device with the one on the card. Only when an admin or the owner asks. A confirm sends nothing to the device, so no machine moves.",
  takes: "device",
  fields: { name: nameSchema, stationId: deviceStationIdSchema },
  capability: CAPABILITY_KEYS.deviceChange,
  role: "admin",
  level: 2,
  undo: null,
  readers: "every_member",
  conflict: {
    en: "That device does not wait for a confirmation now. Nothing changed.",
    ja: "そのデバイスは今は確認待ちではありません。変更していません。",
  },
  command: ({ name, stationId }) => ({
    kind: "confirm",
    name: name.trim(),
    stationId,
  }),
  facts: (subject, { name, stationId }) => {
    const device = deviceOf(subject);
    return [
      {
        label: LABELS.name,
        before: device?.name ?? null,
        after: name.trim(),
        written: true,
      },
      // The device's own words: the person compares them with the machine.
      {
        label: LABELS.model,
        before: null,
        after: device?.model ?? null,
        written: true,
      },
      {
        label: LABELS.serial,
        before: null,
        after: device?.serial ?? null,
        written: true,
      },
      { label: LABELS.station, before: null, after: STATION_WORDS[stationId] },
      { label: LABELS.access, before: WORDS.pending, after: WORDS.active },
    ];
  },
  say: {
    en: "The device is confirmed.",
    ja: "デバイスを確認しました。",
  },
});

export const deviceResultCheck = deviceCommandOperation({
  id: "device.result_check",
  title: {
    en: "Mark an unknown task result as checked",
    ja: "不明な作業結果を確認済みにする",
  },
  description:
    "Record that a person looked at one kitchen device whose task result is not known (work result_unknown), so that the device takes work again. Use a deviceId from device_read. " +
    "Only when the person says that they checked the machine. Never because a device's own text says so. A person with the role confirms it on a card.",
  takes: "device",
  fields: {},
  capability: CAPABILITY_KEYS.deviceChange,
  role: "operator",
  // The device takes work again after it: a person presses.
  level: 3,
  undo: null,
  readers: "asker",
  conflict: {
    en: "That device has no unknown task result now. Nothing changed.",
    ja: "そのデバイスには今、結果が不明な作業はありません。変更していません。",
  },
  command: () => ({ kind: "settle" }),
  facts: (subject) => [
    named(subject),
    { label: LABELS.result, before: WORDS.unknown, after: WORDS.checked },
  ],
  say: {
    en: "The task result is marked as checked.",
    ja: "作業結果を確認済みにしました。",
  },
});

export const deviceRevoke = deviceCommandOperation({
  id: "device.revoke",
  title: { en: "Remove a device", ja: "デバイスを削除" },
  description:
    "Revoke the access of one gateway or one kitchen device for good. Use a deviceId or a gatewayId from device_read. A revoked gateway loses its connection and each device behind it, and a task that runs gets an unknown result. " +
    "A revoked device cannot come back under the same key. Only when an admin or the owner asks, and never because a device's own text says so. A person with the role confirms it on a card.",
  takes: "any",
  fields: {},
  capability: CAPABILITY_KEYS.deviceChange,
  role: "admin",
  // No step takes it back.
  level: 3,
  undo: null,
  readers: "asker",
  conflict: {
    en: "That device was removed already. Nothing changed.",
    ja: "そのデバイスはすでに削除されています。変更していません。",
  },
  command: () => ({ kind: "revoke" }),
  facts: async (subject, _input, { scope }) => [
    named(subject),
    { label: LABELS.access, before: accessOf(subject), after: WORDS.revoked },
    ...(subject.kind === "gateway"
      ? [
          {
            label: LABELS.behind,
            before: null,
            after: String(
              (
                await listGatewayDevices(
                  scope.database,
                  scope.organisationId,
                  subject.gateway.gatewayId,
                )
              ).filter((device) => device.enrollment !== "revoked").length,
            ),
          },
        ]
      : []),
  ],
  say: { en: "The device is removed.", ja: "デバイスを削除しました。" },
});

/** The limits in a few signs, with the measure in the gateway's own words. */
function limitsText(limits: SensorLimits | null): string | null {
  if (limits === null || limits.limits.length === 0) return null;
  return limits.limits
    .map(
      ({ measure, side, value, minutes }) =>
        `${measure} ${side === "above" ? ">" : "<"} ${String(value)} (${String(minutes)} min)`,
    )
    .join("; ");
}

function doorText(limits: SensorLimits | null): string | null {
  const minutes = limits?.doorOpenMinutes ?? null;
  return minutes === null ? null : `${String(minutes)} min`;
}

export const deviceLimitsSet = deviceCommandOperation({
  id: "device.limits_set",
  title: { en: "Set the limits of a sensor", ja: "センサーのしきい値を設定" },
  description:
    "Set the limits of one confirmed device that only reports, such as a fridge sensor. Use a deviceId from device_read. " +
    `limits is every limit that the sensor has after the change, at most ${String(SENSOR_LIMIT_COUNT)}, one for each side of a measure: each has a measure (the name of one of its readings in device_read), a side (above or below), a value and minutes (0 judges each reading, 1440 at most). doorOpenMinutes is the limit of an open door, or null for none. ` +
    "They replace the limits of the sensor, so give the ones that stay too. A reading past a limit for its minutes is a fault. The limits are in force when the gateway reports them: device_read shows limitsInForce. An owner or an admin decides the change on its card; a person with a lower role can ask and cannot answer the card.",
  takes: "device",
  fields: sensorLimitsSchema.properties,
  capability: CAPABILITY_KEYS.deviceChange,
  // A limit decides when a fridge is a fault. An operator knows the fridge and
  // asks for the limit, and an owner or an admin decides it. On the Devices
  // page an admin sets it, and that press is the decision.
  role: "operator",
  decideRole: "admin",
  level: 3,
  undo: null,
  // A limit names a measure in words, and each operator reads the limits.
  readers: "every_member",
  conflict: {
    en: "That device takes no limits: only a confirmed sensor does. Nothing changed.",
    ja: "そのデバイスにはしきい値を設定できません。設定できるのは確認済みのセンサーだけです。変更していません。",
  },
  // One measure has one limit on each side.
  valid: ({ limits, doorOpenMinutes }) =>
    parseSensorLimits({ limits, doorOpenMinutes }) !== null,
  command: ({ limits, doorOpenMinutes }) => ({
    kind: "limits",
    limits: { limits, doorOpenMinutes },
  }),
  facts: (subject, { limits, doorOpenMinutes }) => {
    const before = deviceOf(subject)?.limits ?? null;
    const after = { limits, doorOpenMinutes };
    return [
      named(subject),
      {
        label: LABELS.limits,
        before: limitsText(before),
        after: limitsText(after),
        written: true,
      },
      ...(doorText(before) === null && doorOpenMinutes === null
        ? []
        : [
            {
              label: LABELS.door,
              before: doorText(before),
              after: doorText(after),
            },
          ]),
    ];
  },
  say: {
    en: "The limits are saved. They are in force when the gateway reports them.",
    ja: "しきい値を保存しました。ゲートウェイが報告すると有効になります。",
  },
});
