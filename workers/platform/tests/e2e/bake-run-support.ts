import { expect } from "vitest";
import type {
  CobotTaskMessage,
  PlatformGatewayMessage,
} from "@kiji-kinetics/control-api";
import {
  parseBakeRunRead,
  type BakeAuthorityMode,
  type BakeRunRead,
  type BakeRunTaskView,
} from "@kiji-kinetics/kitchen-control-api";

import { env } from "cloudflare:workers";

import { deviceFleetStub } from "@kiji-kinetics/area-devices-contract/server/fleet-stub";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { organisationDatabase } from "./organisation-database";
import {
  applyFinancierWorkflow,
  levelOf,
  onlyProposal,
  openCounterShop,
  productOf,
  putLevel,
  readBoard,
} from "./bake-support";
import {
  CobotGatewayPump,
  cobotSession,
  controllerControl,
} from "./cobot-gateway-support";
import { shopGatewayAdapter } from "./gateway-relay-support";
import { operate } from "./operation-support";
import { operateSignedIn } from "./passkey-support";
import {
  connectGateway,
  controlBase,
  credentialOf,
  deviceCommand,
  enrollGateway,
  readDeviceList,
  requireKitchenDevice,
  send,
  type SimulatedGateway,
  startGateway,
} from "./device-fleet-support";

export const DEVICES = ["cobot-1", "cobot-2", "oven-1"] as const;
export const KITCHEN = "Main shop";

export type CobotKitchen = {
  readonly organisationId: string;
  readonly owner: IssuedControlSession;
  readonly home: string;
  readonly gatewayId: string;
  readonly credential: string;
  readonly shop: Awaited<ReturnType<typeof openCounterShop>>;
  gateway: SimulatedGateway;
  pump: CobotGatewayPump;
  readonly sentToGateway: PlatformGatewayMessage[];
};

export async function equipCobotKitchen(
  input: Readonly<{
    organisationId: string;
    owner: IssuedControlSession;
    ownerUserId: string;
    merchantId: string | null;
    home: string;
    timeScale: number;
    mode: BakeAuthorityMode;
    bakeSeconds: number;
    level?: Readonly<{ levelPieces: number; piecesPerGroup: number }>;
    day?: Parameters<typeof openCounterShop>[3];
  }>,
): Promise<CobotKitchen> {
  const { organisationId, owner, home } = input;
  const base = controlBase(organisationId);
  const shop = await openCounterShop(
    organisationId,
    input.ownerUserId,
    input.merchantId,
    input.day,
  );
  await applyFinancierWorkflow(organisationId, owner, input.bakeSeconds);
  await cobotSession("start", home, { timeScale: input.timeScale });
  const started = await startGateway(organisationId, owner, "Bakery gateway");
  const credential = await credentialOf(
    await enrollGateway(organisationId, started.gatewayId, started.code),
  );
  const gateway = await connectGateway(credential);
  const kitchen: CobotKitchen = {
    organisationId,
    owner,
    home,
    gatewayId: started.gatewayId,
    credential,
    shop,
    gateway,
    pump: new CobotGatewayPump(gateway, home),
    sentToGateway: gateway.received,
  };
  await expect
    .poll(() => gateway.received.some((item) => item.type === "welcome"), {
      timeout: 20_000,
    })
    .toBe(true);
  await expect
    .poll(
      async () =>
        (await readDeviceList(organisationId, owner)).devices.filter(
          (device) => device.kind === "kitchen_device",
        ).length,
      { timeout: 20_000 },
    )
    .toBe(3);
  const pending = await readDeviceList(organisationId, owner);
  for (const sourceKey of DEVICES) {
    const confirmed = await deviceCommand(
      base,
      owner,
      requireKitchenDevice(pending, sourceKey).deviceId,
      "confirm",
      { name: sourceKey, stationId: "station_bakery" },
    );
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
  }
  if (input.mode === "approval") {
    const set = await setAuthority(organisationId, owner, "approval");
    expect(set.status, JSON.stringify(set.body)).toBe(200);
  }
  const level = {
    ...levelOf(
      productOf(await readBoard(organisationId, owner)).inventoryItemId,
    ),
    ...input.level,
  };
  const levelSet = await putLevel(organisationId, owner, level);
  expect(levelSet.status, JSON.stringify(levelSet.body)).toBe(200);
  return kitchen;
}

export async function dropGateway(kitchen: CobotKitchen): Promise<void> {
  await kitchen.pump.stop();
  await kitchen.pump.toRelay({ relay: "disconnected" });
  await kitchen.gateway.close();
}

export async function reconnectGateway(kitchen: CobotKitchen): Promise<void> {
  const gateway = await connectGateway(kitchen.credential);
  gateway.socket.addEventListener("message", (event: MessageEvent) => {
    kitchen.sentToGateway.push(
      JSON.parse(String(event.data)) as PlatformGatewayMessage,
    );
  });
  kitchen.gateway = gateway;
  kitchen.pump = new CobotGatewayPump(gateway, kitchen.home);
  await kitchen.pump.toRelay({ relay: "connected" });
}

