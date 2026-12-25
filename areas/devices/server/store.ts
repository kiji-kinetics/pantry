import type {
  OrganisationDatabase,
  OrganisationDatabaseSession,
} from "@kiji-kinetics/kernel/database-handles";
import {
  DEVICE_GATEWAY_CODE_TTL_MS,
  type DeviceAlertSetting,
  type DeviceCapability,
  type DeviceHardwareKind,
  type DeviceHealth,
  type DeviceHealthReport,
  type DeviceStationId,
  type FoundDevice,
  gatewayReportTime,
  parseSensorLimits,
  type SensorLimits,
  type SensorLimitsReport,
} from "@kiji-kinetics/control-api";
import { encodeBase64Url, sha256Hex } from "@kiji-kinetics/std";

import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { DeviceEnrollmentState, DeviceWorkState } from "./readiness";
import type { DeviceActorRef } from "@kiji-kinetics/area-devices-contract/server/device-commands";

/**
 * The records of shop gateways and the devices behind them (Plan 85). A found
 * device stays pending until a person confirms it. Each text that a gateway
 * sends is untrusted: it enters through this store with its control characters
 * removed, and it stays data everywhere after that.
 */

export type GatewayRecord = Readonly<{
  gatewayId: string;
  locationId: string;
  name: string;
  state: "pending" | "active" | "revoked";
  serviceVersion: string | null;
  lastHeardAt: number | null;
  createdAt: number;
  revokedAt: number | null;
}>;

export type DeviceRecord = Readonly<{
  deviceId: string;
  gatewayId: string;
  sourceKey: string;
  name: string;
  hardware: DeviceHardwareKind;
  model: string;
  serial: string | null;
  firmwareVersion: string | null;
  stationId: DeviceStationId | null;
  capabilities: readonly DeviceCapability[];
  revision: number;
  enrollment: DeviceEnrollmentState;
  restrictReason: string | null;
  revokedAt: number | null;
  health: DeviceHealth;
  faultCode: string | null;
  faultText: string | null;
  /** Since when it has this health. Null before its first report. */
  healthAt: number | null;
  paused: boolean;
  /** The gateway answered the device's current pause with `done`. */
  pauseConfirmed: boolean;
  work: DeviceWorkState;
  /** When its gateway first reported it. */
  createdAt: number;
  /**
   * The limits on record for a device that only reports, such as a sensor.
   * Null until a person sets them or the gateway reports its own.
   */
  limits: SensorLimits | null;
  /** The gateway reported that it uses the limits on record. */
  limitsInForce: boolean;
}>;

/**
 * A device with a capability takes tasks. A camera's capability only takes
 * its image, so a camera takes none, like a sensor: both only report.
 */
export function takesTasks(device: DeviceRecord): boolean {
  return device.capabilities.length > 0 && device.hardware !== "camera";
}

/** The device holds a task that is reserved for it or that runs on it. */
export function hasAssignedTask(device: DeviceRecord): boolean {
  return device.work.state === "reserved" || device.work.state === "running";
}

type GatewayRow = Readonly<{
  gateway_id: string;
  location_id: string;
  name: string;
  state: GatewayRecord["state"];
  service_version: string | null;
  last_heard_at: number | null;
  created_at: number;
  revoked_at: number | null;
}>;

type DeviceRow = Readonly<{
  device_id: string;
  gateway_id: string;
  source_key: string;
  name: string;
  device_kind: DeviceHardwareKind;
  model: string;
  serial: string | null;
  firmware_version: string | null;
  station_id: DeviceStationId | null;
  capabilities_json: string;
  revision: number;
  state: DeviceEnrollmentState;
  restrict_reason: string | null;
  revoked_at: number | null;
  health: DeviceHealth;
  fault_code: string | null;
  fault_text: string | null;
  health_at: number | null;
  paused_at: number | null;
  pause_acknowledged_at: number | null;
  created_at: number;
  work_state: DeviceWorkState["state"];
  work_task_ref: string | null;
  work_run_ref: string | null;
  work_label: string | null;
  limits_json: string | null;
  limits_in_force_at: number | null;
}>;

const GATEWAY_COLUMNS = `gateway_id, location_id, name, state, service_version,
  last_heard_at, created_at, revoked_at`;
