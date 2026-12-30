import { deviceFleetStub } from "@kiji-kinetics/area-devices-contract/server/fleet-stub";
import type {
  DeviceCommand,
  DeviceCommandResult,
  Run,
} from "@kiji-kinetics/area-devices-contract/server/device-commands";
import {
  closeRemovedDeviceAlerts,
  closeResultUnknownAlert,
  openResultUnknownAlert,
  syncDeviceHealthAlerts,
} from "./alerts";
import {
  eventStatement,
  hasAssignedTask,
  limitsStatement,
  listGatewayDevices,
  readDevice,
  readEventByIdempotencyKey,
  readGateway,
  takesTasks,
  type DeviceRecord,
  type GatewayRecord,
} from "./store";

export type { DeviceCommand } from "@kiji-kinetics/area-devices-contract/server/device-commands";

/**
 * What a person or an agent can do to a gateway or a device (Plan 85). The
 * operations of Devices (`operations/commands.ts`) and the bake runs share
 * these commands, so each one has the same checks, record and receipt. Each
 * operation states the role and who decides: an action that stops work is
 * easy, and one that starts work, widens access or changes a mapping needs
 * more authority.
 */

/** The record of a command: a gateway (`dgw_…`) or a device behind one. */
export type DeviceSubject =
  | Readonly<{ kind: "gateway"; gateway: GatewayRecord }>
  | Readonly<{ kind: "device"; device: DeviceRecord }>;

export async function readDeviceSubject(
  scope: Run["scope"],
  subjectId: string,
): Promise<DeviceSubject | null> {
  if (subjectId.startsWith("dgw_")) {
    const gateway = await readGateway(
      scope.database,
      scope.organisationId,
      subjectId,
    );
    return gateway === null ? null : { kind: "gateway", gateway };
  }
  const device = await readDevice(
    scope.database,
    scope.organisationId,
    subjectId,
  );
  return device === null ? null : { kind: "device", device };
}

/**
 * Whether the record takes the command as it is now. The command path and
 * the card of an operation read this one answer, so nobody gets a card for a
 * step that the record refuses.
 */
export function deviceCommandOpen(
  subject: DeviceSubject,
  command: DeviceCommand,
): boolean {
  if (subject.kind === "gateway")
    return (
      (command.kind === "rename" || command.kind === "revoke") &&
      subject.gateway.state !== "revoked"
    );
  const { device } = subject;
  if (device.enrollment === "revoked") return command.kind === "settle";
  switch (command.kind) {
    case "confirm":
      return device.enrollment === "pending";
    case "move":
      return device.enrollment !== "pending";
    case "restrict":
      return device.enrollment === "active";
    case "lift":
      return device.enrollment === "restricted";
    case "pause":
      return device.enrollment !== "pending" && !device.paused;
    case "resume":
      return device.paused;
    case "settle":
      return device.work.state === "result_unknown";
    // Limits are for a confirmed device that only reports. A device that
    // takes tasks has its own checks in each task.
    case "limits":
      return device.enrollment !== "pending" && !takesTasks(device);
    case "rename":
    case "revoke":
      return true;
  }
}

export async function runDeviceCommand(
  input: Run &
    Readonly<{
      subjectId: string;
      command: DeviceCommand;
    }>,
): Promise<DeviceCommandResult> {
  const { scope, subjectId, command } = input;
  if (input.idempotencyKey !== null) {
    const replay = await readEventByIdempotencyKey(
      scope.database,
      scope.organisationId,
      input.idempotencyKey,
    );
    if (replay !== null)
      return replay.subjectId === subjectId
        ? { ok: true, receiptId: replay.eventId, replayed: true }
        : { ok: false, code: "device_state_conflict" };
  }
  const subject = await readDeviceSubject(scope, subjectId);
  if (subject === null) return { ok: false, code: "device_not_found" };
  if (!deviceCommandOpen(subject, command)) return conflict();
  return subject.kind === "gateway"
    ? runGatewayCommand(input, subject.gateway, command)
    : runKitchenDeviceCommand(input, subject.device, command);
}

