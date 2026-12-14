// Plan 112: the delete of a Portal chat retires the registry rows of its
// Session Actors. A move into another regional database brings each retired
// row as a copy at the new epoch, with a new and empty object, and without the
// earlier row. The operator's reads and the purge of the Organisation must
// treat that copy as a copy: nothing to ask, nothing to erase. Otherwise the
// purge asks the empty object on every pass and never ends.
import { env, exports } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import type { ConversationId } from "@kiji-kinetics/control-api";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { commerceClient, commerceHeaders } from "./commerce-support";
import {
  installMemoryFixture,
  storedConversation,
  type MemoryFixture,
} from "./memory-support";
import {
  chatActors,
  chatIds,
  chatWithTurn,
  lifecycles,
  patchChat,
} from "./chat-page-support";
import {
  archiveAsOwner,
  deleteAndRunPurge,
  erasedTableResidue,
} from "./purge-support";

declare module "vitest" {
  interface TaskMeta {
    purgeAfterMove?: Record<string, unknown>;
  }
}

it(
  "purges an Organisation to the end after the owner deleted a chat and an operator moved the Organisation into the other regional database",
  purgeAfterMoveJourney,
  180_000,
);

async function purgeAfterMoveJourney({ task }: TestContext): Promise<void> {
  const fixture = await installMemoryFixture();
  const { author, organisationId } = fixture;
  const staff = await supportStaff();

  // 1. Two chats with one turn each. The owner archives and deletes one, so
  //    the registry rows of its Sessions are retired. The other chat keeps a
  //    Session whose object holds the turn.
  const kept = await chatWithTurn(fixture, "purge_move_kept");
  const deleted = await chatWithTurn(fixture, "purge_move_deleted");
  const keptActors = await chatActors(organisationId, kept);
  const deletedActors = await chatActors(organisationId, deleted);
  await deleteChat(fixture, deleted);
  expect(await chatIds(organisationId)).toEqual([kept]);
  expect(
    await lifecycles(organisationId, deletedActors.sessionRegistryIds),
  ).toEqual(deletedActors.sessionRegistryIds.map(() => "retired"));

  // 2. An operator moves the Organisation from the `e2e` cell (the WNAM
  //    database) to the APAC cell, and ends the retention of the source copy.
  const source = await requireOrganisationExecutionScope(env, organisationId);
  const started = await relocation({
    command: "start",
    organisationId,
    target: {
      kind: "affinity",
      placementCellId: "regional-apac",
      locationHint: "apac",
    },
  });
  expect(started.status, await started.clone().text()).toBe(202);
  const relocationId = (
    (await started.json()) as { relocation: { relocationId: string } }
  ).relocation.relocationId;
  const moved = await relocation({ command: "resume", relocationId });
  expect(moved.status, await moved.clone().text()).toBe(202);
  expect(await moved.json()).toMatchObject({
    relocation: { status: "retained" },
  });
  const waived = await relocation({
    command: "waive_retention",
    relocationId,
    discardRecoveryCopy: true,
  });
  expect(waived.status, await waived.clone().text()).toBe(202);
  const cleaned = await relocation({ command: "resume", relocationId });
  expect(cleaned.status, await cleaned.clone().text()).toBe(202);
  expect(await cleaned.json()).toMatchObject({
    relocation: { status: "complete" },
  });
  const target = await requireOrganisationExecutionScope(env, organisationId);
  expect(source.placement.placementCellId).toBe("e2e");
  expect(target.placement.placementCellId).toBe("regional-apac");
  expect(target.placement.placementEpoch).toBeGreaterThan(
    source.placement.placementEpoch,
  );
  // The APAC database holds each Session of the deleted chat only as the
  // retired copy at the new epoch: the earlier row did not come with it.
  const copies = await registryRows(
    env.ORGANISATION_DB_APAC,
    organisationId,
    deletedActors.sessionIds,
  );
  expect(copies).toEqual(
    deletedActors.sessionIds.map(() => ({
      placement_epoch: target.placement.placementEpoch,
      lifecycle_status: "retired",
    })),
  );

  // 3. The operator's read of the Organisation's harness history answers,
  //    and names the Session of the kept chat but not the copies.
  const history = await operatorRead(staff, organisationId, "harness-history");
  expect(history.status, JSON.stringify(history.body)).toBe(200);
  const listed = sessionIdsOf(history.body, "inventory", "sessions");
  expect(listed).toEqual(expect.arrayContaining([...keptActors.sessionIds]));
  for (const id of deletedActors.sessionIds) expect(listed).not.toContain(id);

  // 4. The owner archives and deletes the Organisation, and the scheduled
  //    runs purge it to the end: the cleanup is `purged`, the erasure is
  //    complete with each Session erased, and no erased table holds a row.
  await archiveAsOwner({ organisationId, userId: author.userId });
  const cleanup = await deleteAndRunPurge({
    organisationId,
    userId: author.userId,
  });
  const erasure = await operatorRead(staff, organisationId, "harness-erasure");
  expect(erasure.status, JSON.stringify(erasure.body)).toBe(200);
  expect(cleanup, JSON.stringify(erasure.body)).toBe("purged");
  expect(erasure.body).toMatchObject({
    receipts: { status: "completed", failureCode: null },
  });
  const receipts = sessionReceipts(erasure.body);
  expect(receipts.map((receipt) => receipt.sessionId)).toEqual(
    expect.arrayContaining([
      ...keptActors.sessionIds,
      ...deletedActors.sessionIds,
    ]),
  );
  for (const receipt of receipts)
    expect(receipt).toMatchObject({ status: "erased", failureCode: null });
  const residue = await erasedTableResidue(organisationId);
  expect(residue).toEqual({});

  const result = {
    deletedChat: {
      sessions: deletedActors.sessionIds.length,
      retiredBeforeMove: true,
    },
    move: {
      from: {
        cell: source.placement.placementCellId,
        epoch: source.placement.placementEpoch,
      },
      to: {
        cell: target.placement.placementCellId,
        epoch: target.placement.placementEpoch,
      },
      relocation: "complete",
      retiredCopiesInTarget: copies,
    },
    harnessHistory: { status: history.status, sessions: listed },
    purge: {
      cleanup,
      erasure: "completed",
      sessionReceipts: receipts,
      residue,
    },
  };
  task.meta.purgeAfterMove = result;
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    "http://artifacts/organisation/purge-after-move.json",
    { method: "PUT", body: JSON.stringify(result, null, 2) },
  );
  expect(written.status).toBe(200);
}

