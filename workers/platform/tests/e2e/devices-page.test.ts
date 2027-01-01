import { env, exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  parseDeviceList,
  VOICE_MAC_HEARTBEAT_FRESH_MS,
  type DeviceList,
  type DeviceView,
} from "@kiji-kinetics/control-api";
import { parseMenuBoardSummaries } from "@kiji-kinetics/cafe-control-api";
import { parseScreenPairing } from "@kiji-kinetics/control-api/portal/screen-pairing";
import {
  parseTerminalAssignment,
  type TerminalAssignment,
} from "@kiji-kinetics/commerce-contracts";
import { isRecord } from "@kiji-kinetics/std";

import { ensureCreatedOrganisationActor } from "@kiji-kinetics/agent/control/organisation-runtime";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import { activateTerminalAssignment } from "@kiji-kinetics/area-cafe/server/data/terminal-assignment-store";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import {
  commerceClient,
  commerceHeaders,
  commerceWorkspace,
  connectCommerceFixture,
} from "./commerce-support";
import {
  PUBLIC_ORIGIN,
  controlReadHeaders,
} from "./hibernatable-socket-support";
import {
  enrollVoiceMac,
  installAnsweringVoiceDns,
  voiceMacRequest,
} from "./voice-mac-support";
import { createBoard, boardOperation } from "./menu-board-journey-support";

it(
  "shows a shop's screen, Mac and terminal in one list, with the Mac's address for admins only",
  { timeout: 180_000 },
  devicesJourney,
);

let removeVoiceDns: () => void = () => {};
beforeEach(() => {
  removeVoiceDns = installAnsweringVoiceDns(
    "zone_devices",
    "voice-devices.test",
  );
});
afterEach(() => removeVoiceDns());

async function devicesJourney(): Promise<void> {
  const owner = await commerceClient(`devices-owner-${crypto.randomUUID()}`);
  const viewer = await commerceClient(`devices-viewer-${crypto.randomUUID()}`);
  const outsider = await commerceClient(`devices-other-${crypto.randomUUID()}`);
  const organisationId = await commerceWorkspace(owner, "Devices café");
  await ensureCreatedOrganisationActor({
    env,
    organisationId,
    now: Date.now(),
  });
  await connectCommerceFixture(
    organisationId,
    owner.identity.userId,
    `merchant_devices_${crypto.randomUUID().replaceAll("-", "")}`,
  );
  const personId = "person_devices_viewer";
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, ?)",
      )
      .bind(organisationId, personId, "viewer"),
    fixtureDatabase()
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at) VALUES (?, ?, ?, 'viewer', 'active', ?, NULL)",
      )
      .bind(organisationId, viewer.identity.userId, personId, Date.now()),
  ]);
  const base = `${PUBLIC_ORIGIN}/v1/control/organisations/${organisationId}`;

  const empty = await readList(base, owner.session);
  expect(empty.devices).toEqual([]);
  expect(empty.unavailableKinds).toEqual([]);

  const board = await createBoard(base, owner.session, {
    title: "Drinks",
    layout: "three_columns",
  });
  expect(board.status, JSON.stringify(board.body)).toBe(200);
  const boards = await send(`${base}/menu-boards`, owner.session, "GET");
  const boardId = isRecord(boards.body)
    ? parseMenuBoardSummaries(boards.body.boards)?.[0]?.boardId
    : undefined;
  if (boardId === undefined) throw new Error("No board");
  const started = await exports.default.fetch(
    `${PUBLIC_ORIGIN}/v1/screens/pairings`,
    { method: "POST" },
  );
  const pairing = parseScreenPairing(await started.json());
  if (pairing === null) throw new Error("No pairing");
  const paired = await boardOperation(base, owner.session, "menu_screen.pair", {
    code: pairing.code,
    name: "Counter TV",
    boardId,
  });
  expect(paired.status, JSON.stringify(paired.body)).toBe(200);

  const macStart = await send(`${base}/voice/macs`, owner.session, "POST", {});
  expect(macStart.status, JSON.stringify(macStart.body)).toBeLessThan(300);
  if (!isRecord(macStart.body)) throw new Error("No Mac");
  const macId = String(macStart.body.macId);
  const code = String(macStart.body.code);
  const pending = requireDevice(await readList(base, owner.session), macId);
  expect(pending).toMatchObject({
    kind: "shop_mac",
    enrollment: "pending",
    needsAttention: false,
    connection: { state: "never_connected" },
  });

  const credential = await enrollVoiceMac(organisationId, macId, code);
  const heartbeat = await voiceMacRequest(credential, "heartbeat", "POST", {
    privateAddress: "192.168.1.20",
    serviceVersion: "0.2.0",
    modelState: "loaded",
  });
  expect(heartbeat.status, await heartbeat.clone().text()).toBeLessThan(300);

  const scope = await requireOrganisationExecutionScope(env, organisationId);
  await activateTerminalAssignment({
    db: scope.database,
    organisationId: scope.organisationId,
    assignment: terminalAssignment(String(organisationId)),
    now: Date.now(),
  });

  const full = await readList(base, owner.session);
  expect(full.unavailableKinds).toEqual([]);
  expect(full.devices.map((device) => device.kind).sort()).toEqual([
    "menu_screen",
    "payment_terminal",
    "shop_mac",
  ]);
  expect(requireKind(full, "menu_screen")).toMatchObject({
    name: "Counter TV",
    needsAttention: true,
    connection: { state: "never_connected" },
  });
  const ownerMac = requireDevice(full, macId);
  expect(ownerMac).toMatchObject({
    enrollment: "enrolled",
    needsAttention: false,
    serviceVersion: "0.2.0",
    modelState: "loaded",
    connection: { state: "connected" },
  });
  if (ownerMac.kind !== "shop_mac") throw new Error("Not a Mac");
  expect(ownerMac.network?.privateAddress).toBe("192.168.1.20");
  expect(requireKind(full, "payment_terminal")).toMatchObject({
    name: "counter-main",
    needsAttention: true,
    connection: { state: "managed_by_provider" },
    simulated: false,
  });

  const asViewer = await send(`${base}/devices`, viewer.session, "GET");
  expect(asViewer.status).toBe(200);
  expect(JSON.stringify(asViewer.body)).not.toContain("192.168.1.20");
  const viewerList = parseDeviceList(asViewer.body);
  if (viewerList === null) throw new Error("No viewer list");
  expect(viewerList.devices).toHaveLength(3);
  expect(requireDevice(viewerList, macId)).toMatchObject({ network: null });

  const refused = await send(`${base}/devices`, outsider.session, "GET");
  expect(refused.status).toBe(404);

  const setLastHeard = (at: number) =>
    scope.database
      .prepare("UPDATE voice_mac SET last_heartbeat_at = ? WHERE mac_id = ?")
      .bind(at, macId)
      .run();
  const beat = async (modelState: "loaded" | "unloaded") => {
    const answer = await voiceMacRequest(credential, "heartbeat", "POST", {
      privateAddress: "192.168.1.20",
      serviceVersion: "0.2.0",
      modelState,
    });
    expect(answer.status, await answer.clone().text()).toBe(200);
  };
  const connectedMac = async () => {
    const mac = requireDevice(await readList(base, owner.session), macId);
    if (mac.kind !== "shop_mac" || mac.connection.state !== "connected")
      throw new Error(JSON.stringify(mac));
    return { modelState: mac.modelState, heard: mac.connection.lastHeardAt };
  };
  const fourMinutesAgo = Date.now() - 4 * 60_000;
  await setLastHeard(fourMinutesAgo);
  await beat("loaded");
  expect(await connectedMac()).toEqual({
    modelState: "loaded",
    heard: fourMinutesAgo,
  });
  const beforeChange = Date.now();
  await beat("unloaded");
  const changed = await connectedMac();
  expect(changed.modelState).toBe("unloaded");
  expect(changed.heard).toBeGreaterThanOrEqual(beforeChange);
  const fiveMinutesAgo = Date.now() - 5 * 60_000 - 1_000;
  await setLastHeard(fiveMinutesAgo);
  const beforeInterval = Date.now();
  await beat("unloaded");
  expect((await connectedMac()).heard).toBeGreaterThanOrEqual(beforeInterval);

  await setLastHeard(Date.now() - VOICE_MAC_HEARTBEAT_FRESH_MS - 1_000);
  expect(
    requireDevice(await readList(base, owner.session), macId),
  ).toMatchObject({
    needsAttention: true,
    connection: { state: "offline" },
  });

  const revoked = await send(
    `${base}/voice/macs/${macId}/revoke`,
    owner.session,
    "POST",
    {},
  );
  expect(revoked.status, JSON.stringify(revoked.body)).toBeLessThan(300);
  const afterRevoke = await readList(base, owner.session);
  expect(afterRevoke.devices.map((device) => device.deviceId)).not.toContain(
    macId,
  );
  expect(afterRevoke.devices).toHaveLength(2);

  const write = await send(`${base}/devices`, owner.session, "POST", {});
  expect(write.status).toBe(405);
}