async function runGatewayCommand(
  run: Run,
  gateway: GatewayRecord,
  command: DeviceCommand,
): Promise<DeviceCommandResult> {
  const { scope, now } = run;
  const db = scope.database;
  const organisationId = scope.organisationId;
  const receiptId = newReceiptId();
  switch (command.kind) {
    case "rename": {
      await db.batch([
        db
          .prepare(
            "UPDATE device_gateway SET name = ? WHERE gateway_id = ? AND organisation_id = ?",
          )
          .bind(command.name, gateway.gatewayId, organisationId),
        event(run, gateway.gatewayId, "renamed", receiptId, {
          name: command.name,
        }),
      ]);
      return done(receiptId);
    }
    case "revoke": {
      const devices = await listGatewayDevices(
        db,
        organisationId,
        gateway.gatewayId,
      );
      const inFlight = devices.filter(hasAssignedTask);
      await db.batch([
        db
          .prepare(
            `UPDATE device_gateway
                SET state = 'revoked', credential_sha256 = NULL,
                    code_sha256 = NULL, code_expires_at = NULL, revoked_at = ?,
                    revoked_by = ?
              WHERE gateway_id = ? AND organisation_id = ?`,
          )
          .bind(now, run.actor.id, gateway.gatewayId, organisationId),
        db
          .prepare(
            `UPDATE device_enrollment
                SET state = 'revoked', revoked_at = ?, restrict_reason = NULL,
                    work_state = CASE WHEN work_state IN ('reserved', 'running')
                      THEN 'result_unknown' ELSE work_state END
              WHERE gateway_id = ? AND organisation_id = ?
                AND state != 'revoked'`,
          )
          .bind(now, gateway.gatewayId, organisationId),
        event(run, gateway.gatewayId, "revoked", receiptId, {}),
      ]);
      await closeGatewaySocket(run, gateway);
      for (const device of inFlight)
        await openResultUnknownAlert(run.env, scope, device, now);
      await closeRemovedDeviceAlerts(
        run.env,
        scope,
        devices.filter((device) => device.enrollment !== "revoked"),
        now,
      );
      return done(receiptId);
    }
    default:
      return conflict();
  }
}

async function runKitchenDeviceCommand(
  run: Run,
  device: DeviceRecord,
  command: DeviceCommand,
): Promise<DeviceCommandResult> {
  const { scope, now } = run;
  const db = scope.database;
  const organisationId = scope.organisationId;
  const receiptId = newReceiptId();
  const update = (assignments: string, ...values: readonly unknown[]) =>
    db
      .prepare(
        `UPDATE device_enrollment SET ${assignments}
          WHERE device_id = ? AND organisation_id = ?`,
      )
      .bind(...values, device.deviceId, organisationId);
  switch (command.kind) {
    case "confirm": {
      await db.batch([
        update(
          "state = 'active', verified_at = ?, name = ?, station_id = ?",
          now,
          command.name,
          command.stationId,
        ),
        event(run, device.deviceId, "confirmed", receiptId, {
          name: command.name,
          stationId: command.stationId,
        }),
      ]);
      // A fault that stood before the confirmation reaches Slack now, under
      // the name that the person gave.
      if (device.health === "fault" || device.health === "warning")
        await syncDeviceHealthAlerts(
          run.env,
          scope,
          [
            {
              before: device,
              changes: [
                {
                  device: {
                    ...device,
                    enrollment: "active",
                    name: command.name,
                  },
                  at: now,
                },
              ],
            },
          ],
          now,
        );
      return done(receiptId);
    }
    case "rename": {
      await db.batch([
        update("name = ?", command.name),
        event(run, device.deviceId, "renamed", receiptId, {
          name: command.name,
        }),
      ]);
      return done(receiptId);
    }
    case "move": {
      await db.batch([
        update("station_id = ?", command.stationId),
        event(run, device.deviceId, "moved", receiptId, {
          stationId: command.stationId,
        }),
      ]);
      return done(receiptId);
    }
    case "restrict": {
      await db.batch([
        update(
          "state = 'restricted', restrict_reason = ?, restricted_at = ?",
          command.reason,
          now,
        ),
        event(run, device.deviceId, "restricted", receiptId, {
          reason: command.reason,
        }),
      ]);
      return done(receiptId);
    }
    case "lift": {
      await db.batch([
        update(
          "state = 'active', restrict_reason = NULL, restricted_at = NULL",
        ),
        event(run, device.deviceId, "restriction_lifted", receiptId, {}),
      ]);
      return done(receiptId);
    }
    case "pause": {
      await db.batch([
        update("paused_at = ?, pause_acknowledged_at = NULL", now),
        event(run, device.deviceId, "pause_requested", receiptId, {}),
      ]);
      await tellGateway(run, device, {
        type: "pause",
        requestId: `${receiptId}:${device.deviceId}`,
        sourceKey: device.sourceKey,
      });
      return done(receiptId);
    }
    case "resume": {
      await db.batch([
        update("paused_at = NULL, pause_acknowledged_at = NULL"),
        event(run, device.deviceId, "resumed", receiptId, {}),
      ]);
      await tellGateway(run, device, {
        type: "resume",
        requestId: `${receiptId}:${device.deviceId}`,
        sourceKey: device.sourceKey,
      });
      return done(receiptId);
    }
    case "settle": {
      await db.batch([
        update(
          "work_state = 'idle', work_task_ref = NULL, work_run_ref = NULL, work_label = NULL, work_at = ?",
          now,
        ),
        event(run, device.deviceId, "result_checked", receiptId, {}),
      ]);
      await closeResultUnknownAlert(run.env, scope, device, now);
      return done(receiptId);
    }
    case "limits": {
      await db.batch([
        limitsStatement(db, {
          organisationId,
          deviceId: device.deviceId,
          limits: command.limits,
          inForce: false,
          now,
        }),
        event(run, device.deviceId, "limits_changed", receiptId, {
          limits: command.limits,
        }),
      ]);
      // A gateway with no socket gets the limits at its next hello.
      const fleet = await fleetOfDevice(run, device);
      await fleet?.stub
        .sensorLimitsChanged(fleet.gatewayId, device.sourceKey, command.limits)
        .catch(() => undefined);
      return done(receiptId);
    }
    case "revoke": {
      const inFlight = hasAssignedTask(device);
      await db.batch([
        update(
          `state = 'revoked', revoked_at = ?, restrict_reason = NULL,
           work_state = CASE WHEN work_state IN ('reserved', 'running')
             THEN 'result_unknown' ELSE work_state END`,
          now,
        ),
        event(run, device.deviceId, "revoked", receiptId, {}),
      ]);
      if (inFlight) await openResultUnknownAlert(run.env, scope, device, now);
      await closeRemovedDeviceAlerts(run.env, scope, [device], now);
      await tellFleetOfRevoke(run, device);
      return done(receiptId);
    }
  }
}

