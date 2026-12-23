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
  deviceAlertNoticeDeliveryId,
  deviceAlertUpdateDeliveryId,
} from "./contract/alert-delivery";
import {
  hasAssignedTask,
  listGatewayDevices,
  readDeviceAlertSetting,
  takesTasks,
  type DeviceRecord,
  type GatewayRecord,
} from "./store";

/**
 * Device alerts (Plan 85). One incident makes one Slack card, and the end of
 * the incident updates that card. The record here is the incident. The
 * Connector keeps the delivery receipts; no agent turn takes part, so the
 * delivery names the incident as its Case identity, as the paid placement
 * receipt does.
 */

export const DEVICE_ALERT_KINDS = [
  "gateway_offline",
  "task_connection_lost",
  "task_device_fault",
  "task_result_unknown",
  "device_fault",
  "device_warning",
] as const;
type DeviceAlertKind = (typeof DEVICE_ALERT_KINDS)[number];

/**
 * The alerts of a device that takes no task and only reports: a sensor or a
 * camera (Plan 150). A device has at most one of them open: its health is one
 * value.
 */
type WatchAlertKind = Extract<
  DeviceAlertKind,
  "device_fault" | "device_warning"
>;

const DEFAULT_OFFLINE_DELAY_MINUTES = 5;
/**
 * A warning reaches Slack only when it stands this long, so a Wi-Fi sensor
 * that drops and returns makes no card.
 */
export const WARNING_DELAY_MS = 5 * 60_000;
/** A send that failed goes again after this time. */
const DELIVERY_RETRY_MS = 60_000;

