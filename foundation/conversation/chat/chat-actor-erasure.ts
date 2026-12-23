import { deleteCaseActivityStatement } from "@kiji-kinetics/operations/activity";
import { deleteCaseEventWatchesStatement } from "@kiji-kinetics/operations/event-watch";
import { deleteCaseDecisionsStatement } from "@kiji-kinetics/operations/decisions";
import {
  ACTIVE_PLACEMENT_SQL,
  organisationPlacementPredicate,
  type OrganisationExecutionScope,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { VariantBy } from "@kiji-kinetics/type-utils";
import { assertNever, isRecord } from "@kiji-kinetics/std";
import {
  parseCaseId,
  parseSessionId,
  type SessionId,
} from "@kiji-kinetics/kernel/ids";
import {
  resolveActiveCaseActor,
  resolveActiveSessionActor,
} from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  actorActivationIdentity,
  readActorRegistryEntryAtEpoch,
  retireErasedActorRegistryEntry,
  type ActorRegistryEntry,
} from "@kiji-kinetics/actor-runtime/actors/actor-registry";
import { actorStub } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import { prepareCaseProjectionErasure } from "@kiji-kinetics/agent/context/projection/index";
import { deriveDirectCaseIdentities } from "../actors/case-direct-processing";
import { chatCaseCitations } from "./case-citations";
import { sideCaseCitesCase } from "./side-cases";

// The erase of the Actors of a Portal chat: its Sessions with their archive
// objects, and its Case unless a record cites it. The delete of a chat and
// the move of a chat to cold storage share it (Plan 112). Each step repeats
// safely, and a step that finds the placement changed stops with a
// conflict, so a later request or pass finishes it.

/** One Session of a chat and the archive objects of its history. */
export type SessionCleanup = Readonly<{
  sessionId: SessionId;
  objectKeys: readonly string[];
}>;

/** A step of the erase. A conflict stops it; a later attempt finishes it. */
export type ChatErasureStep<T> = Result<
  T,
  { readonly code: "chat_delete_conflict" }
>;

/** The SQL condition that the placement of the scope is still active. */
export const ACTIVE_PLACEMENT = ACTIVE_PLACEMENT_SQL;

/** The values of `ACTIVE_PLACEMENT` for one scope. */
export function placementBindings(
  execution: OrganisationExecutionScope,
): readonly (string | number)[] {
  return organisationPlacementPredicate(execution).bindings;
}

/** The stored inventory of the Sessions of a chat. */
export function parseCleanupInventory(raw: unknown): readonly SessionCleanup[] {
  if (!Array.isArray(raw)) throw new Error("chat_delete_inventory_invalid");
  const entries: SessionCleanup[] = [];
  for (const item of raw) {
    if (
      !isRecord(item) ||
      typeof item.sessionId !== "string" ||
      !Array.isArray(item.objectKeys) ||
      !item.objectKeys.every(isObjectKey)
    )
      throw new Error("chat_delete_inventory_invalid");
    const sessionId = parseSessionId(item.sessionId);
    if (!sessionId.ok) throw new Error("chat_delete_inventory_invalid");
    entries.push({ sessionId: sessionId.value, objectKeys: item.objectKeys });
  }
  return entries;
}
function isObjectKey(raw: unknown): raw is string {
  return typeof raw === "string" && raw.length > 0;
}

/**
 * Erases one Session of the chat, retires its registry row and removes its
 * database (Plan 112). The row erase alone keeps the tables, about 80% of
 * the stored bytes. A retired row means that an earlier attempt erased the
 * content, so a repeat only removes the database again.
 */
export async function eraseChatSession(
  env: Env,
  execution: OrganisationExecutionScope,
  cleanup: SessionCleanup,
): Promise<ChatErasureStep<void>> {
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  const entry = await readActorRegistryEntryAtEpoch({
    db: execution.database,
    identity: {
      objectKind: "session",
      organisationId: execution.organisationId,
      logicalObjectId: cleanup.sessionId,
    },
    placementEpoch: execution.placement.placementEpoch,
  });
  if (!entry.ok) throw new Error(entry.error.code);
  if (entry.value.lifecycleStatus === "active") {
    const erased = await eraseSessionContent(env, execution, cleanup);
    if (!erased.ok) return erased;
  }
  const retired = await retireErasedActor(execution, entry.value);
  if (!retired.ok) return retired;
  const released = await actorStub(
    env.SESSION,
    retired.value.physicalObjectName,
    retired.value.placement,
  ).releaseErasedPortalChatSession(
    actorActivationIdentity(retired.value, retired.value.activatedAt),
  );
  if (!released.ok) {
    switch (released.error.code) {
      case "chat_cleanup_conflict":
        return { ok: false, error: { code: "chat_delete_conflict" } };
      case "chat_cleanup_failed":
        throw new Error(released.error.detail);
      default:
        return assertNever(released.error);
    }
  }
  return { ok: true, value: undefined };
}