const DEVICE_COLUMNS = `device_id, gateway_id, source_key, name, device_kind,
  model, serial, firmware_version, station_id, capabilities_json, revision,
  state, restrict_reason, revoked_at, health, fault_code, fault_text, health_at,
  paused_at, pause_acknowledged_at, created_at, work_state, work_task_ref, work_run_ref,
  work_label, limits_json, limits_in_force_at`;

/** The columns of a list, each named through a table alias. */
function columnsOf(alias: string, columns: string): string {
  return columns
    .split(",")
    .map((column) => `${alias}.${column.trim()}`)
    .join(", ");
}

function gatewayFromRow(row: GatewayRow): GatewayRecord {
  return {
    gatewayId: row.gateway_id,
    locationId: row.location_id,
    name: row.name,
    state: row.state,
    serviceVersion: row.service_version,
    lastHeardAt: row.last_heard_at,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  };
}

function deviceFromRow(row: DeviceRow): DeviceRecord {
  return {
    deviceId: row.device_id,
    gatewayId: row.gateway_id,
    sourceKey: row.source_key,
    name: row.name,
    hardware: row.device_kind,
    model: row.model,
    serial: row.serial,
    firmwareVersion: row.firmware_version,
    stationId: row.station_id,
    capabilities: JSON.parse(row.capabilities_json) as DeviceCapability[],
    revision: row.revision,
    enrollment: row.state,
    restrictReason: row.restrict_reason,
    revokedAt: row.revoked_at,
    health: row.health,
    faultCode: row.fault_code,
    faultText: row.fault_text,
    healthAt: row.health_at,
    paused: row.paused_at !== null,
    pauseConfirmed:
      row.paused_at !== null && row.pause_acknowledged_at !== null,
    work:
      row.work_state === "idle" || row.work_task_ref === null
        ? { state: "idle" }
        : {
            state: row.work_state,
            taskRef: row.work_task_ref,
            runRef: row.work_run_ref,
            label: row.work_label ?? row.work_task_ref,
          },
    createdAt: row.created_at,
    limits: storedLimits(row.limits_json),
    limitsInForce: row.limits_json !== null && row.limits_in_force_at !== null,
  };
}

/** A stored value that the contract no longer holds reads as no limits. */
function storedLimits(json: string | null): SensorLimits | null {
  if (json === null) return null;
  try {
    return parseSensorLimits(JSON.parse(json));
  } catch {
    return null;
  }
}

/**
 * Removes control characters and folds white space. A Slack card shows this
 * text as plain_text, so the marks of a link stay text there.
 */
function cleanGatewayText(value: string): string {
  return value
    .replaceAll(/\p{Cc}/gu, " ")
    .replaceAll(/\s+/gu, " ")
    .trim();
}

function randomSecret(): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

function randomHex(length: number): string {
  return crypto.randomUUID().replaceAll("-", "").slice(0, length);
}

