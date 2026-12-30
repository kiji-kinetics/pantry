import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";

export type DeviceEnrollmentState =
  "pending" | "active" | "restricted" | "revoked";

type DeviceListing = Readonly<{
  name: string;
  enrollment: DeviceEnrollmentState;
}>;

export type DeviceReads = Readonly<{
  listDevices(
    db: OrganisationDatabase,
    organisationId: OrganisationId,
  ): Promise<readonly DeviceListing[]>;
}>;

export const deviceReads = definePort<DeviceReads>("device_reads");
