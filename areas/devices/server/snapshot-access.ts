import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { memberHasCapability } from "@kiji-kinetics/control/worker/authorization";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";

/**
 * An admin or an owner may ask for and see snapshots. An operator needs a
 * grant on `device.camera.read`, and the Organisation must have that
 * capability on, so an admin can remove the access in one place.
 */
export async function memberMayUseSnapshots(
  member: Parameters<typeof memberHasCapability>[0],
): Promise<boolean> {
  if (roleMayConfigure(member.membership.role)) return true;
  return memberHasCapability(member, CAPABILITY_KEYS.deviceCameraRead);
}
