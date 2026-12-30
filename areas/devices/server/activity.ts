import type { DeviceActivity } from "@kiji-kinetics/control-api";
import {
  deviceFleetStub,
  type DeviceMeasure,
  type DeviceSample,
  type DeviceFleetRpc,
} from "@kiji-kinetics/area-devices-contract/server/fleet-stub";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";

import {
  listDeviceEvents,
  readDevice,
  readGateway,
  type DeviceEventRecord,
  type DeviceRecord,
  type GatewayRecord,
} from "./store";
import { describeDeviceEvent } from "./views";

const ACTIVITY_EVENTS = 50;
const ACTIVITY_SAMPLES = 240;

type ActivitySubject =
  | Readonly<{ kind: "gateway"; gateway: GatewayRecord }>
  | Readonly<{
      kind: "device";
      device: DeviceRecord;
      gateway: GatewayRecord | null;
    }>;

export async function findDeviceSubject(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  subjectId: string,
): Promise<ActivitySubject | null> {
  if (!subjectId.startsWith("dev_")) {
    const gateway = await readGateway(db, organisationId, subjectId);
    return gateway === null ? null : { kind: "gateway", gateway };
  }
  const device = await readDevice(db, organisationId, subjectId);
  return device === null
    ? null
    : {
        kind: "device",
        device,
        gateway: await readGateway(db, organisationId, device.gatewayId),
      };
}

async function measured<Item>(
  env: Env,
  scope: OrganisationExecutionScope,
  subject: ActivitySubject,
  ask: (
    fleet: DurableObjectStub<DeviceFleetRpc>,
    device: DeviceRecord,
  ) => Promise<readonly Item[]>,
): Promise<readonly Item[] | null> {
  if (subject.kind === "gateway" || subject.gateway === null) return [];
  const fleet = deviceFleetStub(env, scope, subject.gateway.locationId);
  return fleet === null
    ? null
    : ask(fleet, subject.device).catch((): null => null);
}

export async function readDeviceActivity(
  env: Env,
  scope: OrganisationExecutionScope,
  subjectId: string,
): Promise<DeviceActivity | null> {
  const { database: db, organisationId } = scope;
  const subject = await findDeviceSubject(db, organisationId, subjectId);
  if (subject === null) return null;
  const [events, samples] = await Promise.all([
    listDeviceEvents(db, organisationId, subjectId, { limit: ACTIVITY_EVENTS }),
    measured<DeviceSample>(env, scope, subject, async (fleet, device) =>
      fleet.samples(device.gatewayId, device.sourceKey, ACTIVITY_SAMPLES),
    ),
  ]);
  return {
    ok: true,
    events: events.map((event) => ({
      eventId: event.eventId,
      kind: event.kind,
      actorKind: event.actorKind,
      text: describeDeviceEvent(event),
      createdAt: event.createdAt,
    })),
    samples: [...(samples ?? [])],
  };
}

type DeviceWindow = Readonly<{
  subject: ActivitySubject;
  events: readonly DeviceEventRecord[];
  measures: readonly DeviceMeasure[];
}>;

export async function readDeviceWindow(
  env: Env,
  scope: OrganisationExecutionScope,
  subjectId: string,
  window: Readonly<{
    start: number;
    end: number;
    parts: number;
    limit: number;
  }>,
): Promise<DeviceWindow | "missing" | "unavailable"> {
  const { database: db, organisationId } = scope;
  const subject = await findDeviceSubject(db, organisationId, subjectId);
  if (subject === null) return "missing";
  const [events, measures] = await Promise.all([
    listDeviceEvents(db, organisationId, subjectId, window),
    measured<DeviceMeasure>(env, scope, subject, async (fleet, device) =>
      fleet.measures(device.gatewayId, device.sourceKey, {
        start: window.start,
        end: window.end,
        parts: window.parts,
      }),
    ),
  ]);
  return measures === null ? "unavailable" : { subject, events, measures };
}
