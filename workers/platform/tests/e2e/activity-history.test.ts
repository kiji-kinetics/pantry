// What happened in the shop (FND-12). Between one evening and the next morning
// the fridge gave an alarm and cleared it, the owner renamed a tart, the other
// administrator changed its price, the owner changed a setting on a page and a
// discount through the gate, and a buyer's card was declined. The administrator
// then asks the Portal chat agent the five questions of Plan 200. Each answer
// names the person, the time and the record. Nothing is there two times, a
// repeated or a refused request leaves no line, and a question writes nothing.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { isRecord } from "@kiji-kinetics/std";

import { linesIn, NO_FILTER } from "./agent-action-record-support";
import { declineCafeOrder } from "./cafe-order-support";
import { controlBase, send } from "./device-fleet-support";
import { activityOnPage, fridgeNight, MINUTE } from "./fridge-night-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { operate } from "./operation-support";
import { organisationDatabase } from "./organisation-database";
import { openReadShop, ReadAgent } from "./read-journey-support";

const TOOL = "activity_read";
const SLACK_EFFORT = "organisation.inference.slack_reasoning_effort";
const HOUR = 60 * MINUTE;
const WHOLE_SHOP = { ...NO_FILTER, scope: "organisation" };

it(
  "answers what happened in the shop, who did it and when, from the record of each area",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, viewer, organisationId } = fixture;
    const staff = await joinMember(organisationId, "history-staff", "operator");
    const base = controlBase(organisationId);
    const agent = new ReadAgent();
    agent.listen();

    // The evening: the fridge, and a setting that the owner saves on a page.
    // A person whom the page refuses and a person who only reads leave no line.
    const night = await fridgeNight(owner);
    const setting = `${base}/devices/alert-settings`;
    const saveSetting = (person: Member) =>
      operate(fixture, person, "device_alert_settings.set", {
        offlineDelayMinutes: 20,
      });
    expect((await saveSetting(owner)).status).toBe(200);
    expect((await saveSetting(staff)).status).not.toBe(200);
    expect((await send(setting, owner.session, "GET")).status).toBe(200);
    const lines = () => activityLines(organisationId);
    expect(
      (await lines())
        .map(({ operation }) => String(operation))
        .filter((operation) => operation.startsWith("device")),
    ).toEqual([
      "device.confirm",
      "device.confirm",
      "device_alert_settings.set",
      "devices.gateways",
    ]);
    await linesBecomeOlder(organisationId, 6 * HOUR);

    // The morning: the shop opens, and three people change it.
    const shop = await openReadShop(owner);
    const tart = await firstProduct(shop);
    const edit = (person: Member, fields: Record<string, unknown>) =>
      operate(fixture, person, "product.edit", {
        productId: tart.productId,
        expectedProductRevision: tart.productRevision,
        title: null,
        description: null,
        ...fields,
      });
    const priced = await operate(fixture, admin, "product_price.change", {
      productId: tart.productId,
      variantId: tart.variantId,
      amountMinor: tart.priceMinor + 50,
      expectedOfferRevision: tart.offerRevision,
    });
    expect(priced.status, JSON.stringify(priced.body)).toBe(200);
    const renamed = await edit(owner, { title: "Lemon tart" });
    expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
    const discount = await operate(fixture, owner, "discount.create", {
      title: "Autumn",
      code: "AUTUMN10",
      offer: { kind: "percent", percent: 10 },
      productIds: null,
      minimumSubtotalMinor: null,
      startsAt: null,
      endsAt: null,
      usageLimit: null,
      oncePerCustomer: false,
    });
    expect(discount.status, JSON.stringify(discount.body)).toBe(200);
    // The administrator changes how long Slack agents think. The Portal sends
    // the request two times, and it is one change.
    for (let sent = 0; sent < 2; sent += 1) {
      const slack = await send(
        `${base}/inference/slack-reasoning-effort`,
        admin.session,
        "PUT",
        { effort: "low" },
        "history-slack",
      );
      expect(slack.status, JSON.stringify(slack.body)).toBe(200);
    }
    const declined = await declineCafeOrder(shop.merchantId);
    const morning = Date.now();
    const written = (await lines()).length;

    // 1. Who changed the price of the lemon tart? The product leads to the
    //    price of its variant, and to the person who saved it. The new name
    //    of the owner went to the product and to the variant that shows it.
    const price = await agent.ask(fixture, admin, {
      question: "Who changed the price of the lemon tart?",
      tool: TOOL,
      input: {
        ...WHOLE_SHOP,
        subjectType: "product",
        subjectId: `commerce:${shop.merchantId}:${tart.productId}`,
      },
    });
    expect(price.offeredFirst).not.toContain(TOOL);
    expect(price.found.slice(0, 3)).toContain(TOOL);
    const ofTart = linesIn(price.text);
    expect(
      ofTart
        .slice(0, 3)
        .map(({ by, person, operation }) => [
          by,
          operation,
          isRecord(person) ? person.personId : null,
        ]),
    ).toEqual([
      ["person", "product.updated", String(owner.personId)],
      ["person", "variant.updated", String(owner.personId)],
      ["person", "offer.updated", String(admin.personId)],
    ]);
    expect(ofTart[2]).toMatchObject({
      person: { name: expect.stringMatching(/\S/u) },
      subject: {
        type: "offer",
        id: `commerce:${shop.merchantId}:${tart.offerId}`,
      },
      status: "done",
    });
    // A history of one record looks back 90 days, and the answer says so.
    expect(sinceOf(price.answer)).toBeLessThan(morning - 89 * 24 * HOUR);

    // 2. Did the fridge alarm clear? The times are the times of the page.
    const page = await activityOnPage(staff, night.fridgeId);
    const eventAt = (kind: string) =>
      new Date(
        page.events.find((event) => event.kind === kind)?.createdAt ?? 0,
      ).toISOString();
    const alarm = await agent.ask(fixture, admin, {
      question: "Did the fridge alarm clear?",
      tool: TOOL,
      input: {
        ...WHOLE_SHOP,
        subjectType: "device",
        subjectId: night.fridgeId,
      },
    });
    expect(linesIn(alarm.text)).toMatchObject([
      {
        by: "device",
        operation: "device_alarm.device_fault.closed",
        at: eventAt("health_ok"),
        readWith: "device_alarms_read",
      },
      {
        by: "device",
        operation: "device_alarm.device_fault.opened",
        at: eventAt("health_fault"),
      },
      // The owner confirmed the fridge on the Devices page before that.
      {
        by: "page",
        operation: "device.confirm",
        person: { personId: String(owner.personId) },
      },
    ]);

    // 3. What happened yesterday evening? The setting of the owner is there,
    //    and nothing of the morning.
    const evening = await agent.ask(fixture, admin, {
      question: "What happened yesterday evening?",
      tool: TOOL,
      input: {
        ...WHOLE_SHOP,
        since: new Date(morning - 12 * HOUR).toISOString(),
        until: new Date(morning - 3 * HOUR).toISOString(),
      },
    });
    const eveningLines = linesIn(evening.text).map(
      ({ operation }) => operation,
    );
    expect(eveningLines).toContain("device_alert_settings.set");
    expect(eveningLines).not.toContain("offer.updated");
    expect(evening.answer).toMatchObject({ more: false, notRead: [] });

    // The whole morning: the declined payment, and the discount one time, as
    // the line of its operation and not again as the receipt of the shop.
    const today = await agent.ask(fixture, admin, {
      question: "What happened in the shop this morning?",
      tool: TOOL,
      input: {
        ...WHOLE_SHOP,
        since: new Date(morning - HOUR).toISOString(),
        limit: 50,
      },
    });
    const morningLines = linesIn(today.text);
    expect(morningLines).toContainEqual(
      expect.objectContaining({
        by: "provider",
        operation: "payment.declined",
        subject: { type: "payment", id: declined },
        person: null,
      }),
    );
    expect(
      morningLines.filter(({ operation }) =>
        String(operation).startsWith("discount."),
      ),
    ).toMatchObject([{ by: "page", operation: "discount.create" }]);

    expect(
      morningLines.filter(({ operation }) => operation === SLACK_EFFORT),
    ).toMatchObject([
      { by: "page", person: { personId: String(admin.personId) } },
    ]);

    // 4. What did you do this morning? Only what the agent did for this
    //    person: nothing of the pages, and no read.
    const own = await agent.ask(fixture, admin, {
      question: "What did you do this morning?",
      tool: TOOL,
      input: { ...NO_FILTER, scope: "mine" },
    });
    expect(linesIn(own.text).filter(({ by }) => by === "agent")).toEqual([]);

    // One person: the other administrator changed one price and the setting.
    // The price is there one time, as the line of its operation.
    const ofAdmin = await agent.ask(fixture, owner, {
      question: "What did the other administrator change?",
      tool: TOOL,
      input: { ...WHOLE_SHOP, personId: String(admin.personId) },
    });
    expect(linesIn(ofAdmin.text).map(({ operation }) => operation)).toEqual([
      SLACK_EFFORT,
      "product_price.change",
    ]);

    // 5. What needs me today? The declined payment of the same record.
    const needs = await agent.ask(fixture, admin, {
      question: "What needs me today?",
      tool: "needs_me_read",
    });
    expect(needs.found[0]).toBe("needs_me_read");
    expect(needs.text).toContain(declined);

    // The questions wrote nothing, and the line of the setting has the role
    // of its page, so each member may read it.
    const after = await lines();
    expect(after).toHaveLength(written);
    expect(
      after.find(({ operation }) => operation === "device_alert_settings.set"),
    ).toMatchObject({
      caller: "page",
      person_id: String(owner.personId),
      read_role: "viewer",
      status: "done",
    });
    expect((await send(setting, viewer.session, "GET")).status).toBe(200);

    const saved = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/activity-history.json",
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          price: price.answer,
          alarm: alarm.answer,
          evening: evening.answer,
          morning: today.answer,
          own: own.answer,
          oneperson: ofAdmin.answer,
          needs: needs.answer,
        }),
      },
    );
    expect(saved.status).toBe(200);
  },
);

