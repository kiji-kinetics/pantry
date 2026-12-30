import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  type OrganisationId,
  type PersonId,
} from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { definePort } from "@kiji-kinetics/kernel/port";
import { errorMessage, sha256Hex } from "@kiji-kinetics/std";
import {
  listOrganisationMembers,
  type ControlRole,
  type OrganisationMember,
} from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { roleReaches } from "./gate";

type WatchEvent = Readonly<{
  role: ControlRole;
  record: "device" | "physics_job" | "decision" | null;
  happened: string;
  readWith: string;
}>;

export const WATCH_EVENTS = {
  "device_alarm.opened": {
    role: "operator",
    record: "device",
    happened: "an alarm of a device opened",
    readWith: "device_alarms_read",
  },
  "device_alarm.closed": {
    role: "operator",
    record: "device",
    happened: "an alarm of a device ended",
    readWith: "device_alarms_read",
  },
  "payment.declined": {
    role: "operator",
    record: null,
    happened: "a payment of a customer was declined",
    readWith:
      "activity_read with scope organisation, or with payments_read if you have it",
  },
  "physics_job.ended": {
    role: "viewer",
    record: "physics_job",
    happened: "a robot check ended",
    readWith: "physics_jobs_read",
  },
  "decision.answered": {
    role: "viewer",
    record: "decision",
    happened: "a person answered a step that waited",
    readWith: "activity_read with scope organisation and the decision as id",
  },
} as const satisfies Readonly<Record<string, WatchEvent>>;
export type WatchEventKind = keyof typeof WATCH_EVENTS;
export const WATCH_EVENT_KINDS = Object.keys(
  WATCH_EVENTS,
) as readonly WatchEventKind[];

const DAY_MS = 24 * 60 * 60 * 1_000;
export const WATCH_DAYS = 7;
export const MAX_WATCH_DAYS = 30;
export const WATCH_WAKES_A_DAY = 3;
export const MAX_WATCH_WAKES_A_DAY = 10;
const ORGANISATION_WAKES_A_DAY = 40;
export const MAX_PERSON_WATCHES = 10;
const MAX_ORGANISATION_WATCHES = 100;
const REMEMBERED_EVENTS = 20;
const NAMED_RECORDS = 3;
const MAX_NAMED_ID = 100;

type EventWatch = Readonly<{
  watchId: string;
  event: WatchEventKind;
  subjectId: string | null;
  personId: PersonId;
  caseId: string;
  sessionId: string;
  turnId: string;
  connectorId: string | null;
  once: boolean;
  maxPerDay: number;
  createdAt: number;
  expiresAt: number;
  wakesToday: number;
  lastWakeAt: number | null;
  rememberedEvents: readonly string[];
}>;

export type WatchedEvent = Readonly<{
  kind: WatchEventKind;
  eventId: string;
  subjectId: string;
  at: number;
  mayKnow?: (member: OrganisationMember) => boolean;
  toldCaseId?: string | null;
}>;

export type EventWake = Readonly<{
  wakeId: string;
  kind: WatchEventKind;
  text: string;
  watchId: string;
  sessionId: string;
  turnId: string;
  connectorId: string | null;
}>;

export type EventWakeStarter = (
  env: Env,
  scope: OrganisationExecutionScope,
  wake: EventWake,
) => Promise<"started" | "none">;
export const eventWakeStarter =
  definePort<EventWakeStarter>("event_wake_starter");

export async function eventWatchId(
  key: Readonly<{
    organisationId: OrganisationId;
    caseId: string;
    event: WatchEventKind;
    subjectId: string | null;
  }>,
): Promise<string> {
  const { organisationId, caseId, event, subjectId } = key;
  const digest = await sha256Hex(
    JSON.stringify(["event_watch", organisationId, caseId, event, subjectId]),
  );
  return `wch_${digest.slice(0, 32)}`;
}

export function eventWatchCommandId(watchId: string): string {
  return watchId.replace(/^wch_/u, "");
}

