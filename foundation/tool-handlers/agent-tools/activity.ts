import type {
  ActivityCurrentState,
  ActivityList,
  ActivityReadRequest,
  ActivityView,
} from "@kiji-kinetics/agent-tools/activity/activity";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  activityReaderKey,
  listActivity,
  type ActivityLine,
  type ActivityReference,
} from "@kiji-kinetics/operations/activity";
import {
  readActivityEvents,
  type ActivityEvent,
  type ActivityEventSource,
} from "@kiji-kinetics/operations/activity-events";
import type { ActionLedgerActivity } from "@kiji-kinetics/authority/actors/action-ledger";
import {
  ACTION_ACTIVITY_LIMIT,
  readGovernedActionActivity,
} from "@kiji-kinetics/control/worker/pending-governed-actions";
import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import {
  DECISION_MEANING,
  readOperationDecision,
} from "@kiji-kinetics/operations/decisions";
import type { OperationRegistry } from "@kiji-kinetics/operations/registry";
import { listOrganisationMembers } from "@kiji-kinetics/tenancy/data/control-plane";
import type { Env } from "@kiji-kinetics/kernel/env";
import { utf8ByteLength } from "@kiji-kinetics/std";
import { readMemberRecord } from "./member-record-read";
import { memberReadContext } from "./reads";
import { untrustedDeviceText } from "./session-support";

/** One card draft, as the store of the cards holds it today. */
type ActivityCardDraft = Readonly<{
  draftId: string;
  state: "pending" | "confirmed" | "settled" | "cancelled" | "expired";
  createdAt: number;
  decidedAt: number | null;
  /** The outcome of a settled draft: `accepted`, or the code of its refusal. */
  receiptCode: string | null;
}>;

/**
 * The stores that hold the state of what an action names. The Worker gives
 * what an area owns: the reader of the card drafts and the events. The action
 * ledger belongs to the foundation, so this file reads it.
 */
export type ActivityStateSources = Readonly<{
  cardDrafts(
    input: Readonly<{
      db: OrganisationDatabase;
      organisationId: OrganisationId;
      caseId: string;
      now: number;
    }>,
  ): Promise<readonly ActivityCardDraft[]>;
  /** What the stores of the areas say happened, for the whole Organisation. */
  events: readonly ActivityEventSource<Env>[];
}>;

/** The Cases whose card drafts one read joins. */
const MAX_DRAFT_CASES = 6;

/**
 * The size of the lines in one answer. A script gets at most 24,576 bytes from
 * a tool, and a longer answer to the agent would lose its end.
 */
const MAX_LINES_BYTES = 20_000;

const DAY_MS = 24 * 60 * 60 * 1_000;
/**
 * The days that a read of the Organisation looks back when it names no time:
 * the last week, or for the history of one record the time that the engine
 * keeps its events.
 */
const DEFAULT_DAYS = 7;
const RECORD_DAYS = 90;

/**
 * The activity for the person who asked (FND-12). The person must be a member
 * now. The scopes `chat` and `mine` give only the lines of the reader of this
 * turn's authority, and enter the turn with the label of the person's own
 * message. The scope `organisation` adds the operations of other people on
 * records that the role of the person may read, and what the stores of the
 * areas say happened: the changes of the shop, the declined payments, the
 * device alarms and the schedule runs. Only that person may read such a list,
 * so a shared conversation does not get it. A line that the person may not read
 * is not counted, and its id answers as a missing id.
 */