async function eraseSessionContent(
  env: Env,
  execution: OrganisationExecutionScope,
  cleanup: SessionCleanup,
): Promise<ChatErasureStep<void>> {
  const actor = await resolveActiveSessionActor({
    env: env,
    namespace: env.SESSION,
    organisationId: execution.organisationId,
    sessionId: cleanup.sessionId,
    now: Date.now(),
  });
  if (!actor.ok) throw new Error(actor.error.code);
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  const erased = await actor.value.erasePortalChatSession({
    requestingOrganisationId: execution.organisationId,
    sessionId: cleanup.sessionId,
    placement: execution.placement,
    placementFenceToken: execution.fenceToken,
    objectKeys: cleanup.objectKeys,
  });
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  if (!erased.ok) {
    switch (erased.error.code) {
      case "chat_cleanup_conflict":
        return { ok: false, error: { code: "chat_delete_conflict" } };
      case "chat_cleanup_failed":
        throw new Error(erased.error.detail);
      default:
        return assertNever(erased.error);
    }
  }
  return { ok: true, value: undefined };
}

/**
 * The search rows of a chat Case go when its Actors go: by the delete of
 * the chat, by its expiry and by its cold move (Plan 112). The text of an
 * erased Case then leaves the search of later turns, also when a record
 * cites the Case and keeps its journal. A cold chat keeps its earlier turns
 * in its history object, which its next turn inherits.
 */
export function prepareChatCaseProjectionErasure(
  execution: OrganisationExecutionScope,
  caseId: string,
): D1PreparedStatement {
  return prepareCaseProjectionErasure(
    execution.database,
    execution.organisationId,
    caseId,
    organisationPlacementPredicate(execution),
  );
}

/**
 * Empties the Case of an erased chat and removes its database, unless a
 * record cites the Case (Plan 112): a Memory, a started side Case or an
 * approval that waits. A cited Case keeps its journal, so that a Memory
 * still opens its evidence. A chat with no turn has no Case Actor.
 */
export async function releaseChatCase(
  env: Env,
  execution: OrganisationExecutionScope,
  caseId: string | null,
): Promise<ChatErasureStep<void>> {
  if (caseId === null) return { ok: true, value: undefined };
  const parsed = parseCaseId(caseId);
  if (!parsed.ok) throw new Error(parsed.error.code);
  // The record of the agent's own actions in the chat goes with the chat, and
  // so do the steps that it asked for, with their input, and the events that it
  // watches. This holds also when a record cites the Case and keeps its journal.
  await execution.database.batch([
    deleteCaseActivityStatement(
      execution.database,
      execution.organisationId,
      caseId,
    ),
    deleteCaseDecisionsStatement(
      execution.database,
      execution.organisationId,
      caseId,
    ),
    deleteCaseEventWatchesStatement(
      execution.database,
      execution.organisationId,
      caseId,
    ),
  ]);
  const cited = await chatCaseCitations
    .use()
    .citedCases(env, execution, [caseId]);
  if (
    cited.has(caseId) ||
    (await sideCaseCitesCase(
      execution.database,
      execution.organisationId,
      caseId,
    ))
  )
    return { ok: true, value: undefined };
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  const entry = await readChatCaseEntry(execution, caseId);
  if (entry === null) return { ok: true, value: undefined };
  const waits = await caseWaitsForApproval(env, entry);
  if (!waits.ok) return waits;
  if (waits.value) return { ok: true, value: undefined };
  const retired = await retireErasedActor(execution, entry);
  if (!retired.ok) return retired;
  const released = await actorStub(
    env.CASE,
    retired.value.physicalObjectName,
    retired.value.placement,
  ).releaseErasedChatCase(
    actorActivationIdentity(retired.value, retired.value.activatedAt),
  );
  if (!released.ok) throw new Error(released.error.code);
  return { ok: true, value: undefined };
}

/**
 * Whether the Case of a chat waits for an approval that a person can still
 * decide. Such a Case keeps its Actors: the cold move (Plan 112) leaves the
 * chat as it is.
 */
export async function chatCaseWaitsForApproval(
  env: Env,
  execution: OrganisationExecutionScope,
  caseId: string,
): Promise<ChatErasureStep<boolean>> {
  const entry = await readChatCaseEntry(execution, caseId);
  return entry === null
    ? { ok: true, value: false }
    : caseWaitsForApproval(env, entry);
}

