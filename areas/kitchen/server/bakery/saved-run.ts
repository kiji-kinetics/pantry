import {
  MAX_DOCUMENT_BYTES,
  openSaved,
  type ResumableDocument,
} from "@kiji-kinetics/production-simulation";
import {
  parseRunSnapshot,
  type RunSnapshot,
} from "@kiji-kinetics/bakery-model/bakery-run-snapshot";
import {
  MAX_RUN_SNAPSHOT_BYTES,
  type RunSnapshotPage,
  type RunSnapshotSummary,
} from "@kiji-kinetics/kitchen-control-api/saved-runs";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  assertNever,
  isRecord,
  parseJsonOrNull,
  sha256Hex,
} from "@kiji-kinetics/std";
import { approveAgentRunSave, settleAgentRunSave } from "./agent-run-save";
import {
  bakeryRunPreparedKey,
  bakeryRunPublishedArtifactPrefix,
  bakeryRunSnapshotPrefix,
  bakeryRunSnapshotSummary,
  bakeryRunStagedArtifactPrefix,
} from "./saved-runs";

/**
 * The saved Kitchen runs (Refactor 18, step 19; F31, F44). A person prepares
 * a run, stages each of its artifacts and publishes it. The two route files
 * parse a request, check authorization and call one function of this module.
 * Each function returns a `Result` and knows no HTTP.
 *
 * The state of a save is the presence of R2 keys, so it is not a machine with
 * an SQL store: `readSavedRunState` reads it, and `savedRunMove` names each
 * move. Publication copies the artifacts from the staging of the person to
 * the prefix of the run, then removes the staging (D4). A save that a person
 * abandons keeps its staging until the bucket's lifecycle rule removes it.
 */

type Archive = Pick<R2Bucket, "get" | "head" | "put" | "list" | "delete">;

/** A request of the same person is still allowed, or the reason it is not. */
export type Recheck<Denial> = () => Promise<Denial | null>;

export type SavedRunRefusal<Denial> =
  | Readonly<{
      kind:
        | "invalid"
        | "payload_mismatch"
        | "artifacts_incomplete"
        | "agent_approval_invalid"
        | "not_found"
        | "preparation_not_found"
        | "artifact_not_found"
        | "artifact_mismatch"
        | "unavailable";
    }>
  | Readonly<{ kind: "denied"; denial: Denial }>;

export type SavedRunResult<Value, Denial> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{ ok: false; error: SavedRunRefusal<Denial> }>;

const ok = <Value>(value: Value) => ({ ok: true, value }) as const;
const refused = (kind: Exclude<SavedRunRefusal<never>["kind"], "denied">) =>
  ({ ok: false, error: { kind } }) as const;
const denied = <Denial>(denial: Denial) =>
  ({ ok: false, error: { kind: "denied", denial } }) as const;

/** A prepared run: the stored snapshot and the document it holds. */
type PreparedRun = Readonly<{
  snapshot: RunSnapshot;
  document: ResumableDocument;
}>;

/**
 * The save of one run by one person:
 * - `expired`: no prepared run. The person never prepared it, or the
 *   lifecycle rule removed an abandoned staging.
 * - `prepared`: the prepared run is stored, and some artifacts are not.
 * - `staged`: the prepared run and each artifact are stored.
 * - `published`: the run is published, and the person's staging is gone.
 */
type SavedRunState =
  | Readonly<{ kind: "expired" }>
  | Readonly<{
      kind: "prepared";
      run: PreparedRun;
      missing: readonly string[];
    }>
  | Readonly<{ kind: "staged"; run: PreparedRun }>
  | Readonly<{ kind: "published" }>;

type SavedRunMove = "prepare" | "stage" | "publish" | "expire";

/** The state after a move, or null when the state does not allow the move. */
function savedRunMove(
  state: SavedRunState["kind"],
  move: SavedRunMove,
  missingAfter: number,
): SavedRunState["kind"] | null {
  const preparedOrStaged = missingAfter === 0 ? "staged" : "prepared";
  switch (move) {
    case "prepare":
      return state === "staged" ? "staged" : preparedOrStaged;
    case "stage":
      return state === "prepared" || state === "staged"
        ? preparedOrStaged
        : null;
    // A save whose reply was lost comes again: it finds the published run.
    case "publish":
      return state === "staged" || state === "published" ? "published" : null;
    case "expire":
      return state === "prepared" || state === "staged" ? "expired" : null;
    default:
      return assertNever(move);
  }
}

