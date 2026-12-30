import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import {
  shopOpenState,
  type DeviceAlertSetting,
  type DeviceConnection,
  type ShopHours,
} from "@kiji-kinetics/control-api";

import { deliverOperationsCard } from "@kiji-kinetics/actor-runtime/actors/operations-channel";
import {
  readOperationsDestination,
  type OperationsDestination,
} from "@kiji-kinetics/tenancy/data/operations-destination";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { shopHours } from "@kiji-kinetics/area-cafe-contract/server/shop-hours";
import {
  wakeWatches,
  type WatchedEvent,
} from "@kiji-kinetics/operations/event-watch";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import {
  endedWords,
  faultWords,
  lastedWords,
  startedWords,
  watchAlertOf,
  type CardClock,
  type WatchAlert,
} from "./alert-words";
import {
  deviceAlertNoticeDeliveryId,
  deviceAlertPastDeliveryId,
  deviceAlertUpdateDeliveryId,
} from "./contract/alert-delivery";
import {
  hasAssignedTask,
  listGatewayDevices,
  readDeviceAlertSetting,
  takesTasks,
  type DeviceRecord,
  type GatewayRecord,
  type HealthTimeline,
} from "./store";

export const DEVICE_ALERT_KINDS = [
  "gateway_offline",
  "task_connection_lost",
  "task_device_fault",
  "task_result_unknown",
  "device_fault",
  "device_warning",
] as const;
type DeviceAlertKind = (typeof DEVICE_ALERT_KINDS)[number];

export const DEFAULT_OFFLINE_DELAY_MINUTES = 5;
export const WARNING_DELAY_MS = 5 * 60_000;
const DELIVERY_RETRY_MS = 60_000;
const LATE_MS = 60_000;
const DELIVERY_BATCH = 50;

function randomAlertId(): string {
  return `dalert_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

export type DeviceAlertTimes = Readonly<{
  setting: DeviceAlertSetting | null;
  hours: ShopHours | null;
}>;

export const NO_ALERT_TIMES: DeviceAlertTimes = { setting: null, hours: null };

export async function readDeviceAlertTimes(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  now: number,
): Promise<DeviceAlertTimes> {
  return {
    setting: await readDeviceAlertSetting(db, organisationId),
    hours: await shopHours.use().readAt(db, organisationId, now),
  };
}

export function isWithinShopHours(
  times: DeviceAlertTimes,
  now: number,
): boolean {
  return times.hours === null || shopOpenState(times.hours, now).open;
}

export function offlineDelayMs(times: DeviceAlertTimes): number {
  return (
    (times.setting?.offlineDelayMinutes ?? DEFAULT_OFFLINE_DELAY_MINUTES) *
    60_000
  );
}

type DeviceAlert = Readonly<{
  alertId: string;
  subjectId: string;
  kind: DeviceAlertKind;
  text: string;
  openedAt: number;
  closed: Readonly<{ at: number; text: string | null }> | null;
}>;

export async function listDeviceAlerts(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: Readonly<{
    subjectId: string | null;
    start: number;
    end: number;
    limit: number;
  }>,
): Promise<readonly DeviceAlert[]> {
  const rows = await db
    .prepare(
      `SELECT alert_id, subject_id, kind, text, closed_text, opened_at,
              closed_at
         FROM device_alert
        WHERE organisation_id = ?1 AND (?2 IS NULL OR subject_id = ?2)
          AND opened_at < ?3 AND (closed_at IS NULL OR closed_at >= ?4)
        ORDER BY opened_at DESC, alert_id DESC LIMIT ?5`,
    )
    .bind(organisationId, input.subjectId, input.end, input.start, input.limit)
    .all<
      Pick<
        AlertRow,
        "alert_id" | "kind" | "text" | "closed_text" | "opened_at" | "closed_at"
      > &
        Readonly<{ subject_id: string }>
    >();
  return rows.results.map((row) => ({
    alertId: row.alert_id,
    subjectId: row.subject_id,
    kind: row.kind,
    text: row.text,
    openedAt: row.opened_at,
    closed:
      row.closed_at === null
        ? null
        : { at: row.closed_at, text: row.closed_text },
  }));
}

function openAlertStatement(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    subjectId: string;
    kind: DeviceAlertKind;
    text: string;
    closedText: string;
    now: number;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO device_alert (
         alert_id, organisation_id, subject_id, kind, text, closed_text,
         opened_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (organisation_id, subject_id, kind)
         WHERE closed_at IS NULL DO NOTHING`,
    )
    .bind(
      randomAlertId(),
      input.organisationId,
      input.subjectId,
      input.kind,
      input.text,
      input.closedText,
      input.now,
    );
}

