// What an agent reads of the shop's devices (FND-12). A gateway reports a
// walk-in fridge that gets too warm at night and cools again, and a freezer
// that stays in fault. In the morning an administrator asks if the fridge
// alarm cleared, and gets the times of the record that the page shows. A
// viewer may read when an alarm reaches Slack, but not what a device did.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

import { controlBase, send } from "./device-fleet-support";
import {
  activityOnPage,
  DEVICE_SAID,
  FRIDGE,
  fridgeNight,
  MINUTE,
} from "./fridge-night-support";
import { installMemoryFixture, joinMember } from "./memory-support";
import { organisationDatabase } from "./organisation-database";
import { ReadAgent, readOnPage, rowsOf } from "./read-journey-support";

it(
  "answers when a fridge alarm opened and cleared, and how warm the fridge got, to staff only",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const staff = await joinMember(organisationId, "reads-staff", "operator");
    const night = await fridgeNight(owner);
    const morning = Date.now();
    const window = {
      start: new Date(morning - 12 * 60 * MINUTE).toISOString(),
      end: new Date(morning + MINUTE).toISOString(),
    };
    // The page of the fridge: the record of the fault and of its end.
    const page = await activityOnPage(staff, night.fridgeId);
    const eventAt = (kind: string): string => {
      const event = page.events.find((each) => each.kind === kind);
      if (event === undefined) throw new Error(`No ${kind} on the page`);
      return new Date(event.createdAt).toISOString();
    };

    const agent = new ReadAgent();
    agent.listen();

    // 1. Did the fridge alarm clear? The times are the times of the record.
    const cleared = await agent.ask(fixture, admin, {
      question: "Did the fridge alarm clear last night?",
      tool: "device_alarms_read",
      input: { deviceId: night.fridgeId, ...window },
    });
    expect(cleared.found.slice(0, 3)).toContain("device_alarms_read");
    expect(cleared.answer).toMatchObject({
      alarms: [
        {
          deviceId: night.fridgeId,
          kind: "device_fault",
          what: `${FRIDGE} reports a fault: a reading above its limit. Check it in the shop.`,
          openedAt: eventAt("health_fault"),
          closedAt: eventAt("health_ok"),
          ended: `${FRIDGE} no longer reports a fault.`,
        },
      ],
      more: false,
    });

    // 2. All alarms of the night: the freezer is still open, and it is newer.
    const all = await agent.ask(fixture, admin, {
      question: "昨夜から今まで鳴っているアラームはありますか？",
      tool: "device_alarms_read",
      input: { deviceId: null, ...window },
    });
    expect(all.found.slice(0, 3)).toContain("device_alarms_read");
    expect(rowsOf(all.answer, "alarms")).toMatchObject([
      { deviceId: night.freezerId, closedAt: null, ended: null },
      { deviceId: night.fridgeId, closedAt: eventAt("health_ok") },
    ]);
    // The hours before the fault have no alarm.
    const evening = await readOnPage(admin, "device_alarms.read", {
      deviceId: null,
      start: window.start,
      end: new Date(morning - 9 * 60 * MINUTE).toISOString(),
    });
    expect(evening.body).toMatchObject({ view: { alarms: [], more: false } });

    // 3. How warm did it get? The fridge warmed from 3.5 to 11.8 °C, and it is
    //    at 4.2 °C now, as the samples of the page say.
    const warm = await agent.ask(fixture, admin, {
      question: "昨夜、冷蔵庫の温度は何度まで上がりましたか？",
      tool: "device_activity_read",
      input: { deviceId: night.fridgeId, ...window },
    });
    expect(warm.found.slice(0, 3)).toContain("device_activity_read");
    expect(page.samples.map(({ value }) => value)).toEqual([4.2, 11.8, 3.5]);
    expect(warm.answer).toMatchObject({
      kind: "device",
      name: FRIDGE,
      gatewayId: night.gatewayId,
      changes: { more: false },
      measures: {
        items: [
          {
            name: "temperature",
            unit: "°C",
            lowest: 3.5,
            highest: 11.8,
            latest: 4.2,
            latestAt: new Date(page.samples[0]?.at ?? 0).toISOString(),
            parts: [
              { lowest: 3.5, highest: 3.5 },
              { lowest: 11.8, highest: 11.8 },
              { lowest: 4.2, highest: 4.2 },
            ],
          },
        ],
      },
    });
    expect(warm.text).toContain(DEVICE_SAID);

    // 4. A gateway has changes and no measure.
    const gateway = await agent.ask(fixture, admin, {
      question: "When did the kitchen gateway connect?",
      tool: "device_activity_read",
      input: { deviceId: night.gatewayId, ...window },
    });
    expect(gateway.found.slice(0, 3)).toContain("device_activity_read");
    expect(gateway.answer).toMatchObject({
      kind: "gateway",
      gatewayId: night.gatewayId,
      measures: { items: [] },
    });
    expect(gateway.text).toContain("connection_connected");

    // 5. The settings: the default first, which the read does not save, then
    //    the time that the owner saves.
    const before = await agent.ask(fixture, admin, {
      question: "機器の通知はどのくらいで Slack に届きますか？",
      tool: "device_alert_settings_read",
    });
    expect(before.found.slice(0, 3)).toContain("device_alert_settings_read");
    expect(before.answer).toMatchObject({
      offlineMinutes: 5,
      offlineMinutesSaved: false,
      offlineOnlyInShopHours: false,
      warningMinutes: 5,
      cameraPictures: false,
    });
    expect(await savedSettings(organisationId)).toBe(0);
    for (const [operation, input] of [
      ["device_alert_settings.set", { offlineDelayMinutes: 20 }],
      ["device_camera_policy.set", { enabled: true }],
    ] as const) {
      const saved = await send(
        `${controlBase(organisationId)}/operations/${operation}`,
        owner.session,
        "POST",
        { input },
      );
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    }
    const after = await readOnPage(viewer, "device_alert_settings.read", {});
    expect(after.body).toMatchObject({
      view: {
        offlineMinutes: 20,
        offlineMinutesSaved: true,
        cameraPictures: true,
      },
    });

    // 6. A viewer does not read what a device did, and a device that the shop
    //    does not have is missing for its staff.
    const refused = [];
    for (const id of ["device_alarms.read", "device_activity.read"]) {
      const input = { deviceId: night.fridgeId, ...window };
      const closed = await readOnPage(viewer, id, input);
      expect(closed.status).toBe(403);
      expect(JSON.stringify(closed.body)).not.toContain(FRIDGE);
      refused.push({ id, answer: closed.body });
      expect((await readOnPage(staff, id, input)).status).toBe(200);
      expect(
        (
          await readOnPage(staff, id, {
            ...input,
            deviceId: `dev_${"0".repeat(24)}`,
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await readOnPage(staff, id, {
            ...input,
            start: input.end,
            end: input.start,
          })
        ).status,
      ).toBe(422);
    }

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/reads-devices.json",
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          page,
          alarm: cleared.answer,
          alarms: all.answer,
          fridge: warm.answer,
          gateway: gateway.answer,
          settings: { before: before.answer, after: after.body },
          viewer: refused,
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

async function savedSettings(organisationId: string): Promise<number> {
  const row = await organisationDatabase(organisationId)
    .prepare(
      "SELECT COUNT(*) AS rows FROM device_alert_setting WHERE organisation_id = ?",
    )
    .bind(organisationId)
    .first<{ rows: number }>();
  return row?.rows ?? 0;
}