// A warm worker can serve hundreds of chunks from one immutable document.
// Keep one small parsed document. Every request still checks current authority,
// the referring object, its ETag, and the requested artifact's own digest.
let lastParsedRun: Readonly<{
  key: string;
  etag: string;
  id: string;
  run: PreparedRun;
}> | null = null;
const MAX_CACHED_DOCUMENT_BYTES = 4 * 1024 * 1024;

/** A stored run, or null. Embedded older snapshots stay readable. */
async function preparedRun(raw: unknown): Promise<PreparedRun | null> {
  const snapshot = parseRunSnapshot(raw);
  if (snapshot === null || snapshot.kind !== "persistent-production")
    return null;
  const file = parseJsonOrNull(snapshot.file);
  if (
    !isRecord(file) ||
    !isRecord(file.document) ||
    !Array.isArray(file.artifacts) ||
    file.artifacts.length !== 0
  )
    return null;
  // A saved run is its inputs. The engine of a later Portal runs them again,
  // so the server needs no file of the build that made the save.
  const document = await openSaved(file.document);
  return document.ok ? { snapshot, document: document.value } : null;
}

async function parseStoredRun(
  object: R2ObjectBody,
  key: string,
  id: string,
): Promise<PreparedRun | null> {
  if (object.size > MAX_DOCUMENT_BYTES + 1024) {
    await object.body.cancel();
    return null;
  }
  const cached = lastParsedRun;
  if (
    cached !== null &&
    cached.key === key &&
    cached.etag === object.etag &&
    cached.id === id
  ) {
    await object.body.cancel();
    return cached.run;
  }
  const content = await object.text();
  if ((await sha256Hex(content)) !== id) return null;
  const run = await preparedRun(parseJsonOrNull(content));
  if (run !== null && object.size <= MAX_CACHED_DOCUMENT_BYTES)
    lastParsedRun = { key, etag: object.etag, id, run };
  return run;
}

async function readPrepared(
  archive: Archive,
  organisationId: OrganisationId,
  userId: string,
  id: string,
): Promise<PreparedRun | null> {
  const key = bakeryRunPreparedKey(organisationId, userId, id);
  const object = await archive.get(key);
  return object === null ? null : parseStoredRun(object, key, id);
}