async function openAlert(
  db: OrganisationDatabase,
  input: Parameters<typeof openAlertStatement>[1],
): Promise<void> {
  await openAlertStatement(db, input).run();
}

function closeAlertStatement(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    subjectId: string;
    kind: DeviceAlertKind;
    closedText?: string;
    untold?: "drop";
    now: number;
  }>,
): D1PreparedStatement {
  const drop =
    input.untold === "drop"
      ? `, notice_delivered_at = COALESCE(notice_delivered_at, ?1),
           update_delivered_at = CASE WHEN notice_delivered_at IS NULL
             THEN ?1 ELSE update_delivered_at END`
      : "";
  return db
    .prepare(
      `UPDATE device_alert
          SET closed_at = ?1, closed_text = COALESCE(?2, closed_text)${drop}
        WHERE organisation_id = ?3 AND subject_id = ?4 AND kind = ?5
          AND closed_at IS NULL`,
    )
    .bind(
      input.now,
      input.closedText ?? null,
      input.organisationId,
      input.subjectId,
      input.kind,
    );
}

async function closeAlert(
  db: OrganisationDatabase,
  input: Parameters<typeof closeAlertStatement>[1],
): Promise<void> {
  await closeAlertStatement(db, input).run();
}

export async function syncGatewayAlerts(
  env: Env,
  scope: OrganisationExecutionScope,
  gateway: GatewayRecord,
  connection: DeviceConnection,
  now: number,
): Promise<void> {
  const db = scope.database;
  const organisationId = scope.organisationId;
  if (connection.state === "connected") {
    for (const kind of ["task_connection_lost", "gateway_offline"] as const)
      await closeAlert(db, {
        organisationId,
        subjectId: gateway.gatewayId,
        kind,
        now,
      });
  } else if (connection.state === "quiet" || connection.state === "offline") {
    const devices = await listGatewayDevices(
      db,
      organisationId,
      gateway.gatewayId,
    );
    const tasks = devices.filter(hasAssignedTask);
    if (tasks.length > 0)
      await openAlert(db, {
        organisationId,
        subjectId: gateway.gatewayId,
        kind: "task_connection_lost",
        text: `Kiji Pantry cannot hear ${gateway.name}, and ${taskCountText(tasks.length)} on it. New work on it has stopped. Check the machines in the shop.`,
        closedText: `${gateway.name} is connected again. Check the task result in the run.`,
        now,
      });
    const times = await readDeviceAlertTimes(db, organisationId, now);
    if (
      connection.state === "offline" &&
      isWithinShopHours(times, now) &&
      now - connection.lastHeardAt >= offlineDelayMs(times)
    )
      await openAlert(db, {
        organisationId,
        subjectId: gateway.gatewayId,
        kind: "gateway_offline",
        text: `${gateway.name} is offline. Its devices take no new work. Check its power and network.`,
        closedText: `${gateway.name} is connected again.`,
        now,
      });
  }
  await deliverDeviceAlerts(env, scope, now);
}

function taskCountText(count: number): string {
  return count === 1 ? "1 device has a task" : `${count} devices have tasks`;
}

