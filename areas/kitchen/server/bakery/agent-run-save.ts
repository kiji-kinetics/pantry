import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import { parseRunSnapshot } from "@kiji-kinetics/bakery-model/bakery-run-snapshot";
import {
  MAX_RUN_SNAPSHOT_BYTES,
  parseRunSnapshotSummary,
  type RunSnapshotSummary,
} from "@kiji-kinetics/kitchen-control-api/saved-runs";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { sha256Hex } from "@kiji-kinetics/std";
import { bakeryRunSnapshotPrefix } from "./saved-runs";
import {
  parseBakerySurfaceEffect,
  parseBakerySurfaceReceipt,
  verifyBakerySurfaceAttachment,
  verifyBakerySurfaceEffect,
  verifyBakerySurfaceReceipt,
} from "@kiji-kinetics/bakery-model/bakery-surface";
import {
  insertAgentRunSaveApproval,
  markAgentRunSaved,
  readAgentApproval,
  readSettledAgentSaveProposal,
  type AgentApprovalRow,
} from "../data/bakery-agent-run-save";
import type { AgentRunSaveVerification } from "@kiji-kinetics/area-kitchen-contract/server/saved-bakery-runs";

type SavedAgentRunRow = Readonly<{
  effectId: string;
  contentId: string;
  name: string;
  summaryJson: string;
}>;

export async function readLatestAgentRunSave(
  input: Readonly<{
    db: OrganisationDatabase;
    archive: R2Bucket;
    organisationId: OrganisationId;
    userId: string;
    surfaceSessionId: string;
  }>,
): Promise<AgentRunSaveVerification> {
  const row = await input.db
    .prepare(
      `SELECT save.effect_id AS effectId, save.content_id AS contentId,
              save.name, save.summary_json AS summaryJson
       FROM bakery_agent_run_save AS save
       JOIN bakery_surface_effect_delivery AS effect
         ON effect.effect_id = save.effect_id
       WHERE save.organisation_id = ? AND save.user_id = ?
         AND effect.surface_session_id = ? AND save.state_kind = 'saved'
       ORDER BY save.updated_at DESC, save.effect_id DESC LIMIT 1`,
    )
    .bind(input.organisationId, input.userId, input.surfaceSessionId)
    .first<SavedAgentRunRow>();
  if (row === null) return { kind: "none" };
  const snapshot = parseSavedSummary(row);
  if (snapshot === null) return { kind: "unavailable", effectId: row.effectId };
  let object: R2ObjectBody | null;
  try {
    object = await input.archive.get(
      bakeryRunSnapshotPrefix(input.organisationId) + snapshot.id,
    );
  } catch {
    return { kind: "unavailable", effectId: row.effectId };
  }
  if (object === null) return { kind: "unavailable", effectId: row.effectId };
  if (object.size > MAX_RUN_SNAPSHOT_BYTES) {
    await object.body.cancel();
    return { kind: "unavailable", effectId: row.effectId };
  }
  let content: string;
  let document: unknown;
  try {
    content = await object.text();
    document = JSON.parse(content);
  } catch {
    return { kind: "unavailable", effectId: row.effectId };
  }
  const parsed = parseRunSnapshot(document);
  if (
    parsed === null ||
    parsed.content !== content ||
    parsed.name !== snapshot.name ||
    parsed.kind !== snapshot.kind ||
    object.size !== snapshot.bytes ||
    object.uploaded.toISOString() !== snapshot.savedAt ||
    object.customMetadata?.name !== snapshot.name ||
    object.customMetadata?.kind !== snapshot.kind
  )
    return { kind: "unavailable", effectId: row.effectId };
  return (await sha256Hex(content)) === snapshot.id
    ? { kind: "verified", effectId: row.effectId, snapshot }
    : { kind: "unavailable", effectId: row.effectId };
}

function parseSavedSummary(row: SavedAgentRunRow): RunSnapshotSummary | null {
  let raw: unknown;
  try {
    raw = JSON.parse(row.summaryJson);
  } catch {
    return null;
  }
  const summary = parseRunSnapshotSummary(raw);
  return summary !== null &&
    summary.id === row.contentId &&
    summary.name === row.name
    ? summary
    : null;
}

// An agent may propose a save, and the person who asked approves it within
// 15 minutes of the proposal (Refactor 18, step 19: this rule left the route).
const AGENT_SAVE_PROPOSAL_TTL_MS = 15 * 60_000;

/**
 * Approves the save that a settled surface effect proposed, once: the effect,
 * its receipt and the proposal must name this exact run, and the proposal must
 * be younger than 15 minutes. A second call checks the recorded approval.
 */