/** Each stored object under a prefix, by the rest of its key. */
async function listed(
  archive: Archive,
  prefix: string,
): Promise<Map<string, R2Object>> {
  const stored = new Map<string, R2Object>();
  let cursor: string | undefined;
  do {
    const page = await archive.list({
      prefix,
      include: ["customMetadata"],
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const object of page.objects)
      stored.set(object.key.slice(prefix.length), object);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor !== undefined);
  return stored;
}

/**
 * The artifacts of a run that are not stored with their exact size and
 * digest. One listing of the folder answers for all of them, so a run of up
 * to 512 artifacts asks R2 once, not once per artifact.
 */
async function missingArtifacts(
  archive: Archive,
  prefix: string,
  run: PreparedRun,
): Promise<string[]> {
  const stored = await listed(archive, prefix);
  const missing = [];
  for (const entry of run.document.artifacts) {
    const object = stored.get(entry.digest);
    if (
      object === undefined ||
      object.size !== entry.byteLength ||
      object.customMetadata?.sha256 !== entry.digest
    )
      missing.push(entry.digest);
  }
  return missing;
}

/** The state of one person's save of one run, read from the R2 keys. */
async function readSavedRunState(
  archive: Archive,
  organisationId: OrganisationId,
  userId: string,
  id: string,
): Promise<SavedRunState> {
  const run = await readPrepared(archive, organisationId, userId, id);
  if (run !== null) {
    const missing = await missingArtifacts(
      archive,
      bakeryRunStagedArtifactPrefix(organisationId, userId, id),
      run,
    );
    return missing.length === 0
      ? { kind: "staged", run }
      : { kind: "prepared", run, missing };
  }
  const published = await archive.head(
    bakeryRunSnapshotPrefix(organisationId) + id,
  );
  return published === null ? { kind: "expired" } : { kind: "published" };
}

type Person = Readonly<{
  archive: Archive;
  organisationId: OrganisationId;
  userId: string;
}>;

const missingOf = (state: SavedRunState) =>
  state.kind === "prepared" ? state.missing : [];

/** `prepare`: stores the prepared run once and names its missing artifacts. */
export async function prepareSavedRun<Denial>(
  input: Person &
    Readonly<{
      id: string;
      name: unknown;
      document: unknown;
      recheck: Recheck<Denial>;
    }>,
): Promise<SavedRunResult<Readonly<{ missing: readonly string[] }>, Denial>> {
  const run = await preparedRun({ name: input.name, document: input.document });
  if (run === null || (await sha256Hex(run.snapshot.content)) !== input.id)
    return refused("payload_mismatch");
  const denial = await input.recheck();
  if (denial !== null) return denied(denial);
  await input.archive.put(
    bakeryRunPreparedKey(input.organisationId, input.userId, input.id),
    run.snapshot.content,
    {
      onlyIf: { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: "application/json" },
    },
  );
  return readPreparedRun(input);
}

/** The missing artifacts of a prepared run. */
export async function readPreparedRun<Denial>(
  input: Person & Readonly<{ id: string; recheck: Recheck<Denial> }>,
): Promise<SavedRunResult<Readonly<{ missing: readonly string[] }>, Denial>> {
  const state = await readSavedRunState(
    input.archive,
    input.organisationId,
    input.userId,
    input.id,
  );
  // Only a prepared or staged run takes artifacts.
  if (savedRunMove(state.kind, "stage", missingOf(state).length) === null)
    return refused("preparation_not_found");
  const denial = await input.recheck();
  if (denial !== null) return denied(denial);
  return ok({ missing: missingOf(state) });
}

/** `stage`: stores one artifact of a prepared run, by its exact digest. */
export async function stageRunArtifact<Denial>(
  input: Person &
    Readonly<{
      id: string;
      digest: string;
      content: string;
      recheck: Recheck<Denial>;
    }>,
): Promise<
  SavedRunResult<Readonly<{ digest: string; byteLength: number }>, Denial>
> {
  const run = await readPrepared(
    input.archive,
    input.organisationId,
    input.userId,
    input.id,
  );
  if (run === null) return refused("preparation_not_found");
  const entry = artifactEntry(run, input.digest);
  if (entry === null) return refused("artifact_not_found");
  const bytes = new TextEncoder().encode(input.content);
  if (
    bytes.byteLength !== entry.byteLength ||
    (await sha256Hex(bytes)) !== entry.digest
  )
    return refused("artifact_mismatch");
  const denial = await input.recheck();
  if (denial !== null) return denied(denial);
  const key =
    bakeryRunStagedArtifactPrefix(
      input.organisationId,
      input.userId,
      input.id,
    ) + entry.digest;
  await input.archive.put(key, bytes, {
    onlyIf: { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" },
    customMetadata: { sha256: entry.digest },
  });
  const stored = await input.archive.head(key);
  if (
    stored?.size !== entry.byteLength ||
    stored.customMetadata?.sha256 !== entry.digest
  )
    return refused("artifact_mismatch");
  return ok({ digest: entry.digest, byteLength: entry.byteLength });
}

function artifactEntry(run: PreparedRun, digest: string) {
  for (const entry of run.document.artifacts)
    if (entry.digest === digest) return entry;
  return null;
}

/** An artifact of a run, checked against its entry in the run. */
async function readCheckedArtifact<Denial>(
  archive: Archive,
  key: string,
  entry: Readonly<{ digest: string; byteLength: number }>,
  recheck: Recheck<Denial>,
): Promise<
  SavedRunResult<Readonly<{ digest: string; content: string }>, Denial>
> {
  const object = await archive.get(key);
  if (object === null) return refused("artifact_not_found");
  if (
    object.size !== entry.byteLength ||
    object.customMetadata?.sha256 !== entry.digest
  ) {
    await object.body.cancel();
    return refused("artifact_mismatch");
  }
  const content = await object.text();
  if ((await sha256Hex(content)) !== entry.digest)
    return refused("artifact_mismatch");
  const denial = await recheck();
  if (denial !== null) return denied(denial);
  return ok({ digest: entry.digest, content });
}

/** A staged artifact of the person's own prepared run. */
export async function readStagedArtifact<Denial>(
  input: Person &
    Readonly<{ id: string; digest: string; recheck: Recheck<Denial> }>,
): Promise<
  SavedRunResult<Readonly<{ digest: string; content: string }>, Denial>
> {
  const run = await readPrepared(
    input.archive,
    input.organisationId,
    input.userId,
    input.id,
  );
  if (run === null) return refused("preparation_not_found");
  const entry = artifactEntry(run, input.digest);
  if (entry === null) return refused("artifact_not_found");
  return readCheckedArtifact(
    input.archive,
    bakeryRunStagedArtifactPrefix(
      input.organisationId,
      input.userId,
      input.id,
    ) + entry.digest,
    entry,
    input.recheck,
  );
}

/**
 * An artifact of a published run. A run published before step 19 has no
 * copy: its artifacts stay in the staging of the person who saved it.
 */
export async function readPublishedArtifact<Denial>(
  input: Readonly<{
    archive: Archive;
    organisationId: OrganisationId;
    id: string;
    digest: string;
    recheck: Recheck<Denial>;
  }>,
): Promise<
  SavedRunResult<Readonly<{ digest: string; content: string }>, Denial>
> {
  const key = bakeryRunSnapshotPrefix(input.organisationId) + input.id;
  const object = await input.archive.get(key);
  if (object === null) return refused("not_found");
  const owner = object.customMetadata?.savedBy;
  if (owner === undefined) {
    await object.body.cancel();
    return refused("invalid");
  }
  const run = await parseStoredRun(object, key, input.id);
  if (run === null) return refused("invalid");
  const entry = artifactEntry(run, input.digest);
  if (entry === null) return refused("artifact_not_found");
  const copied =
    bakeryRunPublishedArtifactPrefix(input.organisationId, input.id) +
    entry.digest;
  const read = await readCheckedArtifact(
    input.archive,
    copied,
    entry,
    input.recheck,
  );
  if (read.ok || read.error.kind !== "artifact_not_found") return read;
  return readCheckedArtifact(
    input.archive,
    bakeryRunStagedArtifactPrefix(input.organisationId, owner, input.id) +
      entry.digest,
    entry,
    input.recheck,
  );
}

/**
 * Copies each artifact of a staged run to the prefix of the run. A copy that
 * is already there stays.
 */
async function copyArtifacts(
  archive: Archive,
  organisationId: OrganisationId,
  userId: string,
  id: string,
  run: PreparedRun,
): Promise<boolean> {
  const from = bakeryRunStagedArtifactPrefix(organisationId, userId, id);
  const to = bakeryRunPublishedArtifactPrefix(organisationId, id);
  const copied = await listed(archive, to);
  for (const entry of run.document.artifacts) {
    const present = copied.get(entry.digest);
    if (
      present?.size === entry.byteLength &&
      present.customMetadata?.sha256 === entry.digest
    )
      continue;
    const object = await archive.get(from + entry.digest);
    if (object === null) return false;
    const bytes = await object.arrayBuffer();
    if (
      bytes.byteLength !== entry.byteLength ||
      (await sha256Hex(new Uint8Array(bytes))) !== entry.digest
    )
      return false;
    await archive.put(to + entry.digest, bytes, {
      httpMetadata: { contentType: "application/json" },
      customMetadata: { sha256: entry.digest },
    });
  }
  return true;
}

/** Removes the staging of a published run: its prepared run and artifacts. */
async function removeStaging(
  archive: Archive,
  organisationId: OrganisationId,
  userId: string,
  id: string,
  run: PreparedRun,
): Promise<void> {
  const prefix = bakeryRunStagedArtifactPrefix(organisationId, userId, id);
  await archive.delete([
    bakeryRunPreparedKey(organisationId, userId, id),
    ...run.document.artifacts.map((entry) => prefix + entry.digest),
  ]);
}

export type SaveRunOrigin =
  | Readonly<{ kind: "manual" }>
  | Readonly<{ kind: "agent_effect"; effectId: string }>;

/**
 * `publish`: stores a run under the Organisation. A run with artifacts must
 * be staged by the same person; publication copies its artifacts to the run
 * and then removes the staging. An agent's save needs the approval of the
 * person who asked, and its receipt names the stored run.
 */
export async function saveRun<Denial>(
  input: Person &
    Readonly<{
      db: OrganisationDatabase;
      expectedId: string;
      name: unknown;
      document: unknown;
      origin: SaveRunOrigin;
      recheck: Recheck<Denial>;
    }>,
): Promise<
  SavedRunResult<
    Readonly<{ snapshot: RunSnapshotSummary; created: boolean }>,
    Denial
  >
> {
  const snapshot = parseRunSnapshot({
    name: input.name,
    document: input.document,
  });
  if (snapshot === null) return refused("invalid");
  const content = new TextEncoder().encode(snapshot.content);
  const id = await sha256Hex(content);
  if (id !== input.expectedId) return refused("payload_mismatch");
  const { archive, organisationId, userId } = input;
  let staged: PreparedRun | null = null;
  if (snapshot.kind === "persistent-production") {
    const state = await readSavedRunState(archive, organisationId, userId, id);
    if (savedRunMove(state.kind, "publish", 0) === null)
      return refused("artifacts_incomplete");
    if (state.kind === "staged") {
      if (state.run.snapshot.content !== snapshot.content)
        return refused("artifacts_incomplete");
      staged = state.run;
    }
  }
  if (input.origin.kind === "agent_effect") {
    const approved = await approveAgentRunSave({
      db: input.db,
      organisationId,
      userId,
      effectId: input.origin.effectId,
      snapshot: { id, name: snapshot.name, bytes: content.length },
    });
    if (!approved) return refused("agent_approval_invalid");
  }
  const denial = await input.recheck();
  if (denial !== null) return denied(denial);
  if (
    staged !== null &&
    !(await copyArtifacts(archive, organisationId, userId, id, staged))
  )
    return refused("artifacts_incomplete");
  const prefix = bakeryRunSnapshotPrefix(organisationId);
  const key = prefix + id;
  const created = await archive.put(key, snapshot.content, {
    onlyIf: { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" },
    customMetadata: {
      name: snapshot.name,
      kind: snapshot.kind,
      savedBy: userId,
    },
  });
  const stored = created ?? (await archive.head(key));
  if (stored === null) return refused("unavailable");
  if (staged !== null)
    await removeStaging(archive, organisationId, userId, id, staged);
  if (input.origin.kind === "manual")
    return ok({
      snapshot: bakeryRunSnapshotSummary(prefix, stored),
      created: created !== null,
    });
  const readback = await archive.get(key);
  if (readback === null) return refused("unavailable");
  if (readback.size > MAX_RUN_SNAPSHOT_BYTES) {
    await readback.body.cancel();
    return refused("unavailable");
  }
  if ((await readback.text()) !== snapshot.content)
    return refused("payload_mismatch");
  const saved = bakeryRunSnapshotSummary(prefix, readback);
  await settleAgentRunSave(
    input.db,
    input.origin.effectId,
    organisationId,
    userId,
    saved,
    Date.now(),
  );
  return ok({ snapshot: saved, created: created !== null });
}

/** A published run: its stored bytes. */
export async function readSavedRun<Denial>(
  input: Readonly<{
    archive: Archive;
    organisationId: OrganisationId;
    id: string;
    recheck: Recheck<Denial>;
  }>,
): Promise<SavedRunResult<ReadableStream, Denial>> {
  const stored = await input.archive.get(
    bakeryRunSnapshotPrefix(input.organisationId) + input.id,
  );
  if (stored === null) return refused("not_found");
  if (stored.size > MAX_RUN_SNAPSHOT_BYTES) {
    await stored.body.cancel();
    return refused("invalid");
  }
  const denial = await input.recheck();
  if (denial !== null) {
    await stored.body.cancel();
    return denied(denial);
  }
  return ok(stored.body);
}

/** One page of the published runs of an Organisation. */
export async function listSavedRuns<Denial>(
  input: Readonly<{
    archive: Archive;
    organisationId: OrganisationId;
    cursor: string | null;
    recheck: Recheck<Denial>;
  }>,
): Promise<SavedRunResult<RunSnapshotPage, Denial>> {
  const prefix = bakeryRunSnapshotPrefix(input.organisationId);
  const page = await input.archive.list({
    prefix,
    limit: 25,
    include: ["customMetadata"],
    ...(input.cursor === null ? {} : { cursor: input.cursor }),
  });
  const denial = await input.recheck();
  if (denial !== null) return denied(denial);
  return ok({
    snapshots: page.objects.map(bakeryRunSnapshotSummary.bind(null, prefix)),
    nextCursor: page.truncated ? page.cursor : null,
  });
}
