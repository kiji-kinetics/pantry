import { env, exports } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { evictDurableObject } from "cloudflare:test";
import { expect, it } from "vitest";

import { network } from "./network";
import {
  inspectSlackActors,
  installSlackActorFixture,
  modelSimulator,
  signedSlackRequest,
  slackEnvelope,
  slackFileSimulator,
  slackSimulator,
} from "./slack-journey-support";

const PDF_BYTES = new TextEncoder().encode(
  "%PDF-1.7\n1 0 obj\n<< /Length 40 >>\nstream\nBT (Quote for 200 units) Tj ET\nendstream\nendobj\n%%EOF\n",
);

it("preserves the exact canonical message across actor eviction", async () => {
  const fixture = await installSlackActorFixture();
  const model = modelSimulator();
  const slack = slackSimulator();
  const files = slackFileSimulator([
    {
      id: "F0E2ERESTORE",
      name: "quote.pdf",
      mimetype: "application/pdf",
      bytes: PDF_BYTES,
    },
  ]);

  network.use(
    model.handler,
    slack.handler,
    files.infoHandler,
    files.downloadHandler,
  );

  const rootTs = "1787590000.000001";
  await exports.default.fetch(
    await signedSlackRequest(
      slackEnvelope({
        eventType: "app_mention",
        eventId: "Ev0E2ERESTORE",
        messageTs: rootTs,
        threadTs: rootTs,
        text: "<@U0PANTRY> read this",
        files: [
          {
            id: "F0E2ERESTORE",
            name: "quote.pdf",
            mimetype: "application/pdf",
            size: PDF_BYTES.byteLength,
            timestamp: 1_787_590_000,
          },
        ],
      }),
    ),
  );

  model.releaseRoot.resolve(undefined);
  await expect.poll(slack.visibleMessageCount, { timeout: 15_000 }).toBe(1);

  const before = await inspectSlackActors(fixture.connectorId);
  const storedBefore = await env.ARCHIVE.list({ prefix: "attachments/" });
  const keysBefore = storedBefore.objects
    .map(function key(object) {
      return object.key;
    })
    .sort();

  await evictAllSlackActors(fixture.connectorId);

  const after = await inspectSlackActors(fixture.connectorId);

  expect(after.sessionId).toBe(before.sessionId);
  expect(after.connector).toMatchObject({
    ok: true,
    value: { ingressCount: 1, deliveryCount: 1 },
  });

  const storedAfter = await env.ARCHIVE.list({ prefix: "attachments/" });
  expect(
    storedAfter.objects
      .map(function key(object) {
        return object.key;
      })
      .sort(),
  ).toEqual(keysBefore);

  await exports.default.fetch(
    await signedSlackRequest(
      slackEnvelope({
        eventType: "message",
        eventId: "Ev0E2ERESTOREFOLLOWUP",
        messageTs: "1787590000.000002",
        threadTs: rootTs,
        text: "what did that quote say",
      }),
    ),
  );

  await expect
    .poll(
      function modelCalls() {
        return model.requests.length;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(1);

  const restoredPrompt = JSON.stringify(model.requests[1]);
  expect(restoredPrompt).toContain("quote.pdf");
  expect(restoredPrompt).toContain("class=document");
  await expect.poll(slack.visibleMessageCount, { timeout: 15_000 }).toBe(2);
});

async function evictAllSlackActors(connectorId: string): Promise<void> {
  const rows = await fixtureDatabase()
    .prepare(
      `SELECT object_kind AS objectKind,
            logical_object_id AS logicalObjectId,
            physical_object_name AS physicalObjectName
       FROM durable_object_registry
      WHERE organisation_id = ? AND lifecycle_status = 'active'`,
    )
    .bind("organisation_e2e_slack_actor")
    .all<{
      readonly objectKind: string;
      readonly logicalObjectId: string;
      readonly physicalObjectName: string;
    }>();

  for (const row of rows.results) {
    const namespace =
      row.objectKind === "connector"
        ? env.CONNECTOR
        : row.objectKind === "case"
          ? env.CASE
          : row.objectKind === "session"
            ? env.SESSION
            : null;

    if (namespace === null) {
      continue;
    }

    if (row.objectKind === "connector" && row.logicalObjectId !== connectorId) {
      continue;
    }

    try {
      await evictDurableObject(namespace.getByName(row.physicalObjectName));
    } catch {}
  }
}
