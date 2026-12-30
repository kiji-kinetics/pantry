import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import {
  parseDeviceActivity,
  parseDeviceHistory,
  type DeviceHistoryEntry,
} from "@kiji-kinetics/control-api";

import { deviceFleetStub } from "@kiji-kinetics/area-devices-contract/server/fleet-stub";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import {
  connectGateway,
  controlBase,
  credentialOf,
  deviceCommand,
  deviceShop,
  enrollGateway,
  found,
  gatewaySocketResponse,
  helloAndWait,
  readDeviceList,
  requireGatewayRow,
  requireKitchenDevice,
  send,
  startGateway,
} from "./device-fleet-support";
import { network } from "./network";
import {
  ORGANISATION_ID,
  installSlackActorFixture,
} from "./slack-journey-support";
import { sideCaseSlack } from "./slack-side-case-support";
import { runAlarmHandler } from "./durable-object-alarm-support";
import { saveShopHours } from "./operation-support";

/**
 * Plan 85, journeys J2, J3 and J4, with a simulated gateway that speaks the real
 * protocol over the real socket route. The fake Slack only records and answers.
 */
it(
  "J2: enrolls a gateway with a one-time code, and a found device waits for a person",
  { timeout: 180_000 },
  enrollmentJourney,
);
it(
  "J3: samples and a fault reach the page, and a silent gateway makes one Slack card only during shop hours",
  { timeout: 180_000 },
  faultJourney,
);
it(
  "J4: revoking a gateway closes its socket and refuses its credential",
  { timeout: 180_000 },
  revokeJourney,
);

