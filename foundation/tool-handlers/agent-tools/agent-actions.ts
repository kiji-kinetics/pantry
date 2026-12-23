import type {
  AgentActionCurrentState,
  AgentActionList,
  AgentActionsReadRequest,
  AgentActionView,
} from "@kiji-kinetics/agent-tools/actions/actions";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  agentActionReaderKey,
  listAgentActions,
  type AgentAction,
} from "@kiji-kinetics/agent/data/agent-actions";
import type { ActionLedgerActivity } from "@kiji-kinetics/authority/actors/action-ledger";
import {
  ACTION_ACTIVITY_LIMIT,
  readGovernedActionActivity,
} from "@kiji-kinetics/control/worker/pending-governed-actions";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { readMemberRecord } from "./member-record-read";

/** One card draft, as the store of the cards holds it today. */
type AgentActionCardDraft = Readonly<{
  draftId: string;
  state: "pending" | "confirmed" | "settled" | "cancelled" | "expired";
  createdAt: number;
  decidedAt: number | null;
  /** The outcome of a settled draft: `accepted`, or the code of its refusal. */
  receiptCode: string | null;
}>;

/**
 * The stores that hold the state of what an action names. The Worker gives
 * the reader of the card drafts, because an area owns them. The action
 * ledger belongs to the foundation, so this file reads it.
 */
export type AgentActionStateSources = Readonly<{
  cardDrafts(
    input: Readonly<{
      db: OrganisationDatabase;
      organisationId: OrganisationId;
      caseId: string;
      now: number;
    }>,
  ): Promise<readonly AgentActionCardDraft[]>;
}>;

/** The Cases whose card drafts one read joins. */
const MAX_DRAFT_CASES = 6;

/**
 * The agent's own actions for the person who asked (FND-09). The person must
 * be a member now. The read gives only the lines of the reader of this turn's
 * authority, so an id of another reader answers as a missing id. The list
 * enters the turn with the label of the person's own message. It writes
 * nothing.
 */
export function readAgentActionsForEmbeddedHarness(
  sources: AgentActionStateSources,
  context: SessionToolContext,
  request: AgentActionsReadRequest,
): Promise<AgentActionList> {
  const { env, execution, lease, assignment } = context;
  const { scope } = execution;
  const caseId = String(assignment.caseId);
  return readMemberRecord(context, {
    source: "ingress",
    recordId: "agent-actions",
    refusal: () =>
      new ToolRequestError(
        "The person who asked is not a member of this Organisation now. Nothing was read. Tell the person.",
      ),
    read: async () => {
      // One line more than the limit says that older lines exist.
      const lines = await listAgentActions({
        db: scope.database,
        organisationId: scope.organisationId,
        readerKey: agentActionReaderKey(lease.requestAuthority),
        caseId: request.scope === "chat" ? caseId : null,
        status: request.status,
        id: request.id,
        since: request.since,
        until: request.until,
        limit: request.limit + 1,
      });
      if (request.id !== null && lines.length === 0)
        throw new ToolRequestError(
          "No action with this id is in the record that the person who asked may read. Nothing was read. Do not guess its state.",
        );
      const actions = lines.slice(0, request.limit);
      const now = Date.now();
      const [ledger, drafts] = await Promise.all([
        ledgerStates(env, scope.organisationId, actions),
        draftStates(
          sources,
          scope.database,
          scope.organisationId,
          actions,
          now,
        ),
      ]);
      return {
        scope: request.scope,
        actions: actions.map((action) =>
          actionView(action, caseId, ledger, drafts),
        ),
        more: lines.length > request.limit,
      };
    },
  });
}

function actionView(
  action: AgentAction,
  caseId: string,
  ledger: ReadonlyMap<string, AgentActionCurrentState>,
  drafts: ReadonlyMap<string, AgentActionCurrentState>,
): AgentActionView {
  const reference = action.reference;
  return {
    actionId: action.actionId,
    at: new Date(action.startedAt).toISOString(),
    tool: action.tool,
    effect: action.effect,
    status: action.status,
    reference,
    thisChat: action.caseId === caseId,
    fromScript: action.executionId !== null,
    current:
      reference?.kind === "commerce_action"
        ? (ledger.get(reference.id) ?? null)
        : reference?.kind === "draft"
          ? (drafts.get(reference.id) ?? null)
          : null,
  };
}

/** The ledger state of each action that names a ledger nonce. */
async function ledgerStates(
  env: SessionToolContext["env"],
  organisationId: OrganisationId,
  actions: readonly AgentAction[],
): Promise<ReadonlyMap<string, AgentActionCurrentState>> {
  const states = new Map<string, AgentActionCurrentState>();
  if (!actions.some((action) => action.reference?.kind === "commerce_action"))
    return states;
  const activity = await readGovernedActionActivity(
    env,
    organisationId,
    ACTION_ACTIVITY_LIMIT,
  );
  // A ledger that does not answer gives no state: the line then says only
  // that the proposal was staged.
  for (const entry of activity ?? [])
    states.set(entry.action.nonce.value, {
      store: "action_ledger",
      state: entry.state,
      meaning: LEDGER_MEANING[entry.state],
      verb: entry.action.verb,
      updatedAt: new Date(entry.updatedAt).toISOString(),
    });
  return states;
}

const LEDGER_MEANING: Readonly<Record<ActionLedgerActivity["state"], string>> =
  {
    proposed:
      "Waits for the approval of an owner or admin. Nothing changed yet.",
    approval_requested:
      "Waits for the approval of an owner or admin. Nothing changed yet.",
    signed: "Approved. Pantry applies the change now.",
    executing: "Approved. Pantry applies the change now.",
    confirmed: "Approved and applied.",
    failed: "Approved, but the change failed. This proposal is closed.",
    indeterminate:
      "Approved, but Pantry does not know if the change was applied. Read the record before a new proposal.",
    rejected: "A person rejected it. Nothing changed.",
    expired: "Nobody decided in time. Nothing changed.",
  };

/** The state of each action that names a card draft, by the Case of its card. */
async function draftStates(
  sources: AgentActionStateSources,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  actions: readonly AgentAction[],
  now: number,
): Promise<ReadonlyMap<string, AgentActionCurrentState>> {
  const caseIds = [
    ...new Set(
      actions
        .filter((action) => action.reference?.kind === "draft")
        .map((action) => action.caseId),
    ),
  ].slice(0, MAX_DRAFT_CASES);
  const states = new Map<string, AgentActionCurrentState>();
  const lists = await Promise.all(
    caseIds.map((caseId) =>
      sources.cardDrafts({ db, organisationId, caseId, now }),
    ),
  );
  for (const draft of lists.flat())
    states.set(draft.draftId, {
      store: "card_draft",
      state: draft.state,
      meaning: draftMeaning(draft),
      code:
        draft.state === "settled" && draft.receiptCode !== "accepted"
          ? draft.receiptCode
          : null,
      updatedAt: new Date(draft.decidedAt ?? draft.createdAt).toISOString(),
    });
  return states;
}

function draftMeaning(draft: AgentActionCardDraft): string {
  switch (draft.state) {
    case "pending":
      return "Waits for the person who asked to confirm the card. Nothing changed yet.";
    case "confirmed":
      return "The person confirmed the card. Pantry applies the change now.";
    case "settled":
      return draft.receiptCode === "accepted"
        ? "Confirmed and applied."
        : "The person confirmed the card, but Pantry refused the change. The code says why.";
    case "cancelled":
      return "Cancelled: the person closed the card, or a newer card replaced it. Nothing changed.";
    case "expired":
      return "Nobody confirmed the card in time. Nothing changed.";
  }
}