const COLUMNS = `watch_id AS watchId, event_kind AS event, subject_id AS subjectId,
  person_id AS personId, case_id AS caseId, session_id AS sessionId,
  turn_id AS turnId, connector_id AS connectorId, once,
  max_per_day AS maxPerDay, created_at AS createdAt, expires_at AS expiresAt,
  wake_day AS wakeDay, wakes, last_wake_at AS lastWakeAt,
  remembered_events AS rememberedEvents`;

export async function startEventWatch(
  scope: OrganisationExecutionScope,
  watch: Pick<
    EventWatch,
    | "watchId"
    | "event"
    | "subjectId"
    | "personId"
    | "caseId"
    | "sessionId"
    | "turnId"
    | "connectorId"
    | "once"
    | "maxPerDay"
  > &
    Readonly<{ now: number; expiresAt: number }>,
): Promise<boolean> {
  const running = `SELECT COUNT(*) FROM event_watch
     WHERE organisation_id = ?1 AND watch_id <> ?2 AND ended_at IS NULL
       AND expires_at > ?12`;
  const [written] = await scope.database.batch([
    scope.database
      .prepare(
        `INSERT INTO event_watch (
           organisation_id, watch_id, event_kind, subject_id, person_id,
           case_id, session_id, turn_id, connector_id, once, max_per_day,
           created_at, expires_at, wakes, remembered_events
         ) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 0, '[]'
         WHERE (${running} AND person_id = ?5) < ?14 AND (${running}) < ?15
         ON CONFLICT (organisation_id, watch_id) DO UPDATE SET
           person_id = excluded.person_id, session_id = excluded.session_id,
           turn_id = excluded.turn_id, connector_id = excluded.connector_id,
           once = excluded.once, max_per_day = excluded.max_per_day,
           created_at = excluded.created_at, expires_at = excluded.expires_at,
           ended_at = NULL`,
      )
      .bind(
        scope.organisationId,
        watch.watchId,
        watch.event,
        watch.subjectId,
        watch.personId,
        watch.caseId,
        watch.sessionId,
        watch.turnId,
        watch.connectorId,
        watch.once ? 1 : 0,
        watch.maxPerDay,
        watch.now,
        watch.expiresAt,
        MAX_PERSON_WATCHES,
        MAX_ORGANISATION_WATCHES,
      ),
    scope.prepareMutationFence(),
  ]);
  return written?.meta.changes === 1;
}

export async function stopEventWatch(
  scope: OrganisationExecutionScope,
  watch: Readonly<{ watchId: string; personId: PersonId; now: number }>,
): Promise<boolean> {
  const [written] = await scope.database.batch([
    scope.database
      .prepare(
        `UPDATE event_watch SET ended_at = ?1
          WHERE organisation_id = ?2 AND watch_id = ?3 AND person_id = ?4
            AND ended_at IS NULL AND expires_at > ?1`,
      )
      .bind(watch.now, scope.organisationId, watch.watchId, watch.personId),
    scope.prepareMutationFence(),
  ]);
  return written?.meta.changes === 1;
}

export async function listEventWatches(
  db: OrganisationDatabase,
  organisationId: OrganisationId,
  personId: PersonId,
  now: number,
): Promise<readonly EventWatch[]> {
  const rows = await db
    .prepare(
      `SELECT ${COLUMNS} FROM event_watch
        WHERE organisation_id = ? AND person_id = ? AND ended_at IS NULL
          AND expires_at > ?
        ORDER BY created_at DESC, watch_id LIMIT ?`,
    )
    .bind(organisationId, personId, now, MAX_PERSON_WATCHES)
    .all<Record<string, unknown>>();
  return watchesOf(rows.results, now);
}