async function enrollmentJourney(): Promise<void> {
  const { owner, staff, viewer, organisationId } = await deviceShop("fleet");
  const base = controlBase(organisationId);

  // 1. Only an admin or an owner starts an enrollment.
  const refused = await send(
    `${base}/devices/gateways`,
    staff.session,
    "POST",
    {
      name: "Bakery gateway",
      locationId: "Main shop",
    },
  );
  expect(refused.status).toBeGreaterThanOrEqual(403);
  const first = await startGateway(
    organisationId,
    owner.session,
    "Bakery gateway",
  );
  expect(first.command).toContain(first.code);

  // 2. A wrong code and an expired code are refused. The right code works one
  //    time.
  expect(
    (await enrollGateway(organisationId, first.gatewayId, "x".repeat(43)))
      .status,
  ).toBe(401);
  const expired = await startGateway(
    organisationId,
    owner.session,
    "Old gateway",
  );
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  await scope.database
    .prepare(
      "UPDATE device_gateway SET code_expires_at = ? WHERE gateway_id = ?",
    )
    .bind(Date.now() - 1_000, expired.gatewayId)
    .run();
  expect(
    (await enrollGateway(organisationId, expired.gatewayId, expired.code))
      .status,
  ).toBe(401);
  const credential = await credentialOf(
    await enrollGateway(organisationId, first.gatewayId, first.code),
  );
  expect(
    (await enrollGateway(organisationId, first.gatewayId, first.code)).status,
  ).toBe(401);
  expect(credential.startsWith(`sgw1.${organisationId}.`)).toBe(true);

  // 3. A socket needs the true credential.
  expect((await gatewaySocketResponse(`${credential}x`)).status).toBe(401);
  const gateway = await connectGateway(credential);

  // 4. What the gateway finds stays pending.
  await helloAndWait(gateway, [
    found("cobot-1", "Tray cobot"),
    found("oven-1", "Oven", { kind: "appliance" }),
  ]);
  const listed = await readDeviceList(organisationId, viewer.session);
  expect(requireGatewayRow(listed, first.gatewayId)).toMatchObject({
    enrollment: "active",
    serviceVersion: "0.1.0",
    deviceCount: 2,
    needsAttention: false,
    connection: { state: "connected" },
  });
  const cobot = requireKitchenDevice(listed, "Tray cobot");
  expect(cobot).toMatchObject({
    enrollment: "pending",
    needsAttention: true,
    readiness: { kind: "blocked", reason: "pending" },
  });

  // 5. A viewer and an operator cannot confirm. The owner confirms, and the
  //    same request again gives the same receipt.
  const confirm = (member: typeof owner, key?: string) =>
    deviceCommand(
      base,
      member.session,
      cobot.deviceId,
      "confirm",
      { name: "Tray cobot", stationId: "station_bakery" },
      key,
    );
  for (const member of [viewer, staff])
    expect((await confirm(member)).status).toBeGreaterThanOrEqual(403);
  const key = crypto.randomUUID();
  const confirmed = await confirm(owner, key);
  expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
  expect(confirmed.body).toMatchObject({
    outcome: {
      deviceId: cobot.deviceId,
      changed: true,
      receiptId: expect.stringMatching(/^devt_/u),
    },
    said: { en: "The device is confirmed." },
  });
  expect((await confirm(owner, key)).body).toMatchObject({
    outcome: (confirmed.body as { outcome: unknown }).outcome,
  });
  expect(
    requireKitchenDevice(
      await readDeviceList(organisationId, owner.session),
      "Tray cobot",
    ),
  ).toMatchObject({
    enrollment: "active",
    stationId: "station_bakery",
    needsAttention: false,
    readiness: { kind: "ready" },
  });

  // 6. A second gateway cannot report on the first gateway's device.
  const second = await startGateway(
    organisationId,
    owner.session,
    "Bar gateway",
  );
  const secondCredential = await credentialOf(
    await enrollGateway(organisationId, second.gatewayId, second.code),
  );
  const intruder = await connectGateway(secondCredential);
  await helloAndWait(intruder, []);
  intruder.send({
    type: "health",
    reports: [
      {
        sourceKey: "cobot-1",
        health: "fault",
        faultCode: "E1",
        faultText: "false report",
      },
    ],
  });
  await expect
    .poll(() => intruder.received.map((message) => message.type))
    .toContain("refused");
  expect(
    requireKitchenDevice(
      await readDeviceList(organisationId, owner.session),
      "Tray cobot",
    ).health,
  ).toBe("not_reported");

  // 7. The same hello adds nothing. New capabilities start a new revision.
  await helloAndWait(gateway, [
    found("cobot-1", "Other name", {
      capabilities: [{ id: "move_tray", label: "Move a tray", revision: 2 }],
    }),
    found("oven-1", "Oven", { kind: "appliance" }),
  ]);
  const after = await readDeviceList(organisationId, owner.session);
  expect(requireKitchenDevice(after, "Tray cobot")).toMatchObject({
    revision: 2,
    enrollment: "active",
  });
  expect(
    after.devices.filter((device) => device.kind === "kitchen_device"),
  ).toHaveLength(2);

  // 8. An operator restricts. Only an admin lifts it. Rename stays open to
  //    the operator, and a move is not.
  const device = `${base}/devices/${cobot.deviceId}`;
  const command = (
    member: typeof owner,
    name: Parameters<typeof deviceCommand>[3],
    fields?: Readonly<Record<string, unknown>>,
  ) => deviceCommand(base, member.session, cobot.deviceId, name, fields);
  expect(
    (await command(staff, "restrict", { reason: "Guard check" })).status,
  ).toBe(200);
  expect(
    requireKitchenDevice(
      await readDeviceList(organisationId, owner.session),
      "Tray cobot",
    ),
  ).toMatchObject({
    restrictReason: "Guard check",
    readiness: { kind: "blocked", reason: "restricted" },
  });
  expect((await command(staff, "lift")).status).toBeGreaterThanOrEqual(403);
  expect((await command(owner, "lift")).status).toBe(200);
  expect(
    (await command(staff, "move", { stationId: "station_bar" })).status,
  ).toBeGreaterThanOrEqual(403);

  // 9. A pause reaches the gateway, and its answer goes on the record.
  const paused = await command(staff, "pause");
  expect(paused.status).toBe(200);
  await expect
    .poll(() => gateway.received.find((message) => message.type === "pause"))
    .toMatchObject({ sourceKey: "cobot-1" });
  const pause = gateway.received.find((message) => message.type === "pause");
  if (pause?.type !== "pause") throw new Error("No pause");
  gateway.send({ type: "ack", requestId: pause.requestId, outcome: "done" });
  const activity = `${device}/activity`;
  await expect
    .poll(async () =>
      parseDeviceActivity(
        (await send(activity, staff.session, "GET")).body,
      )?.events.map((event) => event.kind),
    )
    .toContain("gateway_done");
  expect(
    requireKitchenDevice(
      await readDeviceList(organisationId, viewer.session),
      "Tray cobot",
    ).readiness,
  ).toEqual({ kind: "blocked", reason: "paused" });
  expect(
    (await send(activity, viewer.session, "GET")).status,
  ).toBeGreaterThanOrEqual(403);
  // The charts of the page: the cobot's last 24 hours end in the pause, and
  // after the resume they end with no pause. A viewer reads no history.
  const lastState = async () =>
    (await readHistory(organisationId, staff.session, cobot.deviceId)).spans.at(
      -1,
    )?.state;
  expect(await lastState()).toBe("paused");
  expect(
    (await send(`${base}/devices/history`, viewer.session, "GET")).status,
  ).toBeGreaterThanOrEqual(403);
  expect((await command(staff, "resume")).status).toBe(200);
  expect(await lastState()).toBe("ok");

  // 10. A message that the protocol does not hold ends the connection.
  gateway.raw(JSON.stringify({ type: "shell", command: "ls" }));
  expect(await gateway.closed).toBe(1008);
  await intruder.close();
}