export async function approveAgentRunSave(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: OrganisationId;
    userId: string;
    effectId: string;
    snapshot: Readonly<{ id: string; name: string; bytes: number }>;
  }>,
): Promise<boolean> {
  const existing = await readAgentApproval(input.db, input.effectId);
  if (existing !== null) return agentApprovalMatches(existing, input);
  const proposal = await readSettledAgentSaveProposal(input.db, {
    effectId: input.effectId,
    organisationId: input.organisationId,
    userId: input.userId,
  });
  if (proposal === null) return false;
  const effect = parseBakerySurfaceEffect(JSON.parse(proposal.effectJson));
  const receipt = parseBakerySurfaceReceipt(JSON.parse(proposal.receiptJson));
  if (
    effect.kind !== "valid" ||
    receipt.kind !== "valid" ||
    !(await verifyBakerySurfaceEffect(effect.value)) ||
    !(await verifyBakerySurfaceReceipt(receipt.value)) ||
    effect.value.effectId !== input.effectId ||
    effect.value.command.kind !== "prepare_run_save" ||
    receipt.value.effectId !== effect.value.effectId ||
    receipt.value.dispatchId !== effect.value.dispatchId ||
    receipt.value.commandDigest !== effect.value.commandDigest ||
    receipt.value.outcome.kind !== "completed" ||
    receipt.value.outcome.result.kind !== "succeeded" ||
    receipt.value.outcome.result.surface.context.surfaceSessionId !==
      effect.value.command.target.surfaceSessionId ||
    receipt.value.outcome.result.surface.context.surfaceEpoch !==
      effect.value.command.target.surfaceEpoch ||
    receipt.value.outcome.result.command !== "prepare_run_save" ||
    receipt.value.outcome.result.output.kind !== "run_save_proposal" ||
    !(await verifyBakerySurfaceAttachment(
      receipt.value.outcome.result.surface,
    )) ||
    receipt.value.outcome.result.surface.context.active.kind !== "rehearsal"
  )
    return false;
  const manifest = receipt.value.outcome.result.output.manifest;
  const active = receipt.value.outcome.result.surface.context.active;
  if (
    effect.value.command.name !== manifest.name ||
    manifest.id !== input.snapshot.id ||
    manifest.name !== input.snapshot.name ||
    manifest.bytes !== input.snapshot.bytes ||
    active.kind !== "rehearsal" ||
    active.runSaveProposal === null ||
    active.runSaveProposal.id !== manifest.id ||
    active.runSaveProposal.name !== manifest.name ||
    active.runSaveProposal.bytes !== manifest.bytes
  )
    return false;
  const approvedAt = Date.now();
  if (approvedAt > proposal.updatedAt + AGENT_SAVE_PROPOSAL_TTL_MS)
    return false;
  await insertAgentRunSaveApproval(input.db, {
    effectId: input.effectId,
    organisationId: input.organisationId,
    userId: input.userId,
    contentId: input.snapshot.id,
    name: input.snapshot.name,
    approvedAt,
  });
  const approval = await readAgentApproval(input.db, input.effectId);
  return approval !== null && agentApprovalMatches(approval, input);
}

function agentApprovalMatches(
  approval: AgentApprovalRow,
  input: Readonly<{
    organisationId: OrganisationId;
    userId: string;
    snapshot: Readonly<{ id: string; name: string }>;
  }>,
): boolean {
  return (
    approval.organisationId === input.organisationId &&
    approval.userId === input.userId &&
    approval.contentId === input.snapshot.id &&
    approval.name === input.snapshot.name
  );
}

export async function settleAgentRunSave(
  db: OrganisationDatabase,
  effectId: string,
  organisationId: OrganisationId,
  userId: string,
  saved: RunSnapshotSummary,
  now: number,
): Promise<void> {
  await markAgentRunSaved(db, {
    effectId,
    organisationId,
    userId,
    contentId: saved.id,
    name: saved.name,
    summaryJson: JSON.stringify(saved),
    now,
  });
  const approval = await readAgentApproval(db, effectId);
  if (
    approval === null ||
    approval.stateKind !== "saved" ||
    approval.organisationId !== organisationId ||
    approval.userId !== userId ||
    approval.contentId !== saved.id ||
    approval.name !== saved.name ||
    !sameRunSnapshotSummary(
      parseRunSnapshotSummary(JSON.parse(approval.summaryJson ?? "null")),
      saved,
    )
  )
    throw new Error("The agent save receipt is unavailable.");
}

function sameRunSnapshotSummary(
  actual: RunSnapshotSummary | null,
  expected: RunSnapshotSummary,
): boolean {
  return (
    actual !== null &&
    actual.id === expected.id &&
    actual.name === expected.name &&
    actual.kind === expected.kind &&
    actual.bytes === expected.bytes &&
    actual.savedAt === expected.savedAt
  );
}
