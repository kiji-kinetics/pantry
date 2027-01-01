import type { DeviceReadiness } from "@kiji-kinetics/control-api";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";
import type { BakeRunRecord } from "@kiji-kinetics/kitchen-control-api";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { BakeProposal } from "./records";
import type { BakeRunRunRecord } from "./run";

export type BakeDevices = Readonly<{
  listGateways(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
  ): Promise<
    readonly Readonly<{
      gatewayId: string;
      locationId: string;
      state: string;
    }>[]
  >;
  listDevices(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
  ): Promise<
    readonly Readonly<{
      deviceId: string;
      gatewayId: string;
      sourceKey: string;
      name: string;
      enrollment: string;
      capabilities: readonly Readonly<{ id: string }>[];
    }>[]
  >;
  readKitchenDeviceViews(
    env: Env,
    scope: OrganisationExecutionScope,
    input: Readonly<{ mayReadFaultText: boolean; now: number }>,
  ): Promise<
    Readonly<{
      devices: readonly Readonly<{
        deviceId: string;
        readiness: DeviceReadiness;
      }>[];
    }>
  >;
  findActiveDeviceWithCapability(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    input: Readonly<{ capabilityId: string; locationId: string }>,
  ): Promise<Readonly<{ deviceId: string; name: string }> | null>;
  reserveDeviceWork(
    env: Env,
    scope: OrganisationExecutionScope,
    input: Readonly<{
      deviceId: string;
      taskRef: string;
      runRef: string | null;
      label: string;
      now: number;
    }>,
  ): Promise<Readonly<{ ok: boolean }>>;
  changeDeviceWork(
    env: Env,
    scope: OrganisationExecutionScope,
    input: Readonly<{
      deviceId: string;
      taskRef: string;
      to: "idle";
      now: number;
    }>,
  ): Promise<boolean>;
}>;

type BakeNotices = Readonly<{
  announceProposal(
    env: Env,
    scope: OrganisationExecutionScope,
    proposal: BakeProposal,
    now: number,
  ): Promise<void>;
  announceRun(
    env: Env,
    scope: OrganisationExecutionScope,
    record: BakeRunRunRecord,
    revision: number,
    now: number,
  ): Promise<void>;
  tellOverBake(
    env: Env,
    scope: OrganisationExecutionScope,
    record: BakeRunRunRecord,
    risk: NonNullable<BakeRunRecord["unloadRisk"]>,
    now: number,
  ): Promise<void>;
}>;

export type BakeParts = Readonly<{
  devices: BakeDevices;
  notices: BakeNotices;
}>;

export const bakeParts = definePort<BakeParts>("bake_parts");