export async function syncDeviceHealthAlerts(
  env: Env,
  scope: OrganisationExecutionScope,
  timelines: readonly HealthTimeline[],
  now: number,
): Promise<number | null> {
  const { database: db, organisationId } = scope;
  let read: Promise<CardClock> | undefined;
  const clock: ShopClock = {
    now,
    read: () =>
      (read ??= shopHours
        .use()
        .readAt(db, organisationId, now)
        .then((hours) => ({ timeZone: hours?.timeZone ?? null, now }))),
  };
  const statements: D1PreparedStatement[] = [];
  for (const timeline of timelines)
    statements.push(
      ...(takesTasks(timeline.before)
        ? taskAlertStatements(db, organisationId, timeline)
        : await watchAlertStatements(db, organisationId, timeline, clock)),
    );
  if (statements.length > 0) await db.batch(statements);
  return deliverDeviceAlerts(env, scope, now);
}

function taskAlertStatements(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  timeline: HealthTimeline,
): readonly D1PreparedStatement[] {
  return timeline.changes.flatMap(({ device, at }) => {
    const incident = {
      organisationId,
      subjectId: device.deviceId,
      kind: "task_device_fault",
      now: at,
    } as const;
    if (device.health !== "fault") return [closeAlertStatement(db, incident)];
    if (!hasAssignedTask(device)) return [];
    return [
      openAlertStatement(db, {
        ...incident,
        text: `${device.name} reports a fault${faultWords(device.faultCode)} during a task. New work on it has stopped. Check the machine in the shop.`,
        closedText: `${device.name} no longer reports a fault.`,
      }),
    ];
  });
}

const WATCH_ALERT_LEVEL: Readonly<Record<WatchAlert["kind"], number>> = {
  device_warning: 1,
  device_fault: 2,
};

function healthLevel(device: DeviceRecord): number {
  if (device.health === "fault") return WATCH_ALERT_LEVEL.device_fault;
  return device.health === "warning" ? WATCH_ALERT_LEVEL.device_warning : 0;
}

type ShopClock = Readonly<{ now: number; read: () => Promise<CardClock> }>;

type OpenWatchAlert = Readonly<{
  kind: WatchAlert["kind"];
  text: string;
  openedAt: number;
  told: boolean;
}>;

async function watchAlertStatements(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  timeline: HealthTimeline,
  clock: ShopClock,
): Promise<readonly D1PreparedStatement[]> {
  const subjectId = timeline.before.deviceId;
  const rows = await db
    .prepare(
      `SELECT kind, text, opened_at, notice_delivered_at FROM device_alert
        WHERE organisation_id = ? AND subject_id = ?
          AND kind IN ('device_fault', 'device_warning')
          AND closed_at IS NULL`,
    )
    .bind(organisationId, subjectId)
    .all<{
      kind: WatchAlert["kind"];
      text: string;
      opened_at: number;
      notice_delivered_at: number | null;
    }>();
  let open: readonly OpenWatchAlert[] = rows.results.map((row) => ({
    kind: row.kind,
    text: row.text,
    openedAt: row.opened_at,
    told: row.notice_delivered_at !== null,
  }));
  const statements: D1PreparedStatement[] = [];
  let previous = timeline.before;
  for (const { device, at } of timeline.changes) {
    const wanted = watchAlertOf(device);
    const stands = open.filter(
      (alert) =>
        alert.kind === wanted?.kind && alert.text.startsWith(wanted.text),
    );
    for (const alert of open) {
      if (stands.includes(alert)) continue;
      const closedAt = Math.max(at, alert.openedAt);
      statements.push(
        closeAlertStatement(db, {
          organisationId,
          subjectId,
          kind: alert.kind,
          closedText: await watchClosedText(
            { alert, closedAt, previous, device },
            clock,
          ),
          now: closedAt,
        }),
      );
    }
    open = stands;
    if (wanted !== null && stands.length === 0) {
      const text = isLate(at, clock)
        ? `${wanted.text} ${startedWords(await clock.read(), at)}`
        : wanted.text;
      statements.push(
        openAlertStatement(db, {
          organisationId,
          subjectId,
          kind: wanted.kind,
          text,
          closedText: wanted.closedText,
          now: at,
        }),
      );
      open = [{ kind: wanted.kind, text, openedAt: at, told: false }];
    }
    previous = device;
  }
  return statements;
}