function event(
  run: Run,
  subjectId: string,
  kind: string,
  receiptId: string,
  detail: Readonly<Record<string, unknown>>,
): D1PreparedStatement {
  return eventStatement(run.scope.database, {
    eventId: receiptId,
    organisationId: run.scope.organisationId,
    subjectId,
    kind,
    actor: run.actor,
    detail,
    idempotencyKey: run.idempotencyKey,
    now: run.now,
  });
}

function newReceiptId(): string {
  return `devt_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

function done(receiptId: string): DeviceCommandResult {
  return { ok: true, receiptId, replayed: false };
}

function conflict(): DeviceCommandResult {
  return { ok: false, code: "device_state_conflict" };
}

async function closeGatewaySocket(
  run: Run,
  gateway: GatewayRecord,
): Promise<void> {
  const stub = deviceFleetStub(run.env, run.scope, gateway.locationId);
  // The credential is refused now. An open socket also ends at its next
  // summary, when the Actor reads the revocation.
  await stub?.closeGateway(gateway.gatewayId).catch(() => undefined);
}

/** The device fleet Actor of the device's gateway, or null. */
async function fleetOfDevice(run: Run, device: DeviceRecord) {
  const gateway = await readGateway(
    run.scope.database,
    run.scope.organisationId,
    device.gatewayId,
  );
  if (gateway === null) return null;
  const stub = deviceFleetStub(run.env, run.scope, gateway.locationId);
  return stub === null ? null : { stub, gatewayId: gateway.gatewayId };
}

/**
 * A bake run that uses the device holds at once (Plan 24 S6). The gateway of
 * a device that only reports can forget it.
 */
async function tellFleetOfRevoke(
  run: Run,
  device: DeviceRecord,
): Promise<void> {
  const fleet = await fleetOfDevice(run, device);
  await fleet?.stub
    .deviceRevoked(fleet.gatewayId, device.sourceKey, !takesTasks(device))
    .catch(() => undefined);
}

async function tellGateway(
  run: Run,
  device: DeviceRecord,
  message: Readonly<{
    type: "pause" | "resume";
    requestId: string;
    sourceKey: string;
  }>,
): Promise<void> {
  const fleet = await fleetOfDevice(run, device);
  // Pantry already stopped its own dispatch. The Actor keeps the command until
  // the gateway answers it, so a gateway with no socket gets it at its hello.
  await fleet?.stub
    .sendDeviceCommand({
      gatewayId: fleet.gatewayId,
      deviceId: device.deviceId,
      message,
    })
    .catch(() => false);
}
