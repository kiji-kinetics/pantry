import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";
import { parseScreenPairing } from "@kiji-kinetics/control-api/portal/screen-pairing";
import {
  parsePanelWorkspace,
  parsePanelFeed,
} from "@kiji-kinetics/control-api/portal/touchscreen";
import { isRecord, sha256Hex } from "@kiji-kinetics/std";
import {
  connectGateway,
  credentialOf,
  enrollGateway,
  found,
  helloAndWait,
  readDeviceList,
  requireKitchenDevice,
  startGateway,
  deviceShop,
  deviceCommand,
  controlBase,
  send,
} from "./device-fleet-support";
import { operate } from "./operation-support";
import { PUBLIC_ORIGIN } from "./hibernatable-socket-support";

const screens = PUBLIC_ORIGIN + "/v1/screens";
function timer(minutes: number) {
  return {
    id: "rest",
    label: "Dough rest",
    content: { kind: "timer", minutes },
    rect: { x: 16, y: 64, width: 240, height: 160 },
  };
}
async function start(path: string) {
  const result = await exports.default.fetch(screens + "/" + path, {
    method: "POST",
  });
  const pairing = parseScreenPairing(await result.json());
  if (!pairing) throw new Error("No pairing code");
  return pairing;
}
function receive(path: string, token: string, revision?: number) {
  return exports.default.fetch(screens + "/" + path, {
    method: revision === undefined ? "GET" : "POST",
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
    },
    body: revision === undefined ? undefined : JSON.stringify({ revision }),
  });
}
async function requestGrants(credential: string) {
  const response = await exports.default.fetch(
    PUBLIC_ORIGIN + "/v1/device-gateways/panels",
    {
      method: "POST",
      headers: {
        authorization: "Bearer " + credential,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        origin: "https://192.168.1.25:8443",
        ca: "-----BEGIN CERTIFICATE-----\nYWJj\n-----END CERTIFICATE-----\n",
      }),
    },
  );
  expect(response.status).toBe(200);
  return response.json();
}
it("isolates draft changes, claims a panel once and waits for the exact applied revision", async () => {
  const shop = await deviceShop("panel");
  const url = controlBase(shop.organisationId) + "/devices/panels";
  const bench = { layoutId: "bench", name: "Bench" };
  const input = { ...bench, expected: 0, widgets: [timer(12)] };
  expect(
    (await operate(shop, shop.viewer, "touchscreen.save", input)).status,
  ).toBe(404);
  const saved = await operate(shop, shop.staff, "touchscreen.save", input);
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  expect(
    (
      await operate(shop, shop.staff, "touchscreen.save", {
        ...bench,
        expected: 0,
        widgets: [timer(4)],
      })
    ).status,
  ).toBe(409);
  const tv = await start("pairings");
  expect(
    (
      await operate(shop, shop.owner, "touchscreen.pair", {
        code: tv.code,
        name: "TV",
      })
    ).status,
  ).toBe(404);
  const pairing = await start("panel-pairings");
  const pair = { code: pairing.code, name: "Bench" };
  const path = "pairings/" + pairing.pairingId;
  expect((await receive(path, "wrong")).status).toBe(401);
  expect(
    (await operate(shop, shop.staff, "touchscreen.pair", pair)).status,
  ).toBe(404);
  const claimed = await operate(shop, shop.owner, "touchscreen.pair", pair);
  expect(claimed.status, JSON.stringify(claimed.body)).toBe(200);
  const answer = await (await receive(path, pairing.secret)).json();
  if (!isRecord(answer) || typeof answer.token !== "string")
    throw new Error("Pairing failed");
  const token = answer.token;
  expect((await receive(path, pairing.secret)).status).toBe(404);
  expect((await receive("feed", token)).status).toBe(401);
  const workspace = parsePanelWorkspace(
    (await send(url, shop.owner.session, "GET")).body,
  );
  const id = workspace?.panels[0]?.id;
  if (!id) throw new Error("Missing screen");
  expect(workspace?.draft.widgets).toEqual(input.widgets);
  expect(
    parsePanelFeed(await (await receive("panel", token)).json())?.widgets,
  ).toEqual([]);
  const publish = { id, layoutId: bench.layoutId, draft: 1, expected: 0 };
  expect(
    (await operate(shop, shop.staff, "touchscreen.publish", publish)).status,
  ).toBe(404);
  const published = await operate(
    shop,
    shop.owner,
    "touchscreen.publish",
    publish,
  );
  expect(published.status, JSON.stringify(published.body)).toBe(200);
  expect(
    (
      await operate(shop, shop.staff, "touchscreen.save", {
        ...bench,
        expected: 1,
        widgets: [timer(18)],
      })
    ).status,
  ).toBe(200);
  expect(
    parsePanelFeed(await (await receive("panel", token)).json())?.widgets,
  ).toEqual(input.widgets);
  expect((await receive("panel", token, 2)).status).toBe(409);
  expect((await receive("panel", token, 1)).status).toBe(200);
  expect(
    parsePanelWorkspace((await send(url, shop.owner.session, "GET")).body)
      ?.panels[0]?.applied,
  ).toBe(1);
  const second = await start("panel-pairings");
  const secondName = "Fermentation";
  expect(
    (
      await operate(shop, shop.owner, "touchscreen.pair", {
        code: second.code,
        name: secondName,
      })
    ).status,
  ).toBe(200);
  const secondAnswer = await (
    await receive("pairings/" + second.pairingId, second.secret)
  ).json();
  if (!isRecord(secondAnswer) || typeof secondAnswer.token !== "string")
    throw new Error("Second panel did not pair");
  const later = parsePanelWorkspace(
    (await send(url, shop.staff.session, "GET")).body,
  );
  const secondId = later?.panels.find(
    (screen) => screen.name === secondName,
  )?.id;
  if (!secondId) throw new Error("Missing second screen");
  const proof = {
    layoutId: "layout_" + crypto.randomUUID().replaceAll("-", ""),
    name: "Proofing",
  };
  const proofWidgets = [timer(45)];
  expect(
    (
      await operate(shop, shop.staff, "touchscreen.save", {
        ...proof,
        expected: 0,
        widgets: proofWidgets,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await operate(shop, shop.owner, "touchscreen.publish", {
        id: secondId,
        layoutId: proof.layoutId,
        draft: 1,
        expected: 0,
      })
    ).status,
  ).toBe(200);
  expect(
    parsePanelFeed(await (await receive("panel", token)).json())?.widgets,
  ).toEqual(input.widgets);
  expect(
    parsePanelFeed(await (await receive("panel", secondAnswer.token)).json())
      ?.widgets,
  ).toEqual(proofWidgets);
  expect(
    (
      await operate(shop, shop.owner, "touchscreen.publish", {
        id,
        layoutId: proof.layoutId,
        draft: 1,
        expected: 1,
      })
    ).status,
  ).toBe(200);
  expect((await receive("panel", token, 1)).status).toBe(409);
  const restored = await send(
    url + "?layout=bench&version=1",
    shop.staff.session,
    "GET",
  );
  expect(restored.body).toEqual(input.widgets);
  expect(
    (
      await operate(shop, shop.staff, "touchscreen.save", {
        ...bench,
        expected: 2,
        widgets: restored.body,
      })
    ).status,
  ).toBe(200);
  expect(
    parsePanelFeed(await (await receive("panel", token)).json())?.widgets,
  ).toEqual(proofWidgets);
  expect(
    (
      await operate(shop, shop.owner, "touchscreen.publish", {
        id,
        layoutId: bench.layoutId,
        draft: 3,
        expected: 2,
      })
    ).status,
  ).toBe(200);
  const rollback = parsePanelFeed(await (await receive("panel", token)).json());
  expect(rollback?.revision).toBe(3);
  expect(rollback?.widgets).toEqual(input.widgets);
  expect(
    parsePanelFeed(await (await receive("panel", secondAnswer.token)).json())
      ?.widgets,
  ).toEqual(proofWidgets);
  const { organisationId, owner } = shop;
  const bakery = await startGateway(organisationId, owner.session, "Bakery");
  const credential = await credentialOf(
    await enrollGateway(organisationId, bakery.gatewayId, bakery.code),
  );
  const gateway = await connectGateway(credential);
  try {
    await helloAndWait(gateway, [
      found("esphome:kiji-bench", "Bench", { kind: "other", capabilities: [] }),
    ]);
    const { deviceId } = requireKitchenDevice(
      await readDeviceList(organisationId, owner.session),
      "Bench",
    );
    const confirmed = await deviceCommand(
      controlBase(organisationId),
      owner.session,
      deviceId,
      "confirm",
      { name: "Bench", stationId: "station_bakery" },
    );
    expect(confirmed.status).toBe(200);
    gateway.send({
      type: "samples",
      samples: [
        {
          sourceKey: "esphome:kiji-bench",
          name: "temperature",
          unit: "°C",
          value: 23.4,
        },
        {
          sourceKey: "esphome:kiji-bench",
          name: "humidity",
          unit: "%",
          value: 64,
        },
      ],
    });
    const sensor = {
      id: "sensor",
      label: "Room",
      rect: { x: 16, y: 64, width: 240, height: 160 },
      content: {
        kind: "reading",
        binding: { kind: "measure", deviceId, name: "humidity", unit: "%" },
      },
    };
    expect(
      (
        await operate(shop, owner, "touchscreen.save", {
          ...bench,
          expected: 3,
          widgets: [sensor],
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await operate(shop, owner, "touchscreen.publish", {
          layoutId: bench.layoutId,
          id,
          draft: 4,
          expected: 0,
        })
      ).status,
    ).toBe(409);
    const update = await operate(shop, owner, "touchscreen.publish", {
      layoutId: bench.layoutId,
      id,
      draft: 4,
      expected: 3,
    });
    expect(update.status, JSON.stringify(update.body)).toBe(200);
    const live = await (await receive("panel", token)).json();
    expect(parsePanelFeed(live)?.facts).toEqual([
      { kind: "value", points: [{ at: expect.any(Number), value: 64 }] },
    ]);
    expect(JSON.stringify(live)).not.toContain("temperature");
    expect(await requestGrants(credential)).toEqual({ grants: [] });
    const deviceResponse = await exports.default.fetch(screens + "/panel", {
      headers: {
        authorization: "Bearer " + token,
        "X-Panel-LAN": "1",
        "X-Panel-Firmware": "Guition/1.0",
      },
    });
    const provisioned = await deviceResponse.json();
    if (
      !isRecord(provisioned) ||
      !isRecord(provisioned.local) ||
      typeof provisioned.local.token !== "string"
    )
      throw new Error("No scoped LAN grant");
    expect(provisioned.local.origin).toBe("https://192.168.1.25:8443");
    const oversized = timer(15);
    oversized.label = "W".repeat(32);
    expect(
      (
        await operate(shop, owner, "touchscreen.save", {
          ...bench,
          expected: 4,
          widgets: [oversized],
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await operate(shop, owner, "touchscreen.publish", {
          layoutId: bench.layoutId,
          id,
          draft: 5,
          expected: 4,
        })
      ).status,
    ).toBe(422);
    const retained = parsePanelWorkspace(
      (await send(url, owner.session, "GET")).body,
    );
    expect(
      retained?.panels.find((panel) => panel.id === id)?.assignment,
    ).toEqual({ layoutId: bench.layoutId, draft: 4 });
    expect(retained?.draft.versions).not.toContain(5);
    const verifier = await sha256Hex(provisioned.local.token);
    expect(await requestGrants(credential)).toEqual({
      grants: [
        {
          id,
          revision: 4,
          hash: verifier,
          bindings: [
            { sourceKey: "esphome:kiji-bench", measure: "humidity", unit: "%" },
          ],
        },
      ],
    });
    expect((await receive("panel", provisioned.local.token)).status).toBe(401);
    const tvFeed = await (await receive("panel", token)).json();
    expect(tvFeed).not.toHaveProperty("local");
    expect((await receive("panel", token, 1)).status).toBe(409);
  } finally {
    await gateway.close();
  }
  expect(
    (await operate(shop, shop.owner, "touchscreen.remove", { id })).status,
  ).toBe(200);
  expect((await receive("panel", token)).status).toBe(401);
  expect(await requestGrants(credential)).toEqual({ grants: [] });
});