function terminalAssignment(organisationId: string): TerminalAssignment {
  const parsed = parseTerminalAssignment({
    assignmentId: "terminal_assignment_devices",
    organisationId,
    merchantId: "merchant_devices",
    pantryLocationId: "counter-main",
    account: {
      integrationAccountId: "integration_square_devices",
      providerAccountId: "merchant_square_devices",
      environment: "production",
      capabilityRevision: 1,
      country: "JP",
      currency: "JPY",
    },
    providerLocationId: "provider_location_devices",
    target: { kind: "paired_physical", providerDeviceId: "device_devices" },
    transport: "server_terminal",
    adapterVersion: "square_terminal@2026-08-19",
    revision: 1,
    state: { kind: "active" },
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed));
  return parsed.value;
}

function requireDevice(list: DeviceList, deviceId: string): DeviceView {
  const device = list.devices.find((item) => item.deviceId === deviceId);
  if (device === undefined) throw new Error(`No device ${deviceId}`);
  return device;
}

function requireKind(list: DeviceList, kind: DeviceView["kind"]): DeviceView {
  const device = list.devices.find((item) => item.kind === kind);
  if (device === undefined) throw new Error(`No device of kind ${kind}`);
  return device;
}

async function readList(
  base: string,
  session: IssuedControlSession,
): Promise<DeviceList> {
  const response = await send(`${base}/devices`, session, "GET");
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  const list = parseDeviceList(response.body);
  if (list === null) throw new Error(JSON.stringify(response.body));
  return list;
}

async function send(
  url: string,
  session: IssuedControlSession,
  method: "GET" | "POST",
  body?: unknown,
): Promise<Readonly<{ status: number; body: unknown }>> {
  const headers =
    method === "GET"
      ? new Headers(controlReadHeaders(session))
      : commerceHeaders(session);
  if (method !== "GET") {
    headers.set("idempotency-key", crypto.randomUUID());
    headers.set("x-pantry-configuration-version", "1");
  }
  const response = await exports.default.fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