export async function startGatewayEnrollment(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    locationId: string;
    name: string;
    userId: string;
    now: number;
  }>,
): Promise<Readonly<{ gatewayId: string; code: string; expiresAt: number }>> {
  const gatewayId = `dgw_${randomHex(24)}`;
  const code = randomSecret();
  const expiresAt = input.now + DEVICE_GATEWAY_CODE_TTL_MS;
  await db.batch([
    db
      .prepare(
        `INSERT INTO device_gateway (
           gateway_id, organisation_id, location_id, name, state, code_sha256,
           code_expires_at, created_by_user_id, created_at
         ) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
      )
      .bind(
        gatewayId,
        input.organisationId,
        input.locationId,
        input.name,
        await sha256Hex(code),
        expiresAt,
        input.userId,
        input.now,
      ),
    eventStatement(db, {
      organisationId: input.organisationId,
      subjectId: gatewayId,
      kind: "gateway_enrollment_started",
      actor: { kind: "person", id: input.userId },
      detail: { locationId: input.locationId },
      idempotencyKey: null,
      now: input.now,
    }),
  ]);
  return { gatewayId, code, expiresAt };
}

/** The code works one time. It returns the credential's secret. */
export async function completeGatewayEnrollment(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    gatewayId: string;
    code: string;
    now: number;
  }>,
): Promise<string | null> {
  const secret = randomSecret();
  const row = await db
    .prepare(
      `UPDATE device_gateway
          SET state = 'active', credential_sha256 = ?, enrolled_at = ?,
              code_sha256 = NULL, code_expires_at = NULL
        WHERE gateway_id = ? AND organisation_id = ? AND state = 'pending'
          AND code_sha256 = ? AND code_expires_at > ?
        RETURNING gateway_id`,
    )
    .bind(
      await sha256Hex(secret),
      input.now,
      input.gatewayId,
      input.organisationId,
      await sha256Hex(input.code),
      input.now,
    )
    .first<{ gateway_id: string }>();
  if (row === null) return null;
  await recordDeviceEvent(db, {
    organisationId: input.organisationId,
    subjectId: input.gatewayId,
    kind: "gateway_enrolled",
    actor: { kind: "gateway", id: input.gatewayId },
    detail: {},
    idempotencyKey: null,
    now: input.now,
  });
  return secret;
}

export async function readGatewayByCredential(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    gatewayId: string;
    secret: string;
  }>,
): Promise<GatewayRecord | null> {
  const row = await db
    .prepare(
      `SELECT ${GATEWAY_COLUMNS} FROM device_gateway
        WHERE gateway_id = ? AND organisation_id = ? AND state = 'active'
          AND credential_sha256 = ?`,
    )
    .bind(input.gatewayId, input.organisationId, await sha256Hex(input.secret))
    .first<GatewayRow>();
  return row === null ? null : gatewayFromRow(row);
}

export async function readGateway(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  gatewayId: string,
): Promise<GatewayRecord | null> {
  const row = await db
    .prepare(
      `SELECT ${GATEWAY_COLUMNS} FROM device_gateway
        WHERE gateway_id = ? AND organisation_id = ?`,
    )
    .bind(gatewayId, organisationId)
    .first<GatewayRow>();
  return row === null ? null : gatewayFromRow(row);
}

export async function listGateways(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<readonly GatewayRecord[]> {
  const rows = await db
    .prepare(
      `SELECT ${GATEWAY_COLUMNS} FROM device_gateway
        WHERE organisation_id = ? ORDER BY created_at, gateway_id`,
    )
    .bind(organisationId)
    .all<GatewayRow>();
  return rows.results.map(gatewayFromRow);
}

export async function listDevices(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<readonly DeviceRecord[]> {
  const rows = await db
    .prepare(
      `SELECT ${DEVICE_COLUMNS} FROM device_enrollment
        WHERE organisation_id = ? ORDER BY created_at, device_id`,
    )
    .bind(organisationId)
    .all<DeviceRow>();
  return rows.results.map(deviceFromRow);
}

export async function listGatewayDevices(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  gatewayId: string,
): Promise<readonly DeviceRecord[]> {
  const rows = await db
    .prepare(
      `SELECT ${DEVICE_COLUMNS} FROM device_enrollment
        WHERE organisation_id = ? AND gateway_id = ?
        ORDER BY created_at, device_id`,
    )
    .bind(organisationId, gatewayId)
    .all<DeviceRow>();
  return rows.results.map(deviceFromRow);
}

/**
 * The first active device with a capability behind an active gateway at a
 * location, for example the oven that a bake proposal names (Plan 24 S1).
 */
export async function findActiveDeviceWithCapability(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: Readonly<{ capabilityId: string; locationId: string }>,
): Promise<DeviceRecord | null> {
  const row = await db
    .prepare(
      `SELECT ${columnsOf("device", DEVICE_COLUMNS)}
         FROM device_enrollment AS device
         JOIN device_gateway AS gateway
           ON gateway.gateway_id = device.gateway_id
          AND gateway.organisation_id = device.organisation_id
        WHERE device.organisation_id = ? AND device.state = 'active'
          AND gateway.state = 'active' AND gateway.location_id = ?
          AND EXISTS (
            SELECT 1 FROM json_each(device.capabilities_json)
             WHERE json_extract(json_each.value, '$.id') = ?)
        ORDER BY device.created_at, device.device_id LIMIT 1`,
    )
    .bind(organisationId, input.locationId, input.capabilityId)
    .first<DeviceRow>();
  return row === null ? null : deviceFromRow(row);
}

export async function readDevice(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  deviceId: string,
): Promise<DeviceRecord | null> {
  const row = await db
    .prepare(
      `SELECT ${DEVICE_COLUMNS} FROM device_enrollment
        WHERE device_id = ? AND organisation_id = ?`,
    )
    .bind(deviceId, organisationId)
    .first<DeviceRow>();
  return row === null ? null : deviceFromRow(row);
}

/**
 * Records what a gateway found. A new device stays pending, and a change of
 * capabilities on a known device starts a new revision. Returns the source
 * keys of the hello that a person removed, for each device that only reports:
 * its gateway can forget it.
 */
export async function applyGatewayHello(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    gatewayId: string;
    serviceVersion: string;
    devices: readonly FoundDevice[];
    now: number;
  }>,
): Promise<readonly string[]> {
  const removed: string[] = [];
  const known = await listGatewayDevices(
    db,
    input.organisationId,
    input.gatewayId,
  );
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE device_gateway SET service_version = ?, last_heard_at = ?
          WHERE gateway_id = ? AND organisation_id = ?`,
      )
      .bind(
        cleanGatewayText(input.serviceVersion),
        input.now,
        input.gatewayId,
        input.organisationId,
      ),
  ];
  for (const found of input.devices) {
    const capabilities = JSON.stringify(
      found.capabilities.map((capability) => ({
        id: cleanGatewayText(capability.id),
        label: cleanGatewayText(capability.label),
        revision: capability.revision,
      })),
    );
    const model = cleanGatewayText(found.model);
    const serial =
      found.serial === null ? null : cleanGatewayText(found.serial);
    const firmware =
      found.firmwareVersion === null
        ? null
        : cleanGatewayText(found.firmwareVersion);
    const existing = known.find(
      (device) => device.sourceKey === found.sourceKey,
    );
    if (existing === undefined) {
      const deviceId = `dev_${randomHex(24)}`;
      statements.push(
        db
          .prepare(
            `INSERT INTO device_enrollment (
               device_id, organisation_id, gateway_id, source_key, name,
               device_kind, model, serial, firmware_version, capabilities_json,
               revision, state, health, work_state, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'pending',
                       'not_reported', 'idle', ?)`,
          )
          .bind(
            deviceId,
            input.organisationId,
            input.gatewayId,
            found.sourceKey,
            cleanGatewayText(found.suggestedName),
            found.kind,
            model,
            serial,
            firmware,
            capabilities,
            input.now,
          ),
        eventStatement(db, {
          organisationId: input.organisationId,
          subjectId: deviceId,
          kind: "device_found",
          actor: { kind: "gateway", id: input.gatewayId },
          detail: {},
          idempotencyKey: null,
          now: input.now,
        }),
      );
      continue;
    }
    if (existing.enrollment === "revoked") {
      if (!takesTasks(existing)) removed.push(existing.sourceKey);
      continue;
    }
    const changed = JSON.stringify(existing.capabilities) !== capabilities;
    statements.push(
      db
        .prepare(
          `UPDATE device_enrollment
              SET model = ?, serial = ?, firmware_version = ?,
                  capabilities_json = ?, revision = revision + ?
            WHERE device_id = ? AND organisation_id = ?`,
        )
        .bind(
          model,
          serial,
          firmware,
          capabilities,
          changed ? 1 : 0,
          existing.deviceId,
          input.organisationId,
        ),
    );
    if (changed)
      statements.push(
        eventStatement(db, {
          organisationId: input.organisationId,
          subjectId: existing.deviceId,
          kind: "capabilities_changed",
          actor: { kind: "gateway", id: input.gatewayId },
          detail: {},
          idempotencyKey: null,
          now: input.now,
        }),
      );
  }
  await db.batch(statements);
  return removed;
}

/** What the health of one device did, from one message of its gateway. */
export type HealthTimeline = Readonly<{
  /** The device before the message. */
  before: DeviceRecord;
  /** Each change, the oldest first. The last one is the device now. */
  changes: readonly Readonly<{ device: DeviceRecord; at: number }>[];
}>;

/**
 * Records a health report only when it changes something. A key that this
 * gateway does not hold changes nothing, and the caller refuses it.
 *
 * A gateway tells what happened while it had no connection: several reports of
 * one device, each with its age. A report that is not newer than the state on
 * record came before, on a connection that ended before the gateway knew that
 * it got here. Only the last report of a device always counts, because it is
 * the state now.
 */
export async function applyHealthReports(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    gatewayId: string;
    reports: readonly DeviceHealthReport[];
    now: number;
  }>,
): Promise<
  Readonly<{ timelines: readonly HealthTimeline[]; refused: readonly string[] }>
