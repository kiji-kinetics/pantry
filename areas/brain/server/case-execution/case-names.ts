import type { CaseExecutionCaseRef } from "@kiji-kinetics/control-api";
import { parseJsonOrNull } from "@kiji-kinetics/std";

import { FlowBinding } from "@kiji-kinetics/authority/policy/information-flow/index";
import { listVisibleChatTitles } from "@kiji-kinetics/conversation/chat/store";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { AuthorizedConversationScope as ConversationScope } from "@kiji-kinetics/tenancy/organisation-access/access";
import {
  resolveMemoryViewer,
  viewerMayRead,
  type MemoryViewer,
} from "../memory/access";
import { listCaseExecutionCases, type CaseExecutionReadError } from "./access";

/** What a Case is called for one reader, and the Case that proposed it. */
export type CaseName = Readonly<{
  title: string | null;
  sideCaseOf: string | null;
}>;

/**
 * The Cases of the Activity list, each with the name this reader may see: the
 * title of a chat the reader can open, or of a side Case whose proposing turn
 * the reader may see. Each other Case has no title here, and the list names
 * it by its origin. The titles of the open records of a Case stay with the
 * timeline, which reads the projection of each Case.
 */
export async function listNamedCaseExecutionCases(
  env: Env,
  scope: ConversationScope,
): Promise<Result<readonly CaseExecutionCaseRef[], CaseExecutionReadError>> {
  const listed = await listCaseExecutionCases(env, scope);
  if (!listed.ok) return listed;
  const viewer = await resolveMemoryViewer(env, scope);
  if (viewer === null)
    return { ok: false, error: { code: "case_execution_not_found" } };
  const caseIds = listed.value.map((ref) => ref.caseId);
  const names = await readCaseNames(viewer, scope, caseIds, new Set(caseIds));
  return {
    ok: true,
    value: listed.value.map((ref) => ({
      ...ref,
      title: names.get(ref.caseId)?.title ?? null,
    })),
  };
}

/**
 * The title of each Case that this reader may see. A side Case shows its
 * title and the Case that proposed it only when the reader may see the
 * proposing turn in the Portal (Plan 27C), so a private source hides both. Any other chat shows its title as the chat list does,
 * to a person who can open it. Every other Case is named by its own records:
 * the title its open trigger or commerce proposal shows.
 */
export async function readCaseNames(
  viewer: MemoryViewer,
  scope: ConversationScope,
  caseIds: readonly string[],
  known: ReadonlySet<string>,
): Promise<ReadonlyMap<string, CaseName>> {
  const names = new Map<string, CaseName>();
  if (caseIds.length === 0) return names;
  const db = viewer.execution.database;
  const [chats, proposals] = await Promise.all([
    listVisibleChatTitles(db, scope, caseIds),
    db
      .prepare(
        `SELECT source_case_id, destination_case_id, title, flow_binding_json
         FROM side_case_proposal
         WHERE organisation_id = ? AND status IN ('starting', 'started')
           AND destination_case_id IN (${caseIds.map(() => "?").join(", ")})`,
      )
      .bind(viewer.execution.organisationId, ...caseIds)
      .all<Record<string, unknown>>(),
  ]);
  const sideCases = new Set<string>();
  for (const row of proposals.results) {
    if (typeof row.destination_case_id !== "string") continue;
    sideCases.add(row.destination_case_id);
    // A side Case that this reader may not receive has no title at all: its
    // records came from the proposing turn, so none of them may name it.
    names.set(
      row.destination_case_id,
      typeof row.source_case_id === "string" &&
        typeof row.title === "string" &&
        (await mayReceiveProposal(viewer, row.flow_binding_json))
        ? {
            title: chats.get(row.destination_case_id) ?? row.title,
            sideCaseOf: known.has(row.source_case_id)
              ? row.source_case_id
              : null,
          }
        : { title: null, sideCaseOf: null },
    );
  }
  for (const caseId of caseIds) {
    const title = chats.get(caseId);
    if (!sideCases.has(caseId) && title !== undefined)
      names.set(caseId, { title, sideCaseOf: null });
  }
  return names;
}

/** Whether this reader may see the turn that proposed a side Case now. */
async function mayReceiveProposal(
  viewer: MemoryViewer,
  bindingJson: unknown,
): Promise<boolean> {
  if (typeof bindingJson !== "string") return false;
  const binding = await FlowBinding.restore(parseJsonOrNull(bindingJson));
  return binding.ok && viewerMayRead(viewer, binding.value.flowLabel);
}
