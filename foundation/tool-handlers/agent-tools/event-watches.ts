import type {
  EventWatchRequest,
  EventWatchResult,
  EventWatchStopResult,
} from "@kiji-kinetics/agent-tools/activity/event-watch";
import { ToolRequestError } from "@kiji-kinetics/agent-tools/errors";
import { SLACK_TURN_PREFIX } from "@kiji-kinetics/agent/actors/session/turn-tool-offers";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { mayKnowDecision } from "@kiji-kinetics/operations/answer";
import { readOperationDecision } from "@kiji-kinetics/operations/decisions";
import {
  eventWatchCommandId,
  eventWatchId,
  MAX_PERSON_WATCHES,
  startEventWatch,
  stopEventWatch,
  WATCH_EVENTS,
  watchExpiresAt,
} from "@kiji-kinetics/operations/event-watch";
import { roleReaches } from "@kiji-kinetics/operations/gate";
import type { OrganisationMember } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { keepSlackTurnCommand } from "../actors/harness-follow-up";
import { readLiveTurnChat } from "../actors/turn-chat";
import { enterMemberRecord, requireLiveMember } from "./member-record-read";

type RecordCheck = (
  scope: OrganisationExecutionScope,
  recordId: string,
) => Promise<boolean>;

/** The records of the areas that a watch may name: is one with this id there? */
export type EventWatchRecords = Readonly<
  Record<"device" | "physics_job", RecordCheck>
>;

const NOT_A_MEMBER =
  "The person who asked is not a member of this Organisation now. Nothing is watched. Tell the person.";
const NOT_PRIVATE =
  "Pantry wakes only a private chat of the person who asks: a Portal chat of that person or a Slack direct message. Nothing is watched. Tell the person to ask there.";

/**
 * Starts an event watch for the person who asked, in the place where the person
 * asked (FND-12). The person must hold the role of the page that shows the
 * event, now and at each wake. A chat that other people read gets no watch: an
 * event is what the pages of one person show. The watch keeps the turn that
 * asked, and each wake runs with the live authority of that person.
 */
export async function watchEventForEmbeddedHarness(
  records: EventWatchRecords,
  context: SessionToolContext,
  request: EventWatchRequest,
): Promise<EventWatchResult> {
  const { execution, lease, assignment } = context;
  const { scope } = execution;
  const member = await requireLiveMember(
    context,
    undefined,
    () => new ToolRequestError(NOT_A_MEMBER),
  );
  const { event, recordId, once, maxPerDay } = request;
  const { role } = WATCH_EVENTS[event];
  if (!roleReaches(member.role, role))
    throw new ToolRequestError(
      `The page of this event needs the ${role} role or higher, and the person who asked does not have it now. Nothing is watched. Tell the person. Do not ask for a permission or retry.`,
    );
  await requireRecord(records, scope, member, request);
  const caseId = String(assignment.caseId);
  const watchId = await eventWatchId({
    organisationId: scope.organisationId,
    caseId,
    event,
    subjectId: recordId,
  });
  const connectorId = await requirePrivatePlace(context, watchId);
  const now = Date.now();
  const expiresAt = watchExpiresAt(now, request.days);
  const watching = await startEventWatch(scope, {
    watchId,
    event,
    subjectId: recordId,
    personId: member.personId,
    caseId,
    sessionId: String(lease.session.sessionId),
    turnId: String(lease.turn.turnId),
    connectorId,
    once,
    maxPerDay,
    now,
    expiresAt,
  });
  if (!watching)
    throw new ToolRequestError(
      `The person has ${MAX_PERSON_WATCHES} event watches, or the Organisation has its most. Nothing is watched. List the watches with event_watches_read, and ask the person which one to end.`,
    );
  return {
    kind: "event_watch_started",
    receiptId: watchId,
    watchId,
    event,
    recordId,
    once,
    maxPerDay,
    until: new Date(expiresAt).toISOString(),
    detail:
      connectorId === null
        ? "Pantry wakes this chat when it happens, while the person stays signed in to the Portal. Only events from now on count. Tell the person what you watch and until when."
        : "Pantry wakes this direct message when it happens. Only events from now on count. Tell the person what you watch and until when.",
  };
}

export async function stopEventWatchForEmbeddedHarness(
  context: SessionToolContext,
  watchId: string,
): Promise<EventWatchStopResult> {
  const { personId } = await requireLiveMember(
    context,
    undefined,
    () => new ToolRequestError(NOT_A_MEMBER),
  );
  if (
    !(await stopEventWatch(context.execution.scope, {
      watchId,
      personId,
      now: Date.now(),
    }))
  )
    throw new ToolRequestError(
      "No event watch with this id runs for the person who asked. Nothing changed. Read the watches with event_watches_read.",
    );
  return { kind: "event_watch_stopped", receiptId: watchId, watchId };
}

/** A watch on a record that is not there would stay silent for ever. */
async function requireRecord(
  records: EventWatchRecords,
  scope: OrganisationExecutionScope,
  member: OrganisationMember,
  { event, recordId }: EventWatchRequest,
): Promise<void> {
  if (recordId === null) return;
  const { record } = WATCH_EVENTS[event];
  if (record === null)
    throw new ToolRequestError(
      `${event} takes no recordId, because a payment gets its id when a customer pays. Nothing is watched. Call the tool again with recordId null.`,
    );
  const found =
    record === "decision"
      ? await waitingDecision(scope, member, recordId)
      : await records[record](scope, recordId);
  if (!found)
    throw new ToolRequestError(
      record === "decision"
        ? "No step with this id waits for an answer that the person who asked may know. Nothing is watched. Read activity_read for its state."
        : "No such record is there for the person who asked. Nothing is watched. Do not guess. Read the list first if you need an id.",
    );
}

async function waitingDecision(
  scope: OrganisationExecutionScope,
  member: OrganisationMember,
  decisionId: string,
): Promise<boolean> {
  const decision = await readOperationDecision(
    scope.database,
    scope.organisationId,
    decisionId,
    Date.now(),
  );
  return decision?.state === "waiting" && mayKnowDecision(decision, member);
}

/**
 * The place that a wake answers in: null for the Portal chat of this turn, or
 * the Connector of its Slack direct message, which keeps the command of this
 * turn for the wakes.
 */
async function requirePrivatePlace(
  context: SessionToolContext,
  watchId: string,
): Promise<string | null> {
  const { env, execution, lease } = context;
  const { requestAuthority: authority } = lease;
  const turnId = String(lease.turn.turnId);
  const entry = await enterMemberRecord(
    context,
    { kind: "asker_private" },
    "event_watch",
    "asked",
  );
  if (entry === null) throw new ToolRequestError(NOT_PRIVATE);
  if (authority.kind === "control") {
    const chat = await readLiveTurnChat(
      context,
      authority,
      "event watch authority has changed",
    );
    if (chat === null) throw new ToolRequestError(NOT_PRIVATE);
    return null;
  }
  if (
    authority.kind !== "direct_conversation" ||
    !turnId.startsWith(SLACK_TURN_PREFIX)
  )
    throw new ToolRequestError(NOT_PRIVATE);
  const { connectorId } = await keepSlackTurnCommand({
    env,
    scope: execution.scope,
    connectorId: String(authority.connectorId),
    turnId,
    requestId: eventWatchCommandId(watchId),
    label: "event watch",
  });
  return String(connectorId);
}