> {
  const known = await listGatewayDevices(
    db,
    input.organisationId,
    input.gatewayId,
  );
  const timelines: HealthTimeline[] = [];
  const refused: string[] = [];
  const statements: D1PreparedStatement[] = [];
  for (const [sourceKey, reports] of Map.groupBy(
    input.reports,
    (report) => report.sourceKey,
  )) {
    const before = known.find((item) => item.sourceKey === sourceKey);
    if (before === undefined) {
      refused.push(sourceKey);
      continue;
    }
    if (before.enrollment === "revoked") continue;
    const changes: { device: DeviceRecord; at: number }[] = [];
    let device = before;
    for (const [index, report] of reports.entries()) {
      const since = device.healthAt ?? 0;
      const reported = gatewayReportTime(report, input.now);
      if (index < reports.length - 1 && reported <= since) continue;
      const faultText =
        report.faultText === null ? null : cleanGatewayText(report.faultText);
      if (
        device.health === report.health &&
        device.faultCode === report.faultCode &&
        device.faultText === faultText
      )
        continue;
      const at = Math.max(
        reported,
        since,
        input.now - DEVICE_EVENT_RETENTION_MS,
      );
      device = {
        ...device,
        health: report.health,
        faultCode: report.faultCode,
        faultText,
        healthAt: at,
      };
      changes.push({ device, at });
      statements.push(
        eventStatement(db, {
          organisationId: input.organisationId,
          subjectId: device.deviceId,
          kind: `health_${report.health}`,
          actor: { kind: "gateway", id: input.gatewayId },
          detail: { faultCode: report.faultCode, faultText },
          idempotencyKey: null,
          now: at,
        }),
      );
    }
    if (changes.length === 0) continue;
    timelines.push({ before, changes });
    statements.push(
      db
        .prepare(
          `UPDATE device_enrollment
              SET health = ?, fault_code = ?, fault_text = ?, health_at = ?
            WHERE device_id = ? AND organisation_id = ?`,
        )
        .bind(
          device.health,
          device.faultCode,
          device.faultText,
          device.healthAt,
          device.deviceId,
          input.organisationId,
        ),
    );
  }
  if (statements.length > 0) await db.batch(statements);
  return { timelines, refused };
}

