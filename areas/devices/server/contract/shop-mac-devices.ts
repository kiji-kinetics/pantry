import type { DeviceView, VoiceEngineId } from "@kiji-kinetics/control-api";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";

/** A shop Mac as the Devices page and the agent's `device_read` see it. */
export type ShopMacDevice = Readonly<{
  view: Variant<DeviceView, "shop_mac">;
  /** The engine that a manager chose. The Mac changes to it after its download. */
  engineChoice: VoiceEngineId;
}>;

/**
 * The shop Macs of an Organisation. The voice surface keeps the Mac
 * records, and the Worker registers the implementation (`worker-ports.ts`).
 */
export type ShopMacDevices = Readonly<{
  /**
   * The shop's Macs that are not revoked. Only a member who may configure
   * the Organisation reads where a Mac is on the network.
   */
  readShopMacDevices(
    env: Env,
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    options: Readonly<{ mayReadNetwork: boolean; now: number }>,
  ): Promise<readonly ShopMacDevice[]>;
}>;

export const shopMacDevices = definePort<ShopMacDevices>("shop_mac_devices");