function randomAlertId(): string {
  return `dalert_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

/**
 * When an offline gateway reaches Slack: the delay of the Devices page, and
 * the opening hours of the shop (Plan 102). Each is null until a person
 * saves it.
 */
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

/**
 * Whether an offline gateway should reach Slack at `now`. A shop with no
 * saved hours gets the alert at each hour.
 */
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

/** One incident: when it started, and when and how it ended. */
type DeviceAlert = Readonly<{
  alertId: string;
  /** The gateway or the device. */
  subjectId: string;
  kind: DeviceAlertKind;
  text: string;
  openedAt: number;
  /** Null while the incident goes on. */
  closed: Readonly<{ at: number; text: string | null }> | null;
}>;

/**
 * The incidents that were open at a time of the window, the newest first: of
 * one gateway or device, or of all of them.
 */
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

async function openAlert(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    subjectId: string;
    kind: DeviceAlertKind;
    text: string;
    closedText: string;
    now: number;
  }>,
): Promise<void> {
  await db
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
    )
    .run();
}

/**
 * Ends the open incident of one subject and kind. `closedText` replaces the
 * text of the card's update when the incident did not end as it expected.
 */
function closeAlertStatement(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    subjectId: string;
    kind: DeviceAlertKind;
    closedText?: string;
    now: number;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE device_alert
          SET closed_at = ?1, closed_text = COALESCE(?2, closed_text)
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

/**
 * Opens or closes the alerts of one gateway from its connection. A lost
 * connection during a task reaches Slack at once. An offline gateway with no
 * task reaches Slack after the delay, and only during shop hours.
 */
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

/**
 * Opens or closes the alerts of one device from its health. Returns when the
 * delivery must run again, as `deliverDeviceAlerts` does.
 *
 * A device that takes tasks: its fault reaches Slack at once, and only when
 * it has an assigned task (Plan 85). A device that takes none, such as a
 * sensor: its fault reaches Slack at once and at each hour, and its warning
 * after `WARNING_DELAY_MS` (Plan 150).
 */
export async function syncDeviceHealthAlerts(
  env: Env,
  scope: OrganisationExecutionScope,
  device: DeviceRecord,
  now: number,
): Promise<number | null> {
  const organisationId = scope.organisationId;
  if (!takesTasks(device))
    await syncWatchAlert(scope.database, organisationId, device, now);
  else if (device.health === "fault" && hasAssignedTask(device))
    await openAlert(scope.database, {
      organisationId,
      subjectId: device.deviceId,
      kind: "task_device_fault",
      text: `${device.name} reports a fault${faultWords(device.faultCode)} during a task. New work on it has stopped. Check the machine in the shop.`,
      closedText: `${device.name} no longer reports a fault.`,
      now,
    });
  else if (device.health !== "fault")
    await closeAlert(scope.database, {
      organisationId,
      subjectId: device.deviceId,
      kind: "task_device_fault",
      now,
    });
  return deliverDeviceAlerts(env, scope, now);
}

const WATCH_ALERT_LEVEL: Readonly<Record<WatchAlertKind, number>> = {
  device_warning: 1,
  device_fault: 2,
};

function healthLevel(device: DeviceRecord): number {
  if (device.health === "fault") return WATCH_ALERT_LEVEL.device_fault;
  return device.health === "warning" ? WATCH_ALERT_LEVEL.device_warning : 0;
}

/**
 * Keeps the one open alert of a device that takes no task in step with its
 * health. A change of the fault code is a new incident with a new card: a low
 * battery that becomes silence must reach the shop again.
 */
async function syncWatchAlert(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  device: DeviceRecord,
  now: number,
): Promise<void> {
  const wanted = watchAlertOf(device);
  const open = await db
    .prepare(
      `SELECT kind, text FROM device_alert
        WHERE organisation_id = ? AND subject_id = ?
          AND kind IN ('device_fault', 'device_warning')
          AND closed_at IS NULL`,
    )
    .bind(organisationId, device.deviceId)
    .all<{ kind: WatchAlertKind; text: string }>();
  let stands = false;
  for (const alert of open.results) {
    if (alert.kind === wanted?.kind && alert.text === wanted.text) {
      stands = true;
      continue;
    }
    // The device reports its worst state only. A state that gave way to a
    // worse or an equal one did not end for certain, so its card says only
    // that the report changed.
    await closeAlert(db, {
      organisationId,
      subjectId: device.deviceId,
      kind: alert.kind,
      closedText:
        healthLevel(device) < WATCH_ALERT_LEVEL[alert.kind]
          ? undefined
          : `${device.name} reports a different problem now.`,
      now,
    });
  }
  if (wanted !== null && !stands)
    await openAlert(db, {
      organisationId,
      subjectId: device.deviceId,
      ...wanted,
      now,
    });
}

type WatchAlert = Readonly<{
  kind: WatchAlertKind;
  text: string;
  closedText: string;
}>;

/**
 * The card of a device's health. Only a device that a person confirmed makes
 * one: the text holds its confirmed name and the words of this file for its
 * fault code, never the device's own text.
 */
function watchAlertOf(device: DeviceRecord): WatchAlert | null {
  if (device.enrollment === "pending" || device.enrollment === "revoked")
    return null;
  const name = device.name;
  if (device.health === "fault")
    return {
      kind: "device_fault",
      text: `${name} reports a fault${faultWords(device.faultCode)}. Check it in the shop.`,
      closedText: `${name} no longer reports a fault.`,
    };
  if (device.health !== "warning") return null;
  switch (device.faultCode) {
    case "OFFLINE":
      return {
        kind: "device_warning",
        text: `${name} is offline, so Kiji Pantry gets no reading from it. Check its power and its network.`,
        closedText: `${name} sends readings again.`,
      };
    case "SILENT":
      return {
        kind: "device_warning",
        text: `${name} sends no reading. Check its power, its probe and its network.`,
        closedText: `${name} sends readings again.`,
      };
    case "BATTERY_LOW":
      return {
        kind: "device_warning",
        text: `The battery of ${name} is low. Replace it soon.`,
        closedText: `${name} no longer reports a low battery.`,
      };
    default:
      return {
        kind: "device_warning",
        text: `${name} reports a warning${device.faultCode === null ? "" : ` (${device.faultCode})`}.`,
        closedText: `${name} no longer reports a warning.`,
      };
  }
}

/**
 * A fault code in a card. The codes of the sensor library
 * (`crates/iot-sensors`) get words. Another code shows as it is: the protocol
 * holds it to 16 capital letters, digits, `_` and `-`.
 */
function faultWords(code: string | null): string {
  switch (code) {
    case null:
      return "";
    case "ABOVE_LIMIT":
      return ": a reading above its limit";
    case "BELOW_LIMIT":
      return ": a reading below its limit";
    case "DOOR_OPEN":
      return ": a door open for too long";
    default:
      return ` (${code})`;
  }
}

/**
 * Ends each health alert of the devices that a person removed, so that no
 * card stays open for a device that Pantry no longer hears.
 */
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

/**
 * Sends each notice and update that is due, and tells the chats that watch the
 * alarms (FND-12) at the same moment. Returns when to run again: after a send
 * that failed, or when the wait of a warning ends. Null means that no work
 * remains. A notice comes first: an update with no delivered notice would post
 * a second card.
 */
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
        ORDER BY opened_at LIMIT 50`,
    )
    .bind(organisationId)
    .all<AlertRow>();
  if (rows.results.length === 0) return null;
  const read = await readOperationsDestination(db, organisationId);
  const destination = read.ok ? read.value : null;
  let again: number | null = null;
  const due: AlertRow[] = [];
  for (const alert of rows.results) {
    // An incident that ended before its card went out needs no card.
    if (alert.notice_delivered_at === null && alert.closed_at !== null) {
      await markDelivered(db, alert.alert_id, "both", now);
      continue;
    }
    if (alert.notice_delivered_at === null && noticeDueAt(alert) > now) {
      again = earliest(again, noticeDueAt(alert));
      continue;
    }
    due.push(alert);
  }
  // One call for all alarms of this moment: a watch then gets one turn for
  // them. A send that fails comes again, and wakes no watch again.
  await wakeWatches(env, scope, due.map(alarmEvent), now);
  for (const alert of due) {
    // A shop with no Slack channel gets no card; its people see the page.
    const delivered =
      destination === null
        ? true
        : alert.notice_delivered_at === null
          ? await deliver(env, scope, destination, {
              deliveryId: deviceAlertNoticeDeliveryId(alert.alert_id),
              alertId: alert.alert_id,
              text: alert.text,
              revision: 1,
              now,
            })
          : await deliver(env, scope, destination, {
              deliveryId: deviceAlertUpdateDeliveryId(alert.alert_id),
              alertId: alert.alert_id,
              text: alert.closed_text ?? alert.text,
              revision: 2,
              now,
            });
    if (!delivered) {
      again = earliest(again, now + DELIVERY_RETRY_MS);
      continue;
    }
    await markDelivered(
      db,
      alert.alert_id,
      alert.notice_delivered_at === null ? "notice" : "update",
      now,
    );
  }
  return again;
}