/** The fields of each limit in one order, so that two texts compare. */
function limitsText(limits: SensorLimits): string {
  return JSON.stringify({
    limits: limits.limits.map(({ measure, side, value, minutes }) => ({
      measure,
      side,
      value,
      minutes,
    })),
    doorOpenMinutes: limits.doorOpenMinutes,
  });
}

function sameLimits(left: SensorLimits, right: SensorLimits): boolean {
  return limitsText(left) === limitsText(right);
}

function hasLimits(limits: SensorLimits): boolean {
  return limits.limits.length > 0 || limits.doorOpenMinutes !== null;
}

/**
 * Writes the limits of one device. `inForce` says that its gateway already
 * uses them; a person's change is not in force until the gateway reports it.
 */
export function limitsStatement(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    deviceId: string;
    limits: SensorLimits;
    inForce: boolean;
    now: number;
  }>,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE device_enrollment
          SET limits_json = ?, limits_at = ?, limits_in_force_at = ?
        WHERE device_id = ? AND organisation_id = ?`,
    )
    .bind(
      limitsText(input.limits),
      input.now,
      input.inForce ? input.now : null,
      input.deviceId,
      input.organisationId,
    );
}

/**
 * Takes a gateway's report of the limits that it uses, and returns the
 * limits that it must get again, by source key.
 *
 * - Pantry holds no limits for the device: the gateway's own limits (of its
 *   file) become the record, so that the page shows each limit in force.
 * - The report equals the record: the record is in force.
 * - The report differs: the gateway lost Pantry's limits (a new computer, a
 *   lost file) or did not take them. The record stays, and it goes again.
 *
 * A report that changes nothing writes nothing.
 */
export async function applyLimitReports(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    gatewayId: string;
    reports: readonly SensorLimitsReport[];
    now: number;
  }>,
): Promise<readonly Readonly<{ sourceKey: string; limits: SensorLimits }>[]> {
  if (input.reports.length === 0) return [];
  const known = await listGatewayDevices(
    db,
    input.organisationId,
    input.gatewayId,
  );
  const again: { sourceKey: string; limits: SensorLimits }[] = [];
  const statements: D1PreparedStatement[] = [];
  for (const { sourceKey, ...reported } of input.reports) {
    const device = known.find((item) => item.sourceKey === sourceKey);
    if (device === undefined || device.enrollment === "revoked") continue;
    const target = {
      organisationId: input.organisationId,
      deviceId: device.deviceId,
      now: input.now,
    };
    if (device.limits === null) {
      // The page takes fewer and smaller limits than a gateway's file can
      // give. Limits that it cannot hold stay the gateway's own.
      const limits = parseSensorLimits(reported);
      if (limits === null || !hasLimits(limits)) continue;
      statements.push(
        limitsStatement(db, { ...target, limits, inForce: true }),
        eventStatement(db, {
          organisationId: input.organisationId,
          subjectId: device.deviceId,
          kind: "limits_changed",
          actor: { kind: "gateway", id: input.gatewayId },
          detail: { limits },
          idempotencyKey: null,
          now: input.now,
        }),
      );
    } else if (!sameLimits(device.limits, reported)) {
      again.push({ sourceKey, limits: device.limits });
      if (device.limitsInForce) statements.push(inForce(null));
    } else if (!device.limitsInForce) {
      statements.push(inForce(input.now));
    }
    function inForce(at: number | null): D1PreparedStatement {
      return db
        .prepare(
          `UPDATE device_enrollment SET limits_in_force_at = ?
            WHERE device_id = ? AND organisation_id = ?`,
        )
        .bind(at, target.deviceId, target.organisationId);
    }
  }
  if (statements.length > 0) await db.batch(statements);
  return again;
}

export async function recordGatewayHeard(
  db: OrganisationDatabase,
  input: Readonly<{
    organisationId: OrganisationId;
    gatewayId: string;
    now: number;
  }>,
): Promise<boolean> {
  const row = await db
    .prepare(
      `UPDATE device_gateway SET last_heard_at = ?
        WHERE gateway_id = ? AND organisation_id = ? AND state = 'active'
        RETURNING gateway_id`,
    )
    .bind(input.now, input.gatewayId, input.organisationId)
    .first<{ gateway_id: string }>();
  return row !== null;
}

type DeviceEventInput = Readonly<{
  organisationId: OrganisationId;
  subjectId: string;
  kind: string;
  actor: DeviceActorRef;
  detail: Readonly<Record<string, unknown>>;
  idempotencyKey: string | null;
  now: number;
  eventId?: string;
}>;

export function eventStatement(
  db: OrganisationDatabase,
  input: DeviceEventInput,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO device_event (
         event_id, organisation_id, subject_id, kind, actor_kind, actor_id,
         detail_json, idempotency_key, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      input.eventId ?? `devt_${randomHex(24)}`,
      input.organisationId,
      input.subjectId,
      input.kind,
      input.actor.kind,
      input.actor.id,
      JSON.stringify(input.detail),
      input.idempotencyKey,
      input.now,
    );
}

export async function recordDeviceEvent(
  db: OrganisationDatabase,
  input: DeviceEventInput,
): Promise<void> {
  await eventStatement(db, input).run();
}

export type DeviceEventRecord = Readonly<{
  eventId: string;
  subjectId: string;
  kind: string;
  actorKind: DeviceActorRef["kind"];
  detail: Readonly<Record<string, unknown>>;
  createdAt: number;
}>;

export async function readEventByIdempotencyKey(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  idempotencyKey: string,
): Promise<DeviceEventRecord | null> {
  const row = await db
    .prepare(
      `SELECT event_id, subject_id, kind, actor_kind, detail_json, created_at
         FROM device_event WHERE organisation_id = ? AND idempotency_key = ?`,
    )
    .bind(organisationId, idempotencyKey)
    .first<EventRow>();
  return row === null ? null : eventFromRow(row);
}

type EventRow = Readonly<{
  event_id: string;
  subject_id: string;
  kind: string;
  actor_kind: DeviceActorRef["kind"];
  detail_json: string;
  created_at: number;
}>;

function eventFromRow(row: EventRow): DeviceEventRecord {
  return {
    eventId: row.event_id,
    subjectId: row.subject_id,
    kind: row.kind,
    actorKind: row.actor_kind,
    detail: JSON.parse(row.detail_json) as Record<string, unknown>,
    createdAt: row.created_at,
  };
}

/** The newest events of one subject, of a time window when it has one. */
export async function listDeviceEvents(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  subjectId: string,
  range: Readonly<{ limit: number; start?: number; end?: number }>,
): Promise<readonly DeviceEventRecord[]> {
  const rows = await db
    .prepare(
      `SELECT event_id, subject_id, kind, actor_kind, detail_json, created_at
         FROM device_event WHERE organisation_id = ? AND subject_id = ?
          AND created_at >= ? AND created_at < ?
        ORDER BY created_at DESC, event_id DESC LIMIT ?`,
    )
    .bind(
      organisationId,
      subjectId,
      range.start ?? 0,
      range.end ?? Number.MAX_SAFE_INTEGER,
      range.limit,
    )
    .all<EventRow>();
  return rows.results.map(eventFromRow);
}

/** A statement of D1 takes at most 100 values. */
const SUBJECTS_PER_READ = 80;

/**
 * The events of some kinds for some subjects since a time, oldest first. Each
 * read goes through the index of a subject, so it reads only the rows of the
 * period.
 */
export async function listDeviceEventsSince(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: Readonly<{
    subjectIds: readonly string[];
    kinds: readonly string[];
    since: number;
  }>,
): Promise<readonly DeviceEventRecord[]> {
  const events: DeviceEventRecord[] = [];
  for (
    let start = 0;
    start < input.subjectIds.length;
    start += SUBJECTS_PER_READ
  ) {
    const subjects = input.subjectIds.slice(start, start + SUBJECTS_PER_READ);
    const rows = await db
      .prepare(
        `SELECT event_id, subject_id, kind, actor_kind, detail_json, created_at
           FROM device_event
          WHERE organisation_id = ?
            AND subject_id IN (${subjects.map(() => "?").join(", ")})
            AND created_at >= ?
            AND kind IN (${input.kinds.map(() => "?").join(", ")})
          ORDER BY created_at, event_id`,
      )
      .bind(organisationId, ...subjects, input.since, ...input.kinds)
      .all<EventRow>();
    events.push(...rows.results.map(eventFromRow));
  }
  return events.sort((a, b) => a.createdAt - b.createdAt);
}

/** The kind of the newest event of some kinds for one subject before a time. */
export async function readEventKindBefore(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  input: Readonly<{
    subjectId: string;
    kinds: readonly string[];
    before: number;
  }>,
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT kind FROM device_event
        WHERE organisation_id = ? AND subject_id = ? AND created_at < ?
          AND kind IN (${input.kinds.map(() => "?").join(", ")})
        ORDER BY created_at DESC, event_id DESC LIMIT 1`,
    )
    .bind(organisationId, input.subjectId, input.before, ...input.kinds)
    .first<{ kind: string }>();
  return row?.kind ?? null;
}

