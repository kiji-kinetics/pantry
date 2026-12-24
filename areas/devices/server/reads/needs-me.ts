import type { Env } from "@kiji-kinetics/kernel/env";
import { needsMe, type NeedsMePart } from "@kiji-kinetics/operations/needs-me";
import { roleMayOperate } from "@kiji-kinetics/tenancy/data/control-plane";
import { readKitchenDeviceViews } from "../views";

/** The parts of the devices in "what needs me" (FND-12). */
export const devicesNeedsMe: readonly NeedsMePart<Env>[] = [
  {
    id: "device_fault",
    role: "viewer",
    readers: "page_roles",
    run: async ({ env, scope, member, now }) => {
      const { gateways, devices } = await readKitchenDeviceViews(env, scope, {
        // The text of a fault is the device's own, so the item has its code.
        mayReadFaultText: false,
        now,
      });
      return needsMe("devices", roleMayOperate(member.role), [
        ...gateways
          .filter(({ needsAttention }) => needsAttention)
          .map(({ deviceId, name, connection }) => ({
            id: deviceId,
            what: `Gateway ${name}: ${connection.state === "connected" ? "needs an update" : "no connection"}`,
          })),
        ...devices
          .filter(({ needsAttention }) => needsAttention)
          .map(({ deviceId, name, readiness, faultCode }) => ({
            id: deviceId,
            what: `${name}: ${readiness.kind === "blocked" ? readiness.reason.replaceAll("_", " ") : readiness.kind}${faultCode === null ? "" : ` (${faultCode})`}`,
          })),
      ]);
    },
  },
];