/** What an alarm that is due tells the watches: it opened, or it ended. */
function alarmEvent(alert: AlertRow): WatchedEvent {
  const opened = alert.notice_delivered_at === null;
  return {
    kind: opened ? "device_alarm.opened" : "device_alarm.closed",
    eventId: `${alert.alert_id}:${opened ? "opened" : "closed"}`,
    subjectId: alert.subject_id,
    at: opened ? noticeDueAt(alert) : (alert.closed_at ?? alert.opened_at),
  };
}

/** When the first card of an incident may go out. */
function noticeDueAt(alert: AlertRow): number {
  return alert.kind === "device_warning"
    ? alert.opened_at + WARNING_DELAY_MS
    : alert.opened_at;
}

function earliest(current: number | null, at: number): number {
  return current === null ? at : Math.min(current, at);
}

async function markDelivered(
  db: D1Database,
  alertId: string,
  part: "notice" | "update" | "both",
  now: number,
): Promise<void> {
  const columns = {
    notice: "notice_delivered_at = ?",
    update: "update_delivered_at = ?",
    both: "notice_delivered_at = ?1, update_delivered_at = ?1",
  }[part];
  await db
    .prepare(
      part === "both"
        ? `UPDATE device_alert SET ${columns} WHERE alert_id = ?2`
        : `UPDATE device_alert SET ${columns} WHERE alert_id = ?`,
    )
    .bind(now, alertId)
    .run();
}

function deliver(
  env: Env,
  scope: OrganisationExecutionScope,
  destination: OperationsDestination,
  input: Readonly<{
    deliveryId: string;
    alertId: string;
    text: string;
    revision: number;
    now: number;
  }>,
): Promise<boolean> {
  return deliverOperationsCard(
    env,
    scope,
    destination,
    {
      deliveryId: input.deliveryId,
      bindingId: `device_alert_binding_${input.alertId}`,
      caseId: `device_alert_case_${input.alertId}`,
      caseRevision: input.revision,
      text: input.text,
      idempotencyKey: `device_alert:${input.deliveryId}`,
      trace: "devices.alert",
    },
    input.now,
  ).then((ts) => ts !== null);
}
