import { env } from "cloudflare:workers";
import { fixtureDatabase } from "./organisation-database";
import { expect, it } from "vitest";
import { isRecord, sha256Hex } from "@kiji-kinetics/std";
import { parseRunSnapshot } from "@kiji-kinetics/bakery-model/bakery-run-snapshot";
import { commerceClient, commerceWorkspace } from "./commerce-support";
import { controlRequest } from "./organisation-fixture";
import failed from "../fixtures/bakery-persistent-failure.json";
import {
  bakeryRunPreparedKey,
  bakeryRunPublishedArtifactPrefix,
  bakeryRunSnapshotPrefix,
  bakeryRunStagedArtifactPrefix,
} from "@kiji-kinetics/area-kitchen/server/bakery/saved-runs";

it(
  "publishes a failed native factory only after complete private staging, then fences artifact access and survives lost replies",
  artifactJourney,
);

/** The rest of each key under a prefix: where the objects of a save are. */
async function keysUnder(prefix: string): Promise<string[]> {
  const page = await env.ARCHIVE.list({ prefix });
  return page.objects.map((object) => object.key.slice(prefix.length)).sort();
}

async function artifactJourney(): Promise<void> {
  const owner = await commerceClient("artifact-owner");
  const reviewer = await commerceClient("artifact-reviewer");
  const foreign = await commerceClient("artifact-foreign");
  const organisation = await commerceWorkspace(owner, "Native factory archive");
  await fixtureDatabase().batch([
    fixtureDatabase()
      .prepare(
        "INSERT INTO person (organisation_id, person_id, display_name) VALUES (?, ?, ?)",
      )
      .bind(organisation, "artifact-reviewer-person", "Reviewer"),
    fixtureDatabase()
      .prepare(
        "INSERT INTO service_role_grant (organisation_id, user_id, person_id, role, status, created_at, revoked_at) VALUES (?, ?, ?, 'owner', 'active', ?, NULL)",
      )
      .bind(
        organisation,
        reviewer.identity.userId,
        "artifact-reviewer-person",
        Date.now(),
      ),
  ]);
  const snapshot = parseRunSnapshot({
    name: "Failed cell at 30 seconds",
    document: { kind: "saved", document: failed.document, artifacts: [] },
  });
  if (snapshot === null) throw new Error("Invalid native acceptance fixture");
  const id = await sha256Hex(snapshot.content);
  const path = `/v1/control/organisations/${organisation}/bakery/runs`;
  const stage = `${path}/prepared/${id}`;
  const body = {
    expectedId: id,
    name: snapshot.name,
    document: JSON.parse(snapshot.file),
  };
  expect((await controlRequest(owner, path, body)).status).toBe(409);
  const prepared = await controlRequest(owner, stage, body);
  expect(prepared.status, await prepared.clone().text()).toBe(200);
  const missing = await prepared.json();
  if (!isRecord(missing) || !Array.isArray(missing.missing))
    throw new Error("Missing artifact list");
  expect(missing.missing.length).toBe(failed.artifacts.length);
  const first = failed.artifacts[0];
  if (first === undefined) throw new Error("Fixture contains no physics");
  const firstStage = `${stage}/artifacts/${first.digest}`;
  expect((await controlRequest(reviewer, stage, null)).status).toBe(404);
  expect((await controlRequest(foreign, stage, null)).status).toBe(404);
  expect(
    (
      await controlRequest(owner, firstStage, {
        content: first.content + " ",
      })
    ).status,
  ).toBe(409);
  expect(
    (await controlRequest(owner, firstStage, { content: first.content }))
      .status,
  ).toBe(200);
  expect(
    (
      await controlRequest(
        reviewer,
        `${path}/${id}/artifacts/${first.digest}`,
        null,
      )
    ).status,
  ).toBe(404);
  expect((await controlRequest(reviewer, firstStage, null)).status).toBe(404);
  expect((await controlRequest(owner, path, body)).status).toBe(409);
  expect((await controlRequest(owner, `${path}/${id}`, null)).status).toBe(404);
  // A replacement uploader recovers the exact preparation after losing its reply.
  const resumed = await controlRequest(owner, stage, body);
  const remaining = await resumed.json();
  if (!isRecord(remaining) || !Array.isArray(remaining.missing))
    throw new Error("Missing resumed index");
  expect(remaining.missing).not.toContain(first.digest);
  for (const artifact of failed.artifacts) {
    if (!remaining.missing.includes(artifact.digest)) continue;
    const uploaded = await controlRequest(
      owner,
      `${stage}/artifacts/${artifact.digest}`,
      { content: artifact.content },
    );
    expect(uploaded.status, await uploaded.clone().text()).toBe(200);
  }
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET status = 'revoked', revoked_at = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(Date.now(), organisation, owner.identity.userId)
    .run();
  expect((await controlRequest(owner, path, body)).status).toBe(404);
  expect((await controlRequest(owner, firstStage, null)).status).toBe(404);
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET status = 'active', revoked_at = NULL WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(organisation, owner.identity.userId)
    .run();
  // Refactor 18, step 19: a second save that the owner abandons after it
  // stages every artifact. Nothing publishes it.
  const abandonedSnapshot = parseRunSnapshot({
    name: "Abandoned cell at 30 seconds",
    document: { kind: "saved", document: failed.document, artifacts: [] },
  });
  if (abandonedSnapshot === null) throw new Error("Invalid abandoned save");
  const abandonedId = await sha256Hex(abandonedSnapshot.content);
  const abandonedStage = `${path}/prepared/${abandonedId}`;
  const abandonedBody = {
    expectedId: abandonedId,
    name: abandonedSnapshot.name,
    document: JSON.parse(abandonedSnapshot.file),
  };
  expect(
    (await controlRequest(owner, abandonedStage, abandonedBody)).status,
  ).toBe(200);
  for (const artifact of failed.artifacts)
    expect(
      (
        await controlRequest(
          owner,
          `${abandonedStage}/artifacts/${artifact.digest}`,
          { content: artifact.content },
        )
      ).status,
    ).toBe(200);
  const ownerId = owner.identity.userId;
  const stagingBefore = await keysUnder(
    bakeryRunStagedArtifactPrefix(organisation, ownerId, id),
  );
  const published = await controlRequest(owner, path, body);
  expect(published.status, await published.clone().text()).toBe(201);
  // Exact retry finds the immutable publication after its response is lost.
  expect((await controlRequest(owner, path, body)).status).toBe(200);
  // Publication copied the artifacts to the run and removed the staging. The
  // abandoned save keeps its staging until the bucket's lifecycle rule.
  const digests = failed.artifacts.map((artifact) => artifact.digest).sort();
  const objects = {
    published: {
      id,
      stagingBeforePublication: stagingBefore,
      preparedAfterPublication:
        (await env.ARCHIVE.head(
          bakeryRunPreparedKey(organisation, ownerId, id),
        )) !== null,
      stagingAfterPublication: await keysUnder(
        bakeryRunStagedArtifactPrefix(organisation, ownerId, id),
      ),
      copies: await keysUnder(
        bakeryRunPublishedArtifactPrefix(organisation, id),
      ),
    },
    abandoned: {
      id: abandonedId,
      prepared:
        (await env.ARCHIVE.head(
          bakeryRunPreparedKey(organisation, ownerId, abandonedId),
        )) !== null,
      staging: await keysUnder(
        bakeryRunStagedArtifactPrefix(organisation, ownerId, abandonedId),
      ),
      copies: await keysUnder(
        bakeryRunPublishedArtifactPrefix(organisation, abandonedId),
      ),
      published:
        (await env.ARCHIVE.head(
          bakeryRunSnapshotPrefix(organisation) + abandonedId,
        )) !== null,
    },
  };
  expect(objects).toEqual({
    published: {
      id,
      stagingBeforePublication: digests,
      preparedAfterPublication: false,
      stagingAfterPublication: [],
      copies: digests,
    },
    abandoned: {
      id: abandonedId,
      prepared: true,
      staging: digests,
      copies: [],
      published: false,
    },
  });
  // The staging of a published run is gone, so the save no longer takes artifacts.
  expect((await controlRequest(owner, stage, null)).status).toBe(404);
  const saved = await controlRequest(reviewer, `${path}/${id}`, null);
  expect(await saved.text()).toBe(snapshot.content);
  for (const artifact of failed.artifacts) {
    const response = await controlRequest(
      reviewer,
      `${path}/${id}/artifacts/${artifact.digest}`,
      null,
    );
    expect(response.status).toBe(200);
    const received = await response.json();
    if (!isRecord(received) || typeof received.content !== "string")
      throw new Error("Invalid artifact reply");
    expect(await sha256Hex(received.content)).toBe(artifact.digest);
    expect(received.content).toBe(artifact.content);
  }
  // A warm parsed-document cache must follow the current referring object.
  const publishedKey = bakeryRunSnapshotPrefix(organisation) + id;
  const publishedObject = await env.ARCHIVE.get(publishedKey);
  if (publishedObject === null) throw new Error("Published document missing");
  await publishedObject.body.cancel();
  await env.ARCHIVE.put(publishedKey, snapshot.content + " ", {
    customMetadata: publishedObject.customMetadata,
  });
  expect(
    (
      await controlRequest(
        reviewer,
        `${path}/${id}/artifacts/${first.digest}`,
        null,
      )
    ).status,
  ).toBe(422);
  await env.ARCHIVE.put(publishedKey, snapshot.content, {
    customMetadata: publishedObject.customMetadata,
  });
  expect(
    (
      await controlRequest(
        reviewer,
        `${path}/${id}/artifacts/${first.digest}`,
        null,
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await controlRequest(
        foreign,
        `${path}/${id}/artifacts/${first.digest}`,
        null,
      )
    ).status,
  ).toBe(404);
  await fixtureDatabase()
    .prepare(
      "UPDATE service_role_grant SET status = 'revoked', revoked_at = ? WHERE organisation_id = ? AND user_id = ?",
    )
    .bind(Date.now(), organisation, reviewer.identity.userId)
    .run();
  expect(
    (
      await controlRequest(
        reviewer,
        `${path}/${id}/artifacts/${first.digest}`,
        null,
      )
    ).status,
  ).toBe(404);
  expect((await controlRequest(reviewer, `${path}/${id}`, null)).status).toBe(
    404,
  );
  const catalogue = await (await controlRequest(owner, path, null)).json();
  if (!isRecord(catalogue) || !Array.isArray(catalogue.snapshots))
    throw new Error("Missing catalogue");
  expect(catalogue.snapshots.length).toBe(1);
  // A run published before step 19 has no copies: its artifacts stay in the
  // staging of the person who saved it, and the owner still reads them there.
  const copyPrefix = bakeryRunPublishedArtifactPrefix(organisation, id);
  const stagingPrefix = bakeryRunStagedArtifactPrefix(
    organisation,
    ownerId,
    id,
  );
  for (const artifact of failed.artifacts) {
    const copy = await env.ARCHIVE.get(copyPrefix + artifact.digest);
    if (copy === null) throw new Error("A published copy is missing");
    await env.ARCHIVE.put(
      stagingPrefix + artifact.digest,
      await copy.arrayBuffer(),
      {
        customMetadata: { sha256: artifact.digest },
      },
    );
    await env.ARCHIVE.delete(copyPrefix + artifact.digest);
  }
  const legacyReads = [];
  for (const artifact of failed.artifacts) {
    const response = await controlRequest(
      owner,
      `${path}/${id}/artifacts/${artifact.digest}`,
      null,
    );
    legacyReads.push(response.status);
  }
  expect(legacyReads.every((status) => status === 200)).toBe(true);
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/refactor-18/saved-run-objects.json",
    {
      method: "PUT",
      body: JSON.stringify({
        status: "passed",
        artifacts: failed.artifacts.length,
        ...objects,
        runPublishedBeforeStep19: { reads: legacyReads },
        lifecycleRule:
          "bakery-run-prepared/ and bakery-run-artifacts/ expire after 7 days (D4; a release step, not applied here)",
      }),
    },
  );
  expect(written.status, await written.clone().text()).toBe(200);
}