export async function wakeWatches(
  env: Env,
  scope: OrganisationExecutionScope,
  events: readonly WatchedEvent[],
  now: number = Date.now(),
): Promise<void> {
  if (events.length === 0) return;
  try {
    const watches = (
      await runningWatches(
        scope,
        [...new Set(events.map(({ kind }) => kind))],
        now,
      )
    ).filter(
      (watch) =>
        watch.wakesToday < watch.maxPerDay &&
        newEvents(watch, events).length > 0,
    );
    if (watches.length === 0) return;
    const members = await listOrganisationMembers({
      db: scope.database,
      organisationId: scope.organisationId,
    });
    for (const watch of watches) {
      const member = members.find(
        ({ personId }) => personId === watch.personId,
      );
      if (member === undefined) continue;
      const known = newEvents(watch, events).filter(
        ({ kind, mayKnow }) =>
          roleReaches(member.role, WATCH_EVENTS[kind].role) &&
          mayKnow?.(member) !== false,
      );
      if (known.length > 0) await wake(env, scope, watch, known, now);
    }
  } catch (error) {
    traceWarn("event_watch.wake_failed", {
      requestId: newRequestId(),
      organisation_id: scope.organisationId,
      events: events.map(({ kind }) => kind).slice(0, 10),
      error: errorMessage(error).slice(0, 500),
    });
  }
}

async function runningWatches(
  scope: OrganisationExecutionScope,
  kinds: readonly WatchEventKind[],
  now: number,
): Promise<readonly EventWatch[]> {
  const rows = await scope.database
    .prepare(
      `SELECT ${COLUMNS} FROM event_watch
        WHERE organisation_id = ?1
          AND event_kind IN (SELECT value FROM json_each(?2))
          AND ended_at IS NULL AND expires_at > ?3
        ORDER BY created_at LIMIT ?4`,
    )
    .bind(
      scope.organisationId,
      JSON.stringify(kinds),
      now,
      MAX_ORGANISATION_WATCHES,
    )
    .all<Record<string, unknown>>();
  return watchesOf(rows.results, now);
}

export async function eventWatchRuns(
  scope: OrganisationExecutionScope,
  kind: WatchEventKind,
  now: number,
): Promise<boolean> {
  return (await runningWatches(scope, [kind], now)).length > 0;
}

function newEvents(
  watch: EventWatch,
  events: readonly WatchedEvent[],
): readonly WatchedEvent[] {
  return events.filter(
    ({ kind, subjectId, eventId, at, toldCaseId }) =>
      kind === watch.event &&
      (watch.subjectId === null || watch.subjectId === subjectId) &&
      at >= watch.createdAt &&
      toldCaseId !== watch.caseId &&
      !watch.rememberedEvents.includes(eventId),
  );
}

async function wake(
  env: Env,
  scope: OrganisationExecutionScope,
  watch: EventWatch,
  events: readonly WatchedEvent[],
  now: number,
): Promise<void> {
  const eventIds = events.map(({ eventId }) => eventId);
  const wakes = await claimWake(scope, watch, eventIds, now);
  if (wakes === null) return;
  const started = await eventWakeStarter.use()(env, scope, {
    wakeId: (
      await sha256Hex(JSON.stringify([watch.watchId, ...eventIds]))
    ).slice(0, 32),
    kind: watch.event,
    text: wakeText(watch, events, wakes),
    watchId: watch.watchId,
    sessionId: watch.sessionId,
    turnId: watch.turnId,
    connectorId: watch.connectorId,
  });
  if (started === "started" && watch.once)
    await stopEventWatch(scope, {
      watchId: watch.watchId,
      personId: watch.personId,
      now,
    });
}