async function faultJourney(): Promise<void> {
  const fixture = await installSlackActorFixture();
  const slack = sideCaseSlack();
  network.use(...slack.handlers);
  const organisationId = ORGANISATION_ID;
  const session = fixture.ownerSession;
  const base = controlBase(organisationId);
  const scope = await requireOrganisationExecutionScope(env, organisationId);

  const bakery = await startGateway(organisationId, session, "Bakery gateway");
  const credential = await credentialOf(
    await enrollGateway(organisationId, bakery.gatewayId, bakery.code),
  );
  const gateway = await connectGateway(credential);
  const devices = [
    found("cobot-1", "Tray cobot"),
    found("door-1", "Door servo", { kind: "servo" }),
  ];
  await helloAndWait(gateway, devices);
  const pending = await readDeviceList(organisationId, session);
  for (const name of ["Tray cobot", "Door servo"]) {
    const confirmed = await deviceCommand(
      base,
      session,
      requireKitchenDevice(pending, name).deviceId,
      "confirm",
      { name, stationId: "station_bakery" },
    );
    expect(confirmed.status).toBe(200);
  }
  const cobotId = requireKitchenDevice(pending, "Tray cobot").deviceId;

  // 1. A samples report keeps one value a minute, for this gateway's devices.
  gateway.send({
    type: "samples",
    samples: [
      { sourceKey: "cobot-1", name: "load", value: 12, unit: "%" },
      { sourceKey: "cobot-1", name: "load", value: 41, unit: "%" },
    ],
  });
  const activity = `${base}/devices/${cobotId}/activity`;
  await expect
    .poll(async () => {
      const read = parseDeviceActivity(
        (await send(activity, session, "GET")).body,
      );
      return read?.samples.map((sample) => sample.value);
    })
    .toEqual([41]);

  // 2. A device fault with no task reaches only the page.
  gateway.send({
    type: "health",
    reports: [
      {
        sourceKey: "door-1",
        health: "fault",
        faultCode: "E02",
        faultText: null,
      },
    ],
  });
  await expect
    .poll(
      async () =>
        requireKitchenDevice(
          await readDeviceList(organisationId, session),
          "Door servo",
        ).needsAttention,
    )
    .toBe(true);
  expect(slack.posts()).toHaveLength(0);
  // The charts of the page: the servo's last 24 hours end in the fault, in
  // one line with no gap. The cobot has no fault, and its measure is the load.
  const servo = await readHistory(
    organisationId,
    session,
    requireKitchenDevice(pending, "Door servo").deviceId,
  );
  // The servo's spans start at its record, which its gateway's first hello
  // made: a new device has no lost day before it (Plan 150).
  expect(servo.spans.map((span) => span.state)).toEqual(["ok", "fault"]);
  expect(servo.spans[1]?.from).toBe(servo.spans[0]?.to);
  expect(servo.reading).toBeNull();
  const cobot = await readHistory(organisationId, session, cobotId);
  expect(cobot.spans.map((span) => span.state)).toEqual(["ok"]);
  expect(cobot.reading).toMatchObject({ name: "load", unit: "%" });
  expect(cobot.reading?.points.map((point) => point.value)).toEqual([41]);

  // 3. A gateway with no task goes silent outside shop hours: the page shows
  //    it, and Slack stays quiet. Inside shop hours, one card goes out after
  //    the delay.
  const bar = await startGateway(organisationId, session, "Bar gateway");
  const barGateway = await connectGateway(
    await credentialOf(
      await enrollGateway(organisationId, bar.gatewayId, bar.code),
    ),
  );
  await helloAndWait(barGateway, []);
  await barGateway.close();
  const stub = deviceFleetStub(env, scope, "Main shop");
  if (stub === null) throw new Error("No fleet Actor");
  await runInDurableObject(stub, (_instance, state) => {
    state.storage.sql.exec(
      "UPDATE gateway_presence SET last_heard_at = ? WHERE gateway_id = ?",
      Date.now() - 10 * 60_000,
      bar.gatewayId,
    );
  });
  // The shop hours of the Shop hours page (Plan 102) decide when an alert
  // goes out: today is a closed special day, so the alert waits.
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
  const week = Array.from({ length: 7 }, () => ({
    closed: false,
    opensAtMinute: 0,
    closesAtMinute: 1440,
  }));
  const hours = (special: Readonly<Record<string, unknown>>) => ({
    hours: {
      timeZone: "UTC",
      week,
      specialDays: [{ date: today, reason: "Stocktaking", ...special }],
    },
    specialDaysFrom: today,
  });
  const closed = await saveShopHours(
    { organisationId },
    { session },
    hours({ closed: true, opensAtMinute: 0, closesAtMinute: 1440 }),
  );
  expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  await runAlarmHandler(stub);
  await expect
    .poll(async () =>
      requireGatewayRow(
        await readDeviceList(organisationId, session),
        bar.gatewayId,
      ),
    )
    .toMatchObject({ needsAttention: true, connection: { state: "offline" } });
  expect(slack.posts()).toHaveLength(0);
  expect(
    (await readHistory(organisationId, session, bar.gatewayId)).spans.at(-1)
      ?.state,
  ).toBe("offline");
  // The same date opens now: one card goes out.
  await saveShopHours(
    { organisationId },
    { session },
    hours({
      closed: false,
      opensAtMinute: minute,
      closesAtMinute: Math.min(1440, minute + 120),
    }),
  );
  await runInDurableObject(stub, () => undefined);
  await runAlarmHandler(stub);
  await expect
    .poll(() => slack.posts().map((post) => post.text), { timeout: 20_000 })
    .toHaveLength(1);
  expect(slack.posts()[0]?.text).toContain("Bar gateway");
  await gateway.close();
}