/** The registry row of a chat Case, or null when the Case has no Actor. */
async function readChatCaseEntry(
  execution: OrganisationExecutionScope,
  caseId: string,
): Promise<ActorRegistryEntry | null> {
  const parsed = parseCaseId(caseId);
  if (!parsed.ok) throw new Error(parsed.error.code);
  const entry = await readActorRegistryEntryAtEpoch({
    db: execution.database,
    identity: {
      objectKind: "case",
      organisationId: execution.organisationId,
      logicalObjectId: parsed.value,
    },
    placementEpoch: execution.placement.placementEpoch,
  });
  if (entry.ok) return entry.value;
  if (entry.error.code === "registry_entry_missing") return null;
  throw new Error(entry.error.code);
}

async function caseWaitsForApproval(
  env: Env,
  entry: ActorRegistryEntry,
): Promise<ChatErasureStep<boolean>> {
  if (entry.lifecycleStatus !== "active") return { ok: true, value: false };
  const waits = await actorStub(
    env.CASE,
    entry.physicalObjectName,
    entry.placement,
  ).holdsOpenApproval(actorActivationIdentity(entry, entry.activatedAt));
  return waits.ok
    ? { ok: true, value: waits.value }
    : { ok: false, error: { code: "chat_delete_conflict" } };
}

/** The retired row of an erased Actor; an active row retires here. */
async function retireErasedActor(
  execution: OrganisationExecutionScope,
  entry: ActorRegistryEntry,
): Promise<
  ChatErasureStep<VariantBy<ActorRegistryEntry, "lifecycleStatus", "retired">>
> {
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  let current = entry;
  if (current.lifecycleStatus === "active") {
    const retired = await retireErasedActorRegistryEntry({
      db: execution.database,
      registryId: current.registryId,
      expectedFenceToken: current.fenceToken,
      now: Date.now(),
      placementGuard: organisationPlacementPredicate(execution),
    });
    if (!retired.ok) {
      // A placement that changed wrote nothing: a later attempt finishes.
      if (!(await execution.isActive()))
        return { ok: false, error: { code: "chat_delete_conflict" } };
      throw new Error(retired.error.code);
    }
    current = retired.value;
  }
  if (current.lifecycleStatus !== "retired")
    throw new Error("chat_actor_not_erasable");
  return { ok: true, value: current };
}

/**
 * The Sessions of a chat Case and the archive objects of each, as the erase
 * of the chat finds them. A chat with no turn has none.
 */
export async function chatSessionInventory(
  env: Env,
  execution: OrganisationExecutionScope,
  actorIdentity: string,
  hasHistory: boolean,
): Promise<ChatErasureStep<readonly SessionCleanup[]>> {
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  if (!hasHistory) return { ok: true, value: [] };
  const organisationId = execution.organisationId;
  const identities = await deriveDirectCaseIdentities(actorIdentity);
  if (!identities.ok) throw new Error(identities.error.code);
  const actor = await resolveActiveCaseActor({
    env: env,
    namespace: env.CASE,
    organisationId,
    caseId: identities.value.caseId,
    now: Date.now(),
  });
  if (!actor.ok) throw new Error(actor.error.code);
  if (!(await execution.isActive()))
    return { ok: false, error: { code: "chat_delete_conflict" } };
  const snapshot = await actor.value.inspect();
  if (!snapshot.ok) {
    if (snapshot.error.code === "case_missing") return { ok: true, value: [] };
    throw new Error(snapshot.error.code);
  }
  const inventory: SessionCleanup[] = [];
  const seen = new Set<string>();
  for (const lifecycle of snapshot.value.assignmentLifecycles) {
    const rawId = lifecycle.assignment.sessionId;
    if (seen.has(rawId)) continue;
    seen.add(rawId);
    const sessionId = parseSessionId(rawId);
    if (!sessionId.ok) throw new Error(sessionId.error.code);
    if (!(await execution.isActive()))
      return { ok: false, error: { code: "chat_delete_conflict" } };
    const session = await resolveActiveSessionActor({
      env: env,
      namespace: env.SESSION,
      organisationId,
      sessionId: sessionId.value,
      now: Date.now(),
    });
    if (!session.ok) throw new Error(session.error.code);
    if (!(await execution.isActive()))
      return { ok: false, error: { code: "chat_delete_conflict" } };
    const refs = await session.value.inspectHarnessHistoryReferences({
      requestingOrganisationId: organisationId,
    });
    if (!refs.ok) throw new Error(refs.error.code);
    inventory.push({ sessionId: sessionId.value, objectKeys: refs.value });
  }
  return { ok: true, value: inventory };
}