/** The owner archives the chat, then deletes it. */
async function deleteChat(
  fixture: MemoryFixture,
  id: ConversationId,
): Promise<void> {
  const current = await storedConversation(fixture.author, id);
  if (current === null) throw new Error("chat missing before the delete");
  const archived = await patchChat(fixture, id, {
    action: "archive",
    expectedRevision: current.revision,
  });
  expect(archived.status, await archived.clone().text()).toBe(200);
  const removed = await patchChat(fixture, id, {
    action: "delete",
    operationId: crypto.randomUUID(),
    expectedRevision: current.revision,
  });
  expect(removed.status, await removed.clone().text()).toBe(200);
}

type Staff = Awaited<ReturnType<typeof commerceClient>>;

/** A member of Kiji staff with the support administrator role. */
async function supportStaff(): Promise<Staff> {
  const staff = await commerceClient("purge-move-staff");
  await env.DB.prepare(
    "INSERT INTO control_support_role (user_id, role, granted_at) VALUES (?, 'support_admin', ?)",
  )
    .bind(staff.identity.userId, Date.now())
    .run();
  return staff;
}

/** A read of the operator's harness routes of an Organisation. */
async function operatorRead(
  staff: Staff,
  organisationId: OrganisationId,
  route: "harness-history" | "harness-erasure",
): Promise<{ status: number; body: unknown }> {
  const response = await exports.default.fetch(
    `https://localhost/v1/control/operator/organisations/${organisationId}/${route}`,
    { headers: commerceHeaders(staff.session) },
  );
  return { status: response.status, body: await response.json() };
}

/** A command of the operator's relocation admin route. */
function relocation(body: Record<string, unknown>): Promise<Response> {
  return exports.default.fetch(
    new Request("https://localhost/v1/admin/state-object-relocation", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env.ORGANISATION_ADMIN_TOKEN}`,
      },
      body: JSON.stringify(body),
    }),
  );
}

/** The registry rows of these Sessions in one regional database. */
async function registryRows(
  database: D1Database | undefined,
  organisationId: OrganisationId,
  sessionIds: readonly string[],
): Promise<Record<string, unknown>[]> {
  if (database === undefined) throw new Error("Regional database missing");
  const rows = await database
    .prepare(
      `SELECT placement_epoch, lifecycle_status FROM durable_object_registry
       WHERE organisation_id = ? AND object_kind = 'session'
         AND logical_object_id IN (${sessionIds.map(() => "?").join(", ")})
       ORDER BY logical_object_id, placement_epoch`,
    )
    .bind(organisationId, ...sessionIds)
    .all<Record<string, unknown>>();
  return rows.results;
}

function sessionIdsOf(body: unknown, field: string, list: string): string[] {
  const value = isRecord(body) ? body[field] : null;
  const entries = isRecord(value) ? value[list] : null;
  if (!Array.isArray(entries))
    throw new Error(`Invalid operator answer: ${JSON.stringify(body)}`);
  return entries.flatMap((entry: unknown) =>
    isRecord(entry) && typeof entry.sessionId === "string"
      ? [entry.sessionId]
      : [],
  );
}

function sessionReceipts(
  body: unknown,
): { sessionId: unknown; status: unknown; failureCode: unknown }[] {
  const receipts = isRecord(body) ? body.receipts : null;
  const entries = isRecord(receipts) ? receipts.sessionReceipts : null;
  if (!Array.isArray(entries))
    throw new Error(`Invalid erasure receipts: ${JSON.stringify(body)}`);
  return entries.filter(isRecord).map((entry) => ({
    sessionId: entry.sessionId,
    status: entry.status,
    failureCode: entry.failureCode,
  }));
}