function isLate(at: number, clock: ShopClock): boolean {
  return clock.now - at >= LATE_MS;
}

async function watchClosedText(
  input: Readonly<{
    alert: OpenWatchAlert;
    closedAt: number;
    previous: DeviceRecord;
    device: DeviceRecord;
  }>,
  clock: ShopClock,
): Promise<string | undefined> {
  const { alert, closedAt, previous, device } = input;
  const was = watchAlertOf(previous);
  if (was === null) return undefined;
  if (!alert.told && closedAt >= noticeDueAt(alert.kind, alert.openedAt))
    return was.pastText(
      lastedWords(await clock.read(), alert.openedAt, closedAt),
    );
  if (healthLevel(device) >= WATCH_ALERT_LEVEL[alert.kind])
    return `${device.name} reports a different problem now.`;
  return isLate(closedAt, clock)
    ? `${was.closedText} ${endedWords(await clock.read(), closedAt)}`
    : was.closedText;
}

export async function closeRemovedDeviceAlerts(
  env: Env,
  scope: OrganisationExecutionScope,
  devices: readonly DeviceRecord[],
  now: number,
): Promise<void> {
  if (devices.length === 0) return;
  const kinds = [
    "task_device_fault",
    "device_fault",
    "device_warning",
  ] as const;
  await scope.database.batch(
    devices.flatMap((device) =>
      kinds.map((kind) =>
        closeAlertStatement(scope.database, {
          organisationId: scope.organisationId,
          subjectId: device.deviceId,
          kind,
          closedText: `${device.name} was removed from Devices.`,
          untold: "drop",
          now,
        }),
      ),
    ),
  );
  await deliverDeviceAlerts(env, scope, now);
}

export async function openResultUnknownAlert(
  env: Env,
  scope: OrganisationExecutionScope,
  device: DeviceRecord,
  now: number,
): Promise<void> {
  await openAlert(scope.database, {
    organisationId: scope.organisationId,
    subjectId: device.deviceId,
    kind: "task_result_unknown",
    text: `Kiji Pantry does not know if the last task of ${device.name} finished. Do not repeat it until a person checks the machine.`,
    closedText: `The last task of ${device.name} is settled.`,
    now,
  });
  await deliverDeviceAlerts(env, scope, now);
}

export async function closeResultUnknownAlert(
  env: Env,
  scope: OrganisationExecutionScope,
  device: DeviceRecord,
  now: number,
): Promise<void> {
  await closeAlert(scope.database, {
    organisationId: scope.organisationId,
    subjectId: device.deviceId,
    kind: "task_result_unknown",
    now,
  });
  await deliverDeviceAlerts(env, scope, now);
}

type AlertRow = Readonly<{
  alert_id: string;
  subject_id: string;
  kind: DeviceAlertKind;
  text: string;
  closed_text: string | null;
  opened_at: number;
  closed_at: number | null;
  notice_delivered_at: number | null;
  update_delivered_at: number | null;
}>;

type AlertStep =
  | Readonly<{ kind: "notice" }>
  | Readonly<{ kind: "update" }>
  | Readonly<{ kind: "past" }>
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "wait"; until: number }>;

function alertStep(alert: AlertRow, now: number): AlertStep {
  if (alert.notice_delivered_at !== null) return { kind: "update" };
  const dueAt = noticeDueAt(alert.kind, alert.opened_at);
  if (alert.closed_at === null)
    return dueAt > now ? { kind: "wait", until: dueAt } : { kind: "notice" };
  const watched =
    alert.kind === "device_fault" || alert.kind === "device_warning";
  return watched && alert.closed_at >= dueAt
    ? { kind: "past" }
    : { kind: "none" };
}