async function claimWake(
  scope: OrganisationExecutionScope,
  watch: EventWatch,
  eventIds: readonly string[],
  now: number,
): Promise<number | null> {
  const claimed = await scope.database
    .prepare(
      `UPDATE event_watch
          SET wakes = CASE WHEN wake_day IS ?1 THEN wakes + 1 ELSE 1 END,
              wake_day = ?1, last_wake_at = ?2, remembered_events = ?3
        WHERE organisation_id = ?4 AND watch_id = ?5 AND ended_at IS NULL
          AND remembered_events = ?6
          AND (wake_day IS NOT ?1 OR wakes < max_per_day)
          AND (SELECT COALESCE(SUM(wakes), 0) FROM event_watch
                WHERE organisation_id = ?4 AND wake_day = ?1) < ?7
        RETURNING wakes`,
    )
    .bind(
      utcDay(now),
      now,
      JSON.stringify(
        [...watch.rememberedEvents, ...eventIds].slice(-REMEMBERED_EVENTS),
      ),
      scope.organisationId,
      watch.watchId,
      JSON.stringify(watch.rememberedEvents),
      ORGANISATION_WAKES_A_DAY,
    )
    .first<{ wakes: number }>();
  return claimed?.wakes ?? null;
}

function wakeText(
  watch: EventWatch,
  events: readonly WatchedEvent[],
  wakes: number,
): string {
  const { happened, readWith } = WATCH_EVENTS[watch.event];
  const ids = [...new Set(events.map(({ subjectId }) => subjectId))];
  const named = ids
    .filter((id) => id.length <= MAX_NAMED_ID)
    .slice(0, NAMED_RECORDS);
  const more = ids.length - named.length;
  const records = `${named.join(", ")}${more === 0 ? "" : ` and ${String(more)} more`}`;
  return [
    `Event watch ${watch.watchId}. Earlier in this chat the person asked you to say when this happens, and it happened now: ${happened} (${records}).`,
    `Read the record with ${readWith}. Then tell the person in one or two sentences what happened and if they must act.`,
    "Change nothing because of this event alone. If an earlier message of this chat asks for a step after it, do that step now.",
    watch.once
      ? "This watch has ended."
      : wakes >= watch.maxPerDay
        ? `This was the last wake of this watch today: its limit is ${String(watch.maxPerDay)} a day. More events today do not wake this chat.`
        : "If the person wants no more of these messages, call event_watch_stop with the watch id.",
  ].join(" ");
}

export function deleteCaseEventWatchesStatement(
  db: OrganisationDatabase,
  organisationId: string,
  caseId: string,
): D1PreparedStatement {
  return db
    .prepare(
      "DELETE FROM event_watch WHERE organisation_id = ? AND case_id = ?",
    )
    .bind(organisationId, caseId);
}

export async function deleteOldEventWatches(
  input: Readonly<{
    db: OrganisationDatabase;
    organisationId: string;
    now: number;
  }>,
): Promise<void> {
  await input.db
    .prepare(
      "DELETE FROM event_watch WHERE organisation_id = ? AND MIN(expires_at, COALESCE(ended_at, expires_at)) < ?",
    )
    .bind(input.organisationId, input.now - DAY_MS)
    .run();
}

export function watchExpiresAt(now: number, days: number): number {
  return now + days * DAY_MS;
}

function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function watchesOf(
  rows: readonly Record<string, unknown>[],
  now: number,
): readonly EventWatch[] {
  return rows.flatMap((row) => {
    const event = WATCH_EVENT_KINDS.find((kind) => kind === row.event);
    if (event === undefined) return [];
    const remembered: unknown = JSON.parse(String(row.rememberedEvents));
    return [
      {
        watchId: String(row.watchId),
        event,
        subjectId: row.subjectId === null ? null : String(row.subjectId),
        personId: String(row.personId) as PersonId,
        caseId: String(row.caseId),
        sessionId: String(row.sessionId),
        turnId: String(row.turnId),
        connectorId: row.connectorId === null ? null : String(row.connectorId),
        once: row.once === 1,
        maxPerDay: Number(row.maxPerDay),
        createdAt: Number(row.createdAt),
        expiresAt: Number(row.expiresAt),
        wakesToday: row.wakeDay === utcDay(now) ? Number(row.wakes) : 0,
        lastWakeAt: row.lastWakeAt === null ? null : Number(row.lastWakeAt),
        rememberedEvents: Array.isArray(remembered)
          ? remembered.map(String)
          : [],
      },
    ];
  });
}