export function readActivityForEmbeddedHarness(
  sources: ActivityStateSources,
  operations: OperationRegistry<Env>,
  context: SessionToolContext,
  request: ActivityReadRequest,
): Promise<ActivityList> {
  const { env, execution, lease, assignment } = context;
  const { scope } = execution;
  const caseId = String(assignment.caseId);
  const wide = request.scope === "organisation";
  if (wide && lease.requestAuthority.kind === "shared_conversation")
    throw new ToolRequestError(
      "A shared conversation reads only its own lines, because each person in it sees the answer. Nothing was read. Use scope chat or mine, or tell the person to ask in a Portal chat.",
    );
  return readMemberRecord(context, {
    source: wide ? "asker_private" : "ingress",
    recordId: "activity",
    refusal: () =>
      new ToolRequestError(
        "The person who asked is not a member of this Organisation now. Nothing was read. Tell the person.",
      ),
    read: async (member) => {
      const subject =
        request.subjectType === null
          ? null
          : { type: request.subjectType, id: request.subjectId };
      const readContext = memberReadContext(context, member);
      const { now } = readContext;
      const since =
        request.since ??
        (wide && request.id === null
          ? (request.until ?? now) -
            (request.subjectId === null ? DEFAULT_DAYS : RECORD_DAYS) * DAY_MS
          : null);
      // One line more than the limit says that older lines exist.
      const readLimit = request.limit + 1;
      const lines = await listActivity({
        db: scope.database,
        organisationId: scope.organisationId,
        readerKey: activityReaderKey(lease.requestAuthority),
        role: wide ? member.role : null,
        caseId: request.scope === "chat" ? caseId : null,
        status: request.status,
        id: request.id,
        subject,
        personId: request.personId,
        since,
        until: request.until,
        limit: readLimit,
      });
      if (request.id !== null && lines.length === 0)
        throw new ToolRequestError(
          "No line with this id is in the activity that the person who asked may read. Nothing was read. Do not guess its state.",
        );
      // An event is done. It is no line, so an id of a line does not find it.
      const happened =
        since === null || !wide || (request.status ?? "done") !== "done"
          ? { events: [], more: false, notRead: [] }
          : await readActivityEvents(sources.events, readContext, {
              from: since,
              to: (request.until ?? now) + 1,
              limit: readLimit,
              subject,
              personId: request.personId,
            });
      const entries = newestFirst(lines, happened.events);
      const shownEntries = entries.slice(0, request.limit);
      const shown = shownEntries.flatMap((entry) =>
        "activityId" in entry ? [entry] : [],
      );
      const [ledger, drafts, decisions, names] = await Promise.all([
        ledgerStates(env, scope.organisationId, shown),
        draftStates(sources, scope.database, scope.organisationId, shown, now),
        decisionStates(scope.database, scope.organisationId, shown, now),
        personNames(scope.database, scope.organisationId, shownEntries),
      ]);
      const states = { ledger, drafts, decisions };
      const fitting = fittingLines(
        shownEntries.map((entry) =>
          "activityId" in entry
            ? lineView(entry, caseId, states, names, operations)
            : eventView(entry, names),
        ),
      );
      return {
        scope: request.scope,
        since: since === null ? null : new Date(since).toISOString(),
        lines: fitting,
        more: entries.length > fitting.length || happened.more,
        notRead: happened.notRead,
      };
    },
  });
}

/** The newest lines that one answer holds whole. */
function fittingLines(lines: readonly ActivityView[]): readonly ActivityView[] {
  let bytes = 0;
  const end = lines.findIndex((line) => {
    bytes += utf8ByteLength(JSON.stringify(line));
    return bytes > MAX_LINES_BYTES;
  });
  return end < 0 ? lines : lines.slice(0, end);
}

/** The clocks of Pantry and of a store may differ by this time. */
const CLOCK_SKEW_MS = 5_000;

/**
 * The lines and the events by time, the newest first. A change of the shop that
 * a line already tells is there one time, as the line: the line names its
 * receipt, or it is the operation of the same person on the same record at that
 * time.
 */
function newestFirst(
  lines: readonly ActivityLine[],
  events: readonly ActivityEvent[],
): readonly (ActivityLine | ActivityEvent)[] {
  const told = (event: ActivityEvent) =>
    lines.some(
      ({ reference, subject, personId, startedAt, settledAt }) =>
        (reference?.kind === "receipt" && reference.id === event.receiptId) ||
        (event.personId !== null &&
          event.personId === personId &&
          subject !== null &&
          subject.id !== null &&
          // An engine id is `commerce:<merchant>:<id>`.
          `:${event.subject.id}`.endsWith(`:${subject.id}`) &&
          event.at >= startedAt - CLOCK_SKEW_MS &&
          event.at <= (settledAt ?? startedAt) + CLOCK_SKEW_MS),
    );
  const at = (entry: ActivityLine | ActivityEvent) =>
    "activityId" in entry ? entry.startedAt : entry.at;
  return [...lines, ...events.filter((event) => !told(event))].sort(
    (left, right) => at(right) - at(left),
  );
}