export async function closeCobotKitchen(kitchen: CobotKitchen): Promise<void> {
  await kitchen.pump.stop();
  await kitchen.gateway.close();
  await shopGatewayAdapter("relay/stop", kitchen.home);
}

export async function runActorIdOf(
  organisationId: string,
  proposalId: string,
): Promise<string> {
  const row = await organisationDatabase(organisationId)
    .prepare(
      "SELECT actor_id AS actorId FROM bake_run WHERE organisation_id = ? AND run_id = ?",
    )
    .bind(organisationId, proposalId)
    .first<{ actorId: string | null }>();
  const actorId = row?.actorId ?? null;
  if (actorId === null) throw new Error("The run has no Durable Object");
  return actorId;
}

export async function kitchenFleet(organisationId: string) {
  const scope = await OrganisationExecutionScope.resolve(
    env,
    organisationId as OrganisationId,
  );
  if (!scope.ok) throw new Error("No scope");
  const fleet = deviceFleetStub(env, scope.value, KITCHEN);
  if (fleet === null) throw new Error("No device fleet");
  return fleet;
}

export async function firstProposal(kitchen: CobotKitchen) {
  await kitchen.shop.runUntil("first_fall");
  return onlyProposal(kitchen.organisationId, kitchen.owner);
}

export function setAuthority(
  organisationId: string,
  session: IssuedControlSession,
  mode: BakeAuthorityMode,
) {
  const input = { kitchenLocation: KITCHEN };
  return mode === "approval"
    ? operateSignedIn(organisationId, { session }, "bake_authority.give", input)
    : operate(
        { organisationId },
        { session },
        "bake_authority.take_back",
        input,
      );
}

export async function readRun(
  organisationId: string,
  session: IssuedControlSession,
  proposalId: string,
): Promise<BakeRunRead> {
  const response = await send(
    `${controlBase(organisationId)}/bakes/proposals/${proposalId}/run`,
    session,
    "GET",
  );
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return parseBakeRunRead(response.body);
}

export function runAction(
  organisationId: string,
  session: IssuedControlSession,
  proposalId: string,
  body: Record<string, unknown>,
) {
  if (["pause", "resume", "stop"].includes(String(body.action)))
    return send(
      `${controlBase(organisationId)}/operations/bake_run.${String(body.action)}`,
      session,
      "POST",
      { input: { proposalId } },
    );
  return send(
    `${controlBase(organisationId)}/bakes/proposals/${proposalId}/run`,
    session,
    "POST",
    body,
  );
}

export async function runUntil(
  kitchen: Pick<CobotKitchen, "organisationId" | "owner">,
  proposalId: string,
  done: (read: BakeRunRead) => boolean,
  timeout = 120_000,
): Promise<BakeRunRead> {
  const until = Date.now() + timeout;
  let last: BakeRunRead | null = null;
  while (Date.now() < until) {
    const response = await send(
      `${controlBase(kitchen.organisationId)}/bakes/proposals/${proposalId}/run`,
      kitchen.owner,
      "GET",
    );
    if (response.status === 200) {
      last = parseBakeRunRead(response.body);
      if (done(last)) return last;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const run = last?.run;
  throw new Error(
    `The run did not get there: ${JSON.stringify({
      state: run?.state,
      hold: run?.hold,
      tasks: run?.view?.tasks.map((task) => [
        task.key,
        task.state,
        task.reason,
      ]),
      dispatches: run?.dispatches.map((item) => [item.step, item.state]),
    })}`,
  );
}

export type ControllerDevice = Readonly<{
  sourceKey: string;
  state: string;
  fault: unknown;
  operations: Readonly<Record<string, number>>;
  tasksStarted: number;
}>;

type ControllerTask = Readonly<{
  taskId: string;
  sourceKey: string;
  scripted: boolean;
  state: string;
  reason: string | null;
  carrierAt: string | null;
}>;

export async function controllerState(home: string) {
  const state = await controllerControl(home, { op: "state" });
  const devices = state.devices as readonly ControllerDevice[];
  const tasks = state.tasks as readonly ControllerTask[];
  const device = (sourceKey: string): ControllerDevice => {
    const found = devices.find((item) => item.sourceKey === sourceKey);
    if (found === undefined) throw new Error(`No controller ${sourceKey}`);
    return found;
  };
  const submitted = tasks.filter((task) => !task.scripted);
  return { state, device, tasks, submitted };
}

export function taskOf(read: BakeRunRead, key: string): BakeRunTaskView {
  const task = read.run.view?.tasks.find((item) => item.key === key);
  if (task === undefined) throw new Error(`No task ${key}`);
  return task;
}

export function sentTasks(
  messages: readonly PlatformGatewayMessage[],
): CobotTaskMessage[] {
  return messages.filter(
    (message): message is Extract<PlatformGatewayMessage, CobotTaskMessage> =>
      message.type === "cobot_task",
  );
}
