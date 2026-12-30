import { env } from "cloudflare:workers";
import { expect } from "vitest";
import {
  parseDeviceActivity,
  type DeviceActivity,
  type KitchenDeviceView,
} from "@kiji-kinetics/control-api";

import { deviceFleetStub } from "@kiji-kinetics/area-devices-contract/server/fleet-stub";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

import {
  connectGateway,
  controlBase,
  credentialOf,
  deviceCommand,
  enrollGateway,
  readDeviceList,
  requireKitchenDevice,
  send,
  startGateway,
} from "./device-fleet-support";
import { runAlarmHandler } from "./durable-object-alarm-support";
import { GatewayRelayPump, shopGatewayAdapter } from "./gateway-relay-support";
import { network } from "./network";
import { organisationDatabase } from "./organisation-database";
import { installOperationsChannel } from "./slack-journey-support";
import { sideCaseSlack } from "./slack-side-case-support";

type Session = Readonly<{ session: IssuedControlSession }>;

/**
 * The real shop gateway with `sensors.json` and its broker in the relay
 * folder `home`, enrolled for the Organisation and connected: it answers
 * after Pantry's welcome. With `network`, it is `shop-gateway run` on a line
 * that `network/cut` and `network/restore` take away and bring back.
 */
export async function startSensorGateway(
  organisationId: string,
  owner: Session,
  home: string,
  sensors: Record<string, unknown>,
  options: Readonly<{ network?: boolean }> = {},
) {
  await shopGatewayAdapter("sensors/start", home, { sensors, ...options });
  const started = await startGateway(
    organisationId,
    owner.session,
    "Kitchen gateway",
  );
  const credential = await credentialOf(
    await enrollGateway(organisationId, started.gatewayId, started.code),
  );
  return { credential, ...(await joinSensorGateway(credential, home)) };
}

/** Gives the gateway's connection a socket of Pantry, until the welcome. */
export async function joinSensorGateway(credential: string, home: string) {
  const gateway = await connectGateway(credential);
  const pump = new GatewayRelayPump(gateway, home);
  await expect
    .poll(() => gateway.received.some((item) => item.type === "welcome"), {
      timeout: 20_000,
    })
    .toBe(true);
  return { gateway, pump };
}

/**
 * The owner confirms each waiting sensor, after a check of its model and
 * serial. Returns each device id by name.
 */
export async function confirmSensors(
  organisationId: string,
  owner: Session,
  sensors: readonly (readonly [
    name: string,
    serial: string,
    model: string,
    stationId: string,
  ])[],
): Promise<Record<string, string>> {
  const pending = await readDeviceList(organisationId, owner.session);
  const confirmed: Record<string, string> = {};
  for (const [name, serial, model, stationId] of sensors) {
    const device = requireKitchenDevice(pending, name);
    expect(device).toMatchObject({ hardware: "other", model, serial });
    const answer = await deviceCommand(
      controlBase(organisationId),
      owner.session,
      device.deviceId,
      "confirm",
      { name, stationId },
    );
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    confirmed[name] = device.deviceId;
  }
  return confirmed;
}

/**
 * What a person sees of the confirmed sensors: a device's row, and its latest
 * value of each measure ("21.5 °C").
 */
export function sensorReads(
  organisationId: string,
  staff: Session,
  confirmed: Record<string, string>,
) {
  const activity = async (name: string): Promise<DeviceActivity> => {
    const answer = await send(
      `${controlBase(organisationId)}/devices/${confirmed[name]}/activity`,
      staff.session,
      "GET",
    );
    const read = parseDeviceActivity(answer.body);
    if (read === null) throw new Error(JSON.stringify(answer.body));
    return read;
  };
  return {
    activity,
    device: async (name: string): Promise<KitchenDeviceView> =>
      requireKitchenDevice(
        await readDeviceList(organisationId, staff.session),
        name,
      ),
    latest: async (name: string): Promise<Record<string, string>> => {
      const values: Record<string, string> = {};
      for (const sample of [...(await activity(name)).samples].reverse())
        values[sample.name] = `${sample.value} ${sample.unit}`;
      return values;
    },
  };
}

/** The wait before a warning's card, as `areas/devices/server/alerts.ts` holds it. */
const WARNING_WAIT_MS = 5 * 60_000;

/**
 * The shop's operations Slack channel, for the cards of its sensors. The fake
 * Slack only records and answers. `cards` is what the channel shows now: each
 * card in the order of its post, with its newest text. An update changes its
 * card and posts no second one.
 */
export async function sensorSlack(
  organisationId: OrganisationId,
  owner: Readonly<{ identity: Readonly<{ userId: string }> }>,
) {
  await installOperationsChannel(organisationId, owner.identity.userId);
  const slack = sideCaseSlack();
  network.use(...slack.handlers);
  return {
    cards: (): string[] =>
      slack
        .posts()
        .map(
          (post) =>
            slack.calls.findLast((call) => call.ts === post.ts)?.text ??
            post.text,
        ),
    /** Every call to Slack: a post is a new card, an update changes one. */
    calls: () =>
      slack.calls.map(({ method, ts, text }) => ({ method, ts, text })),
    /**
     * The wait of a warning passes for the warnings that are open now: each
     * began five minutes earlier. Then the fleet Actor's alarm runs, as it
     * does at the end of the wait.
     */
    passWarningWait: async (): Promise<void> => {
      await organisationDatabase(organisationId)
        .prepare(
          `UPDATE device_alert SET opened_at = opened_at - ?
            WHERE organisation_id = ? AND kind = 'device_warning'
              AND notice_delivered_at IS NULL`,
        )
        .bind(WARNING_WAIT_MS, organisationId)
        .run();
      const scope = await requireOrganisationExecutionScope(
        env,
        organisationId,
      );
      const stub = deviceFleetStub(env, scope, "Main shop");
      if (stub === null) throw new Error("No fleet Actor");
      await runAlarmHandler(stub);
    },
  };
}
