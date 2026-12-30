import type { DeviceView, VoiceEngineId } from "@kiji-kinetics/control-api";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { definePort } from "@kiji-kinetics/kernel/port";

export type ShopMacDevice = Readonly<{
  view: Variant<DeviceView, "shop_mac">;
  engineChoice: VoiceEngineId;
}>;

export type ShopMacDevices = Readonly<{
  readShopMacDevices(
    env: Env,
    db: OrganisationDatabase,
    organisationId: OrganisationId,
    options: Readonly<{ mayReadNetwork: boolean; now: number }>,
  ): Promise<readonly ShopMacDevice[]>;
}>;

export const shopMacDevices = definePort<ShopMacDevices>("shop_mac_devices");
