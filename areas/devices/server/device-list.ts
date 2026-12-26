import type {
  DeviceConnection,
  DeviceKind,
  DeviceView,
} from "@kiji-kinetics/control-api";
import { type MenuScreenSummary } from "@kiji-kinetics/cafe-control-api";
import { cafeServices } from "@kiji-kinetics/area-cafe-contract/server/cafe-services";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { shopMacDevices } from "./contract/shop-mac-devices";
import { readKitchenDeviceViews } from "./views";

/**
 * Each device of an Organisation, as the Devices page lists it (DEV-01): the
 * menu screens, the shop Macs, the payment terminals, the gateways and the
 * kitchen devices. The page and "what needs me" read this one list, so the
 * count of the devices that need attention is the same in both.
 *
 * When one kind cannot be read, the others still answer and
 * `unavailableKinds` names the kind that is missing.
 */
type DeviceListRead = Readonly<{
  devices: readonly DeviceView[];
  unavailableKinds: readonly DeviceKind[];
}>;

type DeviceListInput = Readonly<{
  /** The text of a fault is the device's own. An operator may read it. */
  mayReadFaultText: boolean;
  /** Only an admin or an owner reads where a Mac is on the network. */
  mayReadNetwork: boolean;
  now: number;
}>;

type DeviceRead = Readonly<{
  devices: readonly DeviceView[];
  complete: boolean;
}>;

export async function readDeviceList(
  env: Env,
  scope: OrganisationExecutionScope,
  input: DeviceListInput,
): Promise<DeviceListRead> {
  const reads = await Promise.allSettled([
    readScreens(env, scope),
    readMacs(env, scope, input),
    readTerminals(scope, input.now),
    readKitchen(env, scope, input),
  ]);
  const kinds: readonly (readonly DeviceKind[])[] = [
    ["menu_screen"],
    ["shop_mac"],
    ["payment_terminal"],
    ["gateway", "kitchen_device"],
  ];
  const devices: DeviceView[] = [];
  const unavailableKinds: DeviceKind[] = [];
  reads.forEach((read, index) => {
    if (read.status === "fulfilled") devices.push(...read.value.devices);
    if (read.status === "fulfilled" && read.value.complete) return;
    unavailableKinds.push(...(kinds[index] ?? []));
  });
  return { devices, unavailableKinds };
}

async function readKitchen(
  env: Env,
  scope: OrganisationExecutionScope,
  input: DeviceListInput,
): Promise<DeviceRead> {
  const views = await readKitchenDeviceViews(env, scope, {
    mayReadFaultText: input.mayReadFaultText,
    now: input.now,
  });
  return { devices: [...views.gateways, ...views.devices], complete: true };
}

async function readScreens(
  env: Env,
  scope: OrganisationExecutionScope,
): Promise<DeviceRead> {
  const screens = await cafeServices.use().readMenuScreenList(env, scope);
  return screens === null
    ? { devices: [], complete: false }
    : { devices: screens.map(screenView), complete: true };
}

function screenView(screen: MenuScreenSummary): DeviceView {
  const connection: DeviceConnection =
    screen.lastSeenAt === null
      ? { state: "never_connected" }
      : screen.connected
        ? { state: "connected", lastHeardAt: screen.lastSeenAt }
        : { state: "offline", lastHeardAt: screen.lastSeenAt };
  return {
    kind: "menu_screen",
    deviceId: screen.screenId,
    name: screen.name,
    connection,
    needsAttention: connection.state !== "connected",
    pairedAt: screen.pairedAt,
  };
}

async function readMacs(
  env: Env,
  scope: OrganisationExecutionScope,
  input: DeviceListInput,
): Promise<DeviceRead> {
  const macs = await shopMacDevices
    .use()
    .readShopMacDevices(env, scope.database, scope.organisationId, {
      mayReadNetwork: input.mayReadNetwork,
      now: input.now,
    });
  return { devices: macs.map((mac) => mac.view), complete: true };
}

async function readTerminals(
  scope: OrganisationExecutionScope,
  now: number,
): Promise<DeviceRead> {
  // The list does not use `paymentsLinked`, so it makes no Commerce call.
  const operations = await cafeServices.use().readTerminalOperations({
    db: scope.database,
    organisationId: scope.organisationId,
    now,
    linkedLocationIds: new Set(),
  });
  return {
    devices: operations.counters.map((counter) => ({
      kind: "payment_terminal",
      deviceId: counter.assignment.assignmentId,
      name: counter.pantryLocationId,
      connection: { state: "managed_by_provider" },
      needsAttention:
        counter.blockedReason !== null || counter.credentialHealth !== "active",
      simulated: counter.assignment.targetKind === "sandbox_simulated",
      blocked: counter.blockedReason !== null,
      credentialHealth: counter.credentialHealth,
    })),
    complete: operations.unreadableAssignments === 0,
  };
}