/** State changes and faults stay for 90 days. Receipts stay in the ledger. */
const DEVICE_EVENT_RETENTION_MS = 90 * 24 * 60 * 60_000;

export async function pruneDeviceEvents(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  now: number,
): Promise<void> {
  await db
    .prepare(
      "DELETE FROM device_event WHERE organisation_id = ? AND created_at < ?",
    )
    .bind(organisationId, now - DEVICE_EVENT_RETENTION_MS)
    .run();
}

export async function readDeviceAlertSetting(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
): Promise<DeviceAlertSetting | null> {
  const row = await db
    .prepare(
      `SELECT offline_delay_minutes
         FROM device_alert_setting WHERE organisation_id = ?`,
    )
    .bind(organisationId)
    .first<{ offline_delay_minutes: number }>();
  return row === null
    ? null
    : { offlineDelayMinutes: row.offline_delay_minutes };
}

export async function writeDeviceAlertSetting(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  setting: DeviceAlertSetting,
  now: number,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO device_alert_setting (
         organisation_id, offline_delay_minutes, updated_at
       ) VALUES (?, ?, ?)
       ON CONFLICT (organisation_id) DO UPDATE SET
         offline_delay_minutes = excluded.offline_delay_minutes,
         updated_at = excluded.updated_at
       WHERE offline_delay_minutes != excluded.offline_delay_minutes`,
    )
    .bind(organisationId, setting.offlineDelayMinutes, now)
    .run();
}

/** Stops every gateway and device of an Organisation that ends. */
export function revokeOrganisationDevicesStatements(
  session: OrganisationDatabaseSession,
  organisationId: OrganisationId,
  now: number,
): readonly D1PreparedStatement[] {
  return [
    session
      .prepare(
        `UPDATE device_gateway
            SET state = 'revoked', credential_sha256 = NULL, code_sha256 = NULL,
                code_expires_at = NULL, revoked_at = ?, revoked_by = 'platform'
          WHERE organisation_id = ? AND state != 'revoked'`,
      )
      .bind(now, organisationId),
  ];
}
