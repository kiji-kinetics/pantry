import type { DeviceView } from "@kiji-kinetics/control-api";
import type { Env } from "@kiji-kinetics/kernel/env";
import { needsMe, type NeedsMePart } from "@kiji-kinetics/operations/needs-me";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import { readDeviceList } from "../device-list";

export const devicesNeedsMe: readonly NeedsMePart<Env>[] = [
  {
    id: "device_fault",
    role: "viewer",
    readers: "page_roles",
    run: async ({ env, scope, member, now }) => {
      const { devices, unavailableKinds } = await readDeviceList(env, scope, {
        mayReadFaultText: false,
        mayReadNetwork: false,
        now,
      });
      const items = devices
        .filter(({ needsAttention }) => needsAttention)
        .map((device) => ({ id: device.deviceId, what: whatIsWrong(device) }));
      if (unavailableKinds.length > 0 && items.length === 0)
        return { kind: "unavailable" };
      return needsMe(
        "devices",
        roleMayOperate(member.role),
        items,
        unavailableKinds.length > 0,
      );
    },
  },
];

function whatIsWrong(device: DeviceView): string {
  switch (device.kind) {
    case "gateway":
      return `Gateway ${device.name}: ${device.connection.state === "connected" ? "needs an update" : "no connection"}`;
    case "kitchen_device": {
      const { readiness, faultCode } = device;
      return `${device.name}: ${readiness.kind === "blocked" ? readiness.reason.replaceAll("_", " ") : readiness.kind}${faultCode === null ? "" : ` (${faultCode})`}`;
    }
    case "menu_screen":
      return `Menu screen ${device.name}: ${device.connection.state === "never_connected" ? "never connected" : "no connection"}`;
    case "shop_mac":
      return `${device.name}: no connection`;
    case "payment_terminal":
      return `Payment terminal of ${device.name}: ${device.blocked ? "blocked" : "its payment account needs attention"}`;
    default:
      return device satisfies never;
  }
}