/** The last 24 hours of one device, as the Devices page reads them. */
async function readHistory(
  organisationId: string,
  session: Parameters<typeof send>[1],
  deviceId: string,
): Promise<DeviceHistoryEntry> {
  const read = await send(
    `${controlBase(organisationId)}/devices/history`,
    session,
    "GET",
  );
  const entry = parseDeviceHistory(read.body)?.devices.find(
    (item) => item.deviceId === deviceId,
  );
  if (entry === undefined) throw new Error(JSON.stringify(read.body));
  return entry;
}

async function revokeJourney(): Promise<void> {
  const { owner, staff, viewer, organisationId } = await deviceShop("fleet");
  const base = controlBase(organisationId);
  const started = await startGateway(
    organisationId,
    owner.session,
    "Bakery gateway",
  );
  const credential = await credentialOf(
    await enrollGateway(organisationId, started.gatewayId, started.code),
  );
  const gateway = await connectGateway(credential);
  await helloAndWait(gateway, [found("cobot-1", "Tray cobot")]);
  const cobot = requireKitchenDevice(
    await readDeviceList(organisationId, owner.session),
    "Tray cobot",
  );
  await deviceCommand(base, owner.session, cobot.deviceId, "confirm", {
    name: "Tray cobot",
    stationId: "station_bakery",
  });

  // 1. An operator and a viewer cannot revoke.
  const revoke = (member: typeof owner) =>
    deviceCommand(base, member.session, started.gatewayId, "revoke");
  for (const member of [staff, viewer])
    expect((await revoke(member)).status).toBeGreaterThanOrEqual(403);
  expect(gateway.socket.readyState).toBe(WebSocket.OPEN);

  // 2. The owner revokes. The socket closes within 5 s, and the credential is
  //    refused.
  const at = Date.now();
  const revoked = await revoke(owner);
  expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
  expect(await gateway.closed).toBe(4403);
  expect(Date.now() - at).toBeLessThan(5_000);
  expect((await gatewaySocketResponse(credential)).status).toBe(401);

  // 3. The page shows the gateway and its device as revoked.
  const after = await readDeviceList(organisationId, owner.session);
  expect(requireGatewayRow(after, started.gatewayId)).toMatchObject({
    enrollment: "revoked",
    needsAttention: false,
    connection: { state: "closed" },
  });
  expect(requireKitchenDevice(after, "Tray cobot")).toMatchObject({
    enrollment: "revoked",
    readiness: { kind: "blocked", reason: "revoked" },
  });
}
