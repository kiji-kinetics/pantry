import { expect, it } from "vitest";
import {
  parseDeviceActivity,
  type CobotTask,
  type GatewayMessage,
} from "@kiji-kinetics/control-api";

import {
  CobotGatewayPump,
  cobotSession,
  controllerControl,
} from "./cobot-gateway-support";
import { shopGatewayAdapter } from "./gateway-relay-support";
import {
  connectGateway,
  controlBase,
  credentialOf,
  deviceCommand,
  deviceShop,
  enrollGateway,
  readDeviceList,
  requireKitchenDevice,
  send,
  startGateway,
} from "./device-fleet-support";

const HOME = "cobot-gateway";
const TIME_SCALE = 5;
const DEVICES = ["cobot-1", "cobot-2", "oven-1"] as const;

it(
  "S3: two cobots and the oven enroll behind the adapter, a pause and a resume reach the controller, the relay replays a duplicate task, asks status after a restart, and a revoke closes the socket",
  { timeout: 300_000 },
  cobotGatewayJourney,
);

function dispatchId(): string {
  return `dsp_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

function load(group: number, shelf: number): CobotTask {
  return {
    kind: "move_mould_group",
    mouldGroup: group,
    from: { station: "cold_rack", shelf: group },
    to: { station: "oven", shelf },
  };
}

type ControllerDevice = Readonly<{
  sourceKey: string;
  state: string;
  operations: Readonly<Record<string, number>>;
  tasksStarted: number;
}>;

async function controllerState() {
  const state = await controllerControl(HOME, { op: "state" });
  const devices = state.devices as readonly ControllerDevice[];
  const device = (sourceKey: string) => {
    const found = devices.find((item) => item.sourceKey === sourceKey);
    if (found === undefined) throw new Error(`No controller ${sourceKey}`);
    return found;
  };
  return { state, device };
}

type Ack = Extract<GatewayMessage, { type: "ack" }>;

async function controlBeforeTheHello(
  pump: CobotGatewayPump,
  known: string,
  acks: () => readonly Ack[],
) {
  const damagedHellos = async () =>
    Number((await cobotSession("hello", HOME)).damagedHellos);
  await cobotSession("hello", HOME, { damaged: true });
  await expect.poll(damagedHellos, { timeout: 10_000 }).toBe(1);
  const sentAt = Date.now();
  const refusedTask = dispatchId();
  await pump.toRelay({
    type: "cobot_task",
    requestId: refusedTask,
    sourceKey: "cobot-1",
    runId: "run-s3",
    taskId: "load-group-3",
    task: load(3, 3),
  });
  for (const type of ["pause", "stop"] as const)
    await pump.toRelay({
      type,
      requestId: `${type}-before-hello`,
      sourceKey: "cobot-1",
    });
  await expect
    .poll(
      () =>
        acks()
          .slice(-2)
          .map((ack) => [ack.requestId, ack.outcome]),
      { timeout: 4_000 },
    )
    .toEqual([
      ["pause-before-hello", "done"],
      ["stop-before-hello", "done"],
    ]);
  const answeredMs = Date.now() - sentAt;
  expect(await damagedHellos()).toBe(1);
  expect((await controllerState()).device("cobot-1").state).toBe("stopped");
  expect(pump.reports(refusedTask)).toEqual([
    expect.objectContaining({
      state: "rejected",
      reason: "controller_offline",
    }),
  ]);

  await cobotSession("hello", HOME, { damaged: false });
  const before = pump.reports(known).length;
  await expect
    .poll(
      async () => {
        await pump.toRelay({
          type: "cobot_inquire",
          requestId: known,
          sourceKey: "cobot-1",
        });
        return pump
          .reports(known)
          .slice(before)
          .some((report) => !report.replayed);
      },
      { timeout: 20_000, interval: 500 },
    )
    .toBe(true);
  return { answeredMs, reconnectedAfterMs: Date.now() - sentAt };
}

async function cobotGatewayJourney(): Promise<void> {
  const { owner, staff, viewer, organisationId } = await deviceShop("cobots");
  const base = controlBase(organisationId);
  const started = await cobotSession("start", HOME, { timeScale: TIME_SCALE });
  const evidence: Record<string, unknown> = {
    controllerReady: started.ready,
  };

  const gatewayStart = await startGateway(
    organisationId,
    owner.session,
    "Bakery gateway",
  );
  const credential = await credentialOf(
    await enrollGateway(
      organisationId,
      gatewayStart.gatewayId,
      gatewayStart.code,
    ),
  );
  let gateway = await connectGateway(credential);
  let pump = new CobotGatewayPump(gateway, HOME);
  await expect
    .poll(
      () => gateway.received.some((message) => message.type === "welcome"),
      {
        timeout: 20_000,
      },
    )
    .toBe(true);
  const hello = pump.fromRelay.find((message) => message.type === "hello");
  expect(
    hello?.type === "hello"
      ? hello.devices.map((device) => device.sourceKey)
      : [],
  ).toEqual([...DEVICES]);

  const pending = await readDeviceList(organisationId, viewer.session);
  for (const sourceKey of DEVICES)
    expect(requireKitchenDevice(pending, sourceKey)).toMatchObject({
      enrollment: "pending",
      hardware: sourceKey === "oven-1" ? "appliance" : "cobot",
      readiness: { kind: "blocked", reason: "pending" },
    });
  expect(
    (
      await deviceCommand(
        base,
        staff.session,
        requireKitchenDevice(pending, "cobot-1").deviceId,
        "confirm",
        { name: "cobot-1", stationId: "station_bakery" },
      )
    ).status,
  ).toBeGreaterThanOrEqual(403);
  for (const sourceKey of DEVICES) {
    const confirmed = await deviceCommand(
      base,
      owner.session,
      requireKitchenDevice(pending, sourceKey).deviceId,
      "confirm",
      { name: sourceKey, stationId: "station_bakery" },
    );
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
  }
  const confirmed = await readDeviceList(organisationId, owner.session);
  for (const sourceKey of DEVICES)
    expect(requireKitchenDevice(confirmed, sourceKey).readiness).toEqual({
      kind: "ready",
    });
  evidence.confirmedDevices = DEVICES.map((sourceKey) =>
    requireKitchenDevice(confirmed, sourceKey),
  );

  const cobot = requireKitchenDevice(confirmed, "cobot-1");
  const device = `${base}/devices/${cobot.deviceId}`;
  expect(
    (await deviceCommand(base, staff.session, cobot.deviceId, "pause")).status,
  ).toBe(200);
  await expect
    .poll(
      async () =>
        parseDeviceActivity(
          (await send(`${device}/activity`, staff.session, "GET")).body,
        )?.events.filter((event) => event.kind === "gateway_done").length,
      { timeout: 20_000 },
    )
    .toBe(1);
  expect((await controllerState()).device("cobot-1").state).toBe("paused");
  expect(
    requireKitchenDevice(
      await readDeviceList(organisationId, viewer.session),
      "cobot-1",
    ).readiness,
  ).toEqual({ kind: "blocked", reason: "paused" });
  expect(
    (await deviceCommand(base, staff.session, cobot.deviceId, "resume")).status,
  ).toBe(200);
  await expect
    .poll(
      async () =>
        parseDeviceActivity(
          (await send(`${device}/activity`, staff.session, "GET")).body,
        )?.events.filter((event) => event.kind === "gateway_done").length,
      { timeout: 20_000 },
    )
    .toBe(2);
  await expect
    .poll(async () => (await controllerState()).device("cobot-1").state)
    .toBe("idle");
  evidence.pauseAndResume = parseDeviceActivity(
    (await send(`${device}/activity`, staff.session, "GET")).body,
  )?.events;

  const first = dispatchId();
  const firstTask = {
    type: "cobot_task",
    requestId: first,
    sourceKey: "cobot-1",
    runId: "run-s3",
    taskId: "load-group-1",
    task: load(1, 1),
  } as const;
  await pump.toRelay(firstTask);
  await expect
    .poll(() => pump.reports(first).at(-1)?.state, { timeout: 60_000 })
    .toBe("completed");
  const firstStates = pump.reports(first).map((report) => report.state);
  expect(firstStates[0]).toBe("accepted");
  expect(firstStates).toContain("running");
  const firstEnd = pump.reports(first).at(-1)!;
  expect(firstEnd).toMatchObject({
    carrierAt: "destination",
    observedSeconds: 38.5,
    replayed: false,
  });
  const sequences = pump.reports(first).map((report) => report.sequence);
  expect(sequences).toEqual([...sequences].sort((left, right) => left - right));

  const before = pump.reports(first).length;
  await pump.toRelay(firstTask);
  await expect
    .poll(() => pump.reports(first).slice(before))
    .toEqual([expect.objectContaining({ state: "completed", replayed: true })]);
  const afterDuplicate = (await controllerState()).device("cobot-1");
  expect(afterDuplicate.operations.submit).toBe(1);
  expect(afterDuplicate.tasksStarted).toBe(1);
  await pump.toRelay({
    type: "cobot_inquire",
    requestId: first,
    sourceKey: "cobot-1",
  });
  await expect
    .poll(() => pump.reports(first).slice(before + 1))
    .toEqual([
      expect.objectContaining({ state: "completed", replayed: false }),
    ]);

  const second = dispatchId();
  await pump.toRelay({
    type: "cobot_task",
    requestId: second,
    sourceKey: "cobot-2",
    runId: "run-s3",
    taskId: "load-group-2",
    task: load(2, 2),
  });
  await expect
    .poll(() => pump.reports(second).at(-1)?.state, { timeout: 20_000 })
    .toBe("running");
  const clock = pump.fromRelay.find(
    (message): message is Extract<GatewayMessage, { type: "cobot_clock" }> =>
      message.type === "cobot_clock",
  );
  await pump.stop();
  const firstRelay = pump;
  await gateway.close();
  await shopGatewayAdapter("relay/restart", HOME);
  const duringRestart = (await controllerState()).state
    .tasks as readonly Readonly<{
    taskId: string;
    state: string;
  }>[];
  expect(duringRestart.find((task) => task.taskId === second)?.state).toBe(
    "running",
  );
  gateway = await connectGateway(credential);
  pump = new CobotGatewayPump(gateway, HOME);
  await expect
    .poll(() => pump.reports(second).at(-1)?.state, { timeout: 60_000 })
    .toBe("completed");
  const cobot2 = (await controllerState()).device("cobot-2");
  expect(cobot2.operations.submit).toBe(1);
  expect(cobot2.operations.status).toBeGreaterThanOrEqual(1);
  expect(cobot2.tasksStarted).toBe(1);
  expect(pump.reports(second).every((report) => !report.replayed)).toBe(true);

  expect(clock?.clocks.map((entry) => entry.sourceKey).sort()).toEqual([
    ...DEVICES,
  ]);

  await pump.toRelay({
    type: "stop",
    requestId: "stop-cobot-2",
    sourceKey: "cobot-2",
  });
  await pump.toRelay({
    type: "resume",
    requestId: "resume-cobot-2",
    sourceKey: "cobot-2",
  });
  await controllerControl(HOME, { op: "freeze", device: "oven-1" });
  await pump.toRelay({
    type: "pause",
    requestId: "pause-frozen-oven",
    sourceKey: "oven-1",
  });
  const acks = () =>
    pump.fromRelay.filter(
      (message): message is Extract<GatewayMessage, { type: "ack" }> =>
        message.type === "ack",
    );
  await expect
    .poll(() => acks().map((ack) => [ack.requestId, ack.outcome]), {
      timeout: 15_000,
    })
    .toEqual([
      ["stop-cobot-2", "done"],
      ["resume-cobot-2", "done"],
      ["pause-frozen-oven", "refused"],
    ]);
  await controllerControl(HOME, { op: "clear", device: "oven-1" });

  evidence.beforeHello = await controlBeforeTheHello(pump, first, acks);

  await controllerControl(HOME, {
    op: "inject",
    device: "cobot-1",
    fault: "arm_stop",
  });
  await expect
    .poll(
      async () =>
        requireKitchenDevice(
          await readDeviceList(organisationId, owner.session),
          "cobot-1",
        ),
      { timeout: 20_000 },
    )
    .toMatchObject({ health: "fault", faultCode: "ARM_STOP" });
  await controllerControl(HOME, { op: "clear", device: "cobot-1" });
  await expect
    .poll(
      async () =>
        requireKitchenDevice(
          await readDeviceList(organisationId, owner.session),
          "cobot-1",
        ),
      { timeout: 20_000 },
    )
    .toMatchObject({ health: "ok", faultCode: null });

  expect(gateway.socket.readyState).toBe(WebSocket.OPEN);
  const revoked = await deviceCommand(
    base,
    owner.session,
    gatewayStart.gatewayId,
    "revoke",
  );
  expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
  expect(await gateway.closed).toBe(4403);
  await pump.stop();

  evidence.reports = {
    [first]: [...firstRelay.reports(first), ...pump.reports(first)],
    [second]: {
      beforeRestart: firstRelay.reports(second),
      afterRestart: pump.reports(second),
    },
  };
  evidence.acks = acks();
  evidence.clock = clock;
  evidence.controller = (await controllerState()).state;
  const artifact = await shopGatewayAdapter("relay/artifact", HOME, {
    folder: "plan-24",
    name: "cobot-gateway-journey",
    artifact: evidence,
  });
  await shopGatewayAdapter("relay/stop", HOME);
  console.log(
    "COBOT_GATEWAY_EVIDENCE",
    JSON.stringify({ file: artifact.file }),
  );
}