/** The first product of the demo shop that has a price. */
async function firstProduct(shop: Awaited<ReturnType<typeof openReadShop>>) {
  const snapshot = await shop.native.readStockSnapshot(shop.merchantId);
  if (!snapshot.ok) throw new Error("No stock snapshot");
  const { products, variants, offers } = snapshot.value.commerce.resources;
  for (const product of products) {
    const variant = variants.find(({ productId }) => productId === product.id);
    const offer = offers.find(({ variantId }) => variantId === variant?.id);
    if (variant !== undefined && offer !== undefined)
      return {
        productId: product.id,
        productRevision: product.revision,
        variantId: variant.id,
        offerId: offer.id,
        offerRevision: offer.revision,
        priceMinor: offer.price.amountMinor,
      };
  }
  throw new Error("The demo has no product with a price");
}

async function activityLines(
  organisationId: string,
): Promise<readonly Readonly<Record<string, unknown>>[]> {
  const rows = await organisationDatabase(organisationId)
    .prepare(
      `SELECT operation, tool, caller, person_id, read_role, status
         FROM activity WHERE organisation_id = ? ORDER BY operation, tool`,
    )
    .bind(organisationId)
    .all<Record<string, unknown>>();
  return rows.results;
}

/** Time passes: each line that is there now becomes older. */
async function linesBecomeOlder(
  organisationId: string,
  ms: number,
): Promise<void> {
  await organisationDatabase(organisationId)
    .prepare(
      `UPDATE activity SET started_at = started_at - ?1,
              settled_at = settled_at - ?1 WHERE organisation_id = ?2`,
    )
    .bind(ms, organisationId)
    .run();
}

function sinceOf(answer: unknown): number {
  return isRecord(answer) ? Date.parse(String(answer.since)) : Number.NaN;
}