function eventView(
  event: ActivityEvent,
  names: ReadonlyMap<string, string>,
): ActivityView {
  return {
    activityId: event.eventId,
    at: new Date(event.at).toISOString(),
    by: event.by,
    person: personOf(event.personId, names),
    operation: event.event,
    subject: event.subject,
    readWith: event.readWith,
    tool: null,
    status: "done",
    reference: null,
    thisChat: false,
    fromScript: false,
    current: null,
  };
}

function personOf(
  personId: string | null,
  names: ReadonlyMap<string, string>,
): ActivityView["person"] {
  return personId === null
    ? null
    : { personId, name: names.get(personId) ?? null };
}

type States = Readonly<
  Record<
    "ledger" | "drafts" | "decisions",
    ReadonlyMap<string, ActivityCurrentState>
  >
>;

function lineView(
  line: ActivityLine,
  caseId: string,
  states: States,
  names: ReadonlyMap<string, string>,
  operations: OperationRegistry<Env>,
): ActivityView {
  const { reference, turn } = line;
  return {
    activityId: line.activityId,
    at: new Date(line.startedAt).toISOString(),
    by: line.caller,
    person: personOf(line.personId, names),
    operation: line.operation,
    subject: line.subject,
    readWith:
      line.operation === null
        ? null
        : (operations.find(line.operation)?.readBack ?? null),
    tool: line.tool,
    status: line.status,
    reference,
    thisChat: turn?.caseId === caseId,
    fromScript: turn !== null && turn.executionId !== null,
    current: reference === null ? null : currentState(reference, states),
  };
}

function currentState(
  { kind, id }: ActivityReference,
  states: States,
): ActivityCurrentState | null {
  switch (kind) {
    case "commerce_action":
      return states.ledger.get(id) ?? null;
    case "draft":
      return states.drafts.get(id) ?? null;
    case "decision":
      return states.decisions.get(id) ?? null;
    default:
      return null;
  }
}

/** The names of the people of the entries, as the members list has them now. */
async function personNames(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  entries: readonly Readonly<{ personId: string | null }>[],
): Promise<ReadonlyMap<string, string>> {
  if (entries.every(({ personId }) => personId === null)) return new Map();
  const members = await listOrganisationMembers({ db, organisationId });
  return new Map(
    members.map((member) => [
      String(member.personId),
      untrustedDeviceText(member.displayName),
    ]),
  );
}

/** The state of each operation that waited for a person. */
async function decisionStates(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  lines: readonly ActivityLine[],
  now: number,
): Promise<ReadonlyMap<string, ActivityCurrentState>> {
  const ids = lines.flatMap((line) =>
    line.reference?.kind === "decision" ? [line.reference.id] : [],
  );
  const decisions = await Promise.all(
    ids.map((id) => readOperationDecision(db, organisationId, id, now)),
  );
  return new Map(
    decisions.flatMap((decision) =>
      decision === null
        ? []
        : [
            [
              decision.decisionId,
              {
                store: "decision" as const,
                state: decision.state,
                meaning: DECISION_MEANING[decision.state],
                code:
                  decision.state === "refused" ? decision.refusalCode : null,
                updatedAt: new Date(
                  decision.state === "waiting" || decision.state === "expired"
                    ? decision.createdAt
                    : decision.decidedAt,
                ).toISOString(),
              },
            ],
          ],
    ),
  );
}

/** The ledger state of each action that names a ledger nonce. */
async function ledgerStates(
  env: SessionToolContext["env"],
  organisationId: OrganisationId,
  lines: readonly ActivityLine[],
): Promise<ReadonlyMap<string, ActivityCurrentState>> {
  const states = new Map<string, ActivityCurrentState>();
  if (!lines.some((line) => line.reference?.kind === "commerce_action"))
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
  sources: ActivityStateSources,
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  lines: readonly ActivityLine[],
  now: number,
): Promise<ReadonlyMap<string, ActivityCurrentState>> {
  const caseIds = [
    ...new Set(
      lines.flatMap((line) =>
        line.reference?.kind === "draft" && line.turn !== null
          ? [line.turn.caseId]
          : [],
      ),
    ),
  ].slice(0, MAX_DRAFT_CASES);
  const states = new Map<string, ActivityCurrentState>();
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

function draftMeaning(draft: ActivityCardDraft): string {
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