export async function deliverDeviceAlerts(
  env: Env,
  scope: OrganisationExecutionScope,
  now: number,
): Promise<number | null> {
  const db = scope.database;
  const organisationId = scope.organisationId;
  const rows = await db
    .prepare(
      `SELECT alert_id, subject_id, kind, text, closed_text, opened_at, closed_at,
              notice_delivered_at, update_delivered_at
         FROM device_alert
        WHERE organisation_id = ?
          AND (notice_delivered_at IS NULL
               OR (closed_at IS NOT NULL AND update_delivered_at IS NULL))
        ORDER BY opened_at LIMIT ${DELIVERY_BATCH}`,
    )
    .bind(organisationId)
    .all<AlertRow>();
  if (rows.results.length === 0) return null;
  const read = await readOperationsDestination(db, organisationId);
  const destination = read.ok ? read.value : null;
  let again: number | null = null;
  let settled = false;
  const due: { alert: AlertRow; part: keyof typeof SENT_COLUMNS }[] = [];
  for (const alert of rows.results) {
    const step = alertStep(alert, now);
    if (step.kind === "wait") again = earliest(again, step.until);
    else if (step.kind === "none") {
      await markDelivered(db, alert.alert_id, "past", now);
      settled = true;
    } else due.push({ alert, part: step.kind });
  }
  await wakeWatches(
    env,
    scope,
    due.flatMap(({ alert, part }) => alarmEvents(alert, part)),
    now,
  );
  for (const { alert, part } of due) {
    const delivered =
      destination === null ||
      (await deliver(env, scope, destination, { alert, part, now }));
    if (!delivered) {
      again = earliest(again, now + DELIVERY_RETRY_MS);
      continue;
    }
    await markDelivered(db, alert.alert_id, part, now);
    settled = true;
  }
  return settled && rows.results.length === DELIVERY_BATCH ? now : again;
}

function alarmEvents(
  alert: AlertRow,
  part: keyof typeof SENT_COLUMNS,
): readonly WatchedEvent[] {
  const event = (state: "opened" | "closed", at: number): WatchedEvent => ({
    kind: `device_alarm.${state}`,
    eventId: `${alert.alert_id}:${state}`,
    subjectId: alert.subject_id,
    at,
  });
  return [
    ...(part === "update"
      ? []
      : [event("opened", noticeDueAt(alert.kind, alert.opened_at))]),
    ...(part === "notice"
      ? []
      : [event("closed", alert.closed_at ?? alert.opened_at)]),
  ];
}

function noticeDueAt(kind: DeviceAlertKind, openedAt: number): number {
  return kind === "device_warning" ? openedAt + WARNING_DELAY_MS : openedAt;
}

function earliest(current: number | null, at: number): number {
  return current === null ? at : Math.min(current, at);
}

const SENT_COLUMNS = {
  notice: "notice_delivered_at = ?1",
  update: "update_delivered_at = ?1",
  past: "notice_delivered_at = ?1, update_delivered_at = ?1",
} as const;

async function markDelivered(
  db: D1Database,
  alertId: string,
  part: keyof typeof SENT_COLUMNS,
  now: number,
): Promise<void> {
  await db
    .prepare(
      `UPDATE device_alert SET ${SENT_COLUMNS[part]} WHERE alert_id = ?2`,
    )
    .bind(now, alertId)
    .run();
}

const DELIVERY_IDS = {
  notice: deviceAlertNoticeDeliveryId,
  update: deviceAlertUpdateDeliveryId,
  past: deviceAlertPastDeliveryId,
} as const;

function deliver(
  env: Env,
  scope: OrganisationExecutionScope,
  destination: OperationsDestination,
  input: Readonly<{
    alert: AlertRow;
    part: keyof typeof SENT_COLUMNS;
    now: number;
  }>,
): Promise<boolean> {
  const { alert, part } = input;
  const deliveryId = DELIVERY_IDS[part](alert.alert_id);
  return deliverOperationsCard(
    env,
    scope,
    destination,
    {
      deliveryId,
      bindingId: `device_alert_binding_${alert.alert_id}`,
      caseId: `device_alert_case_${alert.alert_id}`,
      caseRevision: part === "update" ? 2 : 1,
      text: part === "notice" ? alert.text : (alert.closed_text ?? alert.text),
      idempotencyKey: `device_alert:${deliveryId}`,
      trace: "devices.alert",
    },
    input.now,
  ).then((ts) => ts !== null);
}
